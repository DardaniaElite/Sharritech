'use strict';

/**
 * Reusable storefront components.
 */

const { html, raw, formatPrice, qs } = require('./helpers');
const { icon } = require('./icons');
const { t } = require('../i18n');
const { thumbFor } = require('../image');

/**
 * Is this photo a cut-out?
 *
 * Photos whose white canvas has been removed are prefixed at write time (see
 * scripts/cutout-photos.js). The name is enough to tell the two treatments
 * apart, so no extra field has to be stored and migrated on 235 products.
 */
function isCutout(src) {
  return /\/cut-/.test(String(src || ''));
}

/**
 * Attribute fragment marking a cut-out photo.
 *
 * The class is what the stylesheet styles. `data-cutout` carries the same fact
 * in a way scripts can read: the static export rewrites photo URLs from
 * /uploads/ to /media/, so a script that sniffed for the "cut-" filename would
 * work on the server and silently stop working on the published site.
 */
function cutoutClass(src) {
  return isCutout(src) ? ' class="is-cutout" data-cutout="1"' : '';
}

function localizedName(entity, locale) {
  if (!entity) return '';
  if (locale === 'en' && entity.nameEn) return entity.nameEn;
  if (locale === 'de' && entity.nameDe) return entity.nameDe;
  return entity.name || '';
}

function langSuffix(locale) {
  return locale === 'sq' ? '' : `?lang=${locale}`;
}

function productUrl(product, locale) {
  return `/produkt/${product.slug}${langSuffix(locale)}`;
}

function stockBadge(product, locale) {
  if (product.stock === 'out') {
    return html`<span class="badge badge-out">${t(locale, 'common.outOfStock')}</span>`;
  }
  if (product.stock === 'low') {
    return html`<span class="badge badge-low">${locale === 'de' ? 'Wenig' : locale === 'en' ? 'Low stock' : 'Stok i ulët'}</span>`;
  }
  return '';
}

function productCard(product, locale, headingLevel = 3) {
  const name = localizedName(product, locale);
  const price = formatPrice(product.price, product.currency);
  const oldPrice = formatPrice(product.oldPrice, product.currency);
  const hasDiscount = oldPrice && product.price && product.oldPrice > product.price;
  const discount = hasDiscount ? Math.round((1 - product.price / product.oldPrice) * 100) : 0;
  const isNew = product.isNew === true;
  const hasFastDelivery = product.fastDelivery === true || product.delivery24h === true;

  return html`
    <article class="product-card">
      <a href="${productUrl(product, locale)}" class="media" aria-label="${name}">
        <div class="badges">
          ${isNew ? html`<span class="badge badge-new">${t(locale, 'product.badge.new')}</span>` : ''}
          ${hasFastDelivery ? html`<span class="badge badge-delivery">${raw(icon('truck', { size: 11 }))}${t(locale, 'product.badge.delivery')}</span>` : ''}
          ${hasDiscount ? html`<span class="badge badge-discount">-${discount}%</span>` : ''}
          ${stockBadge(product, locale)}
        </div>
        ${product.image
          ? html`<img src="${thumbFor(product.image)}"${raw(cutoutClass(product.image))} alt="${name}" loading="lazy" decoding="async" width="400" height="400">`
          : html`<span class="placeholder">${raw(icon('image', { size: 42, stroke: 1.2 }))}</span>`}
      </a>
      <button type="button" class="wish-toggle"
              data-wish-toggle
              data-id="${product.id}"
              data-name="${name}"
              data-image="${product.image || ''}"
              data-url="${productUrl(product, locale)}"
              data-cutout="${isCutout(product.image || '') ? '1' : '0'}"
              data-add-label="${t(locale, 'wishlist.add')}"
              data-remove-label="${t(locale, 'wishlist.remove')}"
              aria-pressed="false"
              aria-label="${t(locale, 'wishlist.add')}"
              title="${t(locale, 'wishlist.add')}">
        ${raw(icon('heart', { size: 18 }))}
      </button>

      <div class="body">
        <div class="brand-line">
          <span>${product.brand || product.categoryName || 'SharriTech'}</span>
          ${product.warranty
            ? html`<span class="warranty" title="${t(locale, 'common.warranty')}">${raw(icon('shield', { size: 13 }))}${product.warranty}</span>`
            : ''}
        </div>
        <h${headingLevel}><a href="${productUrl(product, locale)}">${name}</a></h${headingLevel}>
        <div class="price-row">
          ${price
            ? html`<span class="price">${price}</span>`
            : html`<span class="price-na">${locale === 'de' ? 'Auf Anfrage' : locale === 'en' ? 'On request' : 'Me kërkesë'}</span>`}
          ${hasDiscount ? html`<span class="price-old">${oldPrice}</span>` : ''}
        </div>
        <a class="card-cta" href="${productUrl(product, locale)}">
          ${t(locale, 'common.view')} ${raw(icon('arrowRight', { size: 15 }))}
        </a>
      </div>
    </article>
  `;
}

