'use strict';

/**
 * Minimal structured logging. Never logs request bodies or credentials.
 */

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const CURRENT = LEVELS[process.env.LOG_LEVEL] || LEVELS.info;

function stamp() {
  return new Date().toISOString();
}

function write(level, message, meta) {
  if (LEVELS[level] < CURRENT) return;
  const line = `${stamp()} ${level.toUpperCase().padEnd(5)} ${message}`;
  const payload = meta && Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
  if (level === 'error') console.error(line + payload);
  else if (level === 'warn') console.warn(line + payload);
  else console.log(line + payload);
}

/** Audit lines are deliberately separate so they can be routed to a file. */
function audit(action, meta) {
  write('info', `audit ${action}`, meta);
}

/** Express middleware: one line per request, without query values. */
function requestLogger() {
  return (req, res, next) => {
    const started = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      write(res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'debug', 'request', {
        method: req.method,
        path: req.path,
        status: res.statusCode,
        ms: Math.round(ms),
        ip: req.ip,
      });
    });
    next();
  };
}

module.exports = {
  debug: (m, meta) => write('debug', m, meta),
  info: (m, meta) => write('info', m, meta),
  warn: (m, meta) => write('warn', m, meta),
  error: (m, meta) => write('error', m, meta),
  audit,
  requestLogger,
};
