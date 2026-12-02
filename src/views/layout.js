'use strict';

/**
 * Public storefront layout: header, footer, mobile drawer, language switch.
 * Server-rendered so pages work without JS and are instantly crawlable.
 */

const { html, raw, telHref, waHref, isDialable, safeUrl } = require('./helpers');
const { icon } = require('./icons');
const { t } = require('../i18n');

const CATEGORY_NAV_LIMIT = 6;

/** Brand link with an animated, accessible SharriTech symbol. */
function brandLink(settings, locale) {
  const name = settings.brandName || 'SharriTech';
  const clean = String(name).trim();
  const splitAt = clean.toLowerCase().lastIndexOf('tech');
  const first = splitAt > 1 ? clean.slice(0, splitAt) : clean;
  const second = splitAt > 1 ? clean.slice(splitAt) : '';
  const mark = "<svg class=\"brand-mark-svg\" viewBox=\"0 0 48 48\" aria-hidden=\"true\" focusable=\"false\">\n  <defs><linearGradient id=\"sharriMarkGradient\" x1=\"7\" y1=\"7\" x2=\"41\" y2=\"41\" gradientUnits=\"userSpaceOnUse\"><stop stop-color=\"#8BC5FF\"/><stop offset=\".52\" stop-color=\"#4388F5\"/><stop offset=\"1\" stop-color=\"#765CF4\"/></linearGradient></defs>\n  <rect class=\"brand-mark-bg\" x=\"1\" y=\"1\" width=\"46\" height=\"46\" rx=\"14\"/>\n  <path class=\"brand-mark-ridge\" d=\"M9 31.5 17.4 15l6.1 11.3 5.4-9.1 10.1 14.3\" fill=\"none\" stroke=\"url(#sharriMarkGradient)\" stroke-width=\"3.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n  <path class=\"brand-mark-spark\" d=\"m29.4 8.8-2.1 6.1 5.1-1.1-4.2 7.1\" fill=\"none\" stroke=\"#fff\" stroke-width=\"2.1\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n  <circle class=\"brand-mark-orbit\" cx=\"37.4\" cy=\"10.8\" r=\"2\" fill=\"#8BC5FF\"/>\n</svg>";
  return html`
    <a href="/${locale === 'sq' ? '' : `?lang=${locale}`}" class="brand" aria-label="${name} — ${settings.tagline || 'Technology and home appliances'}">
      ${raw(mark)}
      <span class="brand-text">
        <span class="brand-name">${first}<em>${second}</em></span>
        <span class="brand-tag">${settings.tagline || ''}</span>
      </span>
    </a>
  `;
}
function languageSwitch(locale, path) {
  const labels = { sq: 'SQ', en: 'EN', de: 'DE' };
  return html`
    <div class="lang-switch" role="group" aria-label="Language">
      ${Object.entries(labels).map(
        ([code, label]) => html`<a href="${path}${path.includes('?') ? '&' : '?'}lang=${code}"
          aria-current="${locale === code ? 'true' : 'false'}"
          hreflang="${code}" lang="${code}">${label}</a>`
      )}
    </div>
  `;
}

