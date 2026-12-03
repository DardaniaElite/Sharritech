'use strict';

/**
 * Small, dependency-free template helpers. Everything is escaped by default;
 * use `raw()` only for strings this app generated itself (icons, markup).
 */

const { escapeHtml } = require('../security');

function e(value) {
  return escapeHtml(value);
}

/** Marker for already-safe HTML. */
class Safe {
  constructor(value) {
    this.value = String(value ?? '');
  }
  toString() {
    return this.value;
  }
}

function raw(value) {
  return new Safe(value);
}

/** Template literal tag: interpolations are escaped unless they are Safe. */
function html(strings, ...values) {
  let out = '';
  strings.forEach((chunk, i) => {
    out += chunk;
    if (i < values.length) {
      const value = values[i];
      if (value instanceof Safe) out += value.value;
      else if (Array.isArray(value)) out += value.map((v) => (v instanceof Safe ? v.value : escapeHtml(v))).join('');
      else if (value === null || value === undefined || value === false) out += '';
      else out += escapeHtml(value);
    }
  });
  return new Safe(out);
}

function attrs(map) {
  return Object.entries(map)
    .filter(([, v]) => v !== false && v !== null && v !== undefined && v !== '')
    .map(([k, v]) => (v === true ? k : `${k}="${escapeHtml(v)}"`))
    .join(' ');
}

/**
 * A price, or null when there is none to show.
 *
 * Zero is "no price", not "free": a product whose price the owner has not set
 * yet is offered as "price on request", and every caller already treats a null
 * return that way. Returning the truthy string "€0" defeated all of them — the
 * shop showed a €0 price tag, a €0 add-to-cart, a zero in the structured data
 * that Google reads, and the admin list never showed "pa çmim". A genuinely
 * free item should carry its own explicit flag rather than riding on 0.
 */
function formatPrice(value, currency = 'EUR') {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  const symbol = currency === 'EUR' ? '€' : `${currency} `;
  const hasCents = Math.round(n * 100) % 100 !== 0;
  const formatted = n.toLocaleString('de-DE', {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  });
  return `${symbol}${formatted}`;
}

function formatDate(iso, locale = 'sq') {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat(locale === 'sq' ? 'sq-AL' : locale === 'de' ? 'de-DE' : 'en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return String(iso).slice(0, 10);
  }
}

function formatDateTime(iso, locale = 'sq') {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat(locale === 'sq' ? 'sq-AL' : locale === 'de' ? 'de-DE' : 'en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return String(iso);
  }
}

/** Strip characters that would break out of a URL query. */
function qs(params) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, value);
  }
  const str = search.toString();
  return str ? `?${str}` : '';
}

/**
 * Re-point a path at another language, keeping everything else about it.
 *
 * Language is a property of the *page*, not of the URL: switching language must
 * not throw away a visitor's search term, sort order or page number. The old
 * code appended `?lang=xx` blindly, which produced `/produkte?lang=en&lang=de`
 * on a localised URL — Express parses that to `['en','de']`, `normalizeLocale`
 * rejects an array, and the visitor silently landed back in Albanian. Existing
 * `lang` keys are therefore replaced rather than appended, and the rest of the
 * query is carried over.
 *
 * @param {string} path Request path, with or without a query string.
 * @param {string} locale Target locale (`sq`, `en` or `de`).
 * @returns {string} Path with a single `lang` parameter, or none for Albanian
 *   (the default locale has no query marker, which keeps its URLs canonical).
 */
function localeHref(path, locale) {
  const raw = String(path || '/');
  const cut = raw.indexOf('?');
  const pathname = cut === -1 ? raw : raw.slice(0, cut);
  const search = new URLSearchParams(cut === -1 ? '' : raw.slice(cut + 1));

  search.delete('lang');
  if (locale !== 'sq') search.set('lang', locale);

  const str = search.toString();
  return str ? `${pathname}?${str}` : pathname;
}

function truncate(text, max = 140) {
  const str = String(text || '').trim();
  if (str.length <= max) return str;
  return `${str.slice(0, max - 1).trimEnd()}…`;
}

/** Returns the URL only when it is a safe http(s) link, else ''. */
function safeUrl(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  try {
    const url = new URL(text);
    return ['http:', 'https:'].includes(url.protocol) ? url.toString() : '';
  } catch {
    return '';
  }
}

function initials(name) {
  return String(name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
}

/**
 * A phone number is only actionable if it has real digits (8+), so the
 * placeholder "+383 XX XXX XXX" does not become a dead `tel:+383` link.
 */
function phoneDigits(phone) {
  return String(phone || '').replace(/\D/g, '');
}

function isDialable(phone) {
  return phoneDigits(phone).length >= 8;
}

function telHref(phone) {
  if (!isDialable(phone)) return '';
  return `tel:+${phoneDigits(phone).replace(/^0+/, '')}`;
}

/**
 * A phone number for display.
 *
 * Groups are joined with non-breaking spaces so a number never wraps across
 * lines as "+383 45" / "589 330": html-validate flags that as tel-non-breaking,
 * and a number split mid-dial is genuinely hard to read. The value is a real
 * non-breaking space (U+00A0), which is what the rule asks for and what the
 * browser needs; &nbsp; inside a template would be escaped and shown literally.
 */
function telDisplay(phone) {
  return String(phone || '')
    .trim()
    .replace(/[ \u2009\u202F]+/g, '\u00A0');
}

function waHref(number, text = '') {
  const digits = phoneDigits(number);
  if (!digits) return '';
  const suffix = text ? `?text=${encodeURIComponent(text)}` : '';
  return `https://wa.me/${digits}${suffix}`;
}

module.exports = {
  e,
  raw,
  Safe,
  html,
  attrs,
  formatPrice,
  formatDate,
  formatDateTime,
  qs,
  localeHref,
  truncate,
  initials,
  telHref,
  telDisplay,
  waHref,
  isDialable,
  phoneDigits,
  safeUrl,
};
