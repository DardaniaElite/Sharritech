'use strict';

/**
 * Customer accounts: sign in, sign up, the order history, Google sign-in and
 * password recovery.
 *
 * Choices worth stating, because each one is a decision about trust:
 *
 *   - A shopper session is a different thing from a staff session. It is stored
 *     with `kind: 'customer'`, it lives in its own cookie, and the admin guard
 *     looks at `kind` first. No single form field stands between a public
 *     sign-up and the panel.
 *   - Sign-in failures say the same thing for "no such email" and "wrong
 *     password". An account page that distinguishes them is an oracle for
 *     finding out who shops here.
 *   - Password recovery answers the same way whether or not the address exists.
 *   - Every form is a real POST with a CSRF token, so the account works with
 *     JavaScript disabled.
 */

const express = require('express');
const config = require('../config');
const db = require('../db');
const csrf = require('../csrf');
const ratelimit = require('../ratelimit');
const customers = require('../store/customers');
const orders = require('../store/orders');
const accountViews = require('../views/account');
const mail = require('../mail');
const google = require('../google');
const logger = require('../logger');
const { normalizeLocale } = require('../i18n');
const { layout } = require('../views/layout');
const pages = require('../views/pages');
const { asyncHandler } = require('../errors');

const router = express.Router();

router.use((req, res, next) => {
  req.query = req.query || {};
  next();
});

/** Locale for a request, from the same rules the storefront uses. */
function localeOf(req) {
  return normalizeLocale(req.query.lang || req.cookies?.st_lang) || config.defaults.locale;
}

function suffixOf(locale) {
  return locale === 'sq' ? '' : `?lang=${locale}`;
}

/** The signed-in shopper, if any. Never throws on a stale cookie. */
function currentCustomer(req) {
  const found = customers.customerFromToken(req.cookies?.[customers.CUSTOMER_COOKIE]);
  return found ? found.customer : null;
}

/**
 * Where to send someone after signing in.
 *
 * Only a local path is honoured. A `next` that starts with `//` or a scheme is
 * an open redirect, and an open redirect on a login page is how a phishing page
 * borrows the shop's own domain.
 */
function safeNext(value) {
  const next = String(value || '');
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '';
  return next;
}

function sendAccountPage(req, res, { status = 200, title, body, noIndex = true }) {
  const locale = localeOf(req);
  const settings = db.read().settings;
  res.status(status).type('html').send(
    layout({
      locale,
      settings: {
        ...settings,
        __csrf: csrf.issue(),
        __origin: config.publicUrl || `${req.protocol}://${req.get('host')}`,
      },
      categories: db.read().categories,
      user: null,
      /* The header needs to know who is shopping, or a signed-in visitor sees a
         sign-in icon on every page. */
      shopper: (() => {
        const found = customers.customerFromToken(req.cookies?.[customers.CUSTOMER_COOKIE]);
        return found ? customers.publicCustomer(found.customer) : null;
      })(),
      title,
      description: settings.tagline,
      body,
      noIndex,
      path: req.originalUrl,
      pathname: req.path,
    }).toString()
  );
}

