'use strict';

/**
 * Security primitives:
 *  - password hashing (bcrypt, cost 12)
 *  - session tokens stored as SHA-256 hashes (a DB leak must not grant logins)
 *  - brute-force throttling per IP + per username
 *  - CSRF double-submit tokens
 *  - HTTP hardening headers (CSP, frame-ancestors, HSTS, no sniff…)
 */

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const config = require('./config');

const BCRYPT_ROUNDS = 12;
const PASSWORD_MIN = 10;

/* ---------------------------------------------------------------- passwords */

function hashPassword(plain) {
  return bcrypt.hashSync(plain, BCRYPT_ROUNDS);
}

function verifyPassword(plain, hash) {
  if (!hash) return false;
  try {
    return bcrypt.compareSync(plain, hash);
  } catch {
    return false;
  }
}

/** Returns null when acceptable, otherwise a human-readable reason. */
function passwordProblem(plain) {
  if (typeof plain !== 'string' || plain.length < PASSWORD_MIN) {
    return `Fjalëkalimi duhet të ketë të paktën ${PASSWORD_MIN} karaktere.`;
  }
  if (plain.length > 200) return 'Fjalëkalimi është shumë i gjatë.';
  if (!/[a-zA-Z]/.test(plain) || !/[0-9]/.test(plain)) {
    return 'Fjalëkalimi duhet të përmbajë shkronja dhe numra.';
  }
  return null;
}

/** Cryptographically strong, easy-to-read temporary password. */
function generatePassword(length = 14) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let out = '';
  const bytes = crypto.randomBytes(length * 2);
  for (let i = 0; out.length < length && i < bytes.length; i += 1) {
    // 248 = largest multiple of 56 below 256 -> unbiased sampling
    if (bytes[i] < 248) out += alphabet[bytes[i] % alphabet.length];
  }
  return out.length === length ? `${out}7` : generatePassword(length);
}

/* ----------------------------------------------------------------- sessions */

function newSessionToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

/** Constant-time comparison for CSRF tokens. */
function safeEqual(a, b) {
  const bufA = Buffer.from(String(a ?? ''));
  const bufB = Buffer.from(String(b ?? ''));
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/* -------------------------------------------------------------- login guard */

const attempts = new Map(); // key -> { count, first, lockedUntil }

function attemptKey(identifier, ip) {
  return `${String(identifier || '').toLowerCase().slice(0, 80)}|${ip || 'unknown'}`;
}

function isLocked(identifier, ip) {
  const entry = attempts.get(attemptKey(identifier, ip));
  if (!entry) return false;
  if (entry.lockedUntil && entry.lockedUntil > Date.now()) return true;
  return false;
}

function lockRemainingMs(identifier, ip) {
  const entry = attempts.get(attemptKey(identifier, ip));
  if (!entry || !entry.lockedUntil) return 0;
  return Math.max(0, entry.lockedUntil - Date.now());
}

function registerFailure(identifier, ip) {
  const key = attemptKey(identifier, ip);
  const now = Date.now();
  let entry = attempts.get(key);
  if (!entry || now - entry.first > config.security.loginWindowMs) {
    entry = { count: 0, first: now, lockedUntil: 0 };
  }
  entry.count += 1;
  if (entry.count >= config.security.loginMaxAttempts) {
    entry.lockedUntil = now + config.security.loginLockMs;
  }
  attempts.set(key, entry);
  return entry;
}

function clearFailures(identifier, ip) {
  attempts.delete(attemptKey(identifier, ip));
}

/** Drop stale entries so the map cannot grow without bound. */
setInterval(() => {
  const cutoff = Date.now() - Math.max(config.security.loginWindowMs, 60 * 60 * 1000);
  for (const [key, entry] of attempts) {
    if (!entry.lockedUntil && entry.first < cutoff) attempts.delete(key);
    else if (entry.lockedUntil && entry.lockedUntil < cutoff) attempts.delete(key);
  }
}, 10 * 60 * 1000).unref();

/* ----------------------------------------------------------------- headers */

/**
 * Strict but practical CSP. All page data is server-rendered or served from
 * /api on the same origin, so no external script hosts are needed.
 * Font Awesome ships locally in /vendor/fontawesome.
 */
function securityHeaders() {
  return (req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');

    // HSTS: tell the browser to refuse plain HTTP for this host for a year.
    // Only sent over HTTPS — sending it over HTTP is ignored by browsers and
    // would break every local `npm start` session on http://localhost.
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    const isHttps = req.secure || forwardedProto === 'https';
    if (isHttps) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=()'
    );
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "base-uri 'self'",
        "object-src 'none'",
        "frame-ancestors 'self'",
        /* The contact page embeds a Google map per branch so a visitor can see
           where the shop is without leaving. Only the maps host is allowed to
           be framed; everything else stays blocked. */
        "frame-src https://maps.google.com https://www.google.com",
        "form-action 'self'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        /* No 'unsafe-inline': every style lives in css/site.css and every
           script in js/, so nothing rendered needs an exception. Verified
           against all storefront pages, the admin login and the 404. If an
           inline style is ever needed, use the utility classes in site.css
           rather than reopening this. */
        "style-src 'self'",
        "script-src 'self'",
        "connect-src 'self'",
        "manifest-src 'self'",
        'upgrade-insecure-requests',
      ].join('; ')
    );
    if (config.security.hsts) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  };
}

/* ------------------------------------------------------------------ input */

/** Escape for safe interpolation into HTML text/attributes. */
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Collapse whitespace, strip control chars, cap length. */
function cleanText(value, maxLength = 500) {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFC')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/** Multi-line text: keeps newlines, strips everything else dangerous. */
function cleanMultiline(value, maxLength = 4000) {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFC')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxLength);
}

module.exports = {
  PASSWORD_MIN,
  hashPassword,
  verifyPassword,
  passwordProblem,
  generatePassword,
  newSessionToken,
  hashToken,
  safeEqual,
  isLocked,
  lockRemainingMs,
  registerFailure,
  clearFailures,
  securityHeaders,
  escapeHtml,
  cleanText,
  cleanMultiline,
};
