'use strict';

/**
 * Public storefront layout: header, footer, mobile drawer, language switch.
 * Server-rendered so pages work without JS and are instantly crawlable.
 */

const { html, raw, localeHref, telHref, telDisplay, waHref, isDialable, safeUrl } = require('./helpers');
const { icon } = require('./icons');
const { cookieNotice } = require('./consent');
const { t } = require('../i18n');

const CATEGORY_NAV_LIMIT = 6;

/** Brand link with an animated, accessible SharriTech symbol. */
/**
 * Brand mark.
 *
 * Kept as a template rather than built inline so the gradient id can be made
 * unique per instance (see brandLink). The mark is inline SVG on purpose: it
 * animates with CSS and needs no extra request.
 */
const MARK_TEMPLATE = `<svg class="brand-mark-svg" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
  <defs><linearGradient id="__GRADIENT_ID__" x1="7" y1="7" x2="41" y2="41" gradientUnits="userSpaceOnUse"><stop stop-color="#8BC5FF"/><stop offset=".52" stop-color="#4388F5"/><stop offset="1" stop-color="#765CF4"/></linearGradient></defs>
  <rect class="brand-mark-bg" x="1" y="1" width="46" height="46" rx="14"/>
  <path class="brand-mark-ridge" d="M9 31.5 17.4 15l6.1 11.3 5.4-9.1 10.1 14.3" fill="none" stroke="url(#__GRADIENT_ID__)" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
  <path class="brand-mark-spark" d="m29.4 8.8-2.1 6.1 5.1-1.1-4.2 7.1" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>
  <circle class="brand-mark-orbit" cx="37.4" cy="10.8" r="2" fill="#8BC5FF"/>
</svg>`;

/**
 * Gradient ids are assigned by position, not by a running counter.
 *
 * A module-level counter would keep incrementing across renders, so the same
 * page built twice would emit different markup. That matters here because the
 * static export is committed to the repository: a non-deterministic build means
 * every rebuild rewrites every page even when nothing visible changed, and no
 * diff can be reviewed. A slot number derived from where the mark appears keeps
 * output reproducible.
 */
function brandLink(settings, locale, slot) {
  const name = settings.brandName || 'SharriTech';
  const clean = String(name).trim();
  const splitAt = clean.toLowerCase().lastIndexOf('tech');
  const first = splitAt > 1 ? clean.slice(0, splitAt) : clean;
  const second = splitAt > 1 ? clean.slice(splitAt) : '';
  /*
   * The mark is an inline SVG so it can animate, and an inline SVG that uses a
   * gradient needs an id to reference. That id must be unique per instance:
   * this logo renders in the header, the mobile drawer and the footer, so a
   * hardcoded id put three identical ids in every document. The audit flags
   * that as invalid HTML, and a duplicate id means the browser resolves
   * url(#...) to whichever copy it found first.
   */
  const gradientId = `sharriMarkGradient-${slot}`;
  const mark = MARK_TEMPLATE.replace(/__GRADIENT_ID__/g, gradientId);
  return html`
    <a href="${localeHref('/', locale)}" class="brand"
       aria-label="${name} — ${settings.tagline || 'Technology and home appliances'}">
      ${raw(mark)}
      <span class="brand-text">
        <span class="brand-name">${first}<em>${second}</em></span>
        <span class="brand-tag">${settings.tagline || ''}</span>
      </span>
    </a>
  `;
}

/**
 * Language picker. Each link keeps the current path *and* its query string, so
 * switching language never loses a search term, a sort order or a page number.
 * `localeHref` replaces any existing `lang` parameter rather than appending a
 * second one, which previously produced `?lang=en&lang=de`.
 */
