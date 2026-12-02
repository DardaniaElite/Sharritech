'use strict';

/**
 * Central configuration. Everything sensitive comes from environment variables.
 * See .env.example for the full list.
 */

const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const NODE_ENV = process.env.NODE_ENV || 'development';
const IS_PROD = NODE_ENV === 'production';

function bool(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

function int(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

const config = {
  root: ROOT,
  env: NODE_ENV,
  isProd: IS_PROD,
  port: int(process.env.PORT, 3000),
  host: process.env.HOST || '0.0.0.0',

  // Public base URL, used for absolute links in sitemap / og:url
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/+$/, ''),

  // Where the editable content lives (JSON). Keep this on a persistent volume in production.
  dataDir: path.resolve(ROOT, process.env.DATA_DIR || 'data'),

  // Uploaded product photos.
  uploadDir: path.resolve(ROOT, process.env.UPLOAD_DIR || 'uploads'),

  // Legacy static site is kept read-only for the first launch; new site is the root.
  legacyDir: path.resolve(ROOT, 'legacy'),

  session: {
    // 7 days. Rotated on login.
    ttlMs: int(process.env.SESSION_TTL_HOURS, 24 * 7) * 60 * 60 * 1000,
    cookieName: process.env.SESSION_COOKIE || 'sharritech_sid',
    secure: bool(process.env.COOKIE_SECURE, IS_PROD),
    /* Remembers this browser so a known device skips the challenge. Separate
       from the session cookie on purpose: signing out must not make the shop
       forget the device, or every sign-in would ask for a code again. */
    deviceCookieName: process.env.DEVICE_COOKIE || 'sharritech_dev',
    deviceTtlMs: int(process.env.DEVICE_TTL_DAYS, 180) * 24 * 60 * 60 * 1000,
    /* Holds a half-authenticated login between the password step and the code
       step. Ten minutes, and it carries no identity of its own. */
    challengeCookieName: process.env.CHALLENGE_COOKIE || 'sharritech_chl',
  },

  admin: {
    // Seed credentials — only used the very first time the store is created.
    username: process.env.ADMIN_USER || 'admin',
    password: process.env.ADMIN_PASSWORD || '', // empty => random temp password is generated
    email: process.env.ADMIN_EMAIL || '',
  },

  security: {
    loginMaxAttempts: int(process.env.LOGIN_MAX_ATTEMPTS, 6),
    loginWindowMs: int(process.env.LOGIN_WINDOW_MINUTES, 15) * 60 * 1000,
    loginLockMs: int(process.env.LOGIN_LOCK_MINUTES, 15) * 60 * 1000,
    // Trust X-Forwarded-For (needed behind Render/Railway/Nginx). Default on in prod.
    trustProxy: bool(process.env.TRUST_PROXY, IS_PROD),
    // HSTS only when actually served over HTTPS.
    hsts: bool(process.env.ENABLE_HSTS, IS_PROD && bool(process.env.COOKIE_SECURE, true)),
  },

  log: {
    level: process.env.LOG_LEVEL || (IS_PROD ? 'info' : 'debug'),
    // Rotating file output. Empty string disables it (stdout only), which is
    // what container platforms with their own log collection want.
    dir: process.env.LOG_DIR === '' ? '' : path.resolve(ROOT, process.env.LOG_DIR || 'logs'),
    maxSizeMb: int(process.env.LOG_MAX_SIZE_MB, 10),
    keep: Math.max(1, int(process.env.LOG_KEEP, 5)),
  },

  // Rate limits, per IP. Deliberately generous for browsing, tight for writes.
  rateLimit: {
    enabled: bool(process.env.RATE_LIMIT, true),
    windowMs: int(process.env.RATE_LIMIT_WINDOW_MINUTES, 10) * 60 * 1000,
    // A page view is several requests (page + css + js + photos), so a budget
    // that looks generous per request is tight per visit. This allows roughly
    // 60 full page views in ten minutes from one address.
    general: int(process.env.RATE_LIMIT_GENERAL, 2000),
    // Per IP, per window. Must stay comfortably above LOGIN_MAX_ATTEMPTS: the
    // account-aware lockout in security.js is the primary defence, this limiter
    // only stops one address hammering the endpoint across many usernames.
    login: int(process.env.RATE_LIMIT_LOGIN, 50),
    form: int(process.env.RATE_LIMIT_FORM, 8),
    // An order writes a record a human then has to act on, so the budget is
    // generous enough for a household and tight enough to stop a script.
    order: int(process.env.RATE_LIMIT_ORDER, 10),
    search: int(process.env.RATE_LIMIT_SEARCH, 60),
  },

  uploads: {
    maxBytes: int(process.env.MAX_UPLOAD_MB, 8) * 1024 * 1024,
    maxFiles: int(process.env.MAX_UPLOAD_FILES, 6),
    // Pixel ceiling, checked from the file header before sharp decodes anything.
    // 40 MP covers every phone and DSLR a shop will ever upload; a 30000x30000
    // "decompression bomb" is rejected without allocating its pixels.
    maxPixels: int(process.env.MAX_IMAGE_PIXELS, 40_000_000),
    // Sharp-free validation: we sniff magic numbers instead of trusting mimetypes.
    allowed: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'],
  },

  defaults: {
    locale: process.env.DEFAULT_LOCALE || 'sq',
    locales: ['sq', 'en', 'de'],
  },
};

module.exports = config;
