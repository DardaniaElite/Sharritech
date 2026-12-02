'use strict';

/**
 * Admin routes. Every mutating request is protected by:
 *   session cookie (HttpOnly, SameSite=Lax)
 *   + CSRF token bound to the session
 *   + explicit role check
 */

const express = require('express');
const config = require('../config');
const store = require('../store');
const db = require('../db');
const security = require('../security');
const csrf = require('../csrf');
const uploads = require('../uploads');
const views = require('../views/admin');
const { validate, schemas } = require('../validation');
const ratelimit = require('../ratelimit');
const { audit } = require('../logger');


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

/** Flash messages ride in a short-lived signed cookie — no server state. */
function setFlash(res, type, message) {
  const payload = Buffer.from(JSON.stringify({ t: type, m: message })).toString('base64url');
  const sig = security.hashToken(`${payload}${req_secret()}`).slice(0, 16);
  res.cookie('st_flash', `${payload}.${sig}`, {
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
  const raw = req.cookies?.st_flash;
  if (!raw) return null;
  res.clearCookie('st_flash', { path: '/' });
  const [payload, sig] = String(raw).split('.');
  if (!payload || !sig) return null;
  if (security.hashToken(`${payload}${req_secret()}`).slice(0, 16) !== sig) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return { type: parsed.t, message: parsed.m };
  } catch {
    return null;
  }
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
  // /login carries its own stateless token check.
  if (req.path === '/login') return next();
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

/* ---------------------------------------------------------------- login */

router.get('/login', (req, res) => {
  if (req.user) return res.redirect('/admin');
  const noUsers = db.read().users.length === 0;
  sendView(res, views.loginPage({
    csrf: csrf.issue(),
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
    res.cookie(config.session.cookieName, result.token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.session.secure,
      maxAge: config.session.ttlMs,
      path: '/',
    });
    audit('auth.login', { username: result.user.username, ip: req.ip });
    return res.redirect(303, result.user.mustChangePassword ? '/admin/llogaria' : '/admin');
  } catch (err) {
    return next(err);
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

router.get('/produktet', (req, res) => {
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

router.get('/produktet/eksport', (req, res) => {
  const rows = store.listProducts({ perPage: 500, includeHidden: true }).items;
  const header = ['name', 'brand', 'category', 'price', 'warranty', 'barcode', 'slug', 'stock', 'hidden'];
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
          .map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`)
          .join(',')
      )
    )
    .join('\n');
  res.type('text/csv').attachment('sharritech-produktet.csv').send(`\ufeff${csv}`);
});

router.get('/produktet/i-re', (req, res) => {
  renderAdmin(req, res, views.productForm, {
    product: { images: [], specs: [], stock: 'in' },
    categories: store.listCategories(),
    isNew: true,
  });
});

router.post('/produktet/i-re', upload.array('images', config.uploads.maxFiles), async (req, res, next) => {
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

router.get('/produktet/:id', (req, res) => {
  const product = store.getProduct(req.params.id);
  if (!product) return res.redirect(303, '/admin/produktet');
  renderAdmin(req, res, views.productForm, {
    product,
    categories: store.listCategories(),
    isNew: false,
  });
});

router.post('/produktet/:id', upload.array('images', config.uploads.maxFiles), async (req, res, next) => {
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

router.post('/produktet/:id/fshi', async (req, res) => {
  const result = await store.deleteProduct(req.params.id, req.user.username);
  audit('product.deleted', { id: req.params.id });
  setFlash(res, result.ok ? 'ok' : 'error', result.ok ? 'Produkti u fshi.' : result.error);
  res.redirect(303, '/admin/produktet');
});

router.post('/produktet/:id/fshi-foto', async (req, res) => {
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

router.post('/produktet/:id/kryesore', async (req, res) => {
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

router.get('/kategorite', (req, res) => {
  renderAdmin(req, res, views.categoriesPage, { categories: store.listCategories() });
});

router.post('/kategorite', async (req, res) => {
  const parsed = validate(schemas.category, req.body);
  if (!parsed.ok) {
    setFlash(res, 'error', parsed.message);
    return res.redirect(303, '/admin/kategorite');
  }
  const result = await store.createCategory(parsed.data, req.user.username);
  setFlash(res, result.ok ? 'ok' : 'error', result.ok ? 'Kategoria u shtua.' : result.error);
  res.redirect(303, '/admin/kategorite');
});

router.post('/kategorite/:id', async (req, res) => {
  const parsed = validate(schemas.category, req.body);
  if (!parsed.ok) {
    setFlash(res, 'error', parsed.message);
    return res.redirect(303, '/admin/kategorite');
  }
  const result = await store.updateCategory(req.params.id, parsed.data, req.user.username);
  setFlash(res, result.ok ? 'ok' : 'error', result.ok ? 'Kategoria u ruajt.' : result.error);
  res.redirect(303, '/admin/kategorite');
});

router.post('/kategorite/:id/fshi', async (req, res) => {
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

router.get('/porosite', (req, res) => {
  const allowed = ['open', 'new', 'confirmed', 'ready', 'delivered', 'cancelled', 'all'];
  const filter = allowed.includes(String(req.query.statusi || '')) ? String(req.query.statusi) : 'open';
  renderAdmin(req, res, views.ordersPage, {
    orders: store.listOrders({ status: filter }),
    filter,
  });
});

router.post('/porosite/:id/statusi', async (req, res) => {
  const result = await store.setOrderStatus(req.params.id, String(req.body.statusi || ''), {
    by: req.user.username,
  });
  setFlash(res, result.ok ? 'ok' : 'error', result.ok ? 'Statusi u ndryshua.' : result.error);
  res.redirect(303, '/admin/porosite');
});

router.post('/porosite/:id/fshi', async (req, res) => {
  const result = await store.deleteOrder(req.params.id);
  setFlash(res, result.ok ? 'ok' : 'error', result.ok ? 'Porosia u fshi.' : result.error);
  res.redirect(303, '/admin/porosite');
});

router.get('/mesazhet', (req, res) => {
  const localeFilter = ['sq', 'en', 'de'].includes(String(req.query.gjuha || ''))
    ? String(req.query.gjuha)
    : '';
  renderAdmin(req, res, views.messagesPage, {
    messages: db.read().messages.slice(0, 300),
    localeFilter,
  });
});

router.post('/mesazhet/:id/lexuar', async (req, res) => {
  await store.markMessageRead(req.params.id, req.body.read === '1', req.user.username);
  res.redirect(303, '/admin/mesazhet');
});

router.post('/mesazhet/:id/fshi', async (req, res) => {
  await store.deleteMessage(req.params.id, req.user.username);
  setFlash(res, 'ok', 'Mesazhi u fshi.');
  res.redirect(303, '/admin/mesazhet');
});

/* -------------------------------------------------------------- settings */

router.get('/cilesimet', (req, res) => {
  renderAdmin(req, res, views.settingsPage, {
    missing: store.missingSetup(), settings: db.read().settings });
});

router.post('/cilesimet', async (req, res) => {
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
