'use strict';

/**
 * Rate limiting.
 *
 * Two layers, because they protect different things:
 *
 *  - `express-rate-limit` for the coarse per-IP budget (browsing, static pages).
 *  - `security.js` keeps the *account-aware* login lockout, which is stricter
 *    than an IP budget and survives an attacker rotating addresses.
 *
 * A limiter is only as good as the client key. Behind a proxy `req.ip` is the
 * proxy unless `trust proxy` is set, which `config.security.trustProxy` does.
 */

const rateLimitLib = require('express-rate-limit');
const config = require('./config');
const logger = require('./logger');

/** Human-readable retry hint, matching the HTML the project already uses. */
function tooManyRequestsPage(message, retryAfterSeconds) {
  return `<!doctype html><html lang="sq"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Shumë kërkesa</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f6f7f9;
       font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#121c2e}
  .box{max-width:420px;padding:32px;background:#fff;border:1px solid #e6e9ef;
       border-radius:16px;text-align:center}
  h1{font-size:1.15rem;margin:0 0 8px}p{margin:0;color:#5b6779;font-size:.92rem;line-height:1.55}
</style></head><body><div class="box">
<h1>Shumë kërkesa</h1>
<p>${message}</p>
<p style="margin-top:10px;font-size:.82rem;color:#8b97ab">Provoni përsëri pas ${retryAfterSeconds} sekondash.</p>
</div></body></html>`;
}

/**
 * Build one limiter.
 * @param {{windowMs:number, max:number, message?:string, skip?:Function, keyPrefix?:string}} options
 */
function makeLimiter({ windowMs, max, message, skip, keyPrefix = 'rl' }) {
  return rateLimitLib({
    windowMs,
    max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    // The default memory store is correct for a single process, which is what
    // this app is. For multiple instances, point `store` at Redis.
    keyGenerator: (req) => `${keyPrefix}:${req.ip || 'unknown'}`,
    skip: (req, res) => {
      if (!config.rateLimit.enabled) return true;
      if (typeof skip === 'function') return skip(req, res);
      return false;
    },
    handler: (req, res) => {
      const retryAfter = Number(res.getHeader('Retry-After')) || Math.ceil(windowMs / 1000);
      (req.log || logger.base).warn(
        { path: req.path, ip: req.ip },
        'rate limit exceeded'
      );
      if (req.accepts(['html', 'json']) === 'json') {
        return res.status(429).json({ error: message || 'Shumë kërkesa.', retryAfter });
      }
      return res
        .status(429)
        .type('html')
        .send(tooManyRequestsPage(message || 'Keni bërë shumë kërkesa në pak kohë.', retryAfter));
    },
  });
}

/** Coarse budget for the whole site. */
function generalLimiter() {
  return makeLimiter({
    windowMs: config.rateLimit.windowMs,
    max: config.rateLimit.general,
    message: 'Keni hapur shumë faqe në pak kohë.',
    keyPrefix: 'general',
    // Static assets are already cached by the browser and would eat the budget.
    skip: (req) => /^\/(css|js|fonts|uploads|media)\//.test(req.path),
  });
}

/** Login: per IP. The per-account lockout lives in security.js. */
function loginLimiter() {
  return makeLimiter({
    windowMs: config.rateLimit.windowMs,
    max: config.rateLimit.login,
    message: 'Shumë përpjekje për t\'u identifikuar.',
    keyPrefix: 'login',
  });
}

/** Contact/order form: the endpoint that writes to the database. */
function formLimiter() {
  return makeLimiter({
    windowMs: config.rateLimit.windowMs,
    max: config.rateLimit.form,
    message: 'Keni dërguar shumë formularë. Provoni më vonë ose telefononi.',
    keyPrefix: 'form',
  });
}

/**
 * Placing an order.
 *
 * Tighter than the contact form on purpose: a real customer orders once, maybe
 * twice, while a script would place hundreds. Ten an hour leaves room for a
 * household ordering from the same connection without letting a flood through.
 */
function orderLimiter() {
  return makeLimiter({
    windowMs: config.rateLimit.windowMs,
    max: config.rateLimit.order,
    message: 'Keni bërë shumë porosi në pak kohë. Telefononi për ndihmë.',
    keyPrefix: 'order',
  });
}

/** Search runs a full scan of the catalogue, so it gets its own budget. */
function searchLimiter() {
  return makeLimiter({
    windowMs: config.rateLimit.windowMs,
    max: config.rateLimit.search,
    message: 'Shumë kërkime në pak kohë.',
    keyPrefix: 'search',
    skip: (req) => !req.query.q,
  });
}

/**
 * Password reset: the endpoint that spends a reset token.
 *
 * The token is single-use, but a brute-force attempt against a guessed token
 * still deserves its own budget, separate from the login lockout.
 */
function resetLimiter() {
  return makeLimiter({
    windowMs: config.rateLimit.windowMs,
    max: config.rateLimit.login,
    message: 'Shumë përpjekje për t\'ia ndryshuar fjalëkalimin. Provoni më vonë.',
    keyPrefix: 'reset',
  });
}

module.exports = {
  makeLimiter,
  generalLimiter,
  loginLimiter,
  orderLimiter,
  formLimiter,
  searchLimiter,
  resetLimiter,
};
