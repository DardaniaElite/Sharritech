'use strict';

/**
 * Storefront pages. Each function returns the <main> content; `layout()` wraps it.
 */

const { html, raw, formatPrice, qs, telHref, telDisplay, waHref, isDialable, localeHref } = require('./helpers');
const { icon, iconPath } = require('./icons');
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
    ${/*
      Search-led hero.

      The first thing a person does in a shop is look for the thing they came
      for, so the search field is the biggest element on the page and it sits
      above everything else. The product group underneath is cut out on a
      transparent background, so it reads as a shelf of goods rather than a
      decorated banner, and the trust line answers the two questions that stop
      people buying online here: delivery, and whether the shop is real.
    */ ''}
    <section class="hero">
      <div class="container hero-inner">
        <span class="kicker"><span class="dot"></span>${t(locale, 'home.hero.kicker')}</span>
        <h1>${t(locale, 'home.hero.title').split(' ').slice(0, 2).join(' ')}
          <span class="accent">${t(locale, 'home.hero.title').split(' ').slice(2).join(' ')}</span>
        </h1>

        <form class="hero-search" action="/produkte" method="get" role="search">
          ${raw(icon('search', { size: 20 }))}
          <input type="search" name="q" placeholder="${t(locale, 'nav.search')}"
                 aria-label="${t(locale, 'nav.search')}" autocomplete="off">
          ${locale !== 'sq' ? html`<input type="hidden" name="lang" value="${locale}">` : ''}
          <button class="btn hero-search-btn" type="submit">${t(locale, 'nav.searchAction')}</button>
        </form>

        <div class="hero-chips">
          ${(categories || []).slice(0, 6).map((cat) => {
            const name = locale === 'en' && cat.nameEn ? cat.nameEn : locale === 'de' && cat.nameDe ? cat.nameDe : cat.name;
            return html`<a class="chip" href="${localeHref(`/kategoria/${cat.slug}`, locale)}">${name}</a>`;
          })}
        </div>

        <img class="hero-products" src="/hero-products.webp" width="1250" height="250"
             alt="${t(locale, 'home.hero.alt')}" fetchpriority="high" decoding="async">

        <div class="hero-trust">
          <span>${raw(icon('truck', { size: 16 }))} ${t(locale, 'home.trust.delivery.title')}</span>
          <span>${raw(icon('shield', { size: 16 }))} ${t(locale, 'home.trust.warranty.title')}</span>
          <span>${raw(icon('store', { size: 16 }))} ${t(locale, 'home.trust.shop')}</span>
        </div>

        ${/* Real counts, not marketing numbers: they are read from the catalogue
            on every render, so they can never drift from what is actually sold. */ ''}
        <div class="hero-counts">
          <span><b>${stats.products}</b> ${t(locale, 'home.stat.products')}</span>
          <span><b>${stats.categories}</b> ${t(locale, 'home.stat.categories')}</span>
          <span><b>${stats.brands}</b> ${t(locale, 'home.stat.brands')}</span>
        </div>
      </div>
    </section>

    ${/*
      Recommended for you.
      A product recommendation section with horizontal category tabs. The active
      tab uses orange text and an orange underline. Clicking a tab updates the
      displayed products via client-side filtering of the server-rendered grid.
    */ ''}
    ${featured.length
      ? html`
        <section class="section pt-0" id="rekonomuar">
          <div class="container">
            <div class="section-head">
              <div>
                <h2>${t(locale, 'home.rec.title')}</h2>
                <p>${t(locale, 'home.rec.sub')}</p>
              </div>
            </div>
            <div class="rec-tabs" role="tablist" aria-label="${t(locale, 'home.rec.title')}">
              <button type="button" class="rec-tab active" data-rec-tab="all"
                      role="tab" aria-selected="true">${t(locale, 'home.rec.tabs.all')}</button>
              ${(categories || []).slice(0, 8).map((cat) => {
                const name = locale === 'en' && cat.nameEn ? cat.nameEn : locale === 'de' && cat.nameDe ? cat.nameDe : cat.name;
                return html`<button type="button" class="rec-tab" data-rec-tab="${cat.slug}"
                          role="tab" aria-selected="false">${name}</button>`;
              })}
            </div>
            <div data-rec-grid data-products='${JSON.stringify(featured.map((p) => ({ id: p.id, slug: p.slug, name: c.localizedName(p, locale), image: p.image, price: p.price, oldPrice: p.oldPrice, currency: p.currency, brand: p.brand, categoryName: p.categoryName, categoryId: p.categoryId, warranty: p.warranty, stock: p.stock, featured: p.featured })))}>
              ${c.productGrid(featured, locale)}
            </div>
          </div>
        </section>
      `
      : ''}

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

