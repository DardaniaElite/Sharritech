'use strict';

/**
 * Admin routes. Every mutating request is protected by:
 *   session cookie (HttpOnly, SameSite=Lax)
 *   + CSRF token bound to the session
 *   + explicit role check
 */

const express = require('express');
const config = require('../config');
const crypto = require('crypto');
const store = require('../store');
const devices = require('../store/devices');
const totp = require('../totp');
const db = require('../db');
const security = require('../security');
const csrf = require('../csrf');
const google = require('../google');
const microsoft = require('../microsoft');
const uploads = require('../uploads');
const views = require('../views/admin');
const { validate, schemas } = require('../validation');
const ratelimit = require('../ratelimit');
const rbac = require('../rbac');
const { audit, logger } = require('../logger');


const router = express.Router();
const upload = uploads.makeUploader();

/**
 * Express 4 does not forward a rejected promise from an async handler to the
 * error middleware — the request would hang until the client times out. Wrap
 * every handler so a failed write becomes a normal 500 page instead.
 */
function wrapAsync(handler) {
  return function wrapped(req, res, next) {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

for (const method of ['get', 'post']) {
  const original = router[method].bind(router);
  router[method] = (path, ...handlers) =>
    original(path, ...handlers.map((handler) => wrapAsync(handler)));
}

/* ---------------------------------------------------------------- flash */

/**
 * One-shot values ride in short-lived signed cookies — no server state.
 *
 * `setOnce`/`takeOnce` are the general form and `setFlash` is the common case
 * built on them. They are generic because an SMTP diagnostic is not a flash
 * message: it is an object with a host, a port and an error code, and packing
 * that into "{type, message}" would have meant inventing a second cookie
 * format and a second signature to get wrong.
 */
function signValue(value) {
  const payload = Buffer.from(JSON.stringify(value)).toString('base64url');
  const sig = crypto.createHmac('sha256', req_secret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function readSigned(raw) {
  if (!raw) return null;
  const [payload, sig] = String(raw).split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', req_secret()).update(payload).digest('base64url');
  if (!security.safeEqual(sig, expected)) return null;
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function setOnce(req, res, name, value) {
  res.cookie(`st_${name}`, signValue(value), {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.session.secure,
    maxAge: 60 * 1000,
    path: '/',
  });
}

function takeOnce(req, res, name) {
  const raw = req.cookies?.[`st_${name}`];
  if (!raw) return null;
  res.clearCookie(`st_${name}`, { path: '/' });
  return readSigned(raw);
}

/** Flash messages ride in a short-lived signed cookie — no server state. */
function setFlash(res, type, message) {
  res.cookie('st_flash', signValue({ t: type, m: message }), {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.session.secure,
    maxAge: 60 * 1000,
    path: '/',
  });
}

/**
 * Secret used to sign flash cookies.
 *
 * This previously called `csrf.issue()`, which returns a *timestamp token*
 * ("<clock>.<signature>"), not a secret: the value changed on every call and was
 * not random. It now derives a stable, random key per process from the
 * configured form secret, which lives on disk (or in FORM_SECRET) and therefore
 * survives a restart. A flash message is cosmetic — the worst a forged one can
 * do is display text — so a per-process key is proportionate here, but it must
 * at least be unpredictable.
 */
let SECRET = null;
function req_secret() {
  if (!SECRET) SECRET = security.hashToken(`flash:${csrf.secretHex()}`);
  return SECRET;
}

function readFlash(req, res) {
  const parsed = takeOnce(req, res, 'flash');
  return parsed ? { type: parsed.t, message: parsed.m } : null;
}

/* -------------------------------------------------------------- helpers */

function viewUser(req) {
  const user = store.publicUser(req.user);
  if (!user) return null;
  return { ...user, __csrf: req.session?.csrf || '' };
}

function statsFor() {
  return store.dashboardStats();
}

/**
 * Send a rendered view.
 * @param {import('express').Response} res
 * @param {{toString: () => string}} view
 * @param {number} [status]
 */
function sendView(res, view, status = 200) {
  res.status(status).type('html').send(view.toString());
}

/**
 * Render an admin page with the shared context (user, stats, flash).
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {Function} viewFn
 * @param {object} [props]
 * @param {number} [status]
 */
function renderAdmin(req, res, viewFn, props = {}, status = 200) {
  const user = viewUser(req);
  const flash = readFlash(req, res);
  const stats = statsFor();
  sendView(res, viewFn({ ...props, user, stats, flash }), status);
}

// Multipart bodies must be parsed by multer *before* the CSRF check can read
// `_csrf` from them, so those two routes verify the token inside the handler
// (assertCsrf) and the middleware below skips them.

/** CSRF check for every POST in this router (skips multipart, handled in-route). */
router.use((req, res, next) => {
  if (req.method !== 'POST') return next();
  /* /login and /verifikim both run before a session exists, and both carry
     their own stateless token check. The check below requires req.session,
     which a visitor who has only typed a password does not have yet — so
     leaving /verifikim out of this exemption bounced every verification POST
     back to the login screen. */
  if (req.path === '/login' || req.path === '/verifikim') return next();
  if (/^\/produktet\/(i-re|[^/]+)$/.test(req.path) && req.is('multipart/form-data')) return next();

  const user = viewUser(req);
  if (!user) return res.redirect(303, '/admin/login?sesion=1');

  if (!security.safeEqual(req.body._csrf, req.session?.csrf || '')) {
    return sendView(
      res,
      views.errorPage({
        user,
        stats: statsFor(),
        title: 'Kërkesë e pavlefshme',
        message: 'Tokeni i sigurisë ka skaduar. Kthehuni dhe provoni përsëri.',
      }),
      403
    );
  }
  return next();
});

/** Shared CSRF guard used inside multipart routes (after multer parsed the body). */
function assertCsrf(req, res) {
  if (security.safeEqual(req.body._csrf, req.session?.csrf || '')) return true;
  sendView(
    res,
    views.errorPage({
      user: viewUser(req),
      stats: statsFor(),
      title: 'Kërkesë e pavlefshme',
      message: 'Tokeni i sigurisë ka skaduar. Kthehuni dhe provoni përsëri.',
    }),
    403
  );
  return false;
}

/* ------------------------------------------------------------ sign-in body */

/**
 * Turn a verified identity into a signed-in staff session.
 *
 * Shared by the password route and the Google route on purpose. The two ways in
 * must mean exactly the same thing once identity is established — same device
 * trust, same cookie flags, same destination, same audit entry — and the only
 * reliable way to keep two code paths identical is to have one.
 */
async function establishSession(req, res, result, trusted) {
  if (trusted) {
    await devices.touchDevice(trusted.id, req.ip);
  } else {
    const token = await store.rememberDevice({
      userId: result.user.id,
      userAgent: req.headers['user-agent'],
      ip: req.ip,
    });
    res.cookie(config.session.deviceCookieName, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.session.secure,
      maxAge: config.session.deviceTtlMs,
      path: '/',
    });
  }

  res.cookie(config.session.cookieName, result.token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.session.secure,
    maxAge: config.session.ttlMs,
    path: '/',
  });
}

/** Does this staff sign-in need the challenge step? */
function challengeFor(req, user) {
  const deviceToken = req.cookies?.[config.session.deviceCookieName];
  const trusted = devices.findTrustedDevice(deviceToken);
  const needsCode = Boolean(user.totpSecret);
  const firstEver = !devices.hasTrustedDevice(user.id);
  const needsApproval = !firstEver && (!trusted || trusted.userId !== user.id);
  return { trusted, needsCode, needsApproval };
}

/** Park a half-finished login on a challenge cookie. */
async function parkChallenge(req, res, user, { needsCode, needsApproval }) {
  const challengeId = crypto.randomBytes(24).toString('base64url');
  await store.createChallenge({
    id: challengeId,
    userId: user.id,
    needsCode,
    needsApproval,
    ip: req.ip,
    userAgent: req.headers['user-agent'],
  });
  res.cookie(config.session.challengeCookieName, challengeId, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.session.secure,
    maxAge: 10 * 60 * 1000,
    path: '/',
  });
  return challengeId;
}


/* --------------------------------------------------- staff sign-in via Google */

const STAFF_OAUTH_COOKIE = 'st_staff_oauth';

/**
 * "Continue with Google" for staff.
 *
 * This is the same OAuth client the shop already uses for customers; what makes
 * it a staff door is what happens after the exchange. `users.findByVerifiedEmail`
 * accepts the identity only when the verified address is already recorded on a
 * staff account, so signing in with a newly created Google account gets a clear
 * refusal rather than an account. Customer accounts and staff accounts remain
 * separate tables, and this route never reads the customer one.
 */
/**
 * Build the start + callback routes for one staff OAuth provider.
 *
 * Both providers follow the same shape: start issues a `state` + PKCE verifier
 * in short-lived cookies, the callback checks `state`, exchanges the code
 * server-to-server, and only accepts an address already recorded on a staff
 * account. The cookies are namespaced per provider so enabling both at once
 * does not let one flow's state satisfy the other's callback.
 */
function staffOAuthRoutes(provider, mod, label, basePath) {
  const stateCookie = `${STAFF_OAUTH_COOKIE}_${provider}_s`;
  const verifierCookie = `${STAFF_OAUTH_COOKIE}_${provider}_v`;
  const cookiePath = `/admin/${basePath}`;

  router.get(`/${basePath}`, (req, res) => {
    if (!mod.isEnabled()) {
      return sendView(res, views.loginPage({
        csrf: csrf.issue(),
        error: `Hyrja me ${label} nuk është konfiguruar për këtë instalim. Përdorni fjalëkalimin.`,
      }), 400);
    }

    const attempt = mod.newAttempt();
    const options = {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.session.secure,
      maxAge: 10 * 60 * 1000,
      path: cookiePath,
    };
    res.cookie(stateCookie, attempt.state, options);
    res.cookie(verifierCookie, attempt.verifier, options);
    return res.redirect(303, mod.authorizeUrl(attempt));
  });

  router.get(`/${basePath}/kthimi`, async (req, res, next) => {
    try {
      const fail = (message) =>
        sendView(res, views.loginPage({ csrf: csrf.issue(), error: message }), 400);

      if (!mod.isEnabled()) return res.redirect(303, '/admin/login');

      /* The owner pressed "cancel" on the provider's screen. Not an error. */
      if (req.query.error) return res.redirect(303, '/admin/login');

      const state = String(req.query.state || '');
      const expected = String(req.cookies?.[stateCookie] || '');
      const verifier = String(req.cookies?.[verifierCookie] || '');
      for (const name of [stateCookie, verifierCookie]) {
        res.clearCookie(name, { path: cookiePath });
      }

      if (!state || !expected || state !== expected || !verifier) {
        logger.warn({ ip: req.ip, provider }, 'staff oauth: state mismatch');
        return fail('Kërkesa skadoi. Provoni përsëri.');
      }

      const exchanged = await mod.exchangeCode(req.query.code, verifier);
      if (!exchanged.ok) return fail(exchanged.error);

      const claims = exchanged.claims;
      if (claims.email_verified === false) {
        return fail('Adresa e emailit nuk është e verifikuar te ofruesi.');
      }

      const found = store.findByVerifiedEmail(claims.email, claims.sub);
      if (!found.ok) {
        /* Deliberately vague about *which* check failed when logged, but clear to
           the person in front of the screen. An attacker learns nothing about
           which addresses are staff; an owner learns exactly what to fix. */
        audit('staff.oauth.refused', { email: String(claims.email || '').slice(0, 80), ip: req.ip, provider });
        return fail(found.error);
      }

      const user = found.user;
      if (!user.providerSubject) {
        await store.bindProviderSubject(user.id, claims.sub, provider);
      }

      const { trusted, needsCode, needsApproval } = challengeFor(req, user);
      const session = await store.startStaffSession(user.id, {
        ip: req.ip,
        userAgent: req.headers['user-agent'],
      });

      if (needsCode || needsApproval) {
        /* Same rule as the password route: identity is established, the session
           is thrown away, and the challenge decides. A provider sign-in does
           not skip the second factor — that would make the weaker door the way
           in. */
        await store.destroySession(session.token);
        res.clearCookie(config.session.cookieName, { path: '/' });
        await parkChallenge(req, res, user, { needsCode, needsApproval });
        audit('auth.challenge', { username: user.username, via: provider, ip: req.ip });
        return res.redirect(303, '/admin/verifikim');
      }

      await establishSession(req, res, session, trusted);
      audit('auth.login', { username: user.username, via: provider, ip: req.ip });
      return res.redirect(303, user.mustChangePassword ? '/admin/llogaria' : '/admin');
    } catch (error) {
      return next(error);
    }
  });
}

staffOAuthRoutes('google', google, 'Google', 'google');
staffOAuthRoutes('microsoft', microsoft, 'Microsoft', 'microsoft');

/* ---------------------------------------------------------------- login */


router.get('/login', (req, res) => {
  if (req.user) return res.redirect('/admin');
  const noUsers = db.read().users.length === 0;
  sendView(res, views.loginPage({
    csrf: csrf.issue(),
    googleReady: google.isEnabled(),
    microsoftReady: microsoft.isEnabled(),
    notice: noUsers
      ? 'Nuk ka llogari administrimi. Rinisni serverin (ose ekzekutoni npm run admin:reset) për të krijuar një llogari.'
      : req.query.sesion === '1' ? 'Sesioni skadoi. Hyni përsëri.' : null,
  }));
});

router.post('/login', ratelimit.loginLimiter(), async (req, res, next) => {
  try {
    const shape = validate(schemas.login, req.body);
    if (!shape.ok) {
      return sendView(res, views.loginPage({
        csrf: csrf.issue(),
        error: shape.message,
        username: '',
      }), 400);
    }
    const { username, password } = shape.data;

    if (!csrf.verify(req.body._csrf)) {
      return sendView(res, views.loginPage({ csrf: csrf.issue(), error: 'Formulari ka skaduar. Provoni përsëri.' }), 403);
    }

    if (security.isLocked(username, req.ip)) {
      const minutes = Math.ceil(security.lockRemainingMs(username, req.ip) / 60000);
      return sendView(
        res,
        views.loginPage({
          csrf: csrf.issue(),
          error: `Shumë tentativa. Provoni përsëri pas ${minutes} minutash.`,
          username,
          locked: true,
        }),
        429
      );
    }

    const result = await store.login(username, password, { ip: req.ip, userAgent: req.headers['user-agent'] });
    if (!result) {
      security.registerFailure(username, req.ip);
      audit('auth.login.failed', { username: String(username).slice(0, 40), ip: req.ip });
      return sendView(
        res,
        views.loginPage({ csrf: csrf.issue(), error: 'Përdoruesi ose fjalëkalimi nuk është i saktë.', username }),
        401
      );
    }

    security.clearFailures(username, req.ip);

    /* ---- second factor and device trust ----
     *
     * The password is correct. Two questions remain before a session exists:
     * does this account require a code, and is this a device we have seen?
     *
     * A challenge does NOT sign the visitor in. The session is created only
     * after the challenge passes, so there is no window where a half-authenticated
     * cookie is worth stealing. `pendingChallenge` marks that state. */
    const user = result.user;
    const { trusted, needsCode, needsApproval } = challengeFor(req, user);

    if (needsCode || needsApproval) {
      /* The login session is thrown away; the challenge is bound to this
         browser by a short-lived random id. */
      await store.destroySession(result.token);
      res.clearCookie(config.session.cookieName, { path: '/' });
      await parkChallenge(req, res, user, { needsCode, needsApproval });
      audit('auth.challenge', { username: user.username, needsCode, needsApproval, ip: req.ip });
      return res.redirect(303, '/admin/verifikim');
    }

    await establishSession(req, res, result, trusted);
    audit('auth.login', { username: result.user.username, ip: req.ip });
    return res.redirect(303, result.user.mustChangePassword ? '/admin/llogaria' : '/admin');
  } catch (err) {
    return next(err);
  }
});

/* ------------------------------------------------------- verification step */

function renderVerify(req, res, { error = null, status = 200 } = {}) {
  const challenge = store.getChallenge(req.cookies?.[config.session.challengeCookieName]);
  if (!challenge) {
    /* No live challenge: nothing to verify, so send them back to the start. */
    res.clearCookie(config.session.challengeCookieName, { path: '/' });
    return res.redirect(303, '/admin/login');
  }
  return sendView(
    res,
    views.verifyPage({
      csrf: csrf.issue(),
      needsCode: challenge.needsCode,
      needsApproval: challenge.needsApproval,
      deviceLabel: devices.labelFor(challenge.userAgent),
      /* Another browser is already trusted for this account, so the owner can
         approve this one without being locked out. */
      canApprove: store.listDevices(challenge.userId).some((d) => !d.revokedAt),
      error,
    }),
    status
  );
}

router.get('/verifikim', (req, res) => renderVerify(req, res));

router.post('/verifikim', ratelimit.loginLimiter(), async (req, res, next) => {
  try {
    if (!csrf.verify(req.body._csrf)) {
      return renderVerify(req, res, { error: 'Formulari ka skaduar. Provoni përsëri.', status: 403 });
    }

    const challengeId = req.cookies?.[config.session.challengeCookieName];
    const challenge = store.getChallenge(challengeId);
    if (!challenge) {
      return res.redirect(303, '/admin/login');
    }

    const userRecord = db.read().users.find((u) => u.id === challenge.userId);
    if (!userRecord) return res.redirect(303, '/admin/login');

    /* ---- the authenticator code ---- */
    if (challenge.needsCode) {
      const typed = String(req.body.code || '').replace(/\D/g, '');
      const recovery = String(req.body.recovery || '').trim();

      let passed = false;

      if (typed) {
        passed = totp.verify(userRecord.totpSecret, typed);
      } else if (recovery) {
        /* A recovery code works once. Using it up is the point: a code that
           keeps working is a second password. */
        const hash = totp.hashRecoveryCode(recovery);
        const codes = Array.isArray(userRecord.recoveryCodes) ? userRecord.recoveryCodes : [];
        if (codes.includes(hash)) {
          passed = true;
          await db.mutate((s) => {
            const target = s.users.find((u) => u.id === userRecord.id);
            if (target) target.recoveryCodes = codes.filter((c) => c !== hash);
            db.logAudit(s, 'admin', 'auth.recovery-used', userRecord.username);
          });
        }
      }

      if (!passed) {
        const dead = await store.recordFailure(challengeId);
        audit('auth.code.failed', { username: userRecord.username, ip: req.ip });
        if (dead) {
          res.clearCookie(config.session.challengeCookieName, { path: '/' });
          await store.destroyChallenge(challengeId);
          return sendView(
            res,
            views.loginPage({
              csrf: csrf.issue(),
              error: 'Shumë kode të gabuara. Hyni përsëri.',
              username: '',
            }),
            429
          );
        }
        return renderVerify(req, res, { error: 'Kodi nuk është i saktë.', status: 401 });
      }

      /* The code is spent. An account that still needs its device approved goes
         on to that step; otherwise it is in. */
      challenge.needsCode = false;
    }

    /* ---- the device ---- */
    if (challenge.needsApproval) {
      /* Approval is granted elsewhere, by a trusted device — never here. But
         once the owner *has* approved, this browser needs the device cookie
         that goes with it, and that can only be handed over by this route.
         So the waiting record is tagged with the challenge id and collected
         here, and this request proves it knew the challenge id all along. */
      const approved = await devices.claimApprovedDevice(challengeId);
      if (!approved) {
        return renderVerify(req, res, {
          error: 'Kjo pajisje pret aprovim nga një pajisje tashmë e besuar.',
          status: 403,
        });
      }
      res.cookie(config.session.deviceCookieName, approved.token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: config.session.secure,
        maxAge: config.session.deviceTtlMs,
        path: '/',
      });
      challenge.needsApproval = false;
    }

    /* ---- in ---- */

    /* Spend the challenge here, atomically, before anything is issued. A wrong
       code must not burn the visitor's five attempts, but a *successful*
       sign-in must burn the challenge: otherwise the id — which sits in a
       cookie — could be replayed later to sign in a second time. Whoever
       spends it first is the only one who gets a session. */
    const claimed = await db.mutate((s) => {
      const list = Array.isArray(s.challenges) ? s.challenges : [];
      if (!list.some((c) => c.id === challengeId)) return false;
      s.challenges = list.filter((c) => c.id !== challengeId);
      return true;
    });
    if (!claimed) {
      return res.redirect(303, '/admin/login');
    }

    const { token } = await store.createSession(userRecord.id, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });

    /* Trust this device now that it has passed, so the code is not asked for
       again on the next sign-in from the same browser. */
    if (!req.cookies?.[config.session.deviceCookieName]) {
      const deviceToken = await store.rememberDevice({
        userId: userRecord.id,
        userAgent: req.headers['user-agent'],
        ip: req.ip,
      });
      res.cookie(config.session.deviceCookieName, deviceToken, {
        httpOnly: true,
        sameSite: 'lax',
        secure: config.session.secure,
        maxAge: config.session.deviceTtlMs,
        path: '/',
      });
    }

    await store.destroyChallenge(challengeId);
    res.clearCookie(config.session.challengeCookieName, { path: '/' });
    res.cookie(config.session.cookieName, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.session.secure,
      maxAge: config.session.ttlMs,
      path: '/',
    });
    audit('auth.login', { username: userRecord.username, ip: req.ip, via: 'challenge' });
    return res.redirect(303, userRecord.mustChangePassword ? '/admin/llogaria' : '/admin');
  } catch (error) {
    return next(error);
  }
});

