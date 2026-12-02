'use strict';

/**
 * Stateless CSRF for public forms (contact) + admin forms.
 *
 * Admin forms use the session-bound token (see store.createSession). The public
 * contact form has no session, so it uses an HMAC over a timestamp signed with
 * a server-side secret: no cookies needed, still unforgeable, and it expires.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const config = require('./config');

const SECRET_FILE = path.join(config.dataDir, '.form-secret');

function getSecret() {
  if (process.env.FORM_SECRET && process.env.FORM_SECRET.length >= 32) {
    return process.env.FORM_SECRET;
  }
  try {
    if (fs.existsSync(SECRET_FILE)) {
      const stored = fs.readFileSync(SECRET_FILE, 'utf8').trim();
      if (stored.length >= 32) return stored;
    }
  } catch {
    /* fall through to regenerate */
  }
  fs.mkdirSync(config.dataDir, { recursive: true });
  const secret = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(SECRET_FILE, secret, { mode: 0o600 });
  return secret;
}

let SECRET = null;
function secret() {
  if (!SECRET) SECRET = getSecret();
  return SECRET;
}

const TTL_MS = 3 * 60 * 60 * 1000; // 3 hours

function sign(value) {
  return crypto.createHmac('sha256', secret()).update(value).digest('base64url');
}

/** Returns "<timestamp>.<signature>" — cheap to render, cheap to verify. */
function issue() {
  const stamp = Date.now().toString(36);
  return `${stamp}.${sign(stamp)}`;
}

function verify(token) {
  if (typeof token !== 'string') return false;
  const [stamp, signature] = token.split('.');
  if (!stamp || !signature) return false;
  const expected = sign(stamp);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  const issued = Number.parseInt(stamp, 36);
  if (!Number.isFinite(issued)) return false;
  return Date.now() - issued < TTL_MS && issued <= Date.now() + 60_000;
}

/* --------------------------------------------------------- simple limiter */

const buckets = new Map(); // key -> { count, reset }

function rateLimit({ key, max = 5, windowMs = 10 * 60 * 1000 }) {
  const now = Date.now();
  let bucket = buckets.get(key);
  if (!bucket || bucket.reset < now) {
    bucket = { count: 0, reset: now + windowMs };
    buckets.set(key, bucket);
  }
  bucket.count += 1;
  return {
    allowed: bucket.count <= max,
    remaining: Math.max(0, max - bucket.count),
    retryAfterMs: Math.max(0, bucket.reset - now),
  };
}

setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets) if (bucket.reset < now) buckets.delete(key);
}, 5 * 60 * 1000).unref();

/**
 * The raw server secret, hex encoded.
 *
 * Callers that need to sign something of their own (flash cookies, one-time
 * links) should derive a key from this with a distinct prefix rather than
 * inventing a secret, so every signature in the app shares one root of trust
 * that is persisted on disk and survives a restart.
 *
 * @returns {string} A stable, unpredictable secret.
 */
function secretHex() {
  return secret();
}

module.exports = { issue, verify, rateLimit, secretHex };
