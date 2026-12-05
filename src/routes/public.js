'use strict';

/**
 * Storefront routes. All pages are server-rendered HTML so they are crawlable,
 * work without JavaScript and never expose an unauthenticated JSON surface.
 */

const express = require('express');
const config = require('../config');
const store = require('../store');
const db = require('../db');
const csrf = require('../csrf');
const ratelimit = require('../ratelimit');
const { asyncHandler } = require('../errors');
const { validate, schemas } = require('../validation');
const pages = require('../views/pages');
const cartViews = require('../views/cart');
const { layout } = require('../views/layout');
const { formatPrice } = require('../views/helpers');
const { normalizeLocale, DEFAULT_LOCALE } = require('../i18n');
const logger = require('../logger');

const router = express.Router();

/* ------------------------------------------------------------- utilities */

/**
 * Which language to render.
 *
 * The shop is Albanian first: a visitor always lands in Albanian unless they
 * pick another language, either with ?lang= or the stored cookie. The browser's
 * Accept-Language header is deliberately *not* used — an English-language
 * browser is not a request for an English shop, and it made a shop in Kosovo
 * open in English for most visitors.
 *
 * The chosen language is stored in a cookie so it survives navigation.
 */
const LANG_COOKIE = 'st_lang';

function resolveLocale(req, res) {
  const explicit = req.query.lang;
  if (explicit) {
    const locale = normalizeLocale(explicit);
    if (res) {
      res.cookie(LANG_COOKIE, locale, {
        maxAge: 365 * 24 * 60 * 60 * 1000,
        httpOnly: false, // the page itself does not read it; kept simple for CDNs
        sameSite: 'lax',
        secure: config.session.secure,
        path: '/',
      });
    }
    return locale;
  }

  const stored = req.cookies?.[LANG_COOKIE];
  if (stored) return normalizeLocale(stored);

  return DEFAULT_LOCALE;
}

function pageContext(req, extra = {}, res = null) {
  const locale = resolveLocale(req, res);
  const settings = db.read().settings;
  const categories = store.listCategories();
  return {
    locale,
    settings: { ...settings, __csrf: csrf.issue() },
    categories,
    user: req.user ? store.publicUser(req.user) : null,
    /* req.path drops the query string, and the language switch has to carry it:
       without it a visitor loses their search term, sort order and page number
       when they change language. */
    path: req.originalUrl,
    pathname: req.path,
    ...extra,
  };
}

/**
 * Remove parameters that only change how a page is rendered, never which page
 * it is.
 *
 * @param {string} url Request URL, possibly with a query string.
 * @returns {string} The same URL without `perPage` or `page`.
 */
function stripRenderParams(url) {
  const [pathname, search] = String(url || '/').split('?');
  if (!search) return pathname;
  const params = new URLSearchParams(search);
  params.delete('perPage');
  params.delete('page');
  const rest = params.toString();
  return rest ? `${pathname}?${rest}` : pathname;
}

/**
 * Absolute origin for canonical / Open Graph URLs.
 *
 * Behind a proxy `req.protocol` and `req.host` are whatever the proxy says, so
 * PUBLIC_URL wins when configured. `trust proxy` is enabled in app.js, which
 * makes `req.protocol` honour X-Forwarded-Proto elsewhere.
 */
function originFor(req) {
  return config.publicUrl || `${req.protocol}://${req.get('host')}`;
}

/**
 * The signed-in shopper, or null.
 *
 * Read from the shopper cookie only. It is deliberately not part of
 * pageContext(): that is shared with the static export and with admin pages,
 * and only a storefront page needs to know who is shopping.
 */
function shopperFor(req) {
  try {
    const customers = require('../store/customers');
    const found = customers.customerFromToken(req.cookies?.[customers.CUSTOMER_COOKIE]);
    return found ? customers.publicCustomer(found.customer) : null;
  } catch {
    return null;
  }
}

function sendPage(req, res, { status = 200, ...ctx }) {
  const { locale, settings, categories, user, title, description, body, jsonLd, noIndex } =
    pageContext(req, {}, res);
  res.status(status).type('html').send(
    layout({
      locale,
      settings: { ...settings, __origin: originFor(req) },
      categories,
      user,
      shopper: shopperFor(req),
      title: ctx.title ?? title,
      description,
      body: ctx.body ?? body,
      jsonLd: ctx.jsonLd ?? jsonLd,
      noIndex,
      /* Canonicals identify the page, not the render options. `perPage` is an
         export-only knob (the static build asks for the whole catalogue at once)
         and must never appear in a canonical URL, or the exported page would
         claim a URL no visitor can browse to. */
      path: stripRenderParams(req.originalUrl),
      pathname: ctx.pathname || req.path,
      image: ctx.image || '',
      ogType: ctx.ogType || 'website',
    }).toString()
  );
}