router.post('/logout', async (req, res) => {
  await store.destroySession(req.cookies?.[config.session.cookieName]);
  res.clearCookie(config.session.cookieName, { path: '/' });
  audit('auth.logout', { username: req.user?.username });
  res.redirect(303, '/admin/login');
});

/* ------------------------------------------------------------ dashboard */

router.get('/', (req, res) => {
  const recent = store.listProducts({ perPage: 5, sort: 'newest' }).items;
  const messages = db.read().messages.slice(0, 5);
  renderAdmin(req, res, views.dashboard, {
    recent,
    messages,
    missing: store.missingSetup(),
    /* Catalogue defects the owner can fix: duplicate barcodes and products
       without a photo. Reported, never auto-corrected. */
    quality: store.dataQualityReport(),
  });
});

/* -------------------------------------------------------------- products */

router.get('/produktet', rbac.requirePermission('catalog.read'), (req, res) => {
  const filters = {
    q: String(req.query.q || '').slice(0, 80),
    category: String(req.query.category || '').slice(0, 60),
    stock: ['in', 'low', 'out'].includes(req.query.stock) ? req.query.stock : '',
    visible: ['shown', 'hidden'].includes(req.query.visible) ? req.query.visible : '',
    sort: ['newest', 'oldest', 'priceAsc', 'priceDesc', 'name'].includes(req.query.sort)
      ? req.query.sort
      : 'newest',
  };

  const all = store.listProducts({ q: filters.q, perPage: 500, includeHidden: true, sort: filters.sort });
  let items = all.items;
  if (filters.category) items = items.filter((p) => p.categorySlug === filters.category);
  if (filters.stock) items = items.filter((p) => p.stock === filters.stock);
  if (filters.visible === 'hidden') items = items.filter((p) => p.hidden);
  if (filters.visible === 'shown') items = items.filter((p) => !p.hidden);

  const perPage = 25;
  const total = items.length;
  const pages = Math.max(1, Math.ceil(total / perPage));
  const page = Math.min(Math.max(Number.parseInt(req.query.page, 10) || 1, 1), pages);

  renderAdmin(req, res, views.productsList, {
    products: items.slice((page - 1) * perPage, page * perPage),
    categories: store.listCategories(),
    filters,
    page,
    pages,
    total,
  });
});

