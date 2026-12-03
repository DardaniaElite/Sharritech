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
const security = require('../security');
const { asyncHandler } = require('../errors');
const { validate, schemas } = require('../validation');
const pages = require('../views/pages');
const cartViews = require('../views/cart');
const { layout } = require('../views/layout');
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

/**
 * The signed-in shopper's CSRF token, for the forms that place an order.
 *
 * The customer session already carries one; nothing was reading it, so the
 * checkout POST accepted any request that happened to carry the victim's cookie
 * and rate-limiting was the only thing in the way.
 */
function shopperCsrf(req) {
  try {
    const customers = require('../store/customers');
    const found = customers.customerFromToken(req.cookies?.[customers.CUSTOMER_COOKIE]);
    return found && found.session ? found.session.csrf || '' : '';
  } catch {
    return '';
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

  const list = store.listProducts({
    q,
    category: category ? category.slug : '',
    sort,
    inStock,
    page: req.query.page,
    perPage,
  });

  const params = {
    q: q || undefined,
    category: category ? category.slug : undefined,
    sort,
    stock: inStock ? 'in' : undefined,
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
      })
      .toString(),
  });
}

router.get('/produkte', catalogHandler);
router.get('/produkt', catalogHandler);

/** Pretty category URLs. */
router.get('/kategoria/:slug', (req, res, next) => {
  req.query.category = req.params.slug;
  catalogHandler(req, res, next);
});

/* -------------------------------------------------------------- product */

/**
 * Reviews on a product page.
 *
 * A shopper with an account posts and it appears immediately; a shopper without
 * one posts the same form and it waits for the owner. The page itself is a GET,
 * so the result comes back as a redirect with a token in the query string —
 * never as a POST-rendered page, or a refresh would post a second review.
 *
 * A failed review re-renders the form with what was typed still in it. Losing
 * someone's paragraph because the star rating was missing is the kind of thing
 * that stops them writing one at all.
 */
router.post(
  '/produkt/:slug/vleresim',
  ratelimit.orderLimiter(),
  asyncHandler(async (req, res) => {
    const ctx = pageContext(req);
    const raw = store.getProduct(req.params.slug);
    if (!raw) {
      return res.status(404).type('text').send('Nuk u gjet.');
    }
    if (!csrf.verify(req.body && req.body._csrf)) {
      return res.redirect(303, `/produkt/${raw.slug}?vleresim=c&tab=vleresime#vleresime`);
    }

    const shopper = shopperFor(req);
    const result = await store.submit({
      productId: raw.id,
      rating: req.body.rating,
      body: req.body.body,
      name: req.body.name || (shopper ? shopper.name : ''),
      email: req.body.email || (shopper ? shopper.email : ''),
      customerId: shopper ? shopper.id : '',
      locale: ctx.locale,
      ip: req.ip,
    });

    if (!result.ok) {
      /* Keep the typed text visible by re-rendering rather than redirecting, so
         a missing star rating does not cost the visitor their paragraph. */
      return buildProductPage(req, res, {
        status: 400,
        notice: 'error',
        reviewDraft: {
          rating: req.body.rating,
          body: req.body.body,
          name: req.body.name,
          message: result.error,
        },
      });
    }

    const flag = result.status === 'approved' ? 'ok' : 'pritje';
    return res.redirect(303, `/produkt/${raw.slug}?vleresim=${flag}#vleresime`);
  })
);

/**
 * Render one product page. Shared by the GET and by a failed review POST, so a
 * rejected review comes back to the same page with the text still in it rather
 * than to an error screen.
 *
 * `notice` is what the page says above the review form after a submission
 * (`ok`, `pritje`) or a failure (`error` with a message).
 */
function buildProductPage(req, res, { notice = '', reviewDraft = null, status = 200 } = {}) {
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

  const shopper = shopperFor(req);
  const reviewData = store.forProduct(product.id);

  return sendPage(req, res, {
    status,
    title: product.name,
    description:
      [product.brand, product.categoryName, product.warranty && `Garancioni: ${product.warranty}`]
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
        reviews: reviewData.reviews,
        reviewCount: reviewData.count,
        reviewAvg: reviewData.average,
        reviewNotice: notice,
        reviewDraft,
        csrfToken: csrf.issue(),
        shopper,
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
      /* No offer at all when there is no price: an Offer with price 0 tells
         Google the item is free, which is worse than telling it nothing. */
      offers:
        Number(product.price) > 0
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
}

router.get('/produkt/:slug', (req, res) => {
  const flag = String(req.query.vleresim || '');
  const notice =
    flag === 'ok' || flag === 'pritje' || flag === 'error'
      ? flag
      : '';
  return buildProductPage(req, res, { notice });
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
      .checkout({ locale: ctx.locale, branches, shopper, csrf: shopperCsrf(req) })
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

    /* The order is placed while the shopper is signed in, so the form carries
       the customer session's own token. Without this check any page on the
       internet could place an order as whoever's cookie the browser sent, and
       the only thing standing in the way was a rate limit. */
    if (!security.safeEqual(req.body._csrf, shopperCsrf(req))) {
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
            error: 'Sesioni skadoi. Rifreskoni faqen dhe provoni përsëri.',
            shopper,
            csrf: shopperCsrf(req),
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
            shopper,
            csrf: shopperCsrf(req),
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
  sendPage(req, res, {
    title: 'Porosia u regjistrua',
    description: ctx.settings.tagline,
    noIndex: true,
    body: cartViews.orderPlaced({ locale: ctx.locale, order }).toString(),
  });
});

/* -------------------------------------------------------------- contact */

/**
 * Seed for the contact form: "asking about <product>" and a line naming it.
 *
 * Returns an empty object for anything that is not a product slug, so a link
 * with a junk `?produkt=` behaves like a plain contact page.
 */
function contactPrefill(slug, locale) {
  const clean = String(slug || '').trim();
  if (!clean) return {};
  const product = store.getProduct(clean);
  if (!product) return {};
  const name =
    (locale === 'en' && product.nameEn) || (locale === 'de' && product.nameDe) || product.name || '';
  const ask = {
    sq: `Përshëndetje, dëshiroj çmimin për «${name}».`,
    en: `Hello, I would like the price for "${name}".`,
    de: `Hallo, ich möchte den Preis für „${name}" erfahren.`,
  }[locale] || '';
  return { subject: name, message: ask };
}

router.get('/kontakt', (req, res) => {
  const ctx = pageContext(req);
  const sent = req.query.derguar === '1';
  /* Arriving from a product page means the visitor wants to ask about that
     product. Seeding the subject and message saves them from describing what
     they are looking at, and the slug is looked up rather than echoed so the
     query string cannot put arbitrary text into the form. */
  const values = contactPrefill(req.query.produkt, ctx.locale);
  sendPage(req, res, {
    title: 'Kontakt',
    description: ctx.settings.tagline,
    body: pages
      .contact({ locale: ctx.locale, settings: ctx.settings, sent, error: null, values })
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

module.exports = router;
