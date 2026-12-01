'use strict';

/**
 * Reusable storefront components.
 */

const { html, raw, formatPrice, qs } = require('./helpers');
const { icon } = require('./icons');
const { t } = require('../i18n');
const { thumbFor } = require('../image');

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

  return html`
    <article class="product-card">
      <a href="${productUrl(product, locale)}" class="media" aria-label="${name}">
        <div class="badges">
          ${hasDiscount ? html`<span class="badge badge-sale">-${discount}%</span>` : ''}
          ${product.featured ? html`<span class="badge badge-top">${locale === 'de' ? 'Top' : 'Top'}</span>` : ''}
          ${stockBadge(product, locale)}
        </div>
        ${product.image
          ? html`<img src="${thumbFor(product.image)}" alt="${name}" loading="lazy" decoding="async" width="400" height="300">`
          : html`<span class="placeholder">${raw(icon('image', { size: 42, stroke: 1.2 }))}</span>`}
      </a>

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

function breadcrumb(items) {
  return html`
    <nav class="breadcrumb" aria-label="Breadcrumb">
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

function pagination({ page, pages, basePath, params = {} }) {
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
    <nav class="pagination" aria-label="Pagination">
      ${page > 1
        ? html`<a href="${link(page - 1)}" rel="prev" aria-label="${t('sq', 'pagination.prev')}">${raw(icon('arrowLeft', { size: 15 }))}</a>`
        : html`<span class="disabled" aria-hidden="true">${raw(icon('arrowLeft', { size: 15 }))}</span>`}
      ${pieces}
      ${page < pages
        ? html`<a href="${link(page + 1)}" rel="next" aria-label="${t('sq', 'pagination.next')}">${raw(icon('arrowRight', { size: 15 }))}</a>`
        : html`<span class="disabled" aria-hidden="true">${raw(icon('arrowRight', { size: 15 }))}</span>`}
    </nav>
  `;
}

/**
 * Sorting + result count toolbar. Filters are plain links/selects so they work
 * with JS disabled and remain shareable URLs.
 */
function toolbar({ locale, total, sort, sortOptions, chips = [], basePath, params = {} }) {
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

function pageHead({ title, subtitle, crumbs }) {
  return html`
    <section class="page-head">
      <div class="container">
        ${crumbs ? breadcrumb(crumbs) : ''}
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
  pagination,
  toolbar,
  pageHead,
  langSuffix,
};