function languageSwitch(locale, path) {
  const labels = { sq: 'SQ', en: 'EN', de: 'DE' };
  return html`
    <div class="lang-switch" role="group" aria-label="${t(locale, 'a11y.language')}">
      ${Object.entries(labels).map(
        ([code, label]) => html`<a href="${localeHref(path, code)}"
          aria-current="${locale === code ? 'true' : 'false'}"
          hreflang="${code}" lang="${code}"
          aria-label="${t(code, 'a11y.language')}: ${code.toUpperCase()}">${label}</a>`
      )}
    </div>
  `;
}

function header({ settings, locale, path, pathname, categories, user, shopper = null }) {
  const tr = (key) => t(locale, key);
  /* `path` carries the query string so the language switch can preserve it;
     `pathname` is the bare route and is what active-navigation compares. */
  const here = pathname || String(path || '/').split('?')[0];
  const navCats = (categories || []).slice(0, CATEGORY_NAV_LIMIT);
  const searchValue = '';

  return html`
    <a class="skip-link" href="#main">${tr('a11y.skip')}</a>

    ${/*
      Announcement strip.

      One short line of reassurance above the header, the way every shop in the
      region opens. It is not a promo banner that rotates and steals attention:
      it states delivery and payment terms that are true, and it can be switched
      off from settings so it never becomes permanent furniture.
    */ ''}
    ${settings.announcement !== false
      ? html`
        <div class="announce" role="region" aria-label="${tr('a11y.announce')}">
          <div class="container announce-inner">
            <span class="announce-item">
              ${raw(icon('truck', { size: 15 }))} ${tr('announce.delivery')}
            </span>
            <span class="announce-sep" aria-hidden="true"></span>
            <span class="announce-item">
              ${raw(icon('shield', { size: 15 }))} ${tr('announce.secure')}
            </span>
            ${isDialable(settings.phone)
              ? html`<span class="announce-sep" aria-hidden="true"></span>
                <a class="announce-item announce-link" href="${telHref(settings.phone)}">
                  ${raw(icon('phone', { size: 15 }))} ${telDisplay(settings.phone)}
                </a>`
              : ''}
          </div>
        </div>`
      : ''}

    <header class="site-header">
      <div class="container header-inner">
        ${brandLink(settings, locale, 1)}

        <nav class="nav" aria-label="${tr('a11y.mainNav')}">
          <a href="${localeHref('/', locale)}"
             ${raw(here === '/' ? 'aria-current="page"' : '')}>${tr('nav.home')}</a>
          <a href="${localeHref('/produkte', locale)}"
             ${raw(here.startsWith('/produkte') ? 'aria-current="page"' : '')}>${tr('nav.products')}</a>
          ${/* The order history, in the main navigation rather than buried under
               an account icon: "where is my order" is one of the two reasons
               anyone comes back to a shop's website. */ ''}
          <a href="${localeHref('/llogaria', locale)}"
             ${raw(here.startsWith('/llogaria') ? 'aria-current="page"' : '')}>${tr('nav.account')}</a>
          ${navCats.map((cat) => {
            const name = locale === 'en' && cat.nameEn ? cat.nameEn : locale === 'de' && cat.nameDe ? cat.nameDe : cat.name;
            const href = localeHref(`/kategoria/${cat.slug}`, locale);
            return html`<a href="${href}"
              ${raw(here === `/kategoria/${cat.slug}` ? 'aria-current="page"' : '')}>${name}</a>`;
          })}
          <a href="${localeHref('/kontakt', locale)}"
             ${raw(here.startsWith('/kontakt') ? 'aria-current="page"' : '')}>${tr('nav.contact')}</a>
        </nav>

        <div class="header-tools">
          <form class="search-box" action="/produkte" method="get" role="search">
            ${raw(icon('search', { size: 17 }))}
            <input type="search" name="q" value="${searchValue}" placeholder="${tr('nav.search')}"
                   aria-label="${tr('nav.search')}" autocomplete="off">
            ${locale !== 'sq' ? html`<input type="hidden" name="lang" value="${locale}">` : ''}
            <button class="search-submit" type="submit">${tr('nav.searchAction')}</button>
          </form>
          ${languageSwitch(locale, path)}
          <a class="icon-btn wish-btn" href="/te-preferuar${locale === 'sq' ? '' : `?lang=${locale}`}"
             aria-label="${tr('wishlist.open')}" title="${tr('wishlist.open')}">
            ${raw(icon('heart', { size: 20 }))}
            <span class="cart-count" data-wish-count hidden>0</span>
          </a>
          ${/* Only shown once something is in the comparison list: an empty
               compare icon in the header would be a dead end on every visit. */ ''}
          <a class="icon-btn compare-btn" href="/krahaso${locale === 'sq' ? '' : `?lang=${locale}`}"
             aria-label="${tr('product.compare')}" title="${tr('product.compare')}"
             data-compare-link hidden>
            ${raw(icon('compare', { size: 20 }))}
            <span class="cart-count" data-compare-count hidden>0</span>
          </a>
          ${shopper
            ? html`<a class="icon-btn account-btn is-signed-in" href="/llogaria${locale === 'sq' ? '' : `?lang=${locale}`}"
                    aria-label="${shopper.name || shopper.email}" title="${shopper.name || shopper.email}">
                <span class="account-initial" aria-hidden="true">${String(shopper.name || shopper.email || '?').trim().slice(0, 1).toUpperCase()}</span>
              </a>`
            : html`<a class="icon-btn account-btn" href="/llogaria${locale === 'sq' ? '' : `?lang=${locale}`}"
                    aria-label="${tr('nav.account')}" title="${tr('nav.account')}">
                ${raw(icon('user', { size: 19 }))}
              </a>`}
          <a class="icon-btn cart-btn" href="/shporta${locale === 'sq' ? '' : `?lang=${locale}`}"
             aria-label="${tr('cart.open')}" title="${tr('cart.open')}">
            ${raw(icon('cart', { size: 20 }))}
            <span class="cart-count" data-cart-count hidden>0</span>
          </a>
          ${user
            ? html`<a class="icon-btn" href="/admin" title="${tr('nav.admin')}">${raw(icon('cog', { size: 19 }))}</a>`
            : ''}
          <button class="icon-btn nav-toggle" type="button" data-open-drawer
                  aria-label="${tr('nav.menu')}" aria-expanded="false">
            ${raw(icon('menu', { size: 21 }))}
          </button>
        </div>
      </div>

      ${/*
        Category strip.

        A shop menu belongs under the shop name once there are more than a
        handful of departments: it is the row a customer reads to understand what
        this shop actually sells, and it keeps the main nav short. Rendered only
        when there are categories, so an empty catalogue shows no empty bar.
      */ ''}
      ${navCats.length
        ? html`
          <div class="catstrip">
            <div class="container catstrip-inner">
              <a class="catstrip-all" href="${localeHref('/produkte', locale)}">
                ${raw(icon('grid', { size: 15 }))} ${tr('nav.allCategories')}
              </a>
              <nav class="catstrip-links" aria-label="${tr('nav.categories')}">
                ${(categories || []).map((cat) => {
                  const name = locale === 'en' && cat.nameEn ? cat.nameEn : locale === 'de' && cat.nameDe ? cat.nameDe : cat.name;
                  return html`<a href="${localeHref(`/kategoria/${cat.slug}`, locale)}"
                    ${raw(here === `/kategoria/${cat.slug}` ? 'aria-current="page"' : '')}>${name}</a>`;
                })}
              </nav>
            </div>
          </div>`
        : ''}
    </header>

    <div class="drawer" id="drawer" data-open="false" hidden>
      <div class="drawer-backdrop" data-close-drawer></div>
      <aside class="drawer-panel" role="dialog" aria-modal="true" aria-label="${tr('a11y.menu')}">
        <div class="drawer-head">
          ${brandLink(settings, locale, 2)}
          <button class="icon-btn" type="button" data-close-drawer aria-label="${tr('a11y.close')}">
            ${raw(icon('close', { size: 20 }))}
          </button>
        </div>
        <nav class="drawer-nav" aria-label="${tr('a11y.menu')}">
          <a href="/${locale === 'sq' ? '' : `?lang=${locale}`}">${tr('nav.home')}</a>
          <a href="/produkte${locale === 'sq' ? '' : `?lang=${locale}`}">${tr('nav.products')}</a>
          ${(categories || []).map((cat) => {
            const name = locale === 'en' && cat.nameEn ? cat.nameEn : locale === 'de' && cat.nameDe ? cat.nameDe : cat.name;
            return html`<a href="/kategoria/${cat.slug}${locale === 'sq' ? '' : `?lang=${locale}`}">${name}</a>`;
          })}
          <a href="/kontakt${locale === 'sq' ? '' : `?lang=${locale}`}">${tr('nav.contact')}</a>
        </nav>
        <div class="drawer-foot">
          ${languageSwitch(locale, path)}
          ${isDialable(settings.phone) ? html`<a class="btn btn-block" href="${telHref(settings.phone)}">${raw(icon('phone', { size: 17 }))} ${telDisplay(settings.phone)}</a>` : ''}
          <form class="search-box" action="/produkte" method="get" role="search">
            ${raw(icon('search', { size: 17 }))}
            <input type="search" name="q" placeholder="${tr('nav.search')}" aria-label="${tr('nav.search')}">
            <button class="sr-only" type="submit">${tr('nav.search')}</button>
          </form>
        </div>
      </aside>
    </div>
  `;
}