router.get('/produktet/eksport', rbac.requirePermission('catalog.read'), (req, res) => {
  const rows = store.listProducts({ perPage: 500, includeHidden: true }).items;
  const header = ['name', 'brand', 'category', 'price', 'warranty', 'barcode', 'slug', 'stock', 'hidden'];

  /**
   * One CSV cell.
   *
   * A leading `=`, `+`, `-`, `@`, tab or carriage return turns a cell into a
   * formula or a DDE command when the file is opened in a spreadsheet. The
   * fields here come from the shop's own catalogue, so they are trusted in
   * theory — but a product named `=cmd|...` opened in a spreadsheet is a
   * stored-XSS-class bug, and this is the cheap fix.
   */
  function cell(value) {
    const text = String(value ?? '');
    const guarded = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return `"${guarded.replace(/"/g, '""')}"`;
  }

  const csv = [header.join(',')]
    .concat(
      rows.map((p) =>
        [
          p.name,
          p.brand,
          p.categoryName,
          p.price ?? '',
          p.warranty,
          p.barcode,
          p.slug,
          p.stock,
          p.hidden ? '1' : '0',
        ]
          .map(cell)
          .join(',')
      )
    )
    .join('\n');
  res.type('text/csv').attachment('sharritech-produktet.csv').send(`\ufeff${csv}`);
});