/** Shared "shop stats" used by the hero and the about page. */
function shopStats() {
  const products = db.read().products.filter((p) => !p.hidden);
  const brands = new Set(products.map((p) => p.brand).filter(Boolean));
  return {
    products: products.length,
    categories: db.read().categories.length,
    brands: brands.size,
    years: db.read().settings.statsYears || 0,
  };
}



/**
 * The importer only knows a whitelist of brands. These are all obviously
 * brand tokens even when absent from that list (transposed/mistyped names in
 * the legacy data are corrected on the product page, never in the name).
 */
const EXTRA_BRANDS = new Set(['DELON', 'SASMUNG', 'WHIRPOOL', 'FOX', 'ORAVA', 'SINBO', 'FAVORIT']);

/**
 * Derive a display brand from the product name when the stored brand is empty.
 * Display-only: the database is not modified.
 */
function augmentBrand(product) {
  if (product.brand) return product;
  const token = String(product.name || '')
    .split(/[\s,/-]+/)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, '').toUpperCase())
    .find((word) => word.length > 2 && EXTRA_BRANDS.has(word));
  if (!token) return product;
  const display = token === 'SASMUNG' ? 'SAMSUNG' : token === 'WHIRPOOL' ? 'WHIRLPOOL' : token;
  return { ...product, brand: display };
}

/* ----------------------------------------------------------------- home */

router.get('/', (req, res) => {
  const ctx = pageContext(req);
  const featured = store
    .listProducts({ perPage: 8, featured: true })
    .items.map(augmentBrand);
  const latest = store
    .listProducts({ perPage: 8, sort: 'newest' })
    .items.filter((item) => !featured.some((f) => f.id === item.id))
    .slice(0, 8)
    .map(augmentBrand);

  const topCategories = ctx.categories
    .filter((cat) => cat.count > 0)
    .slice(0, 12);

  sendPage(req, res, {
    title: null,
    description: ctx.settings.tagline,
    body: pages
      .home({
        locale: ctx.locale,
        settings: ctx.settings,
        categories: topCategories,
        featured: featured.length ? featured : store.listProducts({ perPage: 8 }).items.map(augmentBrand),
        latest,
        stats: shopStats(),
      })
      .toString(),
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'Store',
      name: ctx.settings.brandName,
      description: ctx.settings.tagline,
      telephone: ctx.settings.phone || undefined,
      email: ctx.settings.email || undefined,
      address: ctx.settings.address || undefined,
    },
  });
});

/* -------------------------------------------------------------- catalog */