function productGrid(products, locale, headingLevel = 3) {
  if (!products.length) {
    return html`
      <div class="empty-state">
        ${raw(icon('box', { size: 40, stroke: 1.2 }))}
        <p>${t(locale, 'common.nothing')}</p>
      </div>
    `;
  }
  return html`<div class="product-grid">${products.map((p) => productCard(p, locale, headingLevel))}</div>`;
}

function categoryCard(category, locale) {
  const name = localizedName(category, locale);
  return html`
    <a class="cat-card" href="/kategoria/${category.slug}${langSuffix(locale)}">
      <span class="ic">${raw(icon(category.icon || 'box', { size: 20 }))}</span>
      <h3>${name}</h3>
      <span class="count">${category.count} ${t(locale, 'cat.count')}</span>
    </a>
  `;
}

function categoryGrid(categories, locale) {
  return html`<div class="cat-grid">${categories.map((c) => categoryCard(c, locale))}</div>`;
}

function trustSection(locale) {
  const items = [
    { icon: 'shield', title: t(locale, 'home.trust.warranty.title'), text: t(locale, 'home.trust.warranty.text') },
    { icon: 'truck', title: t(locale, 'home.trust.delivery.title'), text: t(locale, 'home.trust.delivery.text') },
    { icon: 'tag', title: t(locale, 'home.trust.price.title'), text: t(locale, 'home.trust.price.text') },
    { icon: 'headset', title: t(locale, 'home.trust.support.title'), text: t(locale, 'home.trust.support.text') },
  ];
  return html`
    <div class="trust-grid">
      ${items.map(
        (item) => html`
          <div class="trust-card">
            <span class="ic">${raw(icon(item.icon, { size: 19 }))}</span>
            <div>
              <h3>${item.title}</h3>
              <p>${item.text}</p>
            </div>
          </div>
        `
      )}
    </div>
  `;
}

function breadcrumb(items, locale = 'sq') {
  return html`
    <nav class="breadcrumb" aria-label="${t(locale, 'a11y.breadcrumb')}">
      ${items.map((item, index) => {
        const isLast = index === items.length - 1;
        return html`
          ${index > 0 ? html`<span class="sep">/</span>` : ''}
          ${isLast || !item.href
            ? html`<span aria-current="page">${item.label}</span>`
            : html`<a href="${item.href}">${item.label}</a>`}
        `;
      })}
    </nav>
  `;
}

/**
 * Search field for the catalogue itself.
 *
 * The header search box is hidden below 720px, which left phones with no way to
 * search unless they opened the menu. This sits directly above the products, is
 * a plain GET form (so it works with JavaScript disabled and produces a
 * shareable URL), and preserves the active category and sort order so searching
 * inside "Frigoriferë" stays inside "Frigoriferë".
 */