/** Set the shopper cookie once a session exists. */
function setCustomerCookie(res, token) {
  res.cookie(customers.CUSTOMER_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.session.secure,
    maxAge: 30 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

function clearCustomerCookie(res) {
  res.clearCookie(customers.CUSTOMER_COOKIE, { path: '/' });
}

/* ------------------------------------------------------------------ sign in */

router.get(
  '/llogaria/hyr',
  (req, res) => {
    const locale = localeOf(req);
    /* Already signed in: there is nothing to do on this page. */
    if (currentCustomer(req)) return res.redirect(303, `/llogaria${suffixOf(locale)}`);
    return sendAccountPage(req, res, {
      title: 'Hyr në llogari',
      body: accountViews
        .signIn({
          locale,
          csrf: csrf.issue(),
          email: String(req.query.email || ''),
          next: safeNext(req.query.next),
          googleReady: google.isEnabled(),
        })
        .toString(),
    });
  }
);

router.post(
  '/llogaria/hyr',
  ratelimit.orderLimiter(),
  asyncHandler(async (req, res) => {
    const locale = localeOf(req);
    const next = safeNext(req.body.next);
    const fail = (error) =>
      sendAccountPage(req, res, {
        status: 400,
        title: 'Hyr në llogari',
        body: accountViews
          .signIn({ locale, csrf: csrf.issue(), error, email: String(req.body.email || ''), next, googleReady: google.isEnabled() })
          .toString(),
      });

    if (!csrf.verify(req.body._csrf)) return fail('Sesioni skadoi. Provoni përsëri.');

    const result = await customers.authenticate(req.body.email, req.body.password);
    if (!result.ok) return fail(result.error);

    const token = await customers.startSession(result.customer.id, {
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });
    setCustomerCookie(res, token);

    /* Orders placed before the account existed, with the same address, now
       belong to it: a shopper who ordered as a guest and signed up afterwards
       should not find an empty history. */
    await customers.claimOrders(result.customer.id, result.customer.email);

    return res.redirect(303, next || `/llogaria${suffixOf(locale)}`);
  })
);

/* ----------------------------------------------------------------- sign up */

router.get('/llogaria/regjistrohu', (req, res) => {
  const locale = localeOf(req);
  if (currentCustomer(req)) return res.redirect(303, `/llogaria${suffixOf(locale)}`);
  return sendAccountPage(req, res, {
    title: 'Krijo llogari',
    body: accountViews
      .signUp({
        locale,
        csrf: csrf.issue(),
        values: { email: String(req.query.email || '') },
        next: safeNext(req.query.next),
        googleReady: google.isEnabled(),
      })
      .toString(),
  });
});

router.post(
  '/llogaria/regjistrohu',
  ratelimit.orderLimiter(),
  asyncHandler(async (req, res) => {
    const locale = localeOf(req);
    const next = safeNext(req.body.next);
    const fail = (error) =>
      sendAccountPage(req, res, {
        status: 400,
        title: 'Krijo llogari',
        body: accountViews
          .signUp({
            locale,
            csrf: csrf.issue(),
            error,
            values: { name: req.body.name, email: req.body.email },
            next,
            googleReady: google.isEnabled(),
          })
          .toString(),
      });

    if (!csrf.verify(req.body._csrf)) return fail('Sesioni skadoi. Provoni përsëri.');

    if (String(req.body.password || '') !== String(req.body.password2 || '')) {
      return fail('Fjalëkalimet nuk përputhen.');
    }

    const created = await customers.create({
      email: req.body.email,
      password: req.body.password,
      name: req.body.name,
      locale,
    });
    if (!created.ok) return fail(created.error);

    const token = await customers.startSession(created.customer.id, {
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });
    setCustomerCookie(res, token);
    await customers.claimOrders(created.customer.id, created.customer.email);

    return res.redirect(303, next || `/llogaria${suffixOf(locale)}?mire=1`);
  })
);

/* -------------------------------------------------------------------- account */

router.get('/llogaria', (req, res) => {
  const locale = localeOf(req);
  const customer = currentCustomer(req);

  if (!customer) {
    return sendAccountPage(req, res, {
      title: 'Llogaria',
      body: accountViews
        .signIn({ locale, csrf: csrf.issue(), next: '/llogaria', googleReady: google.isEnabled() })
        .toString(),
    });
  }

  const mine = customers
    .ordersFor(customer.id)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

  return sendAccountPage(req, res, {
    title: 'Llogaria ime',
    body: accountViews
      .account({
        locale,
        csrf: csrf.issue(),
        customer: customers.publicCustomer(customer),
        orders: mine,
        notice: req.query.mire ? accountViews.copy(locale).accountCreated : null,
      })
      .toString(),
  });
});

router.get('/llogaria/porosia/:id', (req, res) => {
  const locale = localeOf(req);
  const customer = currentCustomer(req);
  const order = orders.getOrder(req.params.id);

  /* Someone else's order is a 404, not a 403: "that exists but is not yours"
     tells a visitor an order id is real. */
  if (!customer || !order || order.customerId !== customer.id) {
    return sendAccountPage(req, res, {
      status: 404,
      title: '404',
      body: pages.notFound({ locale, categories: db.read().categories }).toString(),
    });
  }

  return sendAccountPage(req, res, {
    title: `${order.number}`,
    body: accountViews.orderDetail({ locale, order }).toString(),
  });
});

router.post(
  '/llogaria/dil',
  asyncHandler(async (req, res) => {
    await customers.endSession(req.cookies?.[customers.CUSTOMER_COOKIE]);
    clearCustomerCookie(res);
    return res.redirect(303, `/${suffixOf(localeOf(req))}`);
  })
);

/* ------------------------------------------------------------- Google sign-in */

const GOOGLE_STATE_COOKIE = 'st_goog';

router.get('/llogaria/google', (req, res) => {
  if (!google.isEnabled()) {
    return res.redirect(303, `/llogaria/hyr${suffixOf(localeOf(req))}`);
  }

  const attempt = google.newAttempt();
  /* Two short-lived cookies: one proves this browser started the flow, the
     other proves the code we get back is for the request we made. */
  const cookieOptions = {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.session.secure,
    maxAge: 10 * 60 * 1000,
    path: '/llogaria/google',
  };
  res.cookie(GOOGLE_STATE_COOKIE, attempt.state, cookieOptions);
  res.cookie(`${GOOGLE_STATE_COOKIE}_v`, attempt.verifier, cookieOptions);

  const next = safeNext(req.query.next);
  if (next) res.cookie(`${GOOGLE_STATE_COOKIE}_n`, next, cookieOptions);

  return res.redirect(303, google.authorizeUrl(attempt));
});

router.get(
  '/llogaria/google/kthimi',
  asyncHandler(async (req, res) => {
    const locale = localeOf(req);
    const fail = (message) =>
      sendAccountPage(req, res, {
        status: 400,
        title: 'Hyr në llogari',
        body: accountViews.signIn({ locale, csrf: csrf.issue(), error: message, googleReady: google.isEnabled() }).toString(),
      });

    if (!google.isEnabled()) return res.redirect(303, `/llogaria/hyr${suffixOf(locale)}`);

    /* The visitor pressed "cancel" on Google's screen. Not an error. */
    if (req.query.error) return res.redirect(303, `/llogaria/hyr${suffixOf(locale)}`);

    const state = String(req.query.state || '');
    const expected = String(req.cookies?.[GOOGLE_STATE_COOKIE] || '');
    const verifier = String(req.cookies?.[`${GOOGLE_STATE_COOKIE}_v`] || '');
    const next = safeNext(req.cookies?.[`${GOOGLE_STATE_COOKIE}_n`]);

    if (!state || !expected || state !== expected || !verifier) {
      logger.warn({ ip: req.ip }, 'google: state mismatch');
      return fail('Kërkesa skadoi. Provoni përsëri.');
    }

    const exchanged = await google.exchangeCode(req.query.code, verifier);
    if (!exchanged.ok) return fail(exchanged.error);

    const claims = exchanged.claims;
    const result = await customers.upsertGoogle(
      { email: claims.email, name: claims.name, sub: claims.sub, picture: claims.picture },
      locale
    );
    if (!result.ok) return fail(result.error);

    const token = await customers.startSession(result.customer.id, {
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });
    setCustomerCookie(res, token);
    await customers.claimOrders(result.customer.id, result.customer.email);

    /* The state cookie has done its job; leaving it would let a replay attempt
       reuse it. */
    for (const name of [GOOGLE_STATE_COOKIE, `${GOOGLE_STATE_COOKIE}_v`, `${GOOGLE_STATE_COOKIE}_n`]) {
      res.clearCookie(name, { path: '/llogaria/google' });
    }

    return res.redirect(303, next || `/llogaria${suffixOf(locale)}`);
  })
);

/* ----------------------------------------------------------- password reset */

router.get('/llogaria/harruar', (req, res) => {
  const locale = localeOf(req);
  sendAccountPage(req, res, {
    title: accountViews.copy(locale).resetTitle,
    body: accountViews.forgotPassword({ locale, csrf: csrf.issue() }).toString(),
  });
});

router.post(
  '/llogaria/harruar',
  ratelimit.orderLimiter(),
  asyncHandler(async (req, res) => {
    const locale = localeOf(req);
    const t = accountViews.copy(locale);

    if (!csrf.verify(req.body._csrf)) {
      return sendAccountPage(req, res, {
        status: 400,
        title: t.resetTitle,
        body: accountViews
          .forgotPassword({ locale, csrf: csrf.issue(), error: 'Sesioni skadoi. Provoni përsëri.' })
          .toString(),
      });
    }

    const created = await customers.createResetToken(req.body.email);

    /* Sent only when the account exists, but the answer is identical either
       way. The email is generated here rather than in the mail module because
       this is the only place that knows the token. */
    if (created) {
      const link = `${config.publicUrl || `http://localhost:${config.port}`}/llogaria/rikthe/${created.token}${suffixOf(locale)}`;
      const subject = {
        sq: 'Rivendosni fjalëkalimin tuaj',
        en: 'Reset your password',
        de: 'Setzen Sie Ihr Passwort zurück',
      }[locale] || 'Rivendosni fjalëkalimin tuaj';
      const body = `
        <p style="font:15px/1.7 Arial,sans-serif;color:#1c1917">
          ${locale === 'en' ? 'Use this link to choose a new password. It works once, for one hour.' :
            locale === 'de' ? 'Über diesen Link können Sie ein neues Passwort wählen. Er gilt einmal, eine Stunde lang.' :
            'Përdorni këtë link për të zgjedhur fjalëkalim të ri. Vlen një herë, për një orë.'}
        </p>
        <p><a href="${link}" style="color:#c2410c;font-weight:600">${link}</a></p>`;

      mail.sendLater({
        to: created.customer.email,
        subject,
        html: body,
        text: body.replace(/<[^>]+>/g, ''),
        kind: 'password-reset',
        locale,
      });
    }

    return sendAccountPage(req, res, {
      title: t.resetTitle,
      body: accountViews.forgotPassword({ locale, csrf: csrf.issue(), notice: t.resetSent }).toString(),
    });
  })
);

router.get('/llogaria/rikthe/:token', (req, res) => {
  const locale = localeOf(req);
  const t = accountViews.copy(locale);
  sendAccountPage(req, res, {
    title: t.resetTitle,
    body: accountViews
      .resetPassword({ locale, csrf: csrf.issue(), token: req.params.token })
      .toString(),
  });
});

router.post(
  '/llogaria/rikthe/:token',
  ratelimit.resetLimiter(),
  asyncHandler(async (req, res) => {
    const locale = localeOf(req);
    const t = accountViews.copy(locale);
    const suffix = suffixOf(locale);

    const fail = (error) =>
      sendAccountPage(req, res, {
        status: 400,
        title: t.resetTitle,
        body: accountViews
          .resetPassword({ locale, csrf: csrf.issue(), token: req.params.token, error })
          .toString(),
      });

    if (!csrf.verify(req.body._csrf)) return fail('Sesioni skadoi. Provoni përsëri.');
    if (String(req.body.password || '') !== String(req.body.password2 || '')) {
      return fail('Fjalëkalimet nuk përputhen.');
    }

    const found = await customers.consumeResetToken(req.params.token);
    if (!found) return fail('Ky link ka skaduar. Kërkoni një të ri.');

    const changed = await customers.setPassword(found.customer.id, req.body.password);
    if (!changed.ok) return fail(changed.error);

    /* The reset ended every session, including any the visitor had open. They
       sign in again with the new password, which also proves it works. */
    clearCustomerCookie(res);
    return res.redirect(303, `/llogaria/hyr${suffix}`);
  })
);

module.exports = router;
module.exports.localeOf = localeOf;
module.exports.currentCustomer = currentCustomer;
module.exports.setCustomerCookie = setCustomerCookie;
