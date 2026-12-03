'use strict';

/**
 * Storefront pages. Each function returns the <main> content; `layout()` wraps it.
 */

const { html, raw, formatPrice, qs, telHref, telDisplay, waHref, isDialable } = require('./helpers');
const { icon } = require('./icons');
const { t } = require('../i18n');
const { branchHelper } = require('./consent');
const { thumbFor } = require('../image');
const c = require('./components');

const SORT_LABELS = (locale) => [
  { value: 'newest', label: t(locale, 'filters.sort.newest') },
  { value: 'priceAsc', label: t(locale, 'filters.sort.priceAsc') },
  { value: 'priceDesc', label: t(locale, 'filters.sort.priceDesc') },
  { value: 'name', label: t(locale, 'filters.sort.name') },
];

/* ------------------------------------------------------------------ home */

function home({ locale, categories, featured, latest, stats }) {
  const suffix = c.langSuffix(locale);
  return html`
    <section class="hero">
      <div class="container hero-grid">
        <div>
          <span class="kicker"><span class="dot"></span>${t(locale, 'home.hero.kicker')}</span>
          <h1>${t(locale, 'home.hero.title').split(' ').slice(0, 2).join(' ')}
            <span class="accent">${t(locale, 'home.hero.title').split(' ').slice(2).join(' ')}</span>
          </h1>
          <p class="lead">${t(locale, 'home.hero.text')}</p>
          <div class="hero-actions">
            <a class="btn btn-lg btn-white" href="/produkte${suffix}">
              ${t(locale, 'home.hero.cta')} ${raw(icon('arrowRight', { size: 18 }))}
            </a>
            <a class="btn btn-lg btn-light" href="#kategorite">${t(locale, 'home.hero.cta2')}</a>
          </div>
        </div>

        <div class="hero-art">
          <div class="hero-card">
            <span class="ic">${raw(icon('shield', { size: 21 }))}</span>
            <div>
              <strong>${t(locale, 'home.trust.warranty.title')}</strong>
              <span>${t(locale, 'home.trust.warranty.text')}</span>
            </div>
          </div>
          <div class="hero-card">
            <span class="ic">${raw(icon('truck', { size: 21 }))}</span>
            <div>
              <strong>${t(locale, 'home.trust.delivery.title')}</strong>
              <span>${t(locale, 'home.trust.delivery.text')}</span>
            </div>
          </div>
          <div class="hero-stats">
            <div class="hero-stat"><b>${stats.products}</b><span>${t(locale, 'home.stat.products')}</span></div>
            <div class="hero-stat"><b>${stats.categories}</b><span>${t(locale, 'home.stat.categories')}</span></div>
            <div class="hero-stat"><b>${stats.brands}</b><span>${t(locale, 'home.stat.brands')}</span></div>
          </div>
        </div>
      </div>
    </section>

    <section class="section" id="kategorite">
      <div class="container">
        <div class="section-head">
          <div>
            <h2>${t(locale, 'home.categories.title')}</h2>
            <p>${t(locale, 'home.categories.sub')}</p>
          </div>
          <a class="link" href="/produkte${suffix}">${t(locale, 'common.all')} ${raw(icon('arrowRight', { size: 15 }))}</a>
        </div>
        ${c.categoryGrid(categories, locale)}
      </div>
    </section>

    ${featured.length
      ? html`
        <section class="section section-alt">
          <div class="container">
            <div class="section-head">
              <div>
                <h2>${t(locale, 'home.featured.title')}</h2>
                <p>${t(locale, 'home.featured.sub')}</p>
              </div>
              <a class="link" href="/produkte${suffix}">${t(locale, 'common.all')} ${raw(icon('arrowRight', { size: 15 }))}</a>
            </div>
            ${c.productGrid(featured, locale)}
          </div>
        </section>
      `
      : ''}

    <section class="section">
      <div class="container">
        ${c.trustSection(locale)}
      </div>
    </section>

    ${latest.length
      ? html`
        <section class="section pt-0">
          <div class="container">
            <div class="section-head">
              <div>
                <h2>${locale === 'de' ? 'Neu im Sortiment' : locale === 'en' ? 'New arrivals' : 'Të rejat'}</h2>
                <p>${locale === 'de' ? 'Zuletzt hinzugefügte Produkte.' : locale === 'en' ? 'The latest products added to our catalogue.' : 'Produktet e fundit të shtuara në katalog.'}</p>
              </div>
              <a class="link" href="/produkte${suffix}${suffix ? '&' : '?'}sort=newest">
                ${t(locale, 'common.all')} ${raw(icon('arrowRight', { size: 15 }))}
              </a>
            </div>
            ${c.productGrid(latest, locale)}
          </div>
        </section>
      `
      : ''}
  `;
}

