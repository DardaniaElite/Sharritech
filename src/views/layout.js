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

/**
 * The SharriTech symbol, inlined.
 *
 * One continuous 4.8-unit stroke that climbs Sharri's ridge, drops into the
 * saddle between the two peaks, then climbs the major ridge and turns straight
 * down to become the stem of a T. The crossbar sits under the crest, where a T's
 * bar belongs. So the same six points are a mountain and a letter: the shop's
 * home in the Sharri mountains, and the T of Tech.
 *
 * Two paths rather than one, because the hover state redraws the ridge while the
 * crossbar stays put — a single merged path cannot do that. Both come from the
 * same numbers in brand/scripts/build-logo.js, so the header cannot drift away
 * from the exported logo files.
 *
 * 60.53 is the ridge's own length; the draw animation needs it for dasharray.
 */
const MARK_TEMPLATE = `<svg class="brand-mark-svg" viewBox="1.6 6 35.8 25.4" aria-hidden="true" focusable="false">
  <path class="brand-mark-ridge" d="M4 29 L11.4 16.6 L17.8 24.8 L27 10.4 L27 29" fill="none" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round" pathLength="60.53"/>
  <rect class="brand-mark-bar" x="13" y="6" width="26" height="4.8" rx="2.4"/>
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
  /* The mark is inline so it can animate with CSS and costs no request. It no
     longer carries a gradient id: the symbol is two flat colours by design, so
     the "duplicate id in three places" problem it used to have is gone. `slot`
     is still passed by the call sites and still names the instance, which the
     footer and drawer variants use for their own styling hooks. */
  return html`
    <a href="${localeHref('/', locale)}" class="brand"
       aria-label="${name} — ${settings.tagline || 'Technology and home appliances'}">
      ${raw(MARK_TEMPLATE)}
      <span class="brand-text" data-slot="${slot}">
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
          <div class="nav-mega" data-mega-menu>
            <a href="${localeHref('/produkte', locale)}"
               ${raw(here.startsWith('/produkte') || here.startsWith('/kategoria') || here.startsWith('/produkt') ? 'aria-current="page"' : '')}>${tr('nav.products')}</a>
            <div class="mega-menu" data-mega-content hidden>
              ${(categories || []).map((cat) => {
                const name = locale === 'en' && cat.nameEn ? cat.nameEn : locale === 'de' && cat.nameDe ? cat.nameDe : cat.name;
                return html`
                  <div class="mega-col">
                    <a class="mega-cat" href="${localeHref(`/kategoria/${cat.slug}`, locale)}">
                      <span class="ic">${raw(icon(cat.icon || 'box', { size: 16 }))}</span>
                      <span>${name}</span>
                    </a>
                  </div>`;
              })}
            </div>
          </div>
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

    ${/*
      Benefits bar.
      A horizontal strip of four trust signals directly under the header. Each
      section has an icon, a bold heading and a short descriptive line,
      separated by vertical dividers on desktop.
    */ ''}
    ${categories && categories.length
      ? html`
        <div class="benefits-bar">
          <div class="container">
            <div class="benefits-inner">
              <div class="benefit-item">
                <span class="ic">${raw(icon('truck', { size: 20 }))}</span>
                <div>
                  <b>${tr('benefits.delivery.title')}</b>
                  <span>${tr('benefits.delivery.text')}</span>
                </div>
              </div>
              <div class="benefit-item">
                <span class="ic">${raw(icon('box', { size: 20 }))}</span>
                <div>
                  <b>${tr('benefits.selection.title')}</b>
                  <span>${tr('benefits.selection.text')}</span>
                </div>
              </div>
              <div class="benefit-item">
                <span class="ic">${raw(icon('headset', { size: 20 }))}</span>
                <div>
                  <b>${tr('benefits.support.title')}</b>
                  <span>${tr('benefits.support.text')}</span>
                </div>
              </div>
              <div class="benefit-item">
                <span class="ic">${raw(icon('tag', { size: 20 }))}</span>
                <div>
                  <b>${tr('benefits.price.title')}</b>
                  <span>${tr('benefits.price.text')}</span>
                </div>
              </div>
            </div>
          </div>
        </div>`
      : ''}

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
  ${/*
    Language alternates.

    The language switcher in the header carries `hreflang` on its links, but
    that is not enough: crawlers read the `<link rel="alternate">` tags in the
    `<head>` to know the same page exists in other languages. Without them every
    language version is a separate, competing document. The paths are the
    canonical ones with the `lang` query parameter swapped, matching what the
    switcher links to.
  */ raw(
    ['sq', 'en', 'de']
      .map((code) => {
        const href = code === (locale || 'sq') ? canonical : localeHref(path, code);
        const absolute = href.startsWith('http') ? href : `${origin}${href}`;
        return `<link rel="alternate" hreflang="${code}" href="${absolute}">`;
      })
      .join('\n  ')
  )}
  <link rel="stylesheet" href="/css/site.css">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <!-- The .ico is the fallback for browsers that ignore SVG icons; the
       apple-touch-icon is what iOS puts on a home screen. -->
  <link rel="alternate icon" href="/favicon.ico" sizes="16x16 32x32 48x48 64x64">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180">
  <meta name="theme-color" content="#191919">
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
<body class="${bodyClass}" data-site-version="2.0">
  ${header({ settings, locale, path, pathname, categories, user, shopper })}
  <main id="main">${raw(body)}</main>
  ${footer({ settings, locale, categories })}
  ${settings.cookieNotice !== false ? cookieNotice({ locale }) : ''}
  ${/* Full-screen image lightbox for product galleries. Hidden by default,
       opened by site.js when a thumbnail or the main image is clicked. */ ''}
  <div class="lightbox" data-open="false" role="dialog" aria-modal="true"
       aria-label="${t(locale, 'product.lightbox.open')}" hidden>
    <span class="lightbox-counter" data-lightbox-counter></span>
    <button type="button" class="lightbox-close" data-lightbox-close
            aria-label="${t(locale, 'a11y.close')}">✕</button>
    <button type="button" class="lightbox-nav prev" data-lightbox-prev
            aria-label="${t(locale, 'gallery.prev')}">${raw(icon('arrowLeft', { size: 24 }))}</button>
    <img class="lightbox-img" src="" alt="" data-lightbox-img>
    <button type="button" class="lightbox-nav next" data-lightbox-next
            aria-label="${t(locale, 'gallery.next')}">${raw(icon('arrowRight', { size: 24 }))}</button>
  </div>
  <script src="/js/site.js" defer></script>
  ${/* Diagnostics and self-repair system. Loads after the main script so
       site.js handlers are available. Only activates with cookie consent. */ ''}
  <script src="/js/diagnostics.js" defer></script>
</body>
</html>`;
}

module.exports = { layout, header, footer, languageSwitch, brandLink };