router.get('/produktet/i-re', rbac.requirePermission('catalog.write'), (req, res) => {
  renderAdmin(req, res, views.productForm, {
    product: { images: [], specs: [], stock: 'in' },
    categories: store.listCategories(),
    isNew: true,
  });
});

router.post('/produktet/i-re', rbac.requirePermission('catalog.write'), upload.array('images', config.uploads.maxFiles), async (req, res, next) => {
  try {
    if (!assertCsrf(req, res)) return;

    // Validate BEFORE writing any file to disk: a rejected form must not leave
    // orphaned photos behind.
    const parsed = validate(schemas.product, req.body);
    if (!parsed.ok) {
      return renderAdmin(req, res, views.productForm, {
        product: { ...req.body, images: [], specs: [], stock: 'in' },
        categories: store.listCategories(),
        isNew: true,
        fieldErrors: parsed.errors,
        flash: { type: 'error', message: parsed.message },
      }, 400);
    }

    const saved = [];
    for (const file of req.files || []) {
      saved.push(await uploads.persist(file.buffer));
    }
    const result = await store.createProduct(
      { ...parsed.data, images: saved },
      req.user.username
    );
    if (!result.ok) {
      saved.forEach((path) => uploads.remove(path));
      return renderAdmin(req, res, views.productForm, {
        product: { ...req.body, images: [], specs: [], stock: 'in' },
        categories: store.listCategories(),
        isNew: true,
        fieldErrors: parsed.errors,
        flash: { type: 'error', message: result.error },
      }, 400);
    }
    audit('product.created', { id: result.product.id, name: result.product.name });
    setFlash(res, 'ok', 'Produkti u krijua me sukses.');
    res.redirect(303, `/admin/produktet/${result.product.id}`);
  } catch (err) {
    next(err);
  }
});