/* ---------------------------------------------------------------- catalog */

function catalog({ locale, categories, list, activeCategory, q, sort, inStock = false, basePath, params }) {
  const suffix = c.langSuffix(locale);
  const chips = [
    {
      label: t(locale, 'common.all'),
      href: `/produkte${qs({ ...params, category: undefined, page: undefined })}`,
      active: !activeCategory,
      count: undefined,
    },
    ...categories.map((cat) => ({
      label: c.localizedName(cat, locale),
      href: `/produkte${qs({ ...params, category: cat.slug, page: undefined })}`,
      active: activeCategory === cat.slug,
      count: cat.count,
    })),
  ];

  const heading = activeCategory
    ? c.localizedName(categories.find((cat) => cat.slug === activeCategory) || {}, locale)
    : t(locale, 'cat.all.title');

  const crumbs = [
    { label: t(locale, 'nav.home'), href: `/${suffix}` },
    { label: t(locale, 'nav.products'), href: `/produkte${suffix}` },
  ];
  if (activeCategory) crumbs.push({ label: heading });

  return html`
    ${c.pageHead({
      locale,
      title: heading,
      subtitle: q
        ? `${t(locale, 'common.results')}: “${q}”`
        : activeCategory
        ? (categories.find((cat) => cat.slug === activeCategory) || {}).description || ''
        : '',
      crumbs,
    })}
    <section class="section pt-0">
      <div class="container">
        <h2 class="sr-only">${t(locale, 'home.hero.cta')}</h2>
        ${c.catalogSearch({ locale, q, params, basePath })}
        ${c.toolbar({
          locale,
          total: list.total,
          sort,
          sortOptions: SORT_LABELS(locale),
          chips,
          inStock,
          basePath,
          params,
        })}
        <div data-catalog>
          <p class="catalog-count" data-catalog-count-wrap hidden>
            <strong data-catalog-count>${list.items.length}</strong>
            <span class="sr-only">${t(locale, 'common.results')}</span>
          </p>
          ${c.productGrid(list.items, locale)}
          <p class="empty-state" data-catalog-empty hidden>${t(locale, 'common.noResults')}</p>
        </div>
        ${c.pagination({
          page: list.page,
          pages: list.pages,
          basePath,
          params,
          locale,
        })}
      </div>
    </section>
  `;
}

/* --------------------------------------------------------------- product */