function header({ settings, locale, path, categories, user }) {
  const tr = (key) => t(locale, key);
  const navCats = (categories || []).slice(0, CATEGORY_NAV_LIMIT);
  const searchValue = '';

  return html`
    <a class="skip-link" href="#main">${tr('nav.home')} ↓</a>
    <header class="site-header">
      <div class="container header-inner">
        ${brandLink(settings, locale)}

        <nav class="nav" aria-label="Main">
          <a href="/${locale === 'sq' ? '' : `?lang=${locale}`}"
             ${raw(path === '/' ? 'aria-current="page"' : '')}>${tr('nav.home')}</a>
          <a href="/produkte${locale === 'sq' ? '' : `?lang=${locale}`}"
             ${raw(path.startsWith('/produkte') ? 'aria-current="page"' : '')}>${tr('nav.products')}</a>
          ${navCats.map((cat) => {
            const name = locale === 'en' && cat.nameEn ? cat.nameEn : locale === 'de' && cat.nameDe ? cat.nameDe : cat.name;
            const href = `/kategoria/${cat.slug}${locale === 'sq' ? '' : `?lang=${locale}`}`;
            return html`<a href="${href}"
              ${raw(path === `/kategoria/${cat.slug}` ? 'aria-current="page"' : '')}>${name}</a>`;
          })}
          <a href="/kontakt${locale === 'sq' ? '' : `?lang=${locale}`}"
             ${raw(path.startsWith('/kontakt') ? 'aria-current="page"' : '')}>${tr('nav.contact')}</a>
        </nav>

        <div class="header-tools">
          <form class="search-box" action="/produkte" method="get" role="search">
            ${raw(icon('search', { size: 17 }))}
            <input type="search" name="q" value="${searchValue}" placeholder="${tr('nav.search')}"
                   aria-label="${tr('nav.search')}" autocomplete="off">
            ${locale !== 'sq' ? html`<input type="hidden" name="lang" value="${locale}">` : ''}
            <button class="sr-only" type="submit">${tr('nav.search')}</button>
          </form>
          ${languageSwitch(locale, path)}
          ${user
            ? html`<a class="icon-btn" href="/admin" title="${tr('nav.admin')}">${raw(icon('cog', { size: 19 }))}</a>`
            : ''}
          <button class="icon-btn nav-toggle" type="button" data-open-drawer
                  aria-label="${tr('nav.menu')}" aria-expanded="false">
            ${raw(icon('menu', { size: 21 }))}
          </button>
        </div>
      </div>
    </header>

    <div class="drawer" id="drawer" data-open="false" hidden>
      <div class="drawer-backdrop" data-close-drawer></div>
      <aside class="drawer-panel" role="dialog" aria-modal="true" aria-label="${tr('nav.menu')}">
        <div class="drawer-head">
          ${brandLink(settings, locale)}
          <button class="icon-btn" type="button" data-close-drawer aria-label="Close">
            ${raw(icon('close', { size: 20 }))}
          </button>
        </div>
        <nav class="drawer-nav" aria-label="Mobile">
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
          ${isDialable(settings.phone) ? html`<a class="btn btn-block" href="${telHref(settings.phone)}">${raw(icon('phone', { size: 17 }))} ${settings.phone}</a>` : ''}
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
            ${brandLink(settings, locale)}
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
              ${isDialable(settings.phone) ? html`<li>${raw(icon('phone', { size: 16 }))}<a href="${telHref(settings.phone)}">${settings.phone}</a></li>` : ''}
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
    title, description = '', locale = 'sq', path = '/', settings, categories = [],
    user = null, body, jsonLd = null, noIndex = false, bodyClass = '',
  } = ctx;

  const metaDescription = description || settings.tagline || '';
  return html`<!DOCTYPE html>
<html lang="${locale}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title ? `${title} — ${settings.brandName || 'SharriTech'}` : (settings.brandName || 'SharriTech')}</title>
  <meta name="description" content="${metaDescription}">
  ${noIndex ? raw('<meta name="robots" content="noindex, nofollow">') : ''}
  <link rel="canonical" href="${path}">
  <link rel="stylesheet" href="/css/site.css">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <meta name="theme-color" content="#0b1120">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${settings.brandName || 'SharriTech'}">
  <meta property="og:title" content="${title || settings.brandName || 'SharriTech'}">
  <meta property="og:description" content="${metaDescription}">
  <meta property="og:locale" content="${locale === 'sq' ? 'sq_AL' : locale === 'de' ? 'de_DE' : 'en_GB'}">
  ${jsonLd ? raw(`<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`) : ''}
</head>
<body class="${bodyClass}">
  ${header({ settings, locale, path, categories, user })}
  <main id="main">${raw(body)}</main>
  ${footer({ settings, locale, categories })}
  <script src="/js/site.js" defer></script>
</body>
</html>`;
}

module.exports = { layout, header, footer, languageSwitch, brandLink };