router.get('/produktet/:id', rbac.requirePermission('catalog.read'), (req, res) => {
  const product = store.getProduct(req.params.id);
  if (!product) return res.redirect(303, '/admin/produktet');
  renderAdmin(req, res, views.productForm, {
    product,
    categories: store.listCategories(),
    isNew: false,
  });
});

router.post('/produktet/:id', rbac.requirePermission('catalog.write'), upload.array('images', config.uploads.maxFiles), async (req, res, next) => {
  try {
    if (!assertCsrf(req, res)) return;
    const existing = store.getProduct(req.params.id);
    if (!existing) return res.redirect(303, '/admin/produktet');

    const parsed = validate(schemas.product, req.body);
    if (!parsed.ok) {
      return renderAdmin(req, res, views.productForm, {
        product: { ...existing, ...req.body, images: existing.images },
        categories: store.listCategories(),
        isNew: false,
        fieldErrors: parsed.errors,
        flash: { type: 'error', message: parsed.message },
      }, 400);
    }

    const saved = [];
    for (const file of req.files || []) saved.push(await uploads.persist(file.buffer));

    // Validation only covers what the form posts; existing photos are kept.
    const payload = {
      ...parsed.data,
      images: [...existing.images, ...saved],
    };

    const result = await store.updateProduct(existing.id, payload, req.user.username);
    if (!result.ok) {
      saved.forEach((path) => uploads.remove(path));
      setFlash(res, 'error', result.error);
      return res.redirect(303, `/admin/produktet/${existing.id}`);
    }
    audit('product.updated', { id: result.product.id });
    setFlash(res, 'ok', 'Ndryshimet u ruajtën.');
    res.redirect(303, `/admin/produktet/${result.product.id}`);
  } catch (err) {
    next(err);
  }
});

router.post('/produktet/:id/fshi', rbac.requirePermission('catalog.write'), async (req, res) => {
  const result = await store.deleteProduct(req.params.id, req.user.username);
  audit('product.deleted', { id: req.params.id });
  setFlash(res, result.ok ? 'ok' : 'error', result.ok ? 'Produkti u fshi.' : result.error);
  res.redirect(303, '/admin/produktet');
});

router.post('/produktet/:id/fshi-foto', rbac.requirePermission('catalog.write'), async (req, res) => {
  const product = store.getProduct(req.params.id);
  const target = String(req.body.removeImage || '');
  if (!product || !product.images.includes(target)) {
    setFlash(res, 'error', 'Fotoja nuk u gjet.');
    return res.redirect(303, `/admin/produktet/${req.params.id}`);
  }
  const remaining = product.images.filter((img) => img !== target);
  await store.updateProduct(product.id, { images: remaining }, req.user.username);
  uploads.remove(target);
  setFlash(res, 'ok', 'Fotoja u fshi.');
  res.redirect(303, `/admin/produktet/${product.id}`);
});