function footer({ settings, locale, categories }) {
  const tr = (key) => t(locale, key);
  const suffix = locale === 'sq' ? '' : `?lang=${locale}`;
  return html`
    <footer class="site-footer">
      <div class="container">
        <div class="footer-grid">
          <div>
            ${brandLink(settings, locale, 3)}
            <p class="small footer-note">
              ${settings.tagline || ''}
            </p>
            <div class="socials mt-18">
              ${safeUrl(settings.instagram) ? html`<a href="${safeUrl(settings.instagram)}" target="_blank" rel="noopener noreferrer" aria-label="Instagram">${raw(icon('instagram', { size: 18 }))}</a>` : ''}
              ${safeUrl(settings.facebook) ? html`<a href="${safeUrl(settings.facebook)}" target="_blank" rel="noopener noreferrer" aria-label="Facebook">${raw(icon('facebook', { size: 18 }))}</a>` : ''}
              ${isDialable(settings.whatsapp) ? html`<a href="${waHref(settings.whatsapp)}" target="_blank" rel="noopener noreferrer" aria-label="WhatsApp">${raw(icon('whatsapp', { size: 18 }))}</a>` : ''}
            </div>
          </div>

          <div>
            <h2 class="footer-title">${tr('footer.quick')}</h2>
            <ul>
              <li><a href="/${suffix}">${tr('nav.home')}</a></li>
              <li><a href="/produkte${suffix}">${tr('nav.products')}</a></li>
              <li><a href="/rreth-nesh${suffix}">${tr('nav.about')}</a></li>
              <li><a href="/kontakt${suffix}">${tr('nav.contact')}</a></li>
            </ul>
          </div>

          <div>
            <h2 class="footer-title">${tr('nav.categories')}</h2>
            <ul>
              ${(categories || []).slice(0, 7).map((cat) => {
                const name = locale === 'en' && cat.nameEn ? cat.nameEn : locale === 'de' && cat.nameDe ? cat.nameDe : cat.name;
                return html`<li><a href="/kategoria/${cat.slug}${suffix}">${name}</a></li>`;
              })}
            </ul>
          </div>

          <div>
            <h2 class="footer-title">${tr('footer.contact')}</h2>
            <ul class="footer-contact">
              ${isDialable(settings.phone) ? html`<li>${raw(icon('phone', { size: 16 }))}<a href="${telHref(settings.phone)}">${telDisplay(settings.phone)}</a></li>` : ''}
              ${settings.email ? html`<li>${raw(icon('mail', { size: 16 }))}<a href="mailto:${settings.email}">${settings.email}</a></li>` : ''}
              ${settings.address ? html`<li>${raw(icon('pin', { size: 16 }))}<span>${settings.address}</span></li>` : ''}
              ${settings.hours ? html`<li>${raw(icon('clock', { size: 16 }))}<span>${settings.hours}</span></li>` : ''}
            </ul>
          </div>
        </div>

        <div class="footer-bottom">
          <span>&copy; ${new Date().getFullYear()} ${settings.brandName || 'SharriTech'}. ${tr('footer.rights')}</span>
          <span>${tr('brand.tagline')}</span>
        </div>
      </div>
    </footer>
  `;
}

