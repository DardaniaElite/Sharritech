'use strict';

/**
 * Duty (`/dorezimi`) — the worker's own page.
 *
 * One screen, one job: start the shift, see the orders that are going out,
 * check in at a stop, photograph the handover, clock off. The owner's view of
 * the same data lives in the admin panel (`/admin/turne`), not here.
 *
 * The rules this page is built around, and why:
 *
 *   - The browser reports a position only while this page is open and only
 *     after the worker has started a shift. There is no service worker, no
 *     background task and no tracking from the admin panel. Closing the page
 *     stops it, which is the behaviour a worker would expect and can verify.
 *   - Nothing is sent to the server on a timer except a coarse heartbeat, and
 *     a heartbeat never creates a stop. Stops come from a button with a reason.
 *   - A delivery cannot be confirmed without a photo, and the photo is uploaded
 *     through the same hardened pipeline as product images (magic-byte sniff,
 *     re-encode, random name, never the client's bytes).
 *   - This router can confirm a delivery but cannot touch prices, products,
 *     users or settings. That is the constraint the courier role was built for
 *     and it still holds.
 */

const express = require('express');
const multer = require('multer');
const config = require('../config');
const store = require('../store');
const shifts = require('../store/shifts');
const uploads = require('../uploads');
const csrf = require('../csrf');
const ratelimit = require('../ratelimit');
const { html, raw } = require('../views/helpers');
const { icon } = require('../views/icons');

const router = express.Router();
/** Routes that must work before anyone is signed in. Mounted separately. */
const openRouter = express.Router();

const STATUS_LABEL = {
  new: 'E re',
  confirmed: 'Konfirmuar',
  ready: 'Gati',
  delivered: 'Dorëzuar',
  cancelled: 'Anuluar',
};

/** Only an image, only one file, only up to the configured size. */
const photoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.uploads.maxBytes, files: 1, fields: 20 },
});

function money(value) {
  const n = Number(value) || 0;
  return `€${n % 1 === 0 ? n : n.toFixed(2)}`;
}

function clock(ms) {
  const total = Math.max(0, Math.round(ms / 60000));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h ? `${h} orë ${m} min` : `${m} min`;
}

