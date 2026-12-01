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

function formatPrice(value, currency = 'EUR') {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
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
  truncate,
  initials,
  telHref,
  waHref,
  isDialable,
  phoneDigits,
  safeUrl,
};