/**
 * @param {object} ctx { title, description, locale, path, settings, categories, user, body, jsonLd, noIndex }
 */
function layout(ctx) {
  const {
    title, description = '', locale = 'sq', path = '/', pathname = '', settings, categories = [],
    user = null, body, jsonLd = null, noIndex = false, bodyClass = '',
    image = '', ogType = 'website',
    /* The signed-in shopper, if any. Null for a visitor and always null in the
       static export, which has no accounts. */
    shopper = null,
  } = ctx;

  const metaDescription = description || settings.tagline || '';

  /* Canonical and social URLs must be absolute. A relative <link rel=canonical>
     is invalid and is ignored by crawlers, which made every page's canonical a
     no-op. `settings.__origin` is the absolute origin the caller resolved from the
     request (see sendPage); static exports pass their public origin instead. */
  const origin = settings.__origin || '';
  const canonical = path.startsWith('http') ? path : `${origin}${path}`;

  /* Social previews need an absolute image URL too, and a product page should
     preview the product, not the logo. */
  const ogImage = image ? (String(image).startsWith('http') ? image : `${origin}${image}`) : '';
  return html`<!DOCTYPE html>
<html lang="${locale}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title ? `${title} — ${settings.brandName || 'SharriTech'}` : (settings.brandName || 'SharriTech')}</title>
  <meta name="description" content="${metaDescription}">
  ${noIndex ? raw('<meta name="robots" content="noindex, nofollow">') : ''}
  <link rel="canonical" href="${canonical}">
  <meta property="og:url" content="${canonical}">
  <link rel="stylesheet" href="/css/site.css">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <meta name="theme-color" content="#0b1120">
  <meta property="og:type" content="${ogType}">
  <meta property="og:site_name" content="${settings.brandName || 'SharriTech'}">
  <meta property="og:title" content="${title || settings.brandName || 'SharriTech'}">
  <meta property="og:description" content="${metaDescription}">
  <meta property="og:locale" content="${locale === 'sq' ? 'sq_AL' : locale === 'de' ? 'de_DE' : 'en_GB'}">
  ${ogImage
    ? raw(
        `<meta property="og:image" content="${ogImage}">` +
          '<meta property="og:image:width" content="400">' +
          '<meta property="og:image:height" content="400">' +
          '<meta name="twitter:card" content="summary_large_image">' +
          `<meta name="twitter:image" content="${ogImage}">`
      )
    : raw('<meta name="twitter:card" content="summary">')}
  ${jsonLd ? raw(`<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`) : ''}
</head>
<body class="${bodyClass}">
  ${header({ settings, locale, path, pathname, categories, user, shopper })}
  <main id="main">${raw(body)}</main>
  ${footer({ settings, locale, categories })}
  ${settings.cookieNotice !== false ? cookieNotice({ locale }) : ''}
  <script src="/js/site.js" defer></script>
</body>
</html>`;
}

module.exports = { layout, header, footer, languageSwitch, brandLink };
