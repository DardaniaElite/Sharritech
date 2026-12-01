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

  uploads: {
    maxBytes: int(process.env.MAX_UPLOAD_MB, 8) * 1024 * 1024,
    maxFiles: int(process.env.MAX_UPLOAD_FILES, 6),
    // Sharp-free validation: we sniff magic numbers instead of trusting mimetypes.
    allowed: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'],
  },

  defaults: {
    locale: process.env.DEFAULT_LOCALE || 'sq',
    locales: ['sq', 'en', 'de'],
  },
};

module.exports = config;
