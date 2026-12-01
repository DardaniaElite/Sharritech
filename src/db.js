'use strict';

/**
 * Tiny JSON database.
 *
 * Why not SQLite? The site is a single-store catalogue with a handful of writes
 * per day. A JSON document in a persistent directory keeps deployment trivial
 * (no native builds, works on every free host) while still being durable:
 *   - every write goes to a temp file then `rename()` (atomic on POSIX)
 *   - a rolling `.bak` of the previous good copy is kept
 *   - writes are serialised through a promise queue so concurrent requests
 *     can never interleave and corrupt the document
 *
 * If you outgrow this (>50k products, multiple admins editing at once), the
 * shape maps 1:1 onto Postgres tables — see docs/UPGRADING.md.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');

const STORE_FILE = path.join(config.dataDir, 'store.json');
const BACKUP_FILE = path.join(config.dataDir, 'store.json.bak');
const STORE_VERSION = 1;

let cache = null;
let writeQueue = Promise.resolve();

function nowIso() {
  return new Date().toISOString();
}

function id(prefix) {
  // URL-safe, sortable-ish, collision-resistant enough for a single store.
  return `${prefix}_${Date.now().toString(36)}${crypto.randomBytes(4).toString('hex')}`;
}

function slugify(input, fallback = 'item') {
  const base = String(input || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70);
  return base || fallback;
}

function uniqueSlug(wanted, taken, fallback = 'item') {
  let base = slugify(wanted, fallback);
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base}-${i}`)) i += 1;
  return `${base}-${i}`;
}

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
      whatsapp: '', // digits only, e.g. 38344123456
      email: 'info@sharritech.com',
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
    },
    users: [],
    sessions: [],
    categories: [],
    products: [],
    messages: [],
    audit: [],
  };
}

function ensureDir() {
  fs.mkdirSync(config.dataDir, { recursive: true });
}

/** Defensive read: a corrupt file must never take the site down. */
function readFromDisk() {
  ensureDir();
  for (const candidate of [STORE_FILE, BACKUP_FILE]) {
    if (!fs.existsSync(candidate)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        if (candidate === BACKUP_FILE) {
          console.warn('[db] primary store unreadable, recovered from .bak');
        }
        return migrateShape(parsed);
      }
    } catch (err) {
      console.error(`[db] could not parse ${candidate}:`, err.message);
    }
  }
  return null;
}

/** Forward-compatible: add fields introduced by newer versions. */
function migrateShape(store) {
  const base = emptyStore();
  const merged = {
    ...base,
    ...store,
    settings: { ...base.settings, ...(store.settings || {}) },
  };
  for (const key of ['users', 'sessions', 'categories', 'products', 'messages', 'audit']) {
    if (!Array.isArray(merged[key])) merged[key] = [];
  }
  merged.version = STORE_VERSION;
  return merged;
}

function load() {
  if (cache) return cache;
  const fromDisk = readFromDisk();
  cache = fromDisk || emptyStore();
  return cache;
}

function writeAtomicSync(store) {
  ensureDir();
  store.updatedAt = nowIso();
  const payload = JSON.stringify(store, null, 2);
  const tmp = `${STORE_FILE}.${process.pid}.tmp`;

  // Keep one known-good copy before we replace the live file.
  if (fs.existsSync(STORE_FILE)) {
    try {
      fs.copyFileSync(STORE_FILE, BACKUP_FILE);
    } catch (err) {
      console.error('[db] backup failed:', err.message);
    }
  }

  const fd = fs.openSync(tmp, 'w', 0o600);
  try {
    fs.writeFileSync(fd, payload, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, STORE_FILE);
}

/**
 * Mutate the store. The callback receives the live object; whatever it returns
 * is passed back to the caller. Writes are queued so they never overlap.
 */
function mutate(fn) {
  const run = () => {
    const store = load();
    const result = fn(store);
    store.updatedAt = nowIso();
    writeAtomicSync(store);
    return result;
  };
  const next = writeQueue.then(run, run);
  // Keep the chain alive even if one write throws.
  writeQueue = next.catch(() => {});
  return next;
}

/** Read-only accessor (never hand this object out to be mutated directly). */
function read() {
  return load();
}

function save() {
  return mutate(() => true);
}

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
  STORE_FILE,
  STORE_VERSION,
  nowIso,
  id,
  slugify,
  uniqueSlug,
  emptyStore,
  load,
  read,
  mutate,
  save,
  logAudit,
};
