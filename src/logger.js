'use strict';

/**
 * Structured logging on top of pino, with three deliberate behaviours:
 *
 *  - **Request IDs.** Every request gets one (from `X-Request-Id` when a proxy
 *    supplied it, otherwise a fresh one). It is echoed back in the response so a
 *    user can quote it, and attached to every log line that request produces.
 *  - **Rotating files.** In production lines also go to
 *    `$LOG_DIR/app.log`, rotating at `LOG_MAX_SIZE_MB` and keeping
 *    `LOG_KEEP` files. Rotation is size-based and happens on write, so it needs
 *    no cron job and no extra dependency.
 *  - **Redaction.** Passwords, cookies, tokens and CSRF values are stripped
 *    before a line is written. Nothing in this file ever logs a request body.
 *
 * `LOG_FORMAT=pretty` switches to human-readable output for local development;
 * the default `json` is what log shippers expect.
 */

const fs = require('fs');
const path = require('path');
const pino = require('pino');
const config = require('./config');

/* ------------------------------------------------------- rotating file sink */

/**
 * A minimal size-based rotating destination.
 *
 * pino writes to a stream; this wraps one so the file is rolled over when it
 * grows past the limit. Writes are synchronous by design: an admin action that
 * changed the catalogue must not lose its log line on a crash.
 */
function createRotatingStream(dir, { maxBytes, keep }) {
  fs.mkdirSync(dir, { recursive: true });
  const base = path.join(dir, 'app.log');
  let written = 0;
  let fd = null;

  const open = () => {
    if (fd !== null) return;
    try {
      fd = fs.openSync(base, 'a', 0o640);
      written = fs.fstatSync(fd).size;
    } catch (err) {
      // Logging must never take the app down.
      console.error('[logger] cannot open log file:', err.message);
      fd = null;
    }
  };

  const rotate = () => {
    if (fd === null) return;
    try {
      fs.closeSync(fd);
    } catch {
      /* already closed */
    }
    fd = null;
    // app.log -> app.log.1 -> app.log.2 … oldest dropped.
    for (let i = keep - 1; i >= 1; i -= 1) {
      const from = i === 1 ? base : `${base}.${i - 1}`;
      const to = `${base}.${i}`;
      try {
        if (fs.existsSync(from)) fs.renameSync(from, to);
      } catch {
        /* best effort */
      }
    }
    open();
  };

  open();

  return {
    write(chunk) {
      open();
      if (fd === null) return true;
      try {
        fs.writeSync(fd, chunk);
        written += chunk.length;
        if (written >= maxBytes) rotate();
      } catch (err) {
        console.error('[logger] write failed:', err.message);
      }
      return true;
    },
    end() {
      if (fd !== null) {
        try {
          fs.closeSync(fd);
        } catch {
          /* ignore */
        }
        fd = null;
      }
    },
  };
}

/* ------------------------------------------------------------------ pino */

function buildDestination() {
  const pretty = String(process.env.LOG_FORMAT || '').toLowerCase() === 'pretty';
  const streams = [];

  if (pretty) {
    let transport = null;
    try {
      transport = pino.transport({
        target: 'pino-pretty',
        options: { colorize: true, translateTime: 'HH:MM:ss', ignore: 'pid,hostname' },
      });
      streams.push({ level: config.log.level, stream: transport });
    } catch {
      // pino-pretty is a devDependency: fall back to JSON rather than crash.
    }
  }
  if (!streams.length) streams.push({ level: config.log.level, stream: process.stdout });

  if (config.log.dir) {
    streams.push({
      level: config.log.level,
      stream: createRotatingStream(config.log.dir, {
        maxBytes: config.log.maxSizeMb * 1024 * 1024,
        keep: config.log.keep,
      }),
    });
  }

  return streams.length === 1 ? streams[0].stream : pino.multistream(streams);
}

const base = pino(
  {
    level: config.log.level,
    base: { app: 'sharritech', env: config.env },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: [
        'req.headers.cookie',
        'req.headers.authorization',
        'password',
        'currentPassword',
        'newPassword',
        'token',
        '_csrf',
        'user.passwordHash',
        'session.tokenHash',
      ],
      censor: '[redacted]',
    },
  },
  buildDestination()
);

/* ------------------------------------------------------------ request IDs */

/** Express middleware: assign/propagate a request id and log the outcome. */
function requestLogger() {
  return (req, res, next) => {
    const incoming = String(req.headers['x-request-id'] || '').trim();
    // Only trust an incoming id if it looks like one, so a client cannot inject
    // newlines or arbitrary text into the logs.
    const id = /^[\w.:-]{8,64}$/.test(incoming) ? incoming : require('crypto').randomUUID();
    req.id = id;
    req.log = base.child({ reqId: id });
    res.setHeader('X-Request-Id', id);

    const started = process.hrtime.bigint();
    let logged = false;
    const finish = () => {
      if (logged) return;
      logged = true;
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      const status = res.statusCode;
      const level = status >= 500 ? 'error' : status >= 400 ? 'warn' : 'debug';
      // Query strings are omitted on purpose: they can contain search terms or
      // reset tokens, neither of which belongs in a shared log file.
      req.log[level]({ method: req.method, path: req.path, status, ms: Math.round(ms), ip: req.ip });
    };
    res.on('finish', finish);
    res.on('close', finish);
    next();
  };
}

/** Thin wrappers so call sites stay readable. */
function logAt(level, message, meta) {
  base[level](meta || {}, message);
}

module.exports = {
  requestLogger,
  /** Audit lines are kept separate in intent (not in destination). */
  audit: (action, meta) => base.info({ ...(meta || {}), audit: true }, action),
  debug: (m, meta) => logAt('debug', m, meta),
  info: (m, meta) => logAt('info', m, meta),
  warn: (m, meta) => logAt('warn', m, meta),
  error: (m, meta) => logAt('error', m, meta),
  /** Raw pino instance, for `req.log`-free call sites. */
  base,
};