function productDetail({ locale, settings, product, related, categories }) {
  const suffix = c.langSuffix(locale);
  const name = c.localizedName(product, locale);
  const price = formatPrice(product.price, product.currency);
  const oldPrice = formatPrice(product.oldPrice, product.currency);
  const hasDiscount = oldPrice && product.price && product.oldPrice > product.price;
  const category = categories.find((cat) => cat.id === product.categoryId);
  const categoryHref = category ? `/kategoria/${category.slug}${suffix}` : `/produkte${suffix}`;

  const crumbs = [
    { label: t(locale, 'nav.home'), href: `/${suffix}` },
    { label: category ? c.localizedName(category, locale) : t(locale, 'nav.products'), href: categoryHref },
    { label: name },
  ];

  const waText = `${name} — ${price || ''}`;
  const wa = isDialable(settings.whatsapp) ? waHref(settings.whatsapp, waText) : '';

  // A buyer looking at a product wants to know they can collect it, and from
  // where. Only branches that name a place are worth listing.
  const pickupLocations = (Array.isArray(settings.locations) ? settings.locations : []).filter(
    (loc) => loc && (loc.name || loc.address)
  );

  const stockText =
    product.stock === 'out'
      ? t(locale, 'common.outOfStock')
      : product.stock === 'low'
      ? locale === 'de' ? 'Wenig auf Lager' : locale === 'en' ? 'Low stock' : 'Stok i ulët'
      : t(locale, 'common.inStock');

  return html`
    <div class="container">
      ${raw('<div class="pt-22">')}
      ${c.breadcrumb(crumbs)}
      ${raw('</div>')}

      <div class="detail">
        <div class="gallery" data-gallery data-count="${product.images.length}">
          <div class="gallery-main" data-gallery-main>
            ${product.images.length
              ? html`<img src="${product.images[0]}" alt="${name}" width="700" height="700"
                          fetchpriority="high" decoding="async" data-gallery-image>`
              : html`<span class="placeholder">${raw(icon('image', { size: 64, stroke: 1.1 }))}</span>`}
            ${product.images.length
              ? html`
                <span class="zoom-hint" data-zoom-hint
                      data-label-zoom="${t(locale, 'gallery.zoom')}"
                      data-label-unlock="${t(locale, 'gallery.zoomOff')}">
                  ${raw(icon('search', { size: 13 }))} ${t(locale, 'gallery.zoom')}
                </span>`
              : ''}
            ${product.images.length > 1
              ? html`
                <button type="button" class="gallery-nav prev" data-gallery-prev
                        aria-label="${t(locale, 'gallery.prev')}">
                  ${raw(icon('arrowLeft', { size: 22 }))}
                </button>
                <button type="button" class="gallery-nav next" data-gallery-next
                        aria-label="${t(locale, 'gallery.next')}">
                  ${raw(icon('arrowRight', { size: 22 }))}
                </button>
                <span class="gallery-count" data-gallery-count aria-hidden="true">1 / ${product.images.length}</span>
              `
              : ''}
          </div>
          ${product.images.length > 1
            ? html`
              <div class="thumbs" role="tablist" aria-label="${name}">
                ${product.images.map(
                  (src, index) => html`
                    <button type="button" class="thumb" data-thumb="${src}"
                            role="tab" aria-selected="${index === 0 ? 'true' : 'false'}"
                            aria-current="${index === 0 ? 'true' : 'false'}"
                            aria-label="${name} — ${t(locale, 'common.image')} ${index + 1}">
                      <img src="${thumbFor(src)}" alt="" width="96" height="96"
                           loading="lazy" decoding="async">
                    </button>
                  `
                )}
              </div>
            `
            : ''}
        </div>

        <div class="detail-info">
          <div class="row">
            ${product.brand ? html`<span class="tag tag-brand">${product.brand}</span>` : ''}
            ${category ? html`<a class="tag" href="${categoryHref}">${c.localizedName(category, locale)}</a>` : ''}
          </div>

          <h1>${name}</h1>

          <div class="row">
            <span class="stock-pill ${product.stock === 'out' ? 'out' : product.stock === 'low' ? 'low' : ''}">
              <span class="dot"></span>${stockText}
            </span>
            ${product.warranty
              ? html`<span class="tag tag-ok">${raw(icon('shield', { size: 13 }))} ${t(locale, 'common.warranty')}: ${product.warranty}</span>`
              : ''}
          </div>

          <div class="price-block">
            ${price
              ? html`<span class="price">${price}</span>`
              : html`<span class="price price-lg">${locale === 'de' ? 'Preis auf Anfrage' : locale === 'en' ? 'Price on request' : 'Çmim me kërkesë'}</span>`}
            ${hasDiscount ? html`<span class="price-old">${oldPrice}</span>` : ''}
            <span class="vat">${locale === 'de' ? 'inkl. MwSt.' : locale === 'en' ? 'incl. VAT' : 'përfshirë TVSH'}</span>
          </div>

          ${product.description ? html`<p class="muted mt-4">${product.description}</p>` : ''}

          <div class="detail-actions">
            ${product.stock === 'out'
              ? html`<button class="btn btn-lg" type="button" disabled>${t(locale, 'cart.outOfStock')}</button>`
              : html`<button class="btn btn-lg" type="button"
                        data-add-to-cart
                        data-id="${product.id}"
                        data-name="${product.name}"
                        data-price="${product.price || 0}"
                        data-image="${(product.images || [])[0] || ''}">
                    ${raw(icon('cart', { size: 18 }))} ${t(locale, 'cart.add')}
                  </button>`}
            ${isDialable(settings.phone)
              ? html`<a class="btn btn-lg btn-ghost" href="${telHref(settings.phone)}">${raw(icon('phone', { size: 18 }))} ${t(locale, 'common.callUs')}\u00A0${telDisplay(settings.phone)}</a>`
              : ''}
            ${wa ? html`<a class="btn btn-lg btn-ghost" href="${wa}" target="_blank" rel="noopener noreferrer">${raw(icon('whatsapp', { size: 18 }))} ${t(locale, 'common.whatsapp')}</a>` : ''}
          </div>

          ${pickupLocations.length
            ? html`
              <div class="pickup">
                <div class="pickup-title">${raw(icon('pin', { size: 15 }))} ${t(locale, 'product.pickup')}</div>
                <ul class="pickup-list">
                  ${pickupLocations.map(
                    (loc) => html`
                      <li>
                        <b>${loc.name}</b>
                        ${loc.address ? html`<span class="muted"> — ${loc.address}</span>` : ''}
                        ${loc.hours ? html`<div class="tiny muted">${t(locale, 'contact.hours')}: ${loc.hours}</div>` : ''}
                        ${loc.address
                          ? html`<a class="link tiny"
                                   href="${mapLink(loc)}"
                                   target="_blank" rel="noopener noreferrer">${raw(icon('pin', { size: 13 }))} ${t(locale, 'product.showOnMap')}</a>`
                          : ''}
                      </li>
                    `
                  )}
                </ul>
                <a class="link" href="/kontakt${suffix}">${t(locale, 'product.allStores')} ${raw(icon('arrowRight', { size: 14 }))}</a>
              </div>`
            : ''}

          ${product.specs.length || product.barcode
            ? html`
              <div class="panel mt-24">
                <div class="panel-title">${raw(icon('sliders', { size: 17 }))} ${t(locale, 'product.specs')}</div>
                <table class="spec-table">
                  <tbody>
                    ${product.specs.map(
                      (spec) => html`<tr><th>${spec.label}</th><td>${spec.value}</td></tr>`
                    )}
                    ${product.barcode
                      ? html`<tr><th>${t(locale, 'common.barcode')}</th><td class="mono">${product.barcode}</td></tr>`
                      : ''}
                  </tbody>
                </table>
              </div>
            `
            : ''}

          <div class="contact-panel mt-20">
            <h2 class="contact-panel-title">${t(locale, 'product.contactTitle')}</h2>
            <p>${t(locale, 'product.contactText')}</p>
            <div class="row">
              <a class="btn btn-white" href="/kontakt${suffix}">${t(locale, 'nav.contact')}</a>

            </div>
          </div>
        </div>
      </div>
    </div>

    ${related.length
      ? html`
        <section class="section section-alt">
          <div class="container">
            <div class="section-head"><div><h2>${t(locale, 'product.related')}</h2></div></div>
            ${c.productGrid(related, locale)}
          </div>
        </section>
      `
      : ''}
  `;
}