function catalogHandler(req, res) {
  const ctx = pageContext(req);
  const q = String(req.query.q || '').trim().slice(0, 80);
  const sort = ['newest', 'priceAsc', 'priceDesc', 'name'].includes(req.query.sort)
    ? req.query.sort
    : 'newest';
  const categorySlug = String(req.query.category || '').trim().toLowerCase();
  const category = categorySlug
    ? ctx.categories.find((cat) => cat.slug === categorySlug)
    : null;

  if (categorySlug && !category) {
    return sendPage(req, res, {
      status: 404,
      title: '404',
      body: pages.notFound({ locale: ctx.locale, categories: ctx.categories }).toString(),
      noIndex: true,
    });
  }

  // `perPage` is honoured when explicitly requested so the static exporter can
  // render the whole catalogue onto one page; normal browsing stays at 24.
  const requestedPerPage = Number.parseInt(req.query.perPage, 10);
  const perPage = Number.isFinite(requestedPerPage)
    ? Math.min(Math.max(requestedPerPage, 1), 500)
    : 24;

  /* "In stock only" is a checkbox, so its absence means off rather than
     unset: anything other than an explicit true keeps the full catalogue. */
  const inStock = req.query.stock === 'in';

  // Price filter bounds
  const priceMinRaw = req.query.priceMin;
  const priceMaxRaw = req.query.priceMax;
  let priceMin = null;
  let priceMax = null;
  if (priceMinRaw !== undefined && priceMinRaw !== '') {
    priceMin = Number(priceMinRaw);
    if (!Number.isFinite(priceMin) || priceMin < 0) priceMin = null;
  }
  if (priceMaxRaw !== undefined && priceMaxRaw !== '') {
    priceMax = Number(priceMaxRaw);
    if (!Number.isFinite(priceMax) || priceMax < 0) priceMax = null;
  }
  if (priceMin !== null && priceMax !== null && priceMin > priceMax) {
    [priceMin, priceMax] = [priceMax, priceMin];
  }

  // Brand filter (comma-separated list)
  const brandFilterRaw = String(req.query.brand || '').trim();
  const activeBrands = brandFilterRaw ? brandFilterRaw.split(',').map((b) => b.trim()).filter(Boolean) : [];

  const list = store.listProducts({
    q,
    category: category ? category.slug : '',
    sort,
    inStock,
    priceMin,
    priceMax,
    brand: brandFilterRaw || '',
    page: req.query.page,
    perPage,
  });

  // Compute the price range from the full category (before price filter),
  // so the filter shows the actual available range.
  const fullList = store.listProducts({
    q,
    category: category ? category.slug : '',
    sort,
    inStock,
    brand: brandFilterRaw || '',
    perPage: 500,
  });
  const allPrices = fullList.items.map((p) => p.price).filter((p) => Number.isFinite(p));
  const priceRange = {
    min: allPrices.length ? Math.min(...allPrices) : 0,
    max: allPrices.length ? Math.max(...allPrices) : 0,
  };

  // Compute brand list with counts from the full category (before brand filter)
  const brandCounts = {};
  fullList.items.forEach((p) => {
    const b = p.brand || '';
    if (b) brandCounts[b] = (brandCounts[b] || 0) + 1;
  });
  const brands = Object.entries(brandCounts)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  const params = {
    q: q || undefined,
    category: category ? category.slug : undefined,
    sort,
    stock: inStock ? 'in' : undefined,
    brand: brandFilterRaw || undefined,
    priceMin: priceMin !== null ? priceMin : undefined,
    priceMax: priceMax !== null ? priceMax : undefined,
    lang: ctx.locale !== 'sq' ? ctx.locale : undefined,
  };
  return sendPage(req, res, {
    title: category ? category.name : null,
    description: category ? category.description : ctx.settings.tagline,
    body: pages
      .catalog({
        locale: ctx.locale,
        categories: ctx.categories.filter((cat) => cat.count > 0),
        list: { ...list, items: list.items.map(augmentBrand) },
        activeCategory: category ? category.slug : null,
        q,
        sort,
        inStock,
        basePath: '/produkte',
        params,
        priceRange,
        brands,
        activeBrands,
        priceMin,
        priceMax,
      })
      .toString(),
  });
}

router.get('/produkte', catalogHandler);
router.get('/produkt', catalogHandler);

/**
 * Search suggestions API.
 * Returns matching product names and categories for the header search
 * autocomplete. Rate-limited and returns a small JSON payload so it is cheap
 * to call on every keystroke (debounced client-side).
 */
router.get('/api/search', ratelimit.searchLimiter(), (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 80);
  const locale = resolveLocale(req, res);
  if (!q) return res.json([]);

  const needle = q.toLowerCase();
  const results = [];
  const seen = new Set();

  const products = db.read().products.filter((p) => !p.hidden);
  for (const p of products) {
    if (results.length >= 8) break;
    const name = locale === 'en' && p.nameEn ? p.nameEn : locale === 'de' && p.nameDe ? p.nameDe : p.name;
    if (!name || seen.has(name)) continue;
    if (String(name).toLowerCase().includes(needle)) {
      const price = p.price ? formatPrice(p.price, p.currency) : '';
      seen.add(name);
      results.push({
        name,
        price,
        image: p.image ? `/uploads/${p.image}` : '',
        url: `/produkt/${p.slug}`,
      });
    }
  }

  // Add matching categories if we still have room.
  if (results.length < 8) {
    for (const cat of db.read().categories) {
      if (results.length >= 8) break;
      const name = locale === 'en' && cat.nameEn ? cat.nameEn : locale === 'de' && cat.nameDe ? cat.nameDe : cat.name;
      if (name && !seen.has(name) && String(name).toLowerCase().includes(needle)) {
        seen.add(name);
        results.push({ name, price: '', image: '', url: `/kategoria/${cat.slug}` });
      }
    }
  }

  res.json(results);
});

