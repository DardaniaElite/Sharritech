'use strict';

/**
 * Express application factory (kept separate from server.js so tests can mount
 * the app without binding a port).
 */

const path = require('path');
const express = require('express');
const compression = require('compression');
const config = require('./config');
const security = require('./security');
const logger = require('./logger');
const store = require('./store');
const db = require('./db');
const errors = require('./errors');
const ratelimit = require('./ratelimit');

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  header.split(';').forEach((pair) => {
    const index = pair.indexOf('=');
    if (index === -1) return;
    const key = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(value);
      } catch {
        out[key] = value;
      }
    }
  });
  return out;
}

function cookieParser() {
  return (req, res, next) => {
    req.cookies = parseCookies(req.headers.cookie);
    next();
  };
}

function requireAuth() {
  return (req, res, next) => {
    /* The login screen and the verification step both live *before* a session
       exists, so they cannot be behind this guard. The verification page is
       what turns a correct password into a session; redirecting it here would
       send the visitor back to the start forever. */
    if (req.path === '/login' || req.path === '/verifikim') return next();

    const token = req.cookies?.[config.session.cookieName];
    const found = store.getSessionByToken(token);
    if (!found) {
      res.clearCookie(config.session.cookieName, { path: '/' });
      return res.redirect(303, '/admin/login?sesion=1');
    }
    req.user = found.user;
    req.session = found.session;
    // Light-touch sliding expiry: refresh once a day.
    const remaining = new Date(found.session.expiresAt).getTime() - Date.now();
    if (remaining < config.session.ttlMs - 24 * 60 * 60 * 1000) {
      res.cookie(config.session.cookieName, token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: config.session.secure,
        maxAge: config.session.ttlMs,
        path: '/',
      });
    }
    return next();
  };
}