/* --------------------------------------------------------------- contact */

/**
 * A Google Maps search URL for a branch.
 *
 * Search rather than a pinned coordinate: the shop's address is a street
 * address a visitor would type themselves, and a search resolves it even if the
 * pin were slightly off. It also works with no API key, which the embedded map
 * below relies on too.
 */
function mapQuery(loc) {
  return encodeURIComponent(`${loc.name || ''} ${loc.address || ''}`.trim());
}

function mapLink(loc) {
  return `https://www.google.com/maps/search/?api=1&query=${mapQuery(loc)}`;
}

/**
 * A map on the page itself, so a visitor sees where the shop is without
 * leaving. Google's embed endpoint takes a `q=` search and returns a full map
 * for it, so no API key is needed for this.
 *
 * The iframe is lazy-loaded and has a fixed aspect ratio: it sits below the
 * fold on the contact page, and a map that loads eagerly would compete with the
 * photos for bandwidth on a phone.
 */
function mapEmbed(loc, locale) {
  const label = t(locale, 'contact.mapLabel');
  return html`
    <div class="location-map-frame">
      <iframe
        src="https://maps.google.com/maps?q=${mapQuery(loc)}&output=embed&hl=${locale}"
        title="${label}"
        loading="lazy"
        referrerpolicy="no-referrer-when-downgrade"
        allowfullscreen></iframe>
    </div>`;
}