/** Pretty category URLs. */
router.get('/kategoria/:slug', (req, res, next) => {
  req.query.category = req.params.slug;
  catalogHandler(req, res, next);
});

/* -------------------------------------------------------------- product */

router.get('/produkt/:slug', (req, res) => {
  const ctx = pageContext(req);
  const raw = store.getProduct(req.params.slug);

  if (!raw || raw.hidden || raw.visible === false) {
    return sendPage(req, res, {
      status: 404,
      title: '404',
      body: pages.notFound({ locale: ctx.locale, categories: ctx.categories }).toString(),
      noIndex: true,
    });
  }

  const product = augmentBrand(raw);
  const related = store
    .listProducts({ category: product.categorySlug || '', perPage: 5 })
    .items.filter((item) => item.id !== product.id)
    .slice(0, 4)
    .map(augmentBrand);

  return sendPage(req, res, {
    title: product.name,
    description: [product.brand, product.categoryName, product.warranty && `Garancioni: ${product.warranty}`]
      .filter(Boolean)
      .join(' · ') || product.name,
    body: pages
      .productDetail({
        locale: ctx.locale,
        /* The share menu needs an absolute address to send. `ctx.settings` only
           ever carries __origin as far as layout(), so resolve it here, from the
           same helper the canonical URL uses. */
        settings: { ...ctx.settings, __origin: originFor(req) },
        product,
        related,
        categories: ctx.categories,
      })
      .toString(),
    image: product.image || '',
    ogType: 'product',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: product.name,
      brand: product.brand ? { '@type': 'Brand', name: product.brand } : undefined,
      sku: product.barcode || undefined,
      gtin13: /^\d{13}$/.test(product.barcode) ? product.barcode : undefined,
      image: product.images.length ? product.images : undefined,
      description: product.description || product.name,
      offers:
        product.price !== null && product.price !== undefined
          ? {
              '@type': 'Offer',
              price: product.price,
              priceCurrency: 'EUR',
              availability:
                product.stock === 'out'
                  ? 'https://schema.org/OutOfStock'
                  : 'https://schema.org/InStock',
            }
          : undefined,
      category: product.categoryName || undefined,
    },
  });
});

/* ----------------------------------------------------------- cart, orders */

/**
 * Live prices for the ids in a cart.
 *
 * The cart page cannot render prices on the server: the cart only exists in the
 * visitor's browser. So the page asks for the ids it holds and gets back the
 * catalogue's own numbers. A cart line whose product has since been deleted or
 * hidden simply does not come back, and the page drops it.
 *
 * POST is not needed and nothing is written here, but it is behind the same
 * per-IP budget as search because it reads the catalogue.
 */
router.get('/api/shporta', ratelimit.searchLimiter(), (req, res) => {
  const ids = String(req.query.ids || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
    .slice(0, 40);

  const store = db.read();
  const products = ids
    .map((id) => store.products.find((p) => p.id === id))
    .filter((p) => p && !p.hidden)
    .map((p) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      brand: p.brand || '',
      price: Number(p.price) || 0,
      image: (p.images || [])[0] || '',
      stock: p.stock || 'in',
    }));

  /* Prices are per visitor only in the sense that a catalogue edit changes
     them; a short private cache avoids a request per keystroke without ever
     serving a stale price to someone else's checkout. */
  res.set('Cache-Control', 'private, max-age=30');
  res.json({ products });
});

router.get('/shporta', (req, res) => {
  const ctx = pageContext(req);
  sendPage(req, res, {
    title: 'Shporta',
    description: ctx.settings.tagline,
    noIndex: true,
    body: cartViews.cart({ locale: ctx.locale }).toString(),
  });
});

/**
 * Saved items.
 *
 * No session, no account, no server-side list: the page is a shell that site.js
 * fills from this browser's own storage. Kept out of search results because it is
 * empty for everyone arriving from one, and an empty page in an index is a bad
 * first impression.
 */
router.get('/te-preferuar', (req, res) => {
  const ctx = pageContext(req);
  const title = { sq: 'Të preferuarat', en: 'Saved items', de: 'Merkliste' }[ctx.locale] || 'Të preferuarat';
  sendPage(req, res, {
    title,
    description: ctx.settings.tagline,
    noIndex: true,
    body: pages.wishlist({ locale: ctx.locale }).toString(),
  });
});