function createApp() {
  const app = express();

  app.disable('x-powered-by');
  if (config.security.trustProxy) app.set('trust proxy', 1);

  app.use(security.securityHeaders());
  // Request ids + structured logging first, so every later line can be traced.
  app.use(logger.requestLogger());
  // Compress text responses. Images are already compressed; `compression`
  // skips them by content type, so this is safe to apply globally.
  app.use(
    compression({
      level: 6,
      // Never compress tiny responses: the header overhead outweighs the gain.
      threshold: 1024,
    })
  );
  /* One document snapshot per request: a page reads the store dozens of times
     and each read is otherwise a full deep copy. Dropped when the response
     closes, so nothing leaks between requests. */
  app.use(db.requestScope());
  app.use(cookieParser());
  /* `extended: true` is what makes `locations[0][name]` arrive as an array of
     objects. With `extended: false` the body parser treats that name as one
     literal key, which silently produced an empty list and would have wiped the
     shop's branches on the next settings save. Nothing else on the site uses
     bracketed field names, so this only affects the locations editor. */
  app.use(express.urlencoded({ extended: true, limit: '64kb' }));
  app.use(express.json({ limit: '64kb' }));

  // Coarse per-IP budget for everything that is not a static asset.
  app.use(ratelimit.generalLimiter());

  // Static assets with sane caching: content-hashed-ish names get long cache,
  // CSS/JS get a short one so deploys are picked up quickly.
  app.use(
    '/css',
    express.static(path.join(config.root, 'public', 'css'), { maxAge: '7d', fallthrough: false })
  );
  app.use(
    '/js',
    express.static(path.join(config.root, 'public', 'js'), { maxAge: '7d', fallthrough: false })
  );
  // Never expose uploads/originals (raw pre-optimisation files) over HTTP.
  app.use('/uploads/originals', (req, res) => res.status(404).type('text').send('Not found'));
  app.use(
    '/uploads',
    express.static(config.uploadDir, {
      dotfiles: 'deny',
      maxAge: '30d',
      immutable: true,
      setHeaders(res) {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        // Never execute anything that lands in the uploads directory.
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      },
    })
  );
  /* One image that is part of the page rather than content the shop uploads:
     the hero strip. It lives in public/ beside the favicon, and is served the
     same way — a long cache, because its name changes when it changes. */
  app.get('/hero-products.webp', (req, res) => {
    res.type('image/webp').set('Cache-Control', 'public, max-age=2592000').sendFile(
      path.join(config.root, 'public', 'hero-products.webp')
    );
  });

  /* The icons are files, not an inline string.
     This used to answer with a hardcoded blue "ST" block, so public/favicon.svg
     — the actual brand asset — was never sent and the tab icon could never change
     with the logo. Serving from disk means one source of truth. */
  const ICON_TYPES = {
    'favicon.svg': 'image/svg+xml',
    'favicon.ico': 'image/x-icon',
    'apple-touch-icon.png': 'image/png',
    'icon-192.png': 'image/png',
    'icon-512.png': 'image/png',
  };
  for (const [file, type] of Object.entries(ICON_TYPES)) {
    app.get(`/${file}`, (req, res) => {
      res
        .type(type)
        .set('Cache-Control', 'public, max-age=604800')
        .sendFile(path.join(config.root, 'public', file), (error) => {
          if (error) res.status(404).end();
        });
    });
  }

  const publicRoutes = require('./routes/public');
  const adminRoutes = require('./routes/admin');
  const dutyRoutes = require('./routes/duty');
  const accountRoutes = require('./routes/account');

  /* A courier signs into the same door but belongs at /dorezimi. Sending them
     there rather than showing a 403 means the one account they were given opens
     the one screen they need. */
  app.use(
    '/admin',
    requireAuth(),
    (req, res, next) => {
      /* Signing out is the exception. A courier holds a staff session but belongs
         on /dorezimi, so this bounce caught their sign-out POST as well and sent
         it back to the duty screen with the session intact: on a shared delivery
         phone there was no way to sign out at all. /logout is safe for them — it
         destroys the caller's own session and nothing else. */
      const signingOut = req.path === '/logout';
      if (req.user && req.user.role === 'courier' && !signingOut) {
        return res.redirect(303, '/dorezimi');
      }
      return next();
    },
    adminRoutes
  );

  /* The duty screen is a staff surface, so it sits behind the staff login and a
     role check — but it is not the admin panel. It shows the orders going out,
     the worker's own shift, and the buttons that record a stop, a pickup and a
     delivery with a photo. It cannot read prices, products, users or settings. */
  /* The two duty routes that must work before a session exists: asking for an
     account, and being sent to the right sign-in door. Mounted first so the
     guard below never sees them. */
  app.use('/dorezimi', dutyRoutes.open);

  app.use(
    '/dorezimi',
    requireAuth(),
    (req, res, next) => {
      if (req.user && (req.user.role === 'courier' || req.user.role === 'admin')) return next();
      return res.status(403).type('text').send('Nuk keni leje për këtë faqe.');
    },
    dutyRoutes
  );

  app.use(publicRoutes);
  app.use(accountRoutes);

  /**
   * Legacy URL compatibility.
   *
   * Every old flat page (/tv10.html, /frigo5.html, …) must 301 to the product
   * page that now holds that data, otherwise Google keeps serving dead URLs and
   * any external link breaks. Pages that were duplicates of another product
   * redirect to the canonical one; pages that held no product data fall back to
   * their category.
   */
  const LEGACY_ALIASES = {
    // duplicate pages -> the legacy page that actually holds the product
    // pages with no usable product data -> the closest category
    'tv7.html': 'tv38.html',              // same item, this copy has no barcode
    'frigo5.html': 'frigo10.html',        // duplicate of an already-imported page
    'frizi7.html': 'frizi5.html',
    'furra14.html': 'furra10.html',
    'lavatriqe5.html': 'lavatriqe27.html',
    'thithese14.html': '/kategoria/thithese',
    'furra15.html': '/kategoria/furra', // empty placeholder page
    'furra16.html': '/kategoria/furra', // empty placeholder page
    'kufje1.html': '/produkte',         // empty page, no product
    'frigo41.html': '/kategoria/frigorifer',
    'frigo42.html': '/kategoria/frigorifer',
    'frigo43.html': '/kategoria/frigorifer',
    'aspirator1.html': '/kategoria/tv',
    'aspirator2.html': '/kategoria/tv',
    'aparatuji.html': '/produkte',
    'kufje.html': '/produkte',
  };

  app.get('/:legacy([^/]+\.html)', (req, res, next) => {
    const legacyUrl = req.params.legacy.toLowerCase();

    const alias = LEGACY_ALIASES[legacyUrl];
    if (alias && alias.startsWith('/')) return res.redirect(301, alias);
    if (alias && alias !== legacyUrl) {
      // Another legacy page owns the product data — follow it.
      const canonical = db.read().products.find(
        (p) => String(p.legacyUrl || '').toLowerCase() === alias
      );
      if (canonical) return res.redirect(301, `/produkt/${canonical.slug}`);
    }

    const product = db.read().products.find(
      (p) => String(p.legacyUrl || '').toLowerCase() === legacyUrl
    );
    if (product) return res.redirect(301, `/produkt/${product.slug}`);

    return next();
  });

  // Old category pages -> new category URLs.
  const legacyCategories = {
    'TV.html': '/kategoria/tv',
    'Frigorifer.html': '/kategoria/frigorifer',
    'frizat.html': '/kategoria/frizat',
    'lavatriqe.html': '/kategoria/lavatriqe',
    'enelarese.html': '/kategoria/enelarese',
    'Shporetelektrik.html': '/kategoria/shporet',
    'thithese.html': '/kategoria/thithese',
    'bojler.html': '/kategoria/bojler',
    'klima.html': '/kategoria/klima',
    'mikroval.html': '/kategoria/mikroval',
    'telefon.html': '/kategoria/telefon',
    'tablet.html': '/kategoria/tablet',
    'trotinet.html': '/kategoria/trotinet',
    'kositese.html': '/kategoria/kositese',
    'pllaka.html': '/kategoria/pllaka',
    'smartwatch.html': '/kategoria/smartwatch',
    'index.html': '/',
    'kontakti.html': '/kontakt',
  };
  for (const [from, to] of Object.entries(legacyCategories)) {
    app.get(`/${from}`, (req, res) => res.redirect(301, to));
  }

  // 404 for anything the router did not match. Rendered here (not in the error
  // middleware) because a 404 is an expected outcome, not a failure.
  app.use((req, res) => {
    const pages = require('./views/pages');
    const { layout } = require('./views/layout');
    const { normalizeLocale, DEFAULT_LOCALE } = require('./i18n');
    const locale = normalizeLocale(
      req.query.lang || req.cookies?.st_lang || DEFAULT_LOCALE
    );
    const settings = db.read().settings;
    res.status(404).type('html').send(
      layout({
        title: '404',
        locale,
        settings,
        categories: store.listCategories(),
        body: pages.notFound({ locale, categories: store.listCategories() }).toString(),
        noIndex: true,
        // Not req.originalUrl: the language switcher builds links from `path`,
        // and linking back to a URL that does not exist would trap the visitor.
        path: '/',
      }).toString()
    );
  });

  // Final error middleware: one place decides status codes and what a visitor
  // is allowed to see. Stack traces never leave the server.
  app.use(errors.errorHandler());

  return app;
}

module.exports = { createApp };