function catalogSearch({ locale, q = '', params = {}, basePath }) {
  /* `sort` defaults to "newest" and is therefore always present; it does not
     narrow the results, so it must not by itself make the catalogue look
     filtered. Otherwise the reset control appeared on every visit. */
  const DEFAULT_SORT = 'newest';
  const preserved = Object.entries(params).filter(
    ([key, value]) => {
      if (key === 'q' || key === 'page') return false;
      if (value === undefined || value === null || value === '') return false;
      if (key === 'sort' && value === DEFAULT_SORT) return false;
      return true;
    }
  );
  const hasFilters = Boolean(q) || preserved.length > 0;

  return html`
    <form class="catalog-search" action="${basePath}" method="get" role="search"
          aria-label="${t(locale, 'a11y.search')}">
      <span class="icon" aria-hidden="true">${raw(icon('search', { size: 18 }))}</span>
      <label class="sr-only" for="catalog-q">${t(locale, 'nav.search')}</label>
      <input id="catalog-q" type="search" name="q" value="${q}"
             placeholder="${t(locale, 'nav.search')}" autocomplete="off">
      ${preserved.map(
        ([key, value]) => html`<input type="hidden" name="${key}" value="${value}">`
      )}
      <button class="btn btn-sm" type="submit">${t(locale, 'a11y.search')}</button>
      ${hasFilters
        ? html`<a class="clear" href="${basePath}" aria-label="${t(locale, 'a11y.clearSearch')}"
                   title="${t(locale, 'a11y.clearSearch')}">✕</a>`
        : ''}
    </form>
  `;
}

function pagination({ page, pages, basePath, params = {}, locale = 'sq' }) {
  if (pages <= 1) return '';
  const link = (target) => `${basePath}${qs({ ...params, page: target === 1 ? undefined : target })}`;
  const numbers = [];
  const push = (n) => numbers.push(n);
  push(1);
  for (let i = Math.max(2, page - 1); i <= Math.min(pages - 1, page + 1); i += 1) push(i);
  if (pages > 1) push(pages);

  const unique = [...new Set(numbers)].sort((a, b) => a - b);
  const pieces = [];
  let previous = 0;
  for (const n of unique) {
    if (previous && n - previous > 1) pieces.push(html`<span class="gap">…</span>`);
    pieces.push(
      n === page
        ? html`<span aria-current="page">${n}</span>`
        : html`<a href="${link(n)}">${n}</a>`
    );
    previous = n;
  }

  return html`
    <nav class="pagination" aria-label="${t(locale, 'pagination.label')}">
      ${page > 1
        ? html`<a href="${link(page - 1)}" rel="prev" aria-label="${t(locale, 'pagination.prev')}">${raw(icon('arrowLeft', { size: 15 }))}</a>`
        : html`<span class="disabled" aria-hidden="true">${raw(icon('arrowLeft', { size: 15 }))}</span>`}
      ${pieces}
      ${page < pages
        ? html`<a href="${link(page + 1)}" rel="next" aria-label="${t(locale, 'pagination.next')}">${raw(icon('arrowRight', { size: 15 }))}</a>`
        : html`<span class="disabled" aria-hidden="true">${raw(icon('arrowRight', { size: 15 }))}</span>`}
    </nav>
  `;
}

/**
 * Sorting + result count toolbar. Filters are plain links/selects so they work
 * with JS disabled and remain shareable URLs.
 */
function toolbar({ locale, total, sort, sortOptions, chips = [], basePath, params = {}, inStock = false }) {
  return html`
    <div class="toolbar">
      <div class="chips">
        ${chips.map(
          (chip) => html`
            <a class="chip ${chip.active ? 'active' : ''}" href="${chip.href}"
               ${raw(chip.active ? 'aria-current="page"' : '')}>
              ${chip.label}${chip.count !== undefined ? html`<span class="n">${chip.count}</span>` : ''}
            </a>
          `
        )}
      </div>
      <span class="small muted nowrap">${total} ${t(locale, 'common.results')}</span>

      ${/* A plain link, not a form control: it has to work without JavaScript,
           keep the current search and sort, and be shareable. Building it as a
           URL with and without ?stock=in does all three. */ ''}
      ${(() => {
        const base = { ...params };
        const off = qs({ ...base, stock: undefined, page: undefined });
        const on = qs({ ...base, stock: 'in', page: undefined });
        return html`
          <a class="stock-toggle ${inStock ? 'active' : ''}" href="${basePath}${inStock ? off : on}"
             ${raw(inStock ? 'aria-pressed="true"' : 'aria-pressed="false"')}>
            ${raw(icon('check', { size: 14 }))} ${t(locale, 'filters.inStock')}
          </a>
        `;
      })()}
      <form method="get" action="${basePath}" class="select-wrap">
        ${Object.entries(params).map(([key, value]) =>
          key === 'sort' || key === 'page' || value === undefined || value === null || value === ''
            ? ''
            : html`<input type="hidden" name="${key}" value="${value}">`
        )}
        <select name="sort" aria-label="${t(locale, 'filters.sort')}" data-autosubmit>
          ${sortOptions.map(
            (opt) => html`<option value="${opt.value}" ${raw(opt.value === sort ? 'selected' : '')}>${opt.label}</option>`
          )}
        </select>
        ${raw(icon('sliders', { size: 15 }))}
        <button class="sr-only" type="submit">${t(locale, 'filters.sort')}</button>
      </form>
    </div>
  `;
}

