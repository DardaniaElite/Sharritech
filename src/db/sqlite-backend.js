'use strict';

/**
 * SQLite backend (better-sqlite3).
 *
 * Why it exists: the JSON document is fine for a single shop, but three things
 * eventually hurt — every write rewrites the whole catalogue, two processes
 * cannot share it, and there is no real query planner. SQLite fixes all three
 * and still deploys as a single file with no server to run.
 *
 * Why it keeps the same API: `store.js` and the routes are written against
 * `db.read()` and `db.mutate()`. Rather than rewriting every call site, this
 * adapter names the document in tables and reassembles it on read. The
 * catalogue is small (hundreds of rows), so the read cost is negligible, and the
 * writes gain real transactionality and indexes — which is where the win is.
 *
 * Switch with `DB_BACKEND=sqlite`. Run `npm run db:sqlite` once to import an
 * existing `data/store.json`; see docs/ARCHITECTURE.md.
 */

const fs = require('fs');
const path = require('path');
const config = require('../config');
const logger = require('../logger');
const { nowIso, id, slugify, uniqueSlug, emptyStore, STORE_VERSION } = require('./shapes');

const DB_FILE = path.join(config.dataDir, 'store.db');

/** Collections that live in their own table, in the order the document lists them. */
const TABLES = {
  users: [
    'username', 'displayName', 'email', 'role', 'passwordHash',
    /* Second factor. `totpSecret` empty means 2FA is not enrolled, which is
       the only state that existed before this feature. */
    'totpSecret', 'totpSecretPending', 'totpEnrolledAt', 'recoveryCodes',
  ],
  devices: [
    'userId', 'tokenHash', 'label', 'userAgent', 'firstIp', 'lastIp',
    'createdAt', 'lastSeenAt', 'revokedAt',
    /* Set while a device waits to be approved by an already-trusted browser;
       the waiting browser trades this id for its cookie. */
    'claimId',
  ],
  challenges: ['userId', 'needsCode', 'needsApproval', 'attempts', 'ip', 'userAgent', 'createdAt'],
  sessions: ['userId', 'tokenHash', 'csrf', 'createdAt', 'expiresAt', 'ip', 'userAgent'],
  categories: ['slug', 'name', 'nameEn', 'nameDe', 'description', 'icon', 'sortOrder'],
  products: [
    'slug', 'name', 'nameEn', 'nameDe', 'brand', 'categoryId', 'price', 'oldPrice',
    'currency', 'warranty', 'barcode', 'description', 'specs', 'images', 'stock',
    'featured', 'hidden', 'visible', 'legacyUrl', 'createdAt', 'updatedAt',
  ],
  messages: ['name', 'email', 'phone', 'subject', 'message', 'locale', 'read', 'createdAt', 'ip'],
  /* An order is a nested document: priced lines and a status history. Both are
     stored as JSON text rather than modelled as child tables, because nothing
     ever queries an individual line — the whole order is read and rendered. */
  orders: [
    'number', 'status', 'name', 'phone', 'email', 'fulfilment', 'address', 'city',
    'note', 'branch', 'locale', 'lines', 'subtotal', 'count', 'ip', 'location',
    'createdAt', 'updatedAt', 'history',
  ],
  audit: ['actor', 'action', 'detail', 'at'],
};

/** Columns stored as JSON text rather than a native type. */
const JSON_COLUMNS = new Set(['specs', 'images', 'lines', 'location', 'history', 'recoveryCodes']);

/**
 * Values used when a row arrives without a NOT NULL column.
 *
 * Rows written by older versions (or by a hand-edited store.json) can be
 * missing fields the schema now requires. Filling them here keeps an import
 * working instead of failing on the first legacy row.
 */