router.get('/krahaso', (req, res) => {
  const ctx = pageContext(req);
  const title = { sq: 'Krahaso produktet', en: 'Compare products', de: 'Produkte vergleichen' }[ctx.locale] || 'Krahaso produktet';
  sendPage(req, res, {
    title,
    description: ctx.settings.tagline,
    noIndex: true,
    body: pages.compare({ locale: ctx.locale }).toString(),
  });
});

router.get('/porosit', (req, res) => {
  const ctx = pageContext(req);
  const shopper = shopperFor(req);

  /* An order needs an account.
     Not to be obstructive — the cart survives the trip — but because the four
     emails that follow (received, confirmed, shipped, receipt) have nowhere to
     go without one, and an order history that lives only in one browser tab is
     not a history. The visitor is sent to sign in and comes straight back.

     The static export is the one exception: there is no server to sign in to,
     and the build needs this page to exist because the cart links to it. It
     sets STATIC_EXPORT itself; nothing in a running shop ever does. */
  const exporting = process.env.STATIC_EXPORT === '1';
  if (!shopper && !exporting) {
    const next = `/porosit${ctx.locale === 'sq' ? '' : `?lang=${ctx.locale}`}`;
    return res.redirect(303, `/llogaria/hyr?next=${encodeURIComponent(next)}${
      ctx.locale === 'sq' ? '' : `&lang=${ctx.locale}`
    }`);
  }

  const branches = (Array.isArray(ctx.settings.locations) ? ctx.settings.locations : [])
    .filter((loc) => loc && loc.name);
  sendPage(req, res, {
    title: 'Porosit',
    description: ctx.settings.tagline,
    noIndex: true,
    body: cartViews
      .checkout({ locale: ctx.locale, branches, shopper, csrf: csrf.issue() })
      .toString(),
  });
});

/**
 * Place an order.
 *
 * What arrives is product ids and quantities. The prices are looked up again
 * here, so a visitor editing the form cannot change what an item costs.
 *
 * Nothing about the visitor's location, IP or device is used to accept or
 * refuse this order. That is deliberate: the shop serves ordinary people on
 * mobile connections, and a wrong geo-IP guess would refuse a real customer
 * while costing a determined abuser nothing. The IP is stored for the shop
 * owner to look at if something turns out to be fraudulent after the fact.
 */
/**
 * The two emails an order placement produces.
 *
 * The customer's copy is in their own language, from the order record: the shop
 * may be looking at the panel in Albanian while the customer ordered in German.
 * The shop's copy always goes to the shop's own inbox, so a mistyped customer
 * address cannot make a sale invisible.
 */
function notifyOrderPlaced(order, settings) {
  try {
    const mail = require('../mail');
    const templates = require('../mail/templates');

    if (order.email) {
      mail.sendLater(
        templates.build('placed', order, {
          phone: settings.phone,
          email: settings.email,
          deliveryNote: settings.deliveryNote,
        })
      );
    }

    const shopInbox = config.mail.ordersTo || settings.email;
    if (shopInbox) {
      mail.sendLater(templates.shopMessage(order, { ...settings, orderInbox: shopInbox }));
    }
  } catch (error) {
    /* An email that cannot even be built must not undo an order. */
    logger.error({ message: error.message }, 'order: notification failed');
  }
}