router.post('/produktet/:id/kryesore', rbac.requirePermission('catalog.write'), async (req, res) => {
  const product = store.getProduct(req.params.id);
  const target = String(req.body.makePrimary || '');
  if (!product || !product.images.includes(target)) {
    setFlash(res, 'error', 'Fotoja nuk u gjet.');
    return res.redirect(303, `/admin/produktet/${req.params.id}`);
  }
  const reordered = [target, ...product.images.filter((img) => img !== target)];
  await store.updateProduct(product.id, { images: reordered }, req.user.username);
  setFlash(res, 'ok', 'Fotoja kryesore u ndryshua.');
  res.redirect(303, `/admin/produktet/${product.id}`);
});

/* ------------------------------------------------------------ categories */

router.get('/kategorite', rbac.requirePermission('catalog.read'), (req, res) => {
  renderAdmin(req, res, views.categoriesPage, { categories: store.listCategories() });
});

router.post('/kategorite', rbac.requirePermission('catalog.write'), async (req, res) => {
  const parsed = validate(schemas.category, req.body);
  if (!parsed.ok) {
    setFlash(res, 'error', parsed.message);
    return res.redirect(303, '/admin/kategorite');
  }
  const result = await store.createCategory(parsed.data, req.user.username);
  setFlash(res, result.ok ? 'ok' : 'error', result.ok ? 'Kategoria u shtua.' : result.error);
  res.redirect(303, '/admin/kategorite');
});

router.post('/kategorite/:id', rbac.requirePermission('catalog.write'), async (req, res) => {
  const parsed = validate(schemas.category, req.body);
  if (!parsed.ok) {
    setFlash(res, 'error', parsed.message);
    return res.redirect(303, '/admin/kategorite');
  }
  const result = await store.updateCategory(req.params.id, parsed.data, req.user.username);
  setFlash(res, result.ok ? 'ok' : 'error', result.ok ? 'Kategoria u ruajt.' : result.error);
  res.redirect(303, '/admin/kategorite');
});

router.post('/kategorite/:id/fshi', rbac.requirePermission('catalog.write'), async (req, res) => {
  const result = await store.deleteCategory(req.params.id, req.user.username);
  setFlash(
    res,
    result.ok ? 'ok' : 'error',
    result.ok
      ? `Kategoria u fshi. ${result.detached} produkte mbeten pa kategori.`
      : result.error
  );
  res.redirect(303, '/admin/kategorite');
});

/* -------------------------------------------------------------- messages */

router.get('/porosite', rbac.requirePermission('orders.read'), (req, res) => {
  const allowed = ['open', 'new', 'confirmed', 'ready', 'delivered', 'cancelled', 'all'];
  const filter = allowed.includes(String(req.query.statusi || '')) ? String(req.query.statusi) : 'open';
  renderAdmin(req, res, views.ordersPage, {
    orders: store.listOrders({ status: filter }),
    filter,
  });
});

router.post('/porosite/:id/statusi', rbac.requirePermission('orders.write'), async (req, res) => {
  const result = await store.setOrderStatus(req.params.id, String(req.body.statusi || ''), {
    by: req.user.username,
  });
  setFlash(res, result.ok ? 'ok' : 'error', result.ok ? 'Statusi u ndryshua.' : result.error);
  res.redirect(303, '/admin/porosite');
});

router.post('/porosite/:id/fshi', rbac.requirePermission('orders.write'), async (req, res) => {
  const result = await store.deleteOrder(req.params.id);
  setFlash(res, result.ok ? 'ok' : 'error', result.ok ? 'Porosia u fshi.' : result.error);
  res.redirect(303, '/admin/porosite');
});

/* --------------------------------------------------------------- shifts */

/**
 * Every shift, for the owner. Read-only apart from the purge below: this router
 * does not let an admin start, end or edit a worker's shift, because a time
 * record that the boss can rewrite is not a time record.
 */
router.get('/turne', rbac.requirePermission('users.read'), (req, res) => {
  const shifts = require('../store/shifts');
  const filter = String(req.query.punetori || '');
  const staff = (db.read().users || []).filter((u) => u.role === 'courier' || u.role === 'admin');
  renderAdmin(req, res, views.shiftsPage, {
    shifts: shifts.listShifts({ limit: 100 }),
    workers: staff.map((u) => ({ id: u.id, username: u.username, displayName: u.displayName })),
    requests: shifts.listRequests({ status: 'pending' }),
    filter,
  });
});

/**
 * Turn a request into an account.
 *
 * This is the one place a staff account is created from the web, and it is
 * deliberately behind the admin guard rather than behind the request form. The
 * username is derived from the email (or the name) and de-duplicated; the
 * password is generated and shown once, because the worker is expected to sign
 * in with Google anyway.
 */
router.post('/turne/kerkesa/:id/prano', rbac.requirePermission('users.write'), async (req, res) => {
  const shifts = require('../store/shifts');
  const users = require('../store/users');
  const requests = shifts.listRequests({ status: 'all' });
  const request = requests.find((r) => r.id === req.params.id);
  if (!request) {
    setFlash(res, 'error', 'Kërkesa nuk u gjet.');
    return res.redirect(303, '/admin/turne');
  }

  const base = String(request.email || request.name || '')
    .toLowerCase()
    .replace(/@.*$/, '')
    .replace(/[^a-z0-9._-]+/g, '.')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 24) || 'punetor';

  const existing = (db.read().users || []).map((u) => u.username);
  let username = base;
  for (let n = 2; existing.includes(username) && n < 100; n += 1) username = `${base}${n}`;

  const password = security.generatePassword(14);
  const created = await users.createStaff({
    username,
    displayName: request.name,
    email: request.email,
    role: request.role,
    password,
  });

  if (!created || !created.ok) {
    setFlash(res, 'error', (created && created.error) || 'Llogaria nuk u krijua.');
    return res.redirect(303, '/admin/turne');
  }

  await shifts.decideRequest(request.id, 'approved', viewUser(req).username, created.user.id);
  audit('staff.request.approved', { username, role: request.role, by: viewUser(req).username });
  setFlash(
    res,
    'ok',
    `Llogaria "${username}" u krijua. Fjalëkalimi i përkohshëm: ${password} — ai ndryshohet në hyrjen e parë, dhe email-i ${request.email || '(pa email)'} tani mund të përdorë butonin e Google.`
  );
  res.redirect(303, '/admin/turne');
});