function contact({ locale, settings, sent, error, values = {} }) {
  /* Re-render what the visitor typed when their message is rejected. Wiping the
     form on a validation error means retyping a paragraph because one character
     was wrong, which is how people give up and phone instead. Textarea content
     is escaped by the template like any other value. */
  const kept = (field) => String(values[field] || '');
  // Only locations that name a place are worth showing; an empty row added in
  // the admin panel must not render an empty card.
  const locations = (Array.isArray(settings.locations) ? settings.locations : []).filter(
    (loc) => loc && (loc.name || loc.address)
  );
  const suffix = c.langSuffix(locale);
  return html`
    ${c.pageHead({
      locale,
      title: t(locale, 'contact.title'),
      subtitle: t(locale, 'contact.sub'),
      crumbs: [{ label: t(locale, 'nav.home'), href: `/${suffix}` }, { label: t(locale, 'nav.contact') }],
    })}
    <section class="section pt-28">
      <div class="container">
        <div class="form-grid">
          <div class="card-box">
            <div class="card-box-head"><h2>${t(locale, 'contact.message')}</h2></div>
            <div class="card-box-body">
              ${sent ? html`<div class="alert alert-ok">${raw(icon('check', { size: 18 }))} ${t(locale, 'contact.sent')}</div>` : ''}
              ${error ? html`<div class="alert alert-err">${raw(icon('alert', { size: 18 }))} ${error}</div>` : ''}
              <form method="post" action="/kontakt">
                <input type="hidden" name="_csrf" value="${settings.__csrf || ''}">
                <input type="hidden" name="locale" value="${locale}">
                <input class="hp-field" type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true" value="">
                <div class="field-row">
                  <div class="field">
                    <label for="c-name">${t(locale, 'contact.name')} *</label>
                    <input class="input" id="c-name" name="name" type="text" required maxlength="80"
                       autocomplete="name" value="${kept('name')}">
                  </div>
                  <div class="field">
                    <label for="c-email">${t(locale, 'contact.email')}</label>
                    <input class="input" id="c-email" name="email" type="email" maxlength="120"
                       autocomplete="email" value="${kept('email')}">
                  </div>
                </div>
                <div class="field-row">
                  <div class="field">
                    <label for="c-phone">${t(locale, 'contact.phone')}</label>
                    <input class="input" id="c-phone" name="phone" type="tel" maxlength="40"
                       autocomplete="tel" value="${kept('phone')}">
                  </div>
                  <div class="field">
                    <label for="c-subject">${t(locale, 'contact.subject')}</label>
                    <input class="input" id="c-subject" name="subject" type="text" maxlength="120"
                       value="${kept('subject')}">
                  </div>
                </div>
                <div class="field">
                  <label for="c-message">${t(locale, 'contact.message')} *</label>
                  <textarea class="textarea" id="c-message" name="message" required maxlength="2000"
                            rows="6">${kept('message')}</textarea>
                </div>
                <button class="btn" type="submit">${t(locale, 'contact.send')} ${raw(icon('arrowRight', { size: 17 }))}</button>
              </form>
            </div>
          </div>

          <div class="stack-14">
            ${isDialable(settings.phone)
              ? html`
                <a class="panel row-mid" href="${telHref(settings.phone)}">
                  <span class="ic-tile">${raw(icon('phone', { size: 19 }))}</span>
                  <div><div class="tiny muted">${t(locale, 'contact.phone')}</div><b>${telDisplay(settings.phone)}</b></div>
                </a>`
              : ''}
            ${isDialable(settings.whatsapp)
              ? html`
                <a class="panel row-mid" href="${waHref(settings.whatsapp)}" target="_blank" rel="noopener noreferrer">
                  <span class="ic-tile ok">${raw(icon('whatsapp', { size: 19 }))}</span>
                  <div><div class="tiny muted">WhatsApp</div><b>${settings.whatsapp}</b></div>
                </a>`
              : ''}
            ${settings.address
              ? html`
                <div class="panel row-mid">
                  <span class="ic-tile">${raw(icon('pin', { size: 19 }))}</span>
                  <div><div class="tiny muted">${t(locale, 'contact.address')}</div><b>${settings.address}</b></div>
                </div>`
              : ''}
            ${settings.hours
              ? html`
                <div class="panel row-mid">
                  <span class="ic-tile">${raw(icon('clock', { size: 19 }))}</span>
                  <div><div class="tiny muted">${t(locale, 'contact.hours')}</div><b>${settings.hours}</b></div>
                </div>`
              : ''}
          </div>

          ${locations.length
            ? html`
              <div class="locations">
                <h2 class="locations-title">${t(locale, 'contact.locations')}</h2>
                ${settings.branchHelper
                  ? branchHelper({ locale, locations })
                  : ''}
                <div class="locations-grid">
                  ${locations.map(
                    (loc, i) => html`
                      <article class="location">
                        <div class="location-head">
                          <span class="ic-tile">${raw(icon('pin', { size: 18 }))}</span>
                          <div>
                            <b>${loc.name}</b>
                            <div class="tiny muted">${t(locale, 'contact.location')} ${i + 1}</div>
                          </div>
                        </div>
                        <dl class="location-list">
                          ${loc.address
                            ? html`<div><dt>${t(locale, 'contact.address')}</dt><dd>${loc.address}</dd></div>`
                            : ''}
                          ${loc.phone
                            ? html`<div><dt>${t(locale, 'contact.phone')}</dt>
                                <dd><a href="${telHref(loc.phone)}">${telDisplay(loc.phone)}</a></dd></div>`
                            : ''}
                          ${loc.hours
                            ? html`<div><dt>${t(locale, 'contact.hours')}</dt><dd>${loc.hours}</dd></div>`
                            : ''}
                        </dl>
                        ${loc.address
                          ? html`
                            ${mapEmbed(loc, locale)}
                            <a class="btn btn-ghost location-map"
                               href="${mapLink(loc)}"
                               target="_blank" rel="noopener noreferrer">
                              ${raw(icon('pin', { size: 15 }))} ${t(locale, 'contact.directions')}
                            </a>`
                          : ''}
                      </article>
                    `
                  )}
                </div>
              </div>`
            : ''}
        </div>
      </div>
    </section>
  `;
}