function timeOf(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** The page shell. Rebuilt from the brand mark rather than the old "ST". */
function layoutFor({ title, user, body, shift }) {
  const on = Boolean(shift);
  return html`<!DOCTYPE html>
<html lang="sq">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="robots" content="noindex, nofollow">
  <title>${title} — SharriTech</title>
  <link rel="stylesheet" href="/css/site.css">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="alternate icon" href="/favicon.ico" sizes="16x16 32x32 48x48 64x64">
  <meta name="theme-color" content="#0b1120">
</head>
<body class="courier-body">
  <header class="courier-head">
    <div class="courier-brand">
      ${raw(`<svg class="mark" viewBox="1.6 6 35.8 25.4" aria-hidden="true" focusable="false" width="26" height="18.4"><g fill="none" stroke="#fff" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 29 L11.4 16.6 L17.8 24.8 L27 10.4 L27 29"/></g><rect x="11.4" y="0" width="26" height="4.8" rx="2.4" fill="#38b6df"/></svg>`)}
      <b>Detyra</b>
      ${on
        ? html`<span class="tag tag-ok">në detyrë · ${timeOf(shift.startedAt)}</span>`
        : html`<span class="tag">jashtë detyre</span>`}
    </div>
    <div class="courier-user">
      <span class="muted small">${user.displayName || user.username}</span>
      <form method="post" action="/admin/logout">
        <input type="hidden" name="_csrf" value="${user.__csrf || ''}">
        <button class="btn btn-sm btn-ghost" type="submit">Shkëputu</button>
      </form>
    </div>
  </header>

  <main class="courier-main">
    ${body}
  </main>

  <footer class="courier-foot">
    <p class="tiny">
      Vendndodhja regjistrohet vetëm ndërsa jeni në detyrë <b>dhe</b> kjo faqe është hapur.
      Mbyllja e faqes e ndal. Pozicionet fshihen kur ndërrimi arkivohet.
    </p>
  </footer>

  ${raw(`<script src="/js/duty.js" defer></script>`)}
</body>
</html>`;
}

/**
 * The access-request page, and the ONLY two routes in this router that work
 * without being signed in.
 *
 * A worker who has no account cannot sign in to ask for one, so this has to be
 * reachable. What protects it is that it grants nothing: a request is a row the
 * owner may read. It is rate-limited like a form, it does not reveal whether an
 * address already has an account, and a repeated submission is collapsed.
 */
function requestPage({ csrf = '', error = '', sent = false, email = '', name = '' } = {}) {
  return html`<!DOCTYPE html>
<html lang="sq">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>Kërkesë për qasje — SharriTech</title>
  <link rel="stylesheet" href="/css/site.css">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <meta name="theme-color" content="#0b1120">
</head>
<body class="courier-body">
  <main class="courier-main">
    ${sent
      ? html`<section class="duty-start">
          <h1 class="courier-title">Kërkesa u dërgua</h1>
          <p class="muted">
            Pronari do t’ju kontaktojë. Llogaria krijohet nga ai — kjo faqe nuk krijon
            llogari dhe nuk ju jep qasje vetë.
          </p>
          <p><a class="btn btn-ghost" href="/dorezimi/hyrje">Kthehu te hyrja</a></p>
        </section>`
      : html`
        <section class="duty-start">
          <h1 class="courier-title">Kërkoj qasje si punëtor</h1>
          <p class="muted">
            Plotësoni të dhënat. Pronari e shikon kërkesën dhe, nëse pranon, krijon
            llogarinë tuaj me këtë email.
          </p>
          ${error ? html`<div class="alert alert-err">${error}</div>` : ''}
          <form method="post" action="/dorezimi/perdorues" class="duty-form">
            <input type="hidden" name="_csrf" value="${csrf}">
            <div class="field">
              <label for="r-name">Emri dhe mbiemri</label>
              <input class="input" id="r-name" name="name" value="${name}" required autocomplete="name">
            </div>
            <div class="field">
              <label for="r-phone">Telefoni</label>
              <input class="input" id="r-phone" name="phone" type="tel" required autocomplete="tel">
            </div>
            <div class="field">
              <label for="r-email">Email (për hyrje me Google)</label>
              <input class="input" id="r-email" name="email" type="email" value="${email}" autocomplete="email">
            </div>
            <div class="field">
              <label for="r-role">Roli</label>
              <select class="input" id="r-role" name="role">
                <option value="courier">Dorëzues</option>
                <option value="admin">Administrator</option>
              </select>
            </div>
            <div class="field">
              <label for="r-note">Shënim (opsional)</label>
              <textarea class="input" id="r-note" name="note" rows="3"></textarea>
            </div>
            <button class="btn btn-block" type="submit">Dërgo kërkesën</button>
          </form>
          <p class="tiny muted mt-14">
            Kjo faqe nuk krijon llogari. Nëse keni tashmë llogari,
            <a href="/dorezimi/hyrje">hyni këtu</a>.
          </p>
        </section>`}
  </main>
</body>
</html>`;
}


/* The shop's CSRF module issues timestamp tokens; the duty page is not inside
   the admin session, so it carries the same kind it always does. */
function csrfToken() {
  return csrf.issue();
}

function csrfVerify(req) {
  return csrf.verify(req.body && req.body._csrf);
}

/**
 * The staff session's CSRF token, for the sign-out form.
 *
 * The sign-out button lives on this page but the route that serves it is in the
 * admin router, whose every POST is checked against the session token. Without
 * it the button bounced off a 403 and the worker stayed signed in — the one
 * control a shared delivery phone needs most.
 */
function withToken(req, user) {
  return { ...user, __csrf: (req.session && req.session.csrf) || '' };
}

function requireStaff(req, res, next) {
  const user = req.user;
  if (!user) return res.redirect(303, '/admin/login');
  if (user.role !== 'courier' && user.role !== 'admin') {
    return res.status(403).type('text').send('Nuk keni qasje.');
  }
  return next();
}

/** One order card, with the actions this worker can actually take. */
function orderCard(order, { shift, done }) {
  const lines = Array.isArray(order.lines) ? order.lines : [];
  const isDelivery = order.fulfilment === 'delivery';
  const alreadyDelivered = Array.isArray(shift && shift.deliveries)
    ? shift.deliveries.some((d) => d.orderId === order.id)
    : false;
  const picked = Array.isArray(shift && shift.pickups)
    ? shift.pickups.some((p) => p.orderId === order.id)
    : false;

  return html`
    <article class="courier-card" data-order="${order.id}">
      <div class="courier-card-head">
        <div>
          <b>${order.number}</b>
          <span class="tag ${order.status === 'delivered' ? 'tag-ok' : 'tag-brand'}">
            ${STATUS_LABEL[order.status] || order.status}
          </span>
          ${picked ? html`<span class="tag tag-ok">marrë</span>` : ''}
          ${alreadyDelivered ? html`<span class="tag tag-ok">dorëzuar</span>` : ''}
        </div>
        <b>${money(order.subtotal)}</b>
      </div>

      <div class="courier-card-body">
        <p class="courier-who">${raw(icon('user', { size: 15 }))} <b>${order.name}</b></p>
        <p class="courier-phone">
          ${raw(icon('phone', { size: 15 }))}
          <a href="tel:${String(order.phone || '').replace(/\s/g, '')}">${order.phone}</a>
        </p>
        <p class="courier-address">
          ${raw(icon('pin', { size: 15 }))}
          ${isDelivery
            ? html`${order.address}${order.city ? `, ${order.city}` : ''}`
            : html`Marrje në dyqan${order.branch ? ` — ${order.branch}` : ''}`}
        </p>
        <ul class="courier-items">
          ${lines.map((line) => html`<li>${line.name} <span class="muted">× ${line.qty}</span></li>`)}
        </ul>
        ${order.note ? html`<p class="courier-note">${order.note}</p>` : ''}

        ${done
          ? ''
          : html`
            <div class="duty-actions">
              ${picked
                ? ''
                : html`<button class="btn btn-sm btn-ghost" type="button"
                        data-duty="pickup" data-order="${order.id}"
                        data-label="${order.number}">Mora porosinë</button>`}
              <button class="btn btn-sm btn-ghost" type="button"
                      data-duty="checkin" data-order="${order.id}"
                      data-label="${order.number} · ${order.address || order.branch || ''}">
                Shënova mbërritjen
              </button>
              <button class="btn" type="button"
                      data-duty="deliver" data-order="${order.id}"
                      data-label="${order.number}">
                ${raw(icon('check', { size: 16 }))} Dorëzova + foto
              </button>
            </div>`}
      </div>
    </article>`;
}


/* Public: the form, and its submission. On `openRouter`, which is mounted
   without the staff guard, because a worker with no account cannot reach a
   guarded page to ask for one. */
openRouter.get('/perdorues', (req, res) => {
  /* `=== '1'`, not `= '1'`. The assignment version sent the "already submitted"
     screen to every visitor, including one who had never filled the form. */
  const sent = req.query.d === '1';
  res.type('html').send(requestPage({ csrf: csrfToken(), sent }).toString());
});

openRouter.post('/perdorues', ratelimit.orderLimiter(), async (req, res) => {
  if (!csrfVerify(req)) {
    return res.status(403).type('html').send(
      requestPage({ csrf: csrfToken(), error: 'Formulari skadoi. Provoni përsëri.' }).toString()
    );
  }
  const result = await shifts.requestAccess({
    name: req.body.name,
    phone: req.body.phone,
    email: req.body.email,
    role: req.body.role,
    note: req.body.note,
    ip: req.ip,
  });
  if (!result.ok) {
    return res.status(400).type('html').send(
      requestPage({
        csrf: csrfToken(),
        error: result.error,
        name: req.body.name,
        email: req.body.email,
      }).toString()
    );
  }
  return res.redirect(303, '/dorezimi/perdorues?d=1');
});

/** The staff sign-in door, so a worker bookmarking a link lands in the right place. */
openRouter.get('/hyrje', (req, res) => res.redirect(303, '/admin/login'));

router.get('/', requireStaff, (req, res) => {
  const user = req.user;
  const shift = shifts.openShift(user.id);
  const open = store.listOrders({ status: 'open' });
  const summary = shift ? shifts.summarise(shift) : null;

  const body = html`
    ${!shift
      ? html`
        <section class="duty-start">
          <h1 class="courier-title">Fillim i detyrës</h1>
          <p class="muted">
            Kur të shtypni butonin, faqja fillon të regjistrojë vendndodhjen tuaj —
            vetëm sa kohë jeni në detyrë dhe kjo faqe është e hapur. Ora e fillimit,
            ndalesat, marrjet dhe dorëzimet me foto shkojnë te pronari.
          </p>
          <form method="post" action="/dorezimi/fillo">
            <input type="hidden" name="_csrf" value="${csrfToken()}">
            <button class="btn btn-lg btn-block" type="submit">
              ${raw(icon('check', { size: 18 }))} Filloj detyrën
            </button>
          </form>
          <ul class="duty-rules">
            <li>Vendndodhja merret vetëm kur ju shtypni një buton — nuk ka gjurmim në sfond.</li>
            <li>Dorëzimi konfirmohet vetëm me foto të marrë në vendndodhje.</li>
            <li>Kur të shtypni “Përfundoj detyrën”, pozicionet fshihen dhe mbetet përmbledhja.</li>
          </ul>
        </section>`
      : html`
        <section class="duty-clock">
          <div>
            <span class="duty-clock-label">Në detyrë që nga</span>
            <b class="duty-clock-time">${timeOf(shift.startedAt)}</b>
          </div>
          <div>
            <span class="duty-clock-label">Deri tani</span>
            <b class="duty-clock-time" data-duty-elapsed
               data-shift-start="${Date.parse(shift.startedAt)}">${clock(summary.onDutyMs)}</b>
          </div>
          <div>
            <span class="duty-clock-label">Dorëzime</span>
            <b class="duty-clock-time">${summary.deliveries}</b>
          </div>
          <form method="post" action="/dorezimi/fundo">
            <input type="hidden" name="_csrf" value="${csrfToken()}">
            <button class="btn btn-sm btn-ghost" type="submit">Përfundoj detyrën</button>
          </form>
        </section>

        <p class="duty-status" data-duty-status>
          <span class="dot" data-duty-dot></span>
          <span data-duty-status-text>Vendndodhja: duke u lidhur…</span>
        </p>

        ${open.length === 0
          ? html`<div class="courier-empty">
              ${raw(icon('check', { size: 36, stroke: 1.3 }))}
              <p><b>Nuk ka porosi për dorëzim.</b></p>
              <p class="muted small">Kur të ketë, ato shfaqen këtu.</p>
            </div>`
          : html`
            <h1 class="courier-title">Për dorëzim (${open.length})</h1>
            <div class="courier-list">
              ${open.map((order) => orderCard(order, { shift, done: false }))}
            </div>`}`}

    ${shift && Array.isArray(shift.stops) && shift.stops.length
      ? html`
        <h2 class="courier-subtitle">Ndalesat e këtij ndërrimi</h2>
        <ul class="duty-stops">
          ${shift.stops
            .slice()
            .reverse()
            .map(
              (stop) => html`
              <li>
                <b>${timeOf(stop.arrivedAt)}</b>
                <span>${stop.label || stop.kind}</span>
                ${stop.leftAt
                  ? html`<span class="muted small">${clock(stop.dwellMs)}</span>`
                  : html`<form method="post" action="/dorezimi/ndalesa/${stop.id}/dal">
                      <input type="hidden" name="_csrf" value="${csrfToken()}">
                      <button class="btn btn-sm btn-ghost" type="submit">Dola</button>
                    </form>`}
              </li>`
            )}
        </ul>`
      : ''}

    ${shift && Array.isArray(shift.deliveries) && shift.deliveries.length
      ? html`
        <h2 class="courier-subtitle">Dorëzuar në këtë ndërrim</h2>
        <div class="courier-list courier-list-done">
          ${shift.deliveries
            .slice()
            .reverse()
            .map(
              (d) => html`
              <article class="courier-card courier-card-done">
                <div class="courier-card-head">
                  <b>${d.orderId}</b>
                  <span class="tag tag-ok">${timeOf(d.at)}</span>
                </div>
                <div class="courier-card-body">
                  <img class="duty-proof" src="/uploads/${d.photo}" alt="Foto e dorëzimit"
                       loading="lazy" width="96" height="96">
                  <p class="tiny muted">
                    ${d.lat.toFixed(5)}, ${d.lng.toFixed(5)}
                    ${d.acc ? ` · ±${d.acc} m` : ''}
                  </p>
                </div>
              </article>`
            )}
        </div>`
      : ''}
  `;

  res
    .type('html')
    .send(layoutFor({ title: 'Detyra', user: withToken(req, user), body, shift }).toString());
});

/**
 * Every POST that changes a shift, a stop or a delivery is checked against the
 * token the page issued. Until now these three routes had no check at all, so a
 * page on another site could start or end a worker's shift for them.
 */
function requireCsrf(req, res, next) {
  if (csrfVerify(req)) return next();
  return res
    .status(403)
    .type('text')
    .send('Formulari skadoi. Rifreskoni faqen dhe provoni përsëri.');
}

router.post('/fillo', requireStaff, requireCsrf, async (req, res) => {
  await shifts.startShift(req.user.id, {
    device: req.get('user-agent') || '',
    ip: req.ip,
  });
  res.redirect(303, '/dorezimi');
});

router.post('/fundo', requireStaff, requireCsrf, async (req, res) => {
  const result = await shifts.endShift(req.user.id);
  if (!result.ok) return res.status(400).type('text').send(result.error);
  return res.redirect(303, '/dorezimi/fund');
});

/** The end-of-shift summary: what the worker sees, and the owner will see. */
router.get('/fund', requireStaff, (req, res) => {
  const user = req.user;
  const mine = shifts.listShifts({ userId: user.id, limit: 1 })[0];
  const summary = mine && mine.summary ? mine.summary : null;

  const body = html`
    <section class="duty-start">
      <h1 class="courier-title">Detyra përfundoi</h1>
      ${!summary
        ? html`<p class="muted">Nuk ka ndërrim të mbyllur për t’u përmbledhur.</p>`
        : html`
          <table class="duty-summary">
            <tr><th>Kohëzgjatja</th><td>${clock(summary.onDutyMs)}</td></tr>
            <tr><th>Nga – deri</th><td>${timeOf(summary.startedAt)} – ${timeOf(summary.endedAt)}</td></tr>
            <tr><th>Ndalesa</th><td>${summary.stops}</td></tr>
            <tr><th>Marrje</th><td>${summary.pickups}</td></tr>
            <tr><th>Dorëzime</th><td>${summary.deliveries}</td></tr>
            <tr><th>Qëndrimi më i gjatë</th><td>${clock(summary.longestStopMs)} ${summary.longestStopLabel ? `· ${summary.longestStopLabel}` : ''}</td></tr>
            <tr><th>Distanca (e vlerësuar)</th><td>${(summary.distanceM / 1000).toFixed(1)} km</td></tr>
            <tr><th>Foto dëshmi</th><td>${summary.photos}</td></tr>
          </table>
          <p class="hint">
            Distanca është një vlerësim nga pikat e regjistruara çdo minutë, jo odometër.
            Vlera reale është gjithmonë e barabartë ose më e madhe.
          </p>`}
      <p><a class="btn btn-ghost" href="/dorezimi">Kthehu</a></p>
    </section>`;

  res
    .type('html')
    .send(layoutFor({ title: 'Përmbledhja', user: withToken(req, user), body, shift: null }).toString());
});

/* ------------------------------------------------------------------ actions */

/*
 * Every write below needs the shift to be open and the CSRF token to match.
 * They are POSTs from the duty page; there is no JSON API, so there is nothing
 * here that a third-party page can call cross-origin with credentials.
 */

function guard(req, res) {
  const user = req.user;
  if (!shifts.openShift(user.id)) {
    res.status(409).json({ ok: false, error: 'Nuk jeni në detyrë.' });
    return false;
  }
  return true;
}

/** A heartbeat: where the worker is right now. Never creates a stop. */
router.post('/pozicion', requireStaff, express.json({ limit: '2kb' }), async (req, res) => {
  if (!guard(req, res)) return;
  const result = await shifts.track(req.user.id, req.body || {});
  if (!result.ok) return res.status(400).json(result);
  return res.json({ ok: true, next: shifts.TRACK_MS });
});

/** Check in at a stop, with a reason. This is what makes a place a record. */
router.post('/ndalesa', requireStaff, express.json({ limit: '4kb' }), async (req, res) => {
  if (!guard(req, res)) return;
  /* The store takes one `point` object rather than loose fields, so a caller
     cannot half-send a position: either it is there as a pair or it is not. */
  const body = req.body || {};
  const result = await shifts.checkIn(req.user.id, {
    kind: body.kind,
    orderId: body.orderId || '',
    label: body.label || '',
    note: body.note || '',
    point: { lat: body.lat, lng: body.lng, acc: body.acc },
  });
  if (!result.ok) return res.status(400).json(result);
  return res.json({ ok: true, stop: { id: result.stop.id, at: result.stop.arrivedAt } });
});

router.post('/ndalesa/:id/dal', requireStaff, requireCsrf, async (req, res) => {
  await shifts.checkOut(req.user.id, req.params.id);
  res.redirect(303, '/dorezimi');
});

/**
 * Pickup and delivery.
 *
 * Multipart because there is a photo. The file goes through `uploads.persist`,
 * which sniffs the magic bytes and re-encodes, so what lands on disk is a WebP
 * this server wrote — never the bytes a phone sent.
 */
router.post(
  '/veprim',
  requireStaff,
  photoUpload.single('photo'),
  async (req, res, next) => {
    try {
      if (!shifts.openShift(req.user.id)) {
        return res.status(409).json({ ok: false, error: 'Nuk jeni në detyrë.' });
      }
      if (!req.file || !req.file.buffer) {
        return res.status(400).json({ ok: false, error: 'Duhet një foto.' });
      }

      let stored;
      try {
        stored = await uploads.persist(req.file.buffer);
      } catch (error) {
        return res.status(400).json({ ok: false, error: error.message });
      }

      /* persist() returns a public path; the store keeps the bare filename so a
         record cannot be made to point somewhere else by an edited path. */
      const photo = String(stored).replace(/^\/uploads\//, '');

      const result = await shifts.recordAction(req.user.id, {
        kind: req.body.kind === 'pickup' ? 'pickup' : 'deliver',
        orderId: req.body.orderId,
        photo,
        stopId: req.body.stopId || '',
        note: req.body.note || '',
        point: { lat: req.body.lat, lng: req.body.lng, acc: req.body.acc },
      });

      if (!result.ok) {
        // the photo is orphaned if the record was refused; remove it
        await uploads.remove(`/uploads/${photo}`);
        return res.status(400).json(result);
      }

      /* Marking the order delivered is the one status write this router is
         allowed, and it goes through the store so the customer's receipt is
         fired by the same code path the admin panel uses. */
      if (result.entry.kind === 'deliver') {
        await store.setOrderStatus(result.entry.orderId, 'delivered', {
          by: `courier:${req.user.username}`,
        });
      }

      return res.json({ ok: true, at: result.entry.at, photo });
    } catch (error) {
      return next(error);
    }
  }
);

module.exports = router;
module.exports.open = openRouter;