router.post('/turne/kerkesa/:id/refuzo', rbac.requirePermission('users.write'), async (req, res) => {
  const shifts = require('../store/shifts');
  const result = await shifts.decideRequest(req.params.id, 'declined', viewUser(req).username);
  setFlash(res, result.ok ? 'ok' : 'error', result.ok ? 'Kërkesa u refuzua.' : result.error);
  res.redirect(303, '/admin/turne');
});

/** Drop the positions of one shift, keep its summary. */
router.post('/turne/:id/harro', rbac.requirePermission('users.write'), async (req, res) => {
  const shifts = require('../store/shifts');
  await shifts.forgetShift(req.params.id, viewUser(req).username);
  setFlash(res, 'ok', 'Pozicionet e ndërrimit u fshinë. Përmbledhja mbeti.');
  res.redirect(303, '/admin/turne');
});

/* --------------------------------------------------------------- outbox */

router.get('/email', rbac.requirePermission('mail.read'), (req, res) => {
  const mail = require('../mail');
  /* The last diagnostic and the last test result are read back from the flash
     cookie rather than made part of the URL: a mail host's error text belongs
     to this screen, and a redirect keeps the POST from being replayed on
     refresh. */
  const diag = takeOnce(req, res, 'mailDiag');
  const testResult = takeOnce(req, res, 'mailTest');
  renderAdmin(req, res, views.outboxPage, {
    messages: mail.recent(100),
    configured: mail.isConfigured(),
    diagnostic: diag || null,
    testResult: testResult || null,
    /* A From address on a different domain from the mailbox is the most common
       way order mail ends up rewritten or in spam, and it is invisible until a
       customer says they got nothing. Say it here, where the settings are. */
    fromWarning: mail.fromWarning(),
  });
});

/* Check the connection without sending anything. */
router.post('/email/kontrollo', rbac.requirePermission('mail.write'), async (req, res) => {
  const mail = require('../mail');
  let result;
  try {
    result = await mail.verify();
  } catch (error) {
    result = { ok: false, reason: 'threw', message: String(error.message || error).slice(0, 300) };
  }
  setOnce(req, res, 'mailDiag', result);
  res.redirect(303, '/admin/email');
});

/* Send one message, to the shop's own inbox only. */
router.post('/email/testo', rbac.requirePermission('mail.write'), async (req, res) => {
  const mail = require('../mail');
  let result;
  try {
    result = await mail.sendTest(viewUser(req).username);
  } catch (error) {
    result = { ok: false, error: String(error.message || error).slice(0, 300) };
  }
  setOnce(req, res, 'mailTest', result);
  res.redirect(303, '/admin/email');
});

router.get('/mesazhet', rbac.requirePermission('messages.read'), (req, res) => {
  const localeFilter = ['sq', 'en', 'de'].includes(String(req.query.gjuha || ''))
    ? String(req.query.gjuha)
    : '';
  renderAdmin(req, res, views.messagesPage, {
    messages: db.read().messages.slice(0, 300),
    localeFilter,
  });
});

router.post('/mesazhet/:id/lexuar', rbac.requirePermission('messages.write'), async (req, res) => {
  await store.markMessageRead(req.params.id, req.body.read === '1', req.user.username);
  res.redirect(303, '/admin/mesazhet');
});

router.post('/mesazhet/:id/fshi', rbac.requirePermission('messages.write'), async (req, res) => {
  await store.deleteMessage(req.params.id, req.user.username);
  setFlash(res, 'ok', 'Mesazhi u fshi.');
  res.redirect(303, '/admin/mesazhet');
});

/* -------------------------------------------------------------- settings */

router.get('/cilesimet', rbac.requirePermission('settings.read'), (req, res) => {
  renderAdmin(req, res, views.settingsPage, {
    missing: store.missingSetup(), settings: db.read().settings });
});

router.post('/cilesimet', rbac.requirePermission('settings.write'), async (req, res) => {
  const parsed = validate(schemas.settings, req.body);
  if (!parsed.ok) {
    setFlash(res, 'error', parsed.message);
    return res.redirect(303, '/admin/cilesimet');
  }
  const result = await store.updateSettings(parsed.data, req.user.username);
  setFlash(res, result.ok ? 'ok' : 'error', result.ok ? 'Cilësimet u ruajtën.' : result.error);
  res.redirect(303, '/admin/cilesimet');
});

/* --------------------------------------------------------------- account */

/* ---------------------------------------------------- two-factor enrolment */

router.get('/siguria', rbac.requirePermission('users.read'), async (req, res) => {
  const user = db.read().users.find((u) => u.id === req.user.id);
  if (!user) return res.redirect(303, '/admin');

  /* A pending secret is generated once and kept until the first code proves the
     app was set up correctly. Writing a secret straight to the account would
     leave it enrolled even if the visitor never scanned the QR — and then they
     would be locked out of their own shop. */
  let pending = user.totpSecretPending;
  if (!user.totpSecret && !pending) {
    pending = totp.generateSecret();
    await db.mutate((s) => {
      const target = s.users.find((u) => u.id === user.id);
      if (target) target.totpSecretPending = pending;
    });
  }

  renderAdmin(req, res, views.securityPage, {
    enabled: Boolean(user.totpSecret),
    enrolledAt: user.totpEnrolledAt || '',
    secret: pending || '',
    otpauth: pending ? totp.otpauthUrl({ secret: pending, account: user.username }) : '',
    recoveryLeft: (user.recoveryCodes || []).length,
    devices: store.listDevices(user.id),
    pending: store.listPendingApprovals().filter((item) => item.userId === user.id),
    currentDeviceId: (() => {
      const token = req.cookies?.[config.session.deviceCookieName];
      const match = store.findTrustedDevice(token);
      return match ? match.id : '';
    })(),
  });
});