const NOT_NULL_DEFAULTS = {
  users: { username: 'admin', passwordHash: '', createdAt: () => nowIso() },
  sessions: {
    userId: '',
    tokenHash: '',
    csrf: '',
    createdAt: () => nowIso(),
    expiresAt: () => new Date(Date.now() + 86400000).toISOString(),
  },
  categories: { slug: '', name: '', createdAt: () => nowIso(), updatedAt: () => nowIso() },
  products: { slug: '', name: '', createdAt: () => nowIso(), updatedAt: () => nowIso() },
  messages: { name: '', message: '', createdAt: () => nowIso() },
  orders: { number: '', name: '', createdAt: () => nowIso(), updatedAt: () => nowIso() },
  devices: { userId: '', tokenHash: '', createdAt: () => nowIso(), lastSeenAt: () => nowIso() },
  challenges: { userId: '', createdAt: () => nowIso(), attempts: 0 },
  audit: { at: () => nowIso() },
};

let db = null;
let Database = null;
let writeQueue = Promise.resolve();
/** Column names actually present per table, cached after the first PRAGMA. */
let knownColumns = null;

function requireDriver() {
  if (Database) return Database;
  try {
    // Loaded lazily so the JSON backend works without the native module.
    Database = require('better-sqlite3');
    return Database;
  } catch (err) {
    throw new Error(
      'DB_BACKEND=sqlite needs better-sqlite3 installed (npm install better-sqlite3). ' +
        `Underlying error: ${err.message}`
    );
  }
}

function open() {
  if (db) return db;
  const Driver = requireDriver();
  fs.mkdirSync(config.dataDir, { recursive: true });
  db = new Driver(DB_FILE);
  // WAL lets a reader (the storefront) run while a writer (the admin) commits.
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = FULL'); // durability over a few ms of speed
  db.pragma('foreign_keys = ON');
  createSchema();
  return db;
}

function createSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      displayName TEXT, email TEXT, role TEXT,
      passwordHash TEXT NOT NULL,
      mustChangePassword INTEGER DEFAULT 1,
      lastLoginAt TEXT, passwordChangedAt TEXT,
      /* Second factor. An empty secret means not enrolled — the state every
         account was in before this existed. */
      totpSecret TEXT, totpSecretPending TEXT, totpEnrolledAt TEXT,
      recoveryCodes TEXT,
      createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      tokenHash TEXT NOT NULL UNIQUE,
      csrf TEXT NOT NULL,
      createdAt TEXT NOT NULL, expiresAt TEXT NOT NULL,
      ip TEXT, userAgent TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(tokenHash);
    CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expiresAt);

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL, nameEn TEXT, nameDe TEXT,
      description TEXT, icon TEXT,
      sortOrder INTEGER DEFAULT 0,
      createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_categories_slug ON categories(slug);

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL, nameEn TEXT, nameDe TEXT,
      brand TEXT, categoryId TEXT REFERENCES categories(id) ON DELETE SET NULL,
      price REAL, oldPrice REAL,
      currency TEXT DEFAULT 'EUR', warranty TEXT, barcode TEXT,
      description TEXT, specs TEXT, images TEXT,
      stock TEXT DEFAULT 'in',
      featured INTEGER DEFAULT 0, hidden INTEGER DEFAULT 0, visible INTEGER DEFAULT 1,
      legacyUrl TEXT,
      createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_products_slug ON products(slug);
    CREATE INDEX IF NOT EXISTS idx_products_category ON products(categoryId);
    CREATE INDEX IF NOT EXISTS idx_products_featured ON products(featured);

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL, email TEXT, phone TEXT, subject TEXT,
      message TEXT NOT NULL, locale TEXT,
      read INTEGER DEFAULT 0,
      createdAt TEXT NOT NULL, ip TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_messages_created ON messages(createdAt);
    CREATE INDEX IF NOT EXISTS idx_messages_read ON messages(read);

    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL, tokenHash TEXT NOT NULL,
      label TEXT, userAgent TEXT, firstIp TEXT, lastIp TEXT,
      createdAt TEXT NOT NULL, lastSeenAt TEXT,
      revokedAt TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_devices_token ON devices(tokenHash);
    CREATE INDEX IF NOT EXISTS idx_devices_user ON devices(userId);

    /* Half-finished logins. Never a session: everything in here is worth
       nothing once it expires, and it is deleted the moment it is used. */
    CREATE TABLE IF NOT EXISTS challenges (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL,
      needsCode INTEGER DEFAULT 0, needsApproval INTEGER DEFAULT 0,
      attempts INTEGER DEFAULT 0,
      ip TEXT, userAgent TEXT, createdAt TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_challenges_created ON challenges(createdAt);

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      number TEXT NOT NULL, status TEXT DEFAULT 'new',
      name TEXT NOT NULL, phone TEXT, email TEXT,
      fulfilment TEXT, address TEXT, city TEXT, note TEXT, branch TEXT, locale TEXT,
      lines TEXT, subtotal REAL DEFAULT 0, count INTEGER DEFAULT 0,
      ip TEXT, location TEXT,
      createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL,
      history TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(createdAt);
    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);

    CREATE TABLE IF NOT EXISTS audit (
      id TEXT PRIMARY KEY, actor TEXT, action TEXT, detail TEXT, at TEXT NOT NULL
    );
  `);

  const upsertMeta = db.prepare(
    'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  );
  if (!db.prepare('SELECT value FROM meta WHERE key = ?').get('createdAt')) {
    const fresh = emptyStore();
    upsertMeta.run('createdAt', fresh.createdAt);
    setMeta(fresh);
  }
}

function setMeta(store) {
  const upsert = db.prepare(
    'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  );
  migrateColumns();
  for (const [key, value] of Object.entries(store.settings || {})) {
    upsert.run(`settings.${key}`, JSON.stringify(value));
  }
  upsert.run('version', String(store.version || STORE_VERSION));
  upsert.run('updatedAt', store.updatedAt || nowIso());
}

/**
 * Columns added to an existing table after it first shipped.
 *
 * `CREATE TABLE IF NOT EXISTS` does nothing to a table that already exists, so a
 * shop that has been running would never gain the new column and every write
 * would drop it. Adding it here keeps upgrades working without a migration step
 * the operator has to remember.
 */
function migrateColumns() {
  const additions = [
    ['devices', 'claimId', 'TEXT'],
    ['users', 'totpSecret', 'TEXT'],
    ['users', 'totpSecretPending', 'TEXT'],
    ['users', 'totpEnrolledAt', 'TEXT'],
    ['users', 'recoveryCodes', 'TEXT'],
  ];
  for (const [table, column, type] of additions) {
    if (!tableColumns(table).has(column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
      delete knownColumns[table];
    }
  }
}

function tableColumns(table) {
  if (!knownColumns) knownColumns = {};
  if (!knownColumns[table]) {
    knownColumns[table] = new Set(
      db.prepare(`PRAGMA table_info(${table})`).all().map((row) => row.name)
    );
  }
  return knownColumns[table];
}

/** Read one collection back into exactly the objects the app expects. */
function readTable(table) {
  const rows = db.prepare(`SELECT * FROM ${table}`).all();
  return rows.map((row) => {
    const out = { ...row };
    for (const column of JSON_COLUMNS) {
      if (typeof out[column] === 'string' && out[column] !== '') {
        try {
          out[column] = JSON.parse(out[column]);
        } catch {
          out[column] = [];
        }
      }
    }
    // SQLite has no booleans; restore the flags the views test truthily.
    for (const flag of ['featured', 'hidden', 'visible', 'read', 'mustChangePassword']) {
      if (flag in out) out[flag] = Boolean(out[flag]);
    }
    return out;
  });
}

/** Assemble the whole document. Called on every read(); see the note above. */
function readDocument() {
  open();
  const settings = { ...emptyStore().settings };
  for (const row of db.prepare('SELECT key, value FROM meta').all()) {
    if (!row.key.startsWith('settings.')) continue;
    const key = row.key.slice('settings.'.length);
    try {
      settings[key] = JSON.parse(row.value);
    } catch {
      settings[key] = row.value;
    }
  }

  const document = {
    version: STORE_VERSION,
    createdAt:
      (db.prepare('SELECT value FROM meta WHERE key = ?').get('createdAt') || {}).value ||
      nowIso(),
    updatedAt:
      (db.prepare('SELECT value FROM meta WHERE key = ?').get('updatedAt') || {}).value ||
      nowIso(),
    settings,
  };
  for (const table of Object.keys(TABLES)) document[table] = readTable(table);

  // Preserve the document's orders that SQL does not model: messages newest
  // first, audit newest first, products newest first.
  document.messages.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  document.orders.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  document.audit.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  document.products.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return document;
}

/**
 * Replace every table from an in-memory document, inside one transaction.
 *
 * This is the honest trade-off of the adapter approach: a mutation rewrites the
 * collections the app touched. It is still one atomic transaction, and the
 * catalogue is small — but it is the reason the JSON backend remains the
 * default for this project's size.
 */
function writeDocument(store) {
  const insert = (table, rows) => {
    db.prepare(`DELETE FROM ${table}`).run();
    if (!rows || !rows.length) return;
    const columns = tableColumns(table);
    const defaults = NOT_NULL_DEFAULTS[table] || {};
    for (const row of rows) {
      // Fill anything the schema requires but this row never had.
      const complete = { ...row };
      for (const [column, fallback] of Object.entries(defaults)) {
        if (complete[column] === undefined || complete[column] === null) {
          complete[column] = typeof fallback === 'function' ? fallback() : fallback;
        }
      }
      const names = [];
      const values = [];
      for (const [key, value] of Object.entries(complete)) {
        if (!columns.has(key)) continue;
        names.push(key);
        if (JSON_COLUMNS.has(key)) values.push(JSON.stringify(value ?? []));
        else if (typeof value === 'boolean') values.push(value ? 1 : 0);
        else values.push(value === undefined ? null : value);
      }
      const sql = `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names
        .map(() => '?')
        .join(', ')})`;
      db.prepare(sql).run(...values);
    }
  };

  db.transaction(() => {
    // Categories before products (foreign key), users before sessions.
    for (const table of ['categories', 'products', 'users', 'sessions', 'devices', 'challenges', 'messages', 'orders', 'audit']) {
      insert(table, store[table]);
    }
    setMeta({ ...store, updatedAt: nowIso() });
  })();
}

const backend = {
  name: 'sqlite',
  file: DB_FILE,

  load() {
    open();
    return backend.read();
  },

  read() {
    return readDocument();
  },

  /**
   * Mutate inside a transaction.
   *
   * `better-sqlite3` is synchronous, so the callback must not await. Anything the
   * callback changes is written in one transaction; if it throws, SQLite rolls
   * back for us.
   */
  mutate(fn) {
    const run = () => {
      open();
      const store = backend.read();
      const result = fn(store);
      writeDocument(store);
      return result;
    };
    const next = writeQueue.then(run, run);
    writeQueue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  },

  save() {
    return backend.mutate(() => true);
  },

  close() {
    if (db) {
      try {
        db.close();
      } catch (err) {
        logger.warn({ message: err.message }, 'sqlite close failed');
      }
      db = null;
    }
  },

  isEmpty() {
    open();
    const row = db.prepare('SELECT COUNT(*) AS n FROM products').get();
    return row.n === 0;
  },

  /** Escape hatch for scripts that genuinely want SQL. */
  raw() {
    open();
    return db;
  },
};

module.exports = {
  backend,
  load: backend.load,
  read: backend.read,
  mutate: backend.mutate,
  save: backend.save,
  close: backend.close,
  isEmpty: backend.isEmpty,
  raw: backend.raw,
  DB_FILE,
  STORE_VERSION,
  nowIso,
  id,
  slugify,
  uniqueSlug,
  emptyStore,
};