/* ----------------------------------------------------------------- about */

function about({ locale, settings, stats }) {
  const suffix = c.langSuffix(locale);
  const bodyText =
    (locale === 'en' && settings.aboutEn) ||
    (locale === 'de' && settings.aboutDe) ||
    settings.aboutSq ||
    t(locale, 'about.body');

  return html`
    ${c.pageHead({
      locale,
      title: t(locale, 'about.title'),
      crumbs: [{ label: t(locale, 'nav.home'), href: `/${suffix}` }, { label: t(locale, 'nav.about') }],
    })}
    <section class="section">
      <div class="container">
        <div class="about-grid">
          <div class="stack-lg">
            ${bodyText.split('\n\n').filter(Boolean).map((paragraph) => html`<p class="lead-text">${paragraph}</p>`)}
          </div>
          <div class="stat-grid stat-grid-2">
            <div class="stat"><span class="ic">${raw(icon('box', { size: 19 }))}</span><div><b>${stats.products}</b><span>${t(locale, 'home.stat.products')}</span></div></div>
            <div class="stat"><span class="ic">${raw(icon('grid', { size: 19 }))}</span><div><b>${stats.categories}</b><span>${t(locale, 'home.stat.categories')}</span></div></div>
            <div class="stat"><span class="ic">${raw(icon('tag', { size: 19 }))}</span><div><b>${stats.brands}</b><span>${t(locale, 'home.stat.brands')}</span></div></div>
            <div class="stat"><span class="ic">${raw(icon('star', { size: 19 }))}</span><div><b>${settings.statsYears}</b><span>${t(locale, 'home.stat.years')}</span></div></div>
          </div>
        </div>
        <div class="mt-44">
          <h2 class="mb-18">${locale === 'de' ? 'Warum SharriTech' : locale === 'en' ? 'Why SharriTech' : 'Pse SharriTech'}</h2>
          ${c.trustSection(locale)}
        </div>
      </div>
    </section>
  `;
}

/* ------------------------------------------------------------------- 404 */

function notFound({ locale }) {
  const suffix = c.langSuffix(locale);
  return html`
    <section class="section">
      <div class="container text-center w-max-560">
        <div class="text-brand">${raw(icon('alert', { size: 46, stroke: 1.3 }))}</div>
        <h1 class="mt-10">404</h1>
        <p class="muted mb-24">
          ${locale === 'de' ? 'Diese Seite existiert nicht mehr.' : locale === 'en' ? 'This page no longer exists.' : 'Kjo faqe nuk ekziston më.'}
        </p>
        <div class="row center">
          <a class="btn" href="/${suffix}">${t(locale, 'nav.home')}</a>
          <a class="btn btn-ghost" href="/produkte${suffix}">${t(locale, 'nav.products')}</a>
        </div>
      </div>
    </section>
  `;
}

module.exports = { home, catalog, productDetail, contact, about, notFound, SORT_LABELS };