router.post('/siguria/aktivizo', rbac.requirePermission('users.write'), async (req, res) => {
  const user = db.read().users.find((u) => u.id === req.user.id);
  if (!user || !user.totpSecretPending) return res.redirect(303, '/admin/siguria');

  const typed = String(req.body.code || '').replace(/\D/g, '');
  if (!totp.verify(user.totpSecretPending, typed)) {
    setFlash(res, 'error', 'Kodi nuk është i saktë. Provojeni kodin më të fundit.');
    return res.redirect(303, '/admin/siguria');
  }

  const recoveryCodes = totp.generateRecoveryCodes(8);
  await db.mutate((s) => {
    const target = s.users.find((u) => u.id === user.id);
    if (!target) return;
    target.totpSecret = target.totpSecretPending;
    target.totpSecretPending = '';
    target.totpEnrolledAt = db.nowIso();
    target.recoveryCodes = recoveryCodes.map((code) => totp.hashRecoveryCode(code));
    db.logAudit(s, 'admin', 'auth.2fa-enabled', target.username);
  });

  /* Shown once, never again: the store keeps only hashes. */
  renderAdmin(req, res, views.securityPage, {
    enabled: true,
    enrolledAt: db.nowIso(),
    secret: '',
    otpauth: '',
    recoveryCodes,
    recoveryLeft: recoveryCodes.length,
    devices: store.listDevices(user.id),
    currentDeviceId: '',
    flash: { type: 'ok', message: 'Verifikimi me dy hapa u aktivizua.' },
  });
});

/**
 * Approve a device that is waiting.
 *
 * Deliberately reachable only from a signed-in session: the person clicking this
 * already holds a trusted device. The waiting browser then collects its cookie
 * on its next attempt at the verification page.
 */
router.post('/siguria/pritje/:id', rbac.requirePermission('users.write'), ratelimit.loginLimiter(), async (req, res) => {
  const challenge = store.getChallenge(req.params.id);
  if (!challenge || !challenge.needsApproval || challenge.userId !== req.user.id) {
    setFlash(res, 'error', 'Kërkesa ka skaduar. Ajo pajisje duhet të hyjë përsëri.');
    return res.redirect(303, '/admin/siguria');
  }

  await devices.recordApprovedDevice({
    userId: challenge.userId,
    challengeId: challenge.id,
    userAgent: challenge.userAgent,
    ip: challenge.ip,
  });
  audit('auth.device.approved', { username: req.user.username, challenge: challenge.id });
  setFlash(res, 'ok', 'Pajisja u aprovua. Ajo do të hyjë në provën e radhës.');
  res.redirect(303, '/admin/siguria');
});

router.post('/siguria/caktivizo', rbac.requirePermission('users.write'), async (req, res) => {
  const user = db.read().users.find((u) => u.id === req.user.id);
  if (!user) return res.redirect(303, '/admin');
  /* Turning it off needs the current password: an attacker at an open session
     should not be able to quietly remove the second factor. */
  if (!security.verifyPassword(String(req.body.password || ''), user.passwordHash)) {
    setFlash(res, 'error', 'Fjalëkalimi nuk është i saktë.');
    return res.redirect(303, '/admin/siguria');
  }
  await db.mutate((s) => {
    const target = s.users.find((u) => u.id === user.id);
    if (!target) return;
    target.totpSecret = '';
    target.totpSecretPending = '';
    target.totpEnrolledAt = '';
    target.recoveryCodes = [];
    db.logAudit(s, 'admin', 'auth.2fa-disabled', target.username);
  });
  setFlash(res, 'ok', 'Verifikimi me dy hapa u çaktivizua.');
  res.redirect(303, '/admin/siguria');
});

/* ------------------------------------------------------- device management */

router.post('/siguria/pajisjet/:id', rbac.requirePermission('users.write'), async (req, res) => {
  const { password = '' } = req.body;
  const user = db.read().users.find((u) => u.id === req.user.id);
  /* Removing a device lowers the bar for getting in, so it costs a password. */
  if (!user || !security.verifyPassword(String(password), user.passwordHash)) {
    setFlash(res, 'error', 'Fjalëkalimi nuk është i saktë.');
    return res.redirect(303, '/admin/siguria');
  }
  const result = await store.revokeDevice(req.params.id, req.user.id);
  setFlash(res, result.ok ? 'ok' : 'error', result.ok ? 'Pajisja u hoq.' : result.error);
  res.redirect(303, '/admin/siguria');
});

router.get('/llogaria', (req, res) => {
  renderAdmin(req, res, views.accountPage, {});
});

router.post('/llogaria/fjalekalimi', async (req, res) => {
  const { currentPassword = '', newPassword = '', confirmPassword = '' } = req.body;
  if (newPassword !== confirmPassword) {
    setFlash(res, 'error', 'Fjalëkalimet nuk përputhen.');
    return res.redirect(303, '/admin/llogaria');
  }
  const result = await store.changePassword(req.user.id, currentPassword, newPassword);
  if (result.ok) {
    audit('auth.password-changed', { username: req.user.username });
    // Rotate every session so a stolen cookie cannot survive a password change.
    await store.destroyUserSessions(req.user.id);
    res.clearCookie(config.session.cookieName, { path: '/' });
    setFlash(res, 'ok', 'Fjalëkalimi u ndryshua. Hyni përsëri.');
    return res.redirect(303, '/admin/login');
  }
  setFlash(res, 'error', result.error);
  return res.redirect(303, '/admin/llogaria');
});

router.post('/llogaria/dil-nga-te-gjitha', async (req, res) => {
  await store.destroyUserSessions(req.user.id);
  res.clearCookie(config.session.cookieName, { path: '/' });
  audit('auth.all-sessions-revoked', { username: req.user.username });
  res.redirect(303, '/admin/login');
});

module.exports = router;