function catalog({ locale, categories, list, activeCategory, q, sort, inStock = false, basePath, params, priceRange = { min: null, max: null }, brands = [], activeBrands = [], priceMin = null, priceMax = null }) {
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
        <button type="button" class="filter-toggle-btn" data-filter-toggle
                aria-label="${t(locale, 'filters.title')}">
          ${raw(icon('sliders', { size: 16 }))} ${t(locale, 'filters.filterButton')}
        </button>
        <div class="filter-sidebar-backdrop" data-filter-backdrop hidden></div>
        <div class="catalog-layout">
          ${c.filterSidebar({
            locale,
            basePath,
            params,
            brands,
            priceRange,
            activeBrands,
            inStock,
            priceMin,
            priceMax,
          })}
          <div class="catalog-main">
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
        </div>
      </div>
    </section>
  `;
}

/* --------------------------------------------------------------- product */

/**
 * Share menu.
 *
 * A single button that guesses is worse than a short list of real choices: the
 * visitor knows whether they want to send this to a friend on WhatsApp, post it,
 * or paste it into a message. Nothing here loads a third-party script or opens a
 * network request until the visitor picks something.
 *
 * The device's own share sheet is still the first option where the browser has
 * one (phones), because it reaches every app installed there.
 */
function shareMenu({ url, text, locale }) {
  const copy = {
    sq: {
      share: 'Ndarje',
      native: 'Ndarje…',
      whatsapp: 'WhatsApp',
      facebook: 'Facebook',
      x: 'X',
      mail: 'Email',
      copy: 'Kopjo linkun',
      copied: 'Linku u kopjua',
      label: 'Ndaj produktin',
      mailSubject: 'Shiko këtë produkt',
    },
    en: {
      share: 'Share',
      native: 'Share…',
      whatsapp: 'WhatsApp',
      facebook: 'Facebook',
      x: 'X',
      mail: 'Email',
      copy: 'Copy link',
      copied: 'Link copied',
      label: 'Share this product',
      mailSubject: 'Take a look at this',
    },
    de: {
      share: 'Teilen',
      native: 'Teilen…',
      whatsapp: 'WhatsApp',
      facebook: 'Facebook',
      x: 'X',
      mail: 'E-Mail',
      copy: 'Link kopieren',
      copied: 'Link kopiert',
      label: 'Dieses Produkt teilen',
      mailSubject: 'Schauen Sie sich das an',
    },
  }[locale] || null;
  const t2 = copy || {
    share: 'Ndarje', native: 'Ndarje…', whatsapp: 'WhatsApp', facebook: 'Facebook',
    x: 'X', mail: 'Email', copy: 'Kopjo linkun', copied: 'Linku u kopjua',
    label: 'Ndaj produktin', mailSubject: 'Shiko këtë produkt',
  };

  /* The address is not known at render time on a static host, so the social
     links carry a template with __URL__ in it and js/site.js fills in the
     absolute address when the menu opens. No-JS visitors simply get a menu of
     links that goes to each service's own page rather than a broken one. */
  const encodedText = encodeURIComponent(text);
  const item = (template, iconName, label) =>
    html`<li>
      <a class="share-item" href="${template.replace('__URL__', encodeURIComponent(url))}"
         data-share-href="${template}" role="menuitem"
         rel="noopener noreferrer" target="_blank">
        ${raw(icon(iconName, { size: 16 }))}
        <span>${label}</span>
      </a>
    </li>`;

  return html`
    <div class="share-wrap" data-share-menu>
      <button class="tool-btn" type="button" data-share-open
              aria-expanded="false" aria-haspopup="true"
              data-share-url="${url}" data-share-text="${text}"
              data-share-copied="${t2.copied}"
              title="${t2.label}" aria-label="${t2.label}">
        ${raw(icon('share', { size: 17 }))}
        <span>${t2.share}</span>
      </button>
      <ul class="share-menu" data-share-list hidden role="menu" aria-label="${t2.label}">
        <li data-share-native-item hidden>
          <button class="share-item" type="button" role="menuitem" data-share-native>
            ${raw(icon('share', { size: 16 }))}
            <span>${t2.native}</span>
          </button>
        </li>
        ${item(`https://wa.me/?text=${encodedText}%20__URL__`, 'whatsapp', t2.whatsapp)}
        ${item('https://www.facebook.com/sharer/sharer.php?u=__URL__', 'facebook', t2.facebook)}
        ${item(`https://x.com/intent/tweet?url=__URL__&text=${encodedText}`, 'twitter', t2.x)}
        ${item(`mailto:?subject=${encodeURIComponent(t2.mailSubject)}&body=${encodedText}%20__URL__`, 'mail', t2.mail)}
        <li>
          <button class="share-item" type="button" role="menuitem" data-share-copy
                  data-share-copied="${t2.copied}">
            ${raw(icon('link', { size: 16 }))}
            <span>${t2.copy}</span>
          </button>
        </li>
      </ul>
    </div>`;
}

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

  /* Reviews.
     A shop this size has no review table and inventing one would put fake stars
     on a real product. What it can honestly show is what it actually knows: the
     shop answers questions quickly and has a warranty. So the reviews tab
     carries a real, working "write a review" path that opens the contact form
     with the product already named, rather than five grey stars pretending to be
     an average. */
  const reviews = Array.isArray(product.reviews) ? product.reviews : [];
  const reviewCount = reviews.length;
  const reviewAvg = reviewCount
    ? reviews.reduce((sum, r) => sum + (Number(r.rating) || 0), 0) / reviewCount
    : 0;

  /* Share targets. Built from the product's own URL so a shared link lands on
     the product, not the shop front.

     The path is left relative on purpose. The static export rewrites paths (and
     the language suffix) per locale, and a visitor's own browser knows which
     address it is on — so js/site.js resolves this against window.location if
     the markup has no origin in front of it. That is one code path for the
     server and the published site alike, and it never shares a link that still
     carries a ?lang= query a static host cannot read. */
  const sharePath = `/produkt/${product.slug}${suffix}`;
  const shareUrl = settings.__origin ? `${settings.__origin}${sharePath}` : sharePath;
  const shareText = `${name}${price ? ` — ${price}` : ''}`;

  /* Which tab is open by default, and what each tab holds. */
  const hasSpecs = (product.specs && product.specs.length > 0) || Boolean(product.barcode);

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
          <div class="gallery-main" data-gallery-main
               data-label-close="${t(locale, 'gallery.zoomOff')}"
               data-label-zoomed="${t(locale, 'gallery.zoomed')}">
            ${product.images.length
              ? html`<img src="${product.images[0]}"${raw(c.cutoutClass(product.images[0]))} alt="${name}" width="700" height="700"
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
            ${product.spin && product.spin.length
              ? html`
                <div class="spin" data-spin data-frames="${product.spin.length}"
                     role="img" tabindex="0"
                     aria-label="${name} — ${t(locale, 'spin.label')}"
                     data-hint="${t(locale, 'spin.hint')}">
                  <div class="spin-strip" data-spin-strip>
                    ${product.spin.map(
                      (src, index) => html`<img src="${src}" alt="" width="700" height="700"
                           ${index === 0 ? raw('fetchpriority="high" decoding="async"') : raw('loading="lazy" decoding="async"')}>`
                    )}
                  </div>
                  <button type="button" class="spin-btn" data-spin-toggle
                          aria-pressed="false">${t(locale, 'spin.play')}</button>
                  <span class="spin-hint" data-spin-hint aria-hidden="true">${t(locale, 'spin.hint')}</span>
                </div>`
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
                      <img src="${thumbFor(src)}"${raw(c.cutoutClass(src))} alt="" width="96" height="96"
                           loading="lazy" decoding="async">
                    </button>
                  `
                )}
              </div>
            `
            : ''}
        </div>

        <div class="detail-info">
          <div class="row row-between">
            <div class="row">
              ${product.brand ? html`<span class="tag tag-brand">${product.brand}</span>` : ''}
              ${category ? html`<a class="tag" href="${categoryHref}">${c.localizedName(category, locale)}</a>` : ''}
            </div>
            <div class="detail-tools">
              <button class="tool-btn" type="button"
                      data-wish-toggle
                      data-id="${product.id}"
                      data-name="${name}"
                      data-image="${(product.images || [])[0] || ''}"
                      data-url="/produkt/${product.slug}${suffix}"
                      data-cutout="${c.isCutout((product.images || [])[0] || '') ? '1' : '0'}"
                      data-add-label="${t(locale, 'wishlist.add')}"
                      data-remove-label="${t(locale, 'wishlist.remove')}"
                      aria-pressed="false"
                      title="${t(locale, 'wishlist.add')}">
                ${raw(icon('heart', { size: 17 }))}
                <span>${t(locale, 'wishlist.add')}</span>
              </button>
              ${shareUrl ? shareMenu({ url: shareUrl, text: shareText, locale }) : ''}
              ${/* Compare is a toggle, not a link: it adds to a list kept in the
                   browser, and the list is what /krahaso reads. */ ''}
              <button class="tool-btn" type="button" data-compare-toggle
                      data-id="${product.id}"
                      data-name="${name}"
                      data-image="${(product.images || [])[0] || ''}"
                      data-url="/produkt/${product.slug}${suffix}"
                      data-price="${price || ''}"
                      data-brand="${product.brand || ''}"
                      data-category="${product.categoryName || ''}"
                      data-warranty="${product.warranty || ''}"
                      data-stock="${product.stock || ''}"
                      data-barcode="${product.barcode || ''}"
                      data-cutout="${c.isCutout((product.images || [])[0] || '') ? '1' : '0'}"
                      data-compare-url="/krahaso${suffix}"
                      aria-pressed="false"
                      data-add-label="${t(locale, 'product.compare')}"
                      data-remove-label="${locale === 'de' ? 'Nicht vergleichen' : locale === 'en' ? 'Remove from compare' : 'Hiqe nga krahasimi'}"
                      title="${t(locale, 'product.compare')}">
                ${raw(icon('compare', { size: 17 }))}
                <span>${t(locale, 'product.compare')}</span>
              </button>
            </div>
          </div>

          <h1>${name}</h1>

          ${/*
            Rating line.

            With no reviews yet it is an honest invitation, not an empty five-star
            badge: the star row only appears once there is something behind it,
            and until then the line is a link that jumps to the reviews tab.
          */ ''}
          <a class="rating-line" href="#reviews" data-jump-tab="reviews">
            ${reviewCount
              ? html`<span class="stars" aria-hidden="true">
                  ${[1, 2, 3, 4, 5].map(
                    (n) => raw(
                      `<svg width="14" height="14" viewBox="0 0 24 24" fill="${
                        n <= Math.round(reviewAvg) ? 'currentColor' : 'none'
                      }" stroke="currentColor" stroke-width="1.6" aria-hidden="true">${iconPath('star')}</svg>`
                    )
                  )}
                </span>
                <b>${reviewAvg.toFixed(1)}</b>
                <span class="muted">(${reviewCount} ${t(locale, 'reviews.count')})</span>`
              : html`<span class="muted">${t(locale, 'product.beFirst')}</span>`}
          </a>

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

          ${/* Quantity selector */ ''}
          ${product.stock !== 'out'
            ? html`
              <div class="field" style="margin-bottom: 16px;">
                <label for="qty-${product.id}">${t(locale, 'product.qty')}</label>
                <div class="qty-selector">
                  <button type="button" data-qty-minus aria-label="-">−</button>
                  <input type="number" id="qty-${product.id}" data-qty-input
                         value="1" min="1" max="99" aria-label="${t(locale, 'product.qty')}">
                  <button type="button" data-qty-plus aria-label="+">+</button>
                </div>
              </div>`
            : ''}

          <div class="detail-actions">
            ${product.stock === 'out'
              ? html`<button class="btn btn-lg" type="button" disabled>${t(locale, 'cart.outOfStock')}</button>`
              : html`<button class="btn btn-lg" type="button"
                        data-buy-now
                        data-id="${product.id}"
                        data-name="${product.name}"
                        data-price="${product.price || 0}"
                        data-image="${(product.images || [])[0] || ''}"
                        data-qty="1">
                    ${raw(icon('cart', { size: 18 }))} ${t(locale, 'product.buyNow')}
                  </button>`}
            ${product.stock !== 'out'
              ? html`<button class="btn btn-lg btn-ghost" type="button"
                          data-add-to-cart
                          data-id="${product.id}"
                          data-name="${product.name}"
                          data-price="${product.price || 0}"
                          data-image="${(product.images || [])[0] || ''}"
                          data-qty="1">
                    ${raw(icon('cart', { size: 18 }))} ${t(locale, 'product.addToCart')}
                  </button>`
              : ''}
            ${isDialable(settings.phone)
              ? html`<a class="btn btn-lg btn-ghost" href="${telHref(settings.phone)}">${raw(icon('phone', { size: 18 }))} ${t(locale, 'common.callUs')}\u00A0${telDisplay(settings.phone)}</a>`
              : ''}
            ${wa ? html`<a class="btn btn-lg btn-ghost" href="${wa}" target="_blank" rel="noopener noreferrer">${raw(icon('whatsapp', { size: 18 }))} ${t(locale, 'common.whatsapp')}</a>` : ''}
          </div>

          ${/* Delivery information */ ''}
          <div class="delivery-info">
            <div class="delivery-title">${raw(icon('truck', { size: 15 }))} ${t(locale, 'product.delivery.title')}</div>
            <ul>
              <li>${raw(icon('check', { size: 14 }))} ${t(locale, 'product.delivery.estimate')}</li>
              <li>${raw(icon('check', { size: 14 }))} ${t(locale, 'product.delivery.free')}</li>
              <li>${raw(icon('check', { size: 14 }))} ${t(locale, 'product.delivery.cash')}</li>
            </ul>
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

          ${/*
            Ask / chat row.

            Every shop in the region has this and it is the single most useful
            thing on a product page: a customer who is unsure about a fridge
            wants to ask a person, not read a spec table. The question travels in
            the WhatsApp link so the shop knows which product it is about before
            the customer types anything.
          */ ''}
          <div class="ask-row">
            <a class="ask-link" href="${wa || `/kontakt${suffix}`}"
               ${wa ? raw('target="_blank" rel="noopener noreferrer"') : ''}>
              ${raw(icon('chatBubble', { size: 16 }))} ${t(locale, 'product.ask')}
            </a>
            <span class="ask-note">${t(locale, 'product.askNote')}</span>
            ${wa
              ? html`<a class="ask-chat" href="${wa}" target="_blank" rel="noopener noreferrer">
                  ${raw(icon('whatsapp', { size: 16 }))} ${t(locale, 'product.chat')}
                </a>`
              : ''}
          </div>

          ${/*
            Stock, seller and condition.

            Three facts a buyer checks before the price: is it new, who is selling
            it, and can I collect it. They belong together in one small block
            rather than scattered as badges.
          */ ''}
          <dl class="fact-list">
            <div><dt>${t(locale, 'product.condition')}</dt><dd>${t(locale, 'product.conditionNew')}</dd></div>
            <div><dt>${t(locale, 'product.seller')}</dt>
              <dd>${settings.brandName || 'SharriTech'} <span class="muted tiny">· ${t(locale, 'product.sellerNote')}</span></dd>
            </div>
            ${product.warranty
              ? html`<div><dt>${t(locale, 'common.warranty')}</dt><dd>${product.warranty}</dd></div>`
              : ''}
            ${product.barcode
              ? html`<div><dt>${t(locale, 'common.barcode')}</dt><dd class="mono">${product.barcode}</dd></div>`
              : ''}
          </dl>
        </div>
      </div>

      ${/*
        Description / Details / Reviews.

        One block under the fold with real tabs, the way the reference shop does
        it. Before this the description was a paragraph squeezed into the right
        column and the specs were a panel below it, which meant a long spec table
        pushed the related products off the page. All three panels are in the
        HTML and toggled with aria-selected, so they work without JavaScript and
        are readable by a screen reader as tabs.
      */ ''}
      <section class="pd-tabs" id="reviews">
        <div class="pd-tablist" role="tablist" aria-label="${t(locale, 'product.tabs.desc')}">
          <button type="button" class="pd-tab" role="tab" id="tab-desc"
                  aria-controls="panel-desc" aria-selected="true" tabindex="0">
            ${t(locale, 'product.tabs.desc')}
          </button>
          <button type="button" class="pd-tab" role="tab" id="tab-details"
                  aria-controls="panel-details" aria-selected="false" tabindex="-1">
            ${t(locale, 'product.tabs.details')}
            ${hasSpecs ? html`<span class="pd-tab-count">${product.specs.length + (product.barcode ? 1 : 0)}</span>` : ''}
          </button>
          <button type="button" class="pd-tab" role="tab" id="tab-reviews"
                  aria-controls="panel-reviews" aria-selected="false" tabindex="-1">
            ${t(locale, 'product.tabs.reviews')}
            ${reviewCount ? html`<span class="pd-tab-count">${reviewCount}</span>` : ''}
          </button>
          <button type="button" class="pd-tab" role="tab" id="tab-shipping"
                  aria-controls="panel-shipping" aria-selected="false" tabindex="-1">
            ${t(locale, 'product.tabs.shipping')}
          </button>
        </div>

        <div class="pd-panel" role="tabpanel" id="panel-desc" aria-labelledby="tab-desc" tabindex="0">
          ${product.description
            ? html`<p class="pd-text">${product.description}</p>`
            : html`<p class="pd-text muted">${t(locale, 'product.descEmpty')}</p>`}
          ${product.brand
            ? html`
              <div class="brand-note">
                <div class="brand-note-title">
                  ${raw(icon('tag', { size: 15 }))} ${t(locale, 'product.aboutBrand')}: ${product.brand}
                </div>
                <p class="small muted">
                  ${category ? c.localizedName(category, locale) : ''}${category ? ' · ' : ''}${product.brand}
                </p>
              </div>`
            : ''}
        </div>

        <div class="pd-panel" role="tabpanel" id="panel-details" aria-labelledby="tab-details" tabindex="0" hidden>
          ${hasSpecs
            ? html`
              <table class="spec-table spec-table-wide">
                <tbody>
                  ${(product.specs || []).map(
                    (spec) => html`<tr><th>${spec.label}</th><td>${spec.value}</td></tr>`
                  )}
                  ${product.barcode
                    ? html`<tr><th>${t(locale, 'common.barcode')}</th><td class="mono">${product.barcode}</td></tr>`
                    : ''}
                  <tr><th>${t(locale, 'product.condition')}</th><td>${t(locale, 'product.conditionNew')}</td></tr>
                  ${product.warranty
                    ? html`<tr><th>${t(locale, 'common.warranty')}</th><td>${product.warranty}</td></tr>`
                    : ''}
                </tbody>
              </table>`
            : html`<p class="pd-text muted">${t(locale, 'product.descEmpty')}</p>`}
        </div>

        <div class="pd-panel" role="tabpanel" id="panel-reviews" aria-labelledby="tab-reviews" tabindex="0" hidden>
          ${reviewCount
            ? html`
              <div class="review-summary">
                <div class="review-score">
                  <b>${reviewAvg.toFixed(1)}</b>
                  <span class="muted tiny">${t(locale, 'reviews.of5')}</span>
                </div>
                <div>
                  <span class="stars">
                    ${[1, 2, 3, 4, 5].map((n) =>
                      raw(
                        `<svg width="16" height="16" viewBox="0 0 24 24" fill="${
                          n <= Math.round(reviewAvg) ? 'currentColor' : 'none'
                        }" stroke="currentColor" stroke-width="1.6" aria-hidden="true">${iconPath('star')}</svg>`
                      )
                    )}
                  </span>
                  <div class="muted small">${t(locale, 'reviews.summary')} ${reviewCount} ${t(locale, 'reviews.count')}</div>
                </div>
              </div>
              <ul class="review-list">
                ${reviews.map(
                  (review) => html`
                    <li class="review">
                      <div class="review-head">
                        <b>${review.author || ''}</b>
                        <span class="stars small">
                          ${[1, 2, 3, 4, 5].map((n) =>
                            raw(
                              `<svg width="12" height="12" viewBox="0 0 24 24" fill="${
                                n <= (Number(review.rating) || 0) ? 'currentColor' : 'none'
                              }" stroke="currentColor" stroke-width="1.6" aria-hidden="true">${iconPath('star')}</svg>`
                            )
                          )}
                        </span>
                      </div>
                      ${review.body ? html`<p class="small">${review.body}</p>` : ''}
                    </li>`
                )}
              </ul>`
            : html`
              <div class="reviews-empty">
                <div class="reviews-empty-mark">${raw(icon('star', { size: 34, stroke: 1.2 }))}</div>
                <p>${t(locale, 'product.noReviews')}</p>
                <a class="btn"
                   href="/kontakt${suffix}${suffix ? '&' : '?'}produkt=${encodeURIComponent(product.name)}">
                  ${t(locale, 'product.writeReview')}
                </a>
              </div>`}
        </div>

        <div class="pd-panel" role="tabpanel" id="panel-shipping" aria-labelledby="tab-shipping" tabindex="0" hidden>
          <h2 class="pd-subtitle">${t(locale, 'shipping.title')}</h2>
          <p class="pd-text">${t(locale, 'shipping.text')}</p>
          ${pickupLocations.length
            ? html`
              <ul class="pickup-simple">
                ${pickupLocations.map(
                  (loc) => html`
                    <li>
                      ${raw(icon('pin', { size: 14 }))}
                      <b>${loc.name}</b>
                      ${loc.address ? html`<span class="muted">— ${loc.address}</span>` : ''}
                    </li>`
                )}
              </ul>`
            : ''}
        </div>
      </section>
    </div>

    ${related.length
      ? html`
        <section class="section section-alt">
          <div class="container">
            <div class="section-head">
              <div>
                <h2>${t(locale, 'product.relatedTitle')}</h2>
                <p class="muted small">${t(locale, 'product.relatedSub')}</p>
              </div>
              <a class="link" href="${categoryHref}">${t(locale, 'common.all')} ${raw(icon('arrowRight', { size: 15 }))}</a>
            </div>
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

/**
 * Saved items.
 *
 * Deliberately a shell. The list lives in the visitor's browser (see the
 * wishlist block in site.js), so the server has nothing to render and, more
 * importantly, nothing about a visitor's saved products needs to travel here.
 * The grid is filled client-side; with JavaScript off the page still explains
 * what the list is and points at the catalogue, rather than showing an empty box.
 */
function wishlist({ locale }) {
  const suffix = c.langSuffix(locale);
  return html`
    <div class="container">
      ${raw('<div class="pt-22">')}
      ${c.breadcrumb(
        [
          { label: t(locale, 'nav.home'), href: `/${suffix}` },
          { label: t(locale, 'wishlist.title') },
        ],
        locale
      )}
      ${raw('</div>')}

      <div class="page-head">
        <h1>${t(locale, 'wishlist.title')}</h1>
        <p class="muted">${t(locale, 'wishlist.empty')}</p>
      </div>

      <div class="product-grid" data-wish-grid data-remove-label="${t(locale, 'wishlist.remove')}"></div>

      ${/* Only shown when the list is genuinely empty, so it never sits under a
          full grid looking like a leftover. */ ''}
      <div data-wish-empty hidden>
        <div class="empty-state">
          <div class="empty-mark">${raw(icon('heart', { size: 38, stroke: 1.3 }))}</div>
          <p>${t(locale, 'wishlist.empty')}</p>
          <a class="btn" href="/produkte${suffix}">${t(locale, 'nav.products')}</a>
        </div>
      </div>

      <div class="wish-fallback">
        <p class="small muted">
          ${locale === 'de'
            ? 'Diese Liste wird nur in Ihrem Browser gespeichert.'
            : locale === 'en'
            ? 'This list is kept in your browser only.'
            : 'Kjo listë ruhet vetëm në shfletuesin tuaj.'}
        </p>
      </div>
    </div>
  `;
}

/**
 * Comparison page.
 *
 * The list lives in the visitor's browser, like the saved items, so this is a
 * shell: the table is built client-side from the ids in localStorage. What the
 * server can do is decide *what* is worth comparing — the rows are the fields a
 * shopper actually weighs a fridge or a television on, not every column in the
 * database. Specs are skipped: they are only filled in for a quarter of the
 * catalogue and they are Albanian-only, so a row that is blank for three of four
 * products reads as a fault in the shop rather than a fact about the products.
 */
function compare({ locale }) {
  const suffix = c.langSuffix(locale);
  const copy = {
    sq: {
      title: 'Krahaso produktet',
      intro: 'Shikoni dallimet kryesore krah për krah, pastaj zgjidhni.',
      empty: 'Nuk keni produkte për krahasim. Shtoni deri në katër nga faqja e produktit.',
      limited: 'Mund të krahasoni deri në katër produkte njëherësh.',
      remove: 'Hiqe',
      clear: 'Pastro të gjitha',
      add: 'Shto produkt',
      product: 'Produkti',
      price: 'Çmimi',
      brand: 'Marka',
      category: 'Kategoria',
      warranty: 'Garancioni',
      stock: 'Disponueshmëria',
      condition: 'Gjendja',
      barcode: 'Kodi',
      inStock: 'Në stok',
      outStock: 'Nuk është në stok',
      newCond: 'E re, e paketuar',
      different: 'Vetëm te ky produkt',
      view: 'Shiko',
      store: 'Kjo listë ruhet vetëm në shfletuesin tuaj.',
    },
    en: {
      title: 'Compare products',
      intro: 'See the important differences side by side, then choose.',
      empty: 'Nothing to compare yet. Add up to four from any product page.',
      limited: 'You can compare up to four products at once.',
      remove: 'Remove',
      clear: 'Clear all',
      add: 'Add a product',
      product: 'Product',
      price: 'Price',
      brand: 'Brand',
      category: 'Category',
      warranty: 'Warranty',
      stock: 'Availability',
      condition: 'Condition',
      barcode: 'Code',
      inStock: 'In stock',
      outStock: 'Out of stock',
      newCond: 'New, boxed',
      different: 'Only on this one',
      view: 'View',
      store: 'This list is kept in your browser only.',
    },
    de: {
      title: 'Produkte vergleichen',
      intro: 'Die wichtigsten Unterschiede nebeneinander, dann entscheiden.',
      empty: 'Noch nichts zum Vergleichen. Fügen Sie bis zu vier von einer Produktseite hinzu.',
      limited: 'Sie können bis zu vier Produkte gleichzeitig vergleichen.',
      remove: 'Entfernen',
      clear: 'Alle entfernen',
      add: 'Produkt hinzufügen',
      product: 'Produkt',
      price: 'Preis',
      brand: 'Marke',
      category: 'Kategorie',
      warranty: 'Garantie',
      stock: 'Verfügbarkeit',
      condition: 'Zustand',
      barcode: 'Artikelnummer',
      inStock: 'Auf Lager',
      outStock: 'Nicht auf Lager',
      newCond: 'Neu, verpackt',
      different: 'Nur bei diesem',
      view: 'Ansehen',
      store: 'Diese Liste wird nur in Ihrem Browser gespeichert.',
    },
  }[locale] || null;
  const x = copy || {};

  return html`
    <div class="container">
      ${raw('<div class="pt-22">')}
      ${c.breadcrumb(
        [
          { label: t(locale, 'nav.home'), href: `/${suffix}` },
          { label: x.title || '' },
        ],
        locale
      )}
      ${raw('</div>')}

      <div class="page-head">
        <h1>${x.title || ''}</h1>
        <p class="muted">${x.intro || ''}</p>
      </div>

      <div class="compare-shell" data-compare
           data-remove-label="${x.remove || ''}"
           data-in-stock="${x.inStock || ''}"
           data-out-stock="${x.outStock || ''}"
           data-condition="${x.newCond || ''}"
           data-view="${x.view || ''}"
           data-labels="${raw(
             /* Escaped quotes, not raw JSON: a literal " inside a "…" attribute
                ends the attribute, and the table would read half a template. */
             JSON.stringify({
               product: x.product || '',
               price: x.price || '',
               brand: x.brand || '',
               category: x.category || '',
               warranty: x.warranty || '',
               stock: x.stock || '',
               condition: x.condition || '',
               barcode: x.barcode || '',
             }).replace(/"/g, '&quot;')
           )}">
        <div class="compare-table-wrap" data-compare-table hidden></div>
        <div class="compare-bar" data-compare-bar hidden>
          <span class="compare-count" data-compare-count></span>
          <a class="btn btn-sm" href="/produkte${suffix}">${x.add || ''}</a>
          <button class="btn btn-sm btn-ghost" type="button" data-compare-clear>${x.clear || ''}</button>
        </div>
      </div>

      <div data-compare-empty>
        <div class="empty-state">
          <div class="empty-mark">${raw(icon('compare', { size: 38, stroke: 1.3 }))}</div>
          <p>${x.empty || ''}</p>
          <a class="btn" href="/produkte${suffix}">${t(locale, 'nav.products')}</a>
        </div>
      </div>

      <div class="wish-fallback">
        <p class="small muted">${x.store || ''}</p>
      </div>
    </div>
  `;
}

module.exports = { home, catalog, productDetail, wishlist, compare, contact, about, notFound, SORT_LABELS };