/**
 * Advanced product filter sidebar.
 *
 * Renders price range inputs, brand checkboxes, and availability toggle.
 * All filters are plain form controls / links that work without JavaScript.
 * The form submits with GET so the URL is shareable.
 *
 * `brands` is an array of { name, count } objects built from the products
 * in the current result set. `priceRange` is { min, max } from the same set.
 * `activeBrands` is an array of currently-selected brand names.
 */
function filterSidebar({ locale, basePath, params = {}, brands = [], priceRange = { min: null, max: null }, activeBrands = [], inStock = false, priceMin = null, priceMax = null }) {
  const suffix = langSuffix(locale);

  // Build the base URL helpers — strip filter-specific keys, keep others
  const baseParams = { ...params };

  const buildHref = (overrides) => {
    const merged = { ...baseParams };
    Object.entries(overrides).forEach(([key, value]) => {
      if (value === undefined || value === null || value === '') delete merged[key];
      else merged[key] = value;
    });
    // Always clear page when changing filters
    delete merged.page;
    return basePath + qs(merged);
  };

  // Toggle a brand in the URL
  const toggleBrand = (brandName) => {
    const current = new Set(activeBrands);
    if (current.has(brandName)) current.delete(brandName);
    else current.add(brandName);
    if (current.size === 0) {
      delete baseParams.brand;
    } else {
      baseParams.brand = Array.from(current).join(',');
    }
    return buildHref(baseParams);
  };

  return html`
    <aside class="filter-sidebar" aria-label="${t(locale, 'a11y.filters')}">
      <div class="filter-head">
        <h2 class="filter-title">${t(locale, 'filters.title')}</h2>
        <a class="filter-clear" href="${buildHref({ brand: undefined, priceMin: undefined, priceMax: undefined, stock: undefined })}">
          ${t(locale, 'filters.clearAll')}
        </a>
      </div>

      ${/* Availability toggle */ ''}
      <div class="filter-section">
        <div class="filter-section-head">
          <span class="filter-section-title">${t(locale, 'filters.availabilityTitle')}</span>
        </div>
        <div class="filter-section-body">
          <a class="filter-check ${inStock ? 'active' : ''}" href="${buildHref({ stock: inStock ? undefined : 'in' })}"
             ${raw(inStock ? 'aria-pressed="true"' : 'aria-pressed="false"')}>
            ${raw(icon('check', { size: 14 }))}
            <span>${t(locale, 'filters.inStock')}</span>
          </a>
        </div>
      </div>

      ${/* Price filter */ ''}
      <div class="filter-section">
        <details class="filter-details" ${raw(priceMin !== null || priceMax !== null ? 'open' : '')}>
          <summary class="filter-section-head">
            <span class="filter-section-title">${t(locale, 'filters.priceTitle')}</span>
            ${raw(icon('chevronDown', { size: 14 }))}
          </summary>
          <div class="filter-section-body">
            ${priceRange.min !== null && priceRange.max !== null
              ? html`<p class="filter-price-range small muted">${t(locale, 'filters.priceRange', { min: priceRange.min, max: priceRange.max })}</p>`
              : ''}
            <form method="get" action="${basePath}" class="filter-price-form">
              ${Object.entries(baseParams).map(([key, value]) =>
                ['brand', 'priceMin', 'priceMax', 'stock', 'sort', 'page'].includes(key)
                  ? ''
                  : html`<input type="hidden" name="${key}" value="${value}">`
              )}
              <label class="filter-field">
                <span class="small">${t(locale, 'filters.priceMin')}</span>
                <input type="number" name="priceMin" min="0" step="0.01"
                       value="${priceMin !== null ? priceMin : ''}"
                       placeholder="${priceRange.min !== null ? priceRange.min : 0}">
              </label>
              <label class="filter-field">
                <span class="small">${t(locale, 'filters.priceMax')}</span>
                <input type="number" name="priceMax" min="0" step="0.01"
                       value="${priceMax !== null ? priceMax : ''}"
                       placeholder="${priceRange.max !== null ? priceRange.max : ''}">
              </label>
              <button type="submit" class="btn btn-sm btn-outline filter-apply">
                ${t(locale, 'filters.priceApply')}
              </button>
            </form>
          </div>
        </details>
      </div>

      ${/* Brand filter */ ''}
      ${brands.length > 0 ? html`
        <div class="filter-section">
          <details class="filter-details" open>
            <summary class="filter-section-head">
              <span class="filter-section-title">${t(locale, 'filters.brandTitle')}</span>
              ${raw(icon('chevronDown', { size: 14 }))}
            </summary>
            <div class="filter-section-body">
              <div class="filter-brand-list">
                ${brands.map((b) => {
                  const active = activeBrands.includes(b.name);
                  return html`
                    <a class="filter-check ${active ? 'active' : ''}" href="${toggleBrand(b.name)}">
                      ${raw(icon('check', { size: 14 }))}
                      <span class="filter-brand-name">${b.name}</span>
                      ${b.count !== undefined ? html`<span class="filter-count">${b.count}</span>` : ''}
                    </a>`;
                })}
              </div>
            </div>
          </details>
        </div>
      ` : ''}

      ${/* Active filter chips */ ''}
      ${(activeBrands.length > 0 || priceMin !== null || priceMax !== null || inStock) ? html`
        <div class="filter-active">
          <span class="filter-active-label small">${t(locale, 'filters.activeFilters')}</span>
          ${activeBrands.map((b) => html`
            <a class="filter-chip" href="${toggleBrand(b)}">
              ${b}
              ${raw(icon('close', { size: 12 }))}
            </a>
          `)}
          ${priceMin !== null ? html`
            <a class="filter-chip" href="${buildHref({ priceMin: undefined })}">
              ${t(locale, 'filters.priceMin')}: ${priceMin} €
              ${raw(icon('close', { size: 12 }))}
            </a>
          ` : ''}
          ${priceMax !== null ? html`
            <a class="filter-chip" href="${buildHref({ priceMax: undefined })}">
              ${t(locale, 'filters.priceMax')}: ${priceMax} €
              ${raw(icon('close', { size: 12 }))}
            </a>
          ` : ''}
          ${inStock ? html`
            <a class="filter-chip" href="${buildHref({ stock: undefined })}">
              ${t(locale, 'filters.inStock')}
              ${raw(icon('close', { size: 12 }))}
            </a>
          ` : ''}
        </div>
      ` : ''}
    </aside>
  `;
}

function pageHead({ title, subtitle, crumbs, locale = 'sq' }) {
  return html`
    <section class="page-head">
      <div class="container">
        ${crumbs ? breadcrumb(crumbs, locale) : ''}
        <h1>${title}</h1>
        ${subtitle ? html`<p class="sub">${subtitle}</p>` : ''}
      </div>
    </section>
  `;
}

module.exports = {
  localizedName,
  productUrl,
  productCard,
  productGrid,
  categoryCard,
  categoryGrid,
  trustSection,
  breadcrumb,
  catalogSearch,
  pagination,
  toolbar,
  filterSidebar,
  pageHead,
  langSuffix,
  isCutout,
  cutoutClass,
};