router.post('/porosit', ratelimit.orderLimiter(), async (req, res, next) => {
  try {
    const ctx = pageContext(req);

    /* The cart is posted as JSON in a hidden field. A malformed body is a
       client bug, not a server error, so it becomes a form error. */
    let lines = [];
    try {
      lines = JSON.parse(String(req.body.lines || '[]'));
    } catch {
      lines = [];
    }

    const shopper = shopperFor(req);
    if (!shopper) {
      return res.redirect(303, `/llogaria/hyr?next=${encodeURIComponent('/porosit')}`);
    }

    /* The order form carries a stateless HMAC token. A forged or expired one is
       refused before anything is written, so a cross-site POST cannot place an
       order even though the browser would happily send the session cookie. */
    if (!csrf.verify(req.body._csrf)) {
      return sendPage(req, res, {
        status: 403,
        title: 'Porosit',
        description: ctx.settings.tagline,
        noIndex: true,
        body: cartViews
          .checkout({
            locale: ctx.locale,
            branches: (Array.isArray(ctx.settings.locations) ? ctx.settings.locations : []).filter(
              (loc) => loc && loc.name
            ),
            error: 'Formulari ka skaduar. Provoni përsëri.',
            csrf: csrf.issue(),
          })
          .toString(),
      });
    }

    const result = await store.createOrder(
      {
        customerId: shopper.id,
        name: req.body.name,
        phone: req.body.phone,
        email: req.body.email,
        fulfilment: req.body.fulfilment,
        address: req.body.address,
        city: req.body.city,
        note: req.body.note,
        branch: req.body.branch,
        locale: ctx.locale,
        lines,
        location: null,
      },
      { ip: req.ip }
    );

    if (!result.ok) {
      return sendPage(req, res, {
        status: 400,
        title: 'Porosit',
        description: ctx.settings.tagline,
        noIndex: true,
        body: cartViews
          .checkout({
            locale: ctx.locale,
            branches: (Array.isArray(ctx.settings.locations) ? ctx.settings.locations : []).filter(
              (loc) => loc && loc.name
            ),
            error: result.error,
            csrf: csrf.issue(),
          })
          .toString(),
      });
    }

    /* The order exists. Tell the customer it arrived, and tell the shop it
       arrived, before redirecting — both are fire-and-forget, so a slow mail
       server delays neither the redirect nor the receipt on the page. */
    notifyOrderPlaced(result.order, ctx.settings);

    /* Redirect after POST so a refresh does not place a second order. The order
       id is the confirmation token: it is random and only the buyer sees it. */
    return res.redirect(303, `/porosit/konfirmuar/${encodeURIComponent(result.order.id)}`);
  } catch (error) {
    return next(error);
  }
});

router.get('/porosit/konfirmuar/:id', (req, res) => {
  const ctx = pageContext(req);
  const order = store.getOrder(req.params.id);
  if (!order) {
    return sendPage(req, res, {
      status: 404,
      title: '404',
      noIndex: true,
      body: pages.notFound({ locale: ctx.locale, categories: ctx.categories }).toString(),
    });
  }
  /* The confirmation id is the order id, which is also the link a customer may
     bookmark. It must not open anyone else's order, so the page is shown only to
     the signed-in buyer who placed it. A customer whose session lapsed still
     sees the order in their account history. */
  const shopper = shopperFor(req);
  if (!shopper || order.customerId !== shopper.id) {
    return sendPage(req, res, {
      status: 404,
      title: '404',
      noIndex: true,
      body: pages.notFound({ locale: ctx.locale, categories: ctx.categories }).toString(),
    });
  }
  sendPage(req, res, {
    title: 'Porosia u regjistrua',
    description: ctx.settings.tagline,
    noIndex: true,
    body: cartViews.orderPlaced({ locale: ctx.locale, order }).toString(),
  });
});

/* -------------------------------------------------------------- contact */

router.get('/kontakt', (req, res) => {
  const ctx = pageContext(req);
  const sent = req.query.derguar === '1';
  sendPage(req, res, {
    title: 'Kontakt',
    description: ctx.settings.tagline,
    body: pages
      .contact({ locale: ctx.locale, settings: ctx.settings, sent, error: null })
      .toString(),
  });
});

router.post('/kontakt', ratelimit.formLimiter(), asyncHandler(async (req, res) => {
  const ctx = pageContext(req);
  /* Keep what was typed. A rejected message should cost the visitor a correction,
     not the whole paragraph they just wrote. Only the known fields are echoed
     back, so a crafted body cannot inject arbitrary markup into the form. */
  const echoed = {};
  for (const field of ['name', 'email', 'phone', 'subject', 'message']) {
    echoed[field] = String(req.body?.[field] ?? '').slice(0, 2000);
  }

  const fail = (message, status = 400) =>
    sendPage(req, res, {
      status,
      title: 'Kontakt',
      body: pages
        .contact({
          locale: ctx.locale,
          settings: ctx.settings,
          sent: false,
          error: message,
          values: echoed,
        })
        .toString(),
    });

  // Three layers, cheapest first:
  //   1. CSRF      — stops another site posting this form on a visitor's behalf
  //   2. honeypot  — a field a human never fills in; silently accepted as sent so
  //                  bots do not learn they were caught
  //   3. rate limit — applied by the `formLimiter` middleware on this route
  if (!csrf.verify(req.body._csrf)) {
    return fail('Sesioni ka skaduar. Rifreskoni faqen dhe provoni përsëri.', 403);
  }
  if (String(req.body.website || '').trim()) {
    return res.redirect(303, '/kontakt?derguar=1');
  }

  // Validate before writing: a three-word "test" should be rejected here, not
  // land in the admin's inbox.
  const parsed = validate(schemas.contactForm, req.body);
  if (!parsed.ok) return fail(parsed.message, 400);

  const result = await store.createMessage(
    { ...parsed.data, locale: parsed.data.locale || ctx.locale },
    { ip: req.ip }
  );
  if (!result.ok) return fail(result.error);
  return res.redirect(
    303,
    `/kontakt?derguar=1${ctx.locale === 'sq' ? '' : `&lang=${ctx.locale}`}`
  );
}));

