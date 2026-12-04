'use strict';

/**
 * Shared data shapes.
 *
 * These are the only things both storage backends must agree on: the ids, the
 * slug rules, the default document, and the audit log. Keeping them here means
 * `store.js` never has to care which backend it is talking to.
 */

const crypto = require('crypto');
const config = require('../config');

const STORE_VERSION = 3;
/** Backwards-compatible alias used by the backends. */
const SCHEMA_VERSION = STORE_VERSION;

const COLLECTION_KEYS = [
  'categories',
  'products',
  'users',
  'customers',
  'sessions',
  'messages',
  'orders',
  'audit',
  'shifts',
  'staffRequests',
  'resets',
  'outbox',
  'devices',
  'challenges',
  'totp',
  'stockMovements',
  'backInStock',
  'reviews',
  'coupons',
  'paymentEvents',
];

function nowIso() {
  return new Date().toISOString();
}

/**
 * URL-safe, roughly sortable, collision-resistant id.
 * @param {string} prefix e.g. 'prd', 'cat', 'msg'
 */
function id(prefix) {
  return `${prefix}_${Date.now().toString(36)}${crypto.randomBytes(4).toString('hex')}`;
}

/**
 * Slugify, including the Albanian characters that NFD does not decompose.
 * @param {string} input
 * @param {string} [fallback]
 */
function slugify(input, fallback = 'item') {
  const base = String(input || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .replace(/[ëË]/g, 'e')
    .replace(/[çÇ]/g, 'c')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70);
  return base || fallback;
}

/** Append -2, -3 … until the slug is unused. */
function uniqueSlug(wanted, taken, fallback = 'item') {
  const base = slugify(wanted, fallback);
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base}-${i}`)) i += 1;
  return `${base}-${i}`;
}

/**
 * The document a brand-new installation starts from.
 *
 * Contact details are deliberately obvious placeholders: the admin panel flags
 * them as "missing setup" until they are replaced with real ones, so a
 * half-configured shop cannot quietly go live with a fake phone number.
 */
function emptyStore() {
  const ts = nowIso();
  return {
    version: STORE_VERSION,
    createdAt: ts,
    updatedAt: ts,
    settings: {
      brandName: 'SharriTech',
      tagline: 'Elektronikë & Pajisje Shtëpiake',
      phone: '+383 XX XXX XXX',
      whatsapp: '',
      email: 'sharritech@outlook.com',
      address: 'Rr. Shembull 1, Prishtinë, Kosovë',
      hours: 'Hën–Sht: 09:00–20:00',
      instagram: '',
      facebook: '',
      aboutSq: '',
      aboutEn: '',
      aboutDe: '',
      statsYears: 10,
      defaultLocale: config.defaults.locale,
      maintenance: false,
      /* Cookie consent and the nearest-branch helper are both optional. The
         helper exists to be useful, never to gate anything: nothing on the site
         refuses a visitor for declining it. */
      cookieNotice: true,
      branchHelper: false,
      /* Delivery & Kosovo checkout configuration (EUR) */
      deliveryFee: 0,
      expressDeliveryFee: 5,
      freeDeliveryThreshold: 0,
      vatRate: 18,
      guestCheckoutEnabled: true,
      /* Payment configuration (never stores secrets; secrets live in .env) */
      codEnabled: true,
      bankTransferEnabled: true,
      bankName: '',
      bankAccountName: 'SharriTech',
      bankIban: '',
      bankBic: '',
      bankInstructions: '',
    },
    users: [],
    /* Shoppers. Separate from `users` so nothing that signs up on the storefront
       can ever become staff. */
    customers: [],
    sessions: [],
    categories: [],
    products: [],
    messages: [],
    orders: [],
    devices: [],
    challenges: [],
    /* Courier duty shifts and requests to join the staff. */
    shifts: [],
    staffRequests: [],
    /* Password reset tokens, stored hashed. */
    resets: [],
    /* Every email the shop sent or would have sent, so "did they get it?" has an
       answer and a half-configured mailbox loses nothing. */
    outbox: [],
    audit: [],
    totp: [],
    stockMovements: [],
    backInStock: [],
    reviews: [],
    coupons: [],
    paymentEvents: [],
  };
}

/** Append an audit entry to a store document, capped at 500 entries. */
function logAudit(store, actor, action, detail) {
  const entry = {
    id: id('aud'),
    at: nowIso(),
    actor: actor || 'system',
    action,
    detail: detail || '',
  };
  store.audit.unshift(entry);
  if (store.audit.length > 500) store.audit.length = 500;
  return entry;
}

module.exports = {
  STORE_VERSION,
  SCHEMA_VERSION,
  COLLECTION_KEYS,
  nowIso,
  id,
  slugify,
  uniqueSlug,
  emptyStore,
  logAudit,
};
