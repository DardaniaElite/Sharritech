'use strict';

/**
 * Shop settings and the customer message inbox, plus the placeholder check that
 * tells a new owner which fields still hold sample values, and the counters the
 * dashboard shows.
 *
 * Split out of the single store.js. Reached only through src/store/index.js,
 * which re-exports everything, so call sites are unchanged.
 */

const db = require('../db');
const security = require('../security');
const { normalizeUrl } = require('./products');

/**
 * Which shop details the owner still has to fill in.
 *
 * The seed data is deliberately fake so the site never publishes a wrong phone
 * number. The admin dashboard lists whatever is still placeholder or empty.
 */
/** Empty, or a value that is obviously a stand-in rather than a real detail. */
const PLACEHOLDER_PATTERNS = [
  /^$/,                                     // never filled in
  /^\+?[\d\s()-]*X[\d\s()-X]*$/i,          // "+383 XX XXX XXX"
  /\b(shembull|example|placeholder|xx+)\b/i, // "Rr. Shembull 1", "info@example.com"
];

function missingSetup() {
  const settings = db.read().settings || {};
  const fields = [
    { key: 'phone', label: 'Telefoni' },
    { key: 'whatsapp', label: 'WhatsApp' },
    { key: 'email', label: 'Email-i' },
    { key: 'address', label: 'Adresa' },
    { key: 'hours', label: 'Orari' },
    { key: 'instagram', label: 'Instagram' },
    { key: 'facebook', label: 'Facebook' },
  ];
  return fields
    .filter((field) => {
      const value = String(settings[field.key] || '').trim();
      return PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(value));
    })
    .map(({ key, label }) => ({ key, label }));
}

async function updateSettings(payload, actor) {
  const updated = await db.mutate((s) => {
    const fields = {
      brandName: (v) => security.cleanText(v, 60),
      tagline: (v) => security.cleanText(v, 120),
      phone: (v) => security.cleanText(v, 40),
      whatsapp: (v) => security.cleanText(v, 30).replace(/[^\d+]/g, ''),
      email: (v) => security.cleanText(v, 120),
      address: (v) => security.cleanText(v, 200),
      hours: (v) => security.cleanText(v, 120),
      instagram: (v) => normalizeUrl(v, 200),
      facebook: (v) => normalizeUrl(v, 200),
      aboutSq: (v) => security.cleanMultiline(v, 2000),
      aboutEn: (v) => security.cleanMultiline(v, 2000),
      aboutDe: (v) => security.cleanMultiline(v, 2000),
      /* Each branch is cleaned field by field: these strings are rendered into
         the public contact page, so they get the same treatment as any other
         visitor-facing text, and an empty row is dropped rather than stored. */
      locations: (v) =>
        (Array.isArray(v) ? v : [])
          .map((loc) => ({
            name: security.cleanText(loc && loc.name, 80),
            address: security.cleanText(loc && loc.address, 200),
            phone: security.cleanText(loc && loc.phone, 40),
            hours: security.cleanText(loc && loc.hours, 120),
            /* Optional coordinates, used only by the nearest-branch helper.
               Absent is fine: the helper simply cannot measure that branch. */
            lat: coordinate(loc && loc.lat, 90),
            lng: coordinate(loc && loc.lng, 180),
          }))
          .filter((loc) => loc.name || loc.address)
          .slice(0, 6),
    };
    /**
     * A latitude or longitude, or null.
     *
     * Null rather than 0: 0 is a real coordinate in the Gulf of Guinea, and
     * treating a missing value as 0 would put a Kosovo shop in the ocean and
     * confidently call it the nearest branch.
     */
    const coordinate = (value, limit) => {
      if (value === undefined || value === null || value === '') return null;
      const parsed = Number.parseFloat(value);
      if (!Number.isFinite(parsed) || Math.abs(parsed) > limit) return null;
      return parsed;
    };

    for (const [key, clean] of Object.entries(fields)) {
      if (payload[key] !== undefined) s.settings[key] = clean(payload[key]);
    }
    /* Checkboxes: an unticked box is simply absent from the payload, so these
       cannot be read like the text fields above. */
    for (const flag of ['cookieNotice', 'branchHelper']) {
      s.settings[flag] = Boolean(payload[flag]);
    }
    if (payload.statsYears !== undefined) {
      const years = Number.parseInt(payload.statsYears, 10);
      s.settings.statsYears = Number.isFinite(years) && years >= 0 && years < 100 ? years : 10;
    }
    db.logAudit(s, actor, 'settings.updated');
    return { ...s.settings };
  });
  return { ok: true, settings: updated };
}

/* --------------------------------------------------------------- messages */

async function createMessage(payload, meta = {}) {
  const name = security.cleanText(payload.name, 80);
  const message = security.cleanMultiline(payload.message, 2000);
  if (!name) return { ok: false, error: 'Emri është i detyrueshëm.' };
  if (message.length < 5) return { ok: false, error: 'Mesazhi është shumë i shkurtër.' };

  const saved = await db.mutate((s) => {
    const entry = {
      id: db.id('msg'),
      name,
      email: security.cleanText(payload.email, 120),
      phone: security.cleanText(payload.phone, 40),
      subject: security.cleanText(payload.subject, 120),
      message,
      locale: security.cleanText(payload.locale, 5),
      read: false,
      createdAt: db.nowIso(),
      ip: meta.ip || '',
    };
    s.messages.unshift(entry);
    if (s.messages.length > 1000) s.messages.length = 1000;
    db.logAudit(s, 'visitor', 'message.received', name);
    return entry;
  });
  return { ok: true, message: saved };
}

async function markMessageRead(id, read, actor) {
  const result = await db.mutate((s) => {
    const entry = s.messages.find((m) => m.id === id);
    if (!entry) return null;
    entry.read = Boolean(read);
    db.logAudit(s, actor, 'message.read', entry.name);
    return entry;
  });
  return Boolean(result);
}

async function deleteMessage(id, actor) {
  const result = await db.mutate((s) => {
    const index = s.messages.findIndex((m) => m.id === id);
    if (index === -1) return false;
    s.messages.splice(index, 1);
    db.logAudit(s, actor, 'message.deleted');
    return true;
  });
  return result;
}

function dashboardStats() {
  const store = db.read();
  const now = Date.now();
  const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
  return {
    products: store.products.length,
    hidden: store.products.filter((p) => p.hidden).length,
    outOfStock: store.products.filter((p) => p.stock === 'out').length,
    categories: store.categories.length,
    unreadMessages: store.messages.filter((m) => !m.read).length,
    messages: store.messages.length,
    addedThisWeek: store.products.filter((p) => new Date(p.createdAt).getTime() > weekAgo).length,
    activeSessions: store.sessions.filter((s) => new Date(s.expiresAt).getTime() > now).length,
    /* Orders the shop still has to act on, and how many are untouched. */
    openOrders: (store.orders || []).filter((o) => o.status === 'new' || o.status === 'confirmed').length,
    newOrders: (store.orders || []).filter((o) => o.status === 'new').length,
    orders: (store.orders || []).length,
  };
}

module.exports = {
  PLACEHOLDER_PATTERNS,
  missingSetup,
  updateSettings,
  createMessage,
  markMessageRead,
  deleteMessage,
  dashboardStats,
};