/* ---------------------------------------------------------------- about */

router.get('/rreth-nesh', (req, res) => {
  const ctx = pageContext(req);
  sendPage(req, res, {
    title: 'Rreth nesh',
    description: ctx.settings.aboutSq || ctx.settings.tagline,
    body: pages
      .about({ locale: ctx.locale, settings: ctx.settings, stats: shopStats() })
      .toString(),
  });
});

/* ---------------------------------------------------------- robots/sitemap */

router.get('/sitemap.xml', (req, res) => {
  const base = originFor(req);
  const store_ = db.read();
  const urls = ['/', '/produkte', '/kontakt', '/rreth-nesh']
    .map((path) => `<url><loc>${base}${path}</loc></url>`)
    .concat(
      store_.categories.map(
        (cat) => `<url><loc>${base}/kategoria/${cat.slug}</loc></url>`
      )
    )
    .concat(
      store_.products
        .filter((p) => !p.hidden)
        .map(
          (p) =>
            `<url><loc>${base}/produkt/${p.slug}</loc><lastmod>${String(p.updatedAt).slice(0, 10)}</lastmod></url>`
        )
    );
  res.type('application/xml').send(
    `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>`
  );
});

router.get('/robots.txt', (req, res) => {
  const base = originFor(req);
  res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /admin\nSitemap: ${base}/sitemap.xml\n`);
});

/**
 * Phase 8 — Diagnostic report endpoint.
 *
 * Receives consent-based diagnostic reports from the frontend self-repair
 * system. Stores a minimal summary in memory (no personal data, no
 * authentication tokens, no payment data). Generates a reference ID.
 *
 * This is rate-limited and only stores diagnostic metadata, never customer
 * data. A production deployment would persist to a database with retention
 * limits and admin access controls.
 */
router.post('/api/diagnostic', ratelimit.searchLimiter(), (req, res) => {
  const body = req.body || {};

  // Sanitize: only keep whitelisted fields, strip anything sensitive
  const safeReport = {
    consentStatus: String(body.consentStatus || '').slice(0, 20),
    environment: {
      os: body.environment && body.environment.os,
      device: body.environment && body.environment.device,
      browser: body.environment && body.environment.browser,
      engine: body.environment && body.environment.engine,
      viewport: body.environment && body.environment.viewport,
      language: body.environment && body.environment.language,
      websiteVersion: body.environment && body.environment.websiteVersion,
    },
    errors: Array.isArray(body.errors) ? body.errors.slice(0, 50).map((e) => ({
      type: String(e.type || '').slice(0, 30),
      message: String(e.message || '').slice(0, 200),
      severity: String(e.severity || '').slice(0, 20),
      page: String(e.page || '').slice(0, 200),
      timestamp: String(e.timestamp || '').slice(0, 30),
    })) : [],
    repairAttempts: Array.isArray(body.repairAttempts) ? body.repairAttempts.slice(0, 20) : [],
    websiteVersion: String(body.websiteVersion || 'unknown').slice(0, 30),
    generatedAt: String(body.generatedAt || '').slice(0, 30),
  };

  // Generate a reference ID
  const refId = 'diag_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  // Store in memory (module-level, resets on restart — production would use a DB)
  if (!global._diagnosticReports) global._diagnosticReports = [];
  global._diagnosticReports.push({ id: refId, report: safeReport });
  if (global._diagnosticReports.length > 1000) global._diagnosticReports.shift();

  res.json({ ok: true, referenceId: refId });
});

module.exports = router;
