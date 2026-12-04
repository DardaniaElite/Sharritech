'use strict';

/**
 * SQLite storage backend (`data/store.db`) with versioned migrations, relational
 * core tables + typed document collections, secondary indexes, ACID transactions,
 * and `PRAGMA data_version` snapshot caching.
 *
 * Maintains 100% behavioral parity with `json-backend.js` across all 20 store
 * collections while giving production deployments WAL concurrency, atomic
 * rollback, indexed queries, and safe online backups (`VACUUM INTO`).
 */

const fs = require('fs');
const path = require('path');
const config = require('../config');
const logger = require('../logger');
const { SCHEMA_VERSION, COLLECTION_KEYS, emptyStore } = require('./shapes');

const DB_FILE = path.join(config.dataDir, 'store.db');

/** JSON-safe deep copy (the store is plain JSON data). */
function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

let Database = null;
function loadDriver() {
  if (Database) return Database;
  try {
    Database = require('better-sqlite3');
    return Database;
  } catch (err) {
    const wrapped = new Error(
      'DB_BACKEND=sqlite requires the `better-sqlite3` package (`npm install`).'
    );
    wrapped.cause = err;
    throw wrapped;
  }
}

/* ----------------------------------------------------- versioned migrations */

const MIGRATIONS = [
  {
    version: 1,
    name: '001_initial_core_schema',
    up(conn) {
      conn.exec(`
        CREATE TABLE IF NOT EXISTS meta (
          key   TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS settings (
          key   TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS categories (
          id             TEXT PRIMARY KEY,
          slug           TEXT NOT NULL UNIQUE,
          name           TEXT NOT NULL,
          nameEn         TEXT NOT NULL DEFAULT '',
          nameDe         TEXT NOT NULL DEFAULT '',
          description    TEXT NOT NULL DEFAULT '',
          icon           TEXT NOT NULL DEFAULT 'box',
          sortOrder      INTEGER NOT NULL DEFAULT 0,
          parentId       TEXT,
          image          TEXT NOT NULL DEFAULT '',
          seoTitle       TEXT NOT NULL DEFAULT '',
          seoDescription TEXT NOT NULL DEFAULT '',
          extraJson      TEXT NOT NULL DEFAULT '{}',
          createdAt      TEXT NOT NULL,
          updatedAt      TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_categories_sort ON categories(sortOrder, name);
        CREATE INDEX IF NOT EXISTS idx_categories_parent ON categories(parentId);

        CREATE TABLE IF NOT EXISTS products (
          id                TEXT PRIMARY KEY,
          slug              TEXT NOT NULL UNIQUE,
          name              TEXT NOT NULL,
          nameEn            TEXT NOT NULL DEFAULT '',
          nameDe            TEXT NOT NULL DEFAULT '',
          brand             TEXT NOT NULL DEFAULT '',
          categoryId        TEXT REFERENCES categories(id) ON DELETE SET NULL,
          price             REAL,
          oldPrice          REAL,
          currency          TEXT NOT NULL DEFAULT 'EUR',
          warranty          TEXT NOT NULL DEFAULT '',
          barcode           TEXT NOT NULL DEFAULT '',
          sku               TEXT NOT NULL DEFAULT '',
          condition         TEXT NOT NULL DEFAULT 'new',
          description       TEXT NOT NULL DEFAULT '',
          specs             TEXT NOT NULL DEFAULT '[]',
          images            TEXT NOT NULL DEFAULT '[]',
          spin              TEXT NOT NULL DEFAULT '[]',
          stock             TEXT NOT NULL DEFAULT 'in',
          stockQty          INTEGER,
          lowStockThreshold INTEGER NOT NULL DEFAULT 3,
          trackInventory    INTEGER NOT NULL DEFAULT 0,
          featured          INTEGER NOT NULL DEFAULT 0,
          hidden            INTEGER NOT NULL DEFAULT 0,
          legacyUrl         TEXT NOT NULL DEFAULT '',
          extraJson         TEXT NOT NULL DEFAULT '{}',
          createdAt         TEXT NOT NULL,
          updatedAt         TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_products_category ON products(categoryId);
        CREATE INDEX IF NOT EXISTS idx_products_visible  ON products(hidden, featured);
        CREATE INDEX IF NOT EXISTS idx_products_brand    ON products(brand);
        CREATE INDEX IF NOT EXISTS idx_products_stock    ON products(stock);
        CREATE INDEX IF NOT EXISTS idx_products_price    ON products(price);
        CREATE INDEX IF NOT EXISTS idx_products_barcode  ON products(barcode);

        CREATE TABLE IF NOT EXISTS users (
          id                 TEXT PRIMARY KEY,
          username           TEXT NOT NULL UNIQUE,
          displayName        TEXT NOT NULL DEFAULT '',
          email              TEXT NOT NULL DEFAULT '',
          passwordHash       TEXT NOT NULL,
          role               TEXT NOT NULL DEFAULT 'admin',
          mustChangePassword INTEGER NOT NULL DEFAULT 0,
          forcePasswordChange INTEGER NOT NULL DEFAULT 0,
          disabledAt         TEXT NOT NULL DEFAULT '',
          provider           TEXT NOT NULL DEFAULT '',
          providerSubject    TEXT NOT NULL DEFAULT '',
          providerBoundAt    TEXT NOT NULL DEFAULT '',
          lastLoginAt        TEXT,
          extraJson          TEXT NOT NULL DEFAULT '{}',
          createdAt          TEXT NOT NULL,
          updatedAt          TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

        CREATE TABLE IF NOT EXISTS customers (
          id              TEXT PRIMARY KEY,
          email           TEXT NOT NULL UNIQUE,
          name            TEXT NOT NULL DEFAULT '',
          phone           TEXT NOT NULL DEFAULT '',
          passwordHash    TEXT NOT NULL DEFAULT '',
          provider        TEXT NOT NULL DEFAULT 'password',
          providerSubject TEXT NOT NULL DEFAULT '',
          wishlist        TEXT NOT NULL DEFAULT '[]',
          extraJson       TEXT NOT NULL DEFAULT '{}',
          createdAt       TEXT NOT NULL,
          lastLoginAt     TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_customers_email ON customers(email);

        CREATE TABLE IF NOT EXISTS sessions (
          id         TEXT PRIMARY KEY,
          kind       TEXT NOT NULL DEFAULT 'staff',
          userId     TEXT,
          customerId TEXT,
          tokenHash  TEXT NOT NULL DEFAULT '',
          csrf       TEXT NOT NULL DEFAULT '',
          ip         TEXT NOT NULL DEFAULT '',
          ua         TEXT NOT NULL DEFAULT '',
          userAgent  TEXT NOT NULL DEFAULT '',
          createdAt  TEXT NOT NULL,
          lastSeenAt TEXT NOT NULL DEFAULT '',
          expiresAt  TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_sessions_expires  ON sessions(expiresAt);
        CREATE INDEX IF NOT EXISTS idx_sessions_user     ON sessions(userId);
        CREATE INDEX IF NOT EXISTS idx_sessions_customer ON sessions(customerId);

        CREATE TABLE IF NOT EXISTS messages (
          id        TEXT PRIMARY KEY,
          name      TEXT NOT NULL,
          email     TEXT NOT NULL DEFAULT '',
          phone     TEXT NOT NULL DEFAULT '',
          subject   TEXT NOT NULL DEFAULT '',
          product   TEXT NOT NULL DEFAULT '',
          message   TEXT NOT NULL,
          locale    TEXT NOT NULL DEFAULT 'sq',
          ip        TEXT NOT NULL DEFAULT '',
          read      INTEGER NOT NULL DEFAULT 0,
          extraJson TEXT NOT NULL DEFAULT '{}',
          createdAt TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_messages_created ON messages(createdAt DESC);

        CREATE TABLE IF NOT EXISTS orders (
          id             TEXT PRIMARY KEY,
          number         TEXT NOT NULL,
          accessToken    TEXT NOT NULL DEFAULT '',
          idempotencyKey TEXT NOT NULL DEFAULT '',
          customerId     TEXT,
          status         TEXT NOT NULL DEFAULT 'new',
          paymentMethod  TEXT NOT NULL DEFAULT 'cod',
          paymentStatus  TEXT NOT NULL DEFAULT 'unpaid',
          paymentProvider TEXT NOT NULL DEFAULT '',
          paymentRef     TEXT NOT NULL DEFAULT '',
          fulfilment     TEXT NOT NULL DEFAULT 'pickup',
          deliveryMethod TEXT NOT NULL DEFAULT 'standard',
          branch         TEXT NOT NULL DEFAULT '',
          name           TEXT NOT NULL,
          phone          TEXT NOT NULL,
          email          TEXT NOT NULL DEFAULT '',
          address        TEXT NOT NULL DEFAULT '',
          city           TEXT NOT NULL DEFAULT '',
          companyName    TEXT NOT NULL DEFAULT '',
          companyTaxId   TEXT NOT NULL DEFAULT '',
          note           TEXT NOT NULL DEFAULT '',
          couponCode     TEXT NOT NULL DEFAULT '',
          discountAmount REAL NOT NULL DEFAULT 0,
          deliveryFee    REAL NOT NULL DEFAULT 0,
          lines          TEXT NOT NULL DEFAULT '[]',
          subtotal       REAL NOT NULL DEFAULT 0,
          total          REAL NOT NULL DEFAULT 0,
          vatAmount      REAL NOT NULL DEFAULT 0,
          currency       TEXT NOT NULL DEFAULT 'EUR',
          locale         TEXT NOT NULL DEFAULT 'sq',
          stockDeducted  INTEGER NOT NULL DEFAULT 0,
          history        TEXT NOT NULL DEFAULT '[]',
          proof          TEXT NOT NULL DEFAULT '[]',
          internalNotes  TEXT NOT NULL DEFAULT '[]',
          extraJson      TEXT NOT NULL DEFAULT '{}',
          createdAt      TEXT NOT NULL,
          updatedAt      TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_orders_created  ON orders(createdAt DESC);
        CREATE INDEX IF NOT EXISTS idx_orders_status   ON orders(status);
        CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customerId);
        CREATE INDEX IF NOT EXISTS idx_orders_number   ON orders(number);

        CREATE TABLE IF NOT EXISTS audit (
          seq       INTEGER PRIMARY KEY AUTOINCREMENT,
          at        TEXT NOT NULL,
          action    TEXT NOT NULL,
          actor     TEXT NOT NULL DEFAULT '',
          ip        TEXT NOT NULL DEFAULT '',
          detail    TEXT NOT NULL DEFAULT '{}'
        );
        CREATE INDEX IF NOT EXISTS idx_audit_at ON audit(at DESC);
      `);
    },
  },
  {
    version: 2,
    name: '002_duty_security_mail_and_collections',
    up(conn) {
      // Ensure columns exist if upgrading an older v1 SQLite database
      const ensureColumn = (table, col, def) => {
        const cols = conn.pragma(`table_info(${table})`).map((c) => c.name);
        if (!cols.includes(col)) {
          conn.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
        }
      };

      ensureColumn('categories', 'parentId', 'TEXT');
      ensureColumn('categories', 'image', "TEXT NOT NULL DEFAULT ''");
      ensureColumn('categories', 'seoTitle', "TEXT NOT NULL DEFAULT ''");
      ensureColumn('categories', 'seoDescription', "TEXT NOT NULL DEFAULT ''");
      ensureColumn('categories', 'extraJson', "TEXT NOT NULL DEFAULT '{}'");

      ensureColumn('products', 'sku', "TEXT NOT NULL DEFAULT ''");
      ensureColumn('products', 'condition', "TEXT NOT NULL DEFAULT 'new'");
      ensureColumn('products', 'spin', "TEXT NOT NULL DEFAULT '[]'");
      ensureColumn('products', 'stockQty', 'INTEGER');
      ensureColumn('products', 'lowStockThreshold', 'INTEGER NOT NULL DEFAULT 3');
      ensureColumn('products', 'trackInventory', 'INTEGER NOT NULL DEFAULT 0');
      ensureColumn('products', 'extraJson', "TEXT NOT NULL DEFAULT '{}'");

      ensureColumn('users', 'email', "TEXT NOT NULL DEFAULT ''");
      ensureColumn('users', 'forcePasswordChange', 'INTEGER NOT NULL DEFAULT 0');
      ensureColumn('users', 'disabledAt', "TEXT NOT NULL DEFAULT ''");
      ensureColumn('users', 'provider', "TEXT NOT NULL DEFAULT ''");
      ensureColumn('users', 'providerSubject', "TEXT NOT NULL DEFAULT ''");
      ensureColumn('users', 'providerBoundAt', "TEXT NOT NULL DEFAULT ''");
      ensureColumn('users', 'extraJson', "TEXT NOT NULL DEFAULT '{}'");
      ensureColumn('users', 'updatedAt', "TEXT NOT NULL DEFAULT ''");

      ensureColumn('sessions', 'kind', "TEXT NOT NULL DEFAULT 'staff'");
      ensureColumn('sessions', 'customerId', 'TEXT');
      ensureColumn('sessions', 'tokenHash', "TEXT NOT NULL DEFAULT ''");
      ensureColumn('sessions', 'csrf', "TEXT NOT NULL DEFAULT ''");
      ensureColumn('sessions', 'ua', "TEXT NOT NULL DEFAULT ''");
      ensureColumn('sessions', 'userAgent', "TEXT NOT NULL DEFAULT ''");
      ensureColumn('sessions', 'lastSeenAt', "TEXT NOT NULL DEFAULT ''");

      ensureColumn('messages', 'extraJson', "TEXT NOT NULL DEFAULT '{}'");

      ensureColumn('orders', 'accessToken', "TEXT NOT NULL DEFAULT ''");
      ensureColumn('orders', 'idempotencyKey', "TEXT NOT NULL DEFAULT ''");
      ensureColumn('orders', 'customerId', 'TEXT');
      ensureColumn('orders', 'paymentMethod', "TEXT NOT NULL DEFAULT 'cod'");
      ensureColumn('orders', 'paymentStatus', "TEXT NOT NULL DEFAULT 'unpaid'");
      ensureColumn('orders', 'paymentProvider', "TEXT NOT NULL DEFAULT ''");
      ensureColumn('orders', 'paymentRef', "TEXT NOT NULL DEFAULT ''");
      ensureColumn('orders', 'deliveryMethod', "TEXT NOT NULL DEFAULT 'standard'");
      ensureColumn('orders', 'companyName', "TEXT NOT NULL DEFAULT ''");
      ensureColumn('orders', 'companyTaxId', "TEXT NOT NULL DEFAULT ''");
      ensureColumn('orders', 'couponCode', "TEXT NOT NULL DEFAULT ''");
      ensureColumn('orders', 'discountAmount', 'REAL NOT NULL DEFAULT 0');
      ensureColumn('orders', 'deliveryFee', 'REAL NOT NULL DEFAULT 0');
      ensureColumn('orders', 'total', 'REAL NOT NULL DEFAULT 0');
      ensureColumn('orders', 'vatAmount', 'REAL NOT NULL DEFAULT 0');
      ensureColumn('orders', 'stockDeducted', 'INTEGER NOT NULL DEFAULT 0');
      ensureColumn('orders', 'proof', "TEXT NOT NULL DEFAULT '[]'");
      ensureColumn('orders', 'internalNotes', "TEXT NOT NULL DEFAULT '[]'");
      ensureColumn('orders', 'extraJson', "TEXT NOT NULL DEFAULT '{}'");

      // Auxiliary JSON-keyed relational table for document collections
      conn.exec(`
        CREATE TABLE IF NOT EXISTS collection_records (
          collection TEXT NOT NULL,
          id         TEXT NOT NULL,
          seq        INTEGER NOT NULL DEFAULT 0,
          data       TEXT NOT NULL,
          PRIMARY KEY (collection, id)
        );
        CREATE INDEX IF NOT EXISTS idx_collection_seq ON collection_records(collection, seq);
      `);
    },
  },
  {
    version: 3,
    name: '003_reviews_coupons_inventory_indexes',
    up(conn) {
      conn.exec(`
        CREATE TABLE IF NOT EXISTS reviews (
          id               TEXT PRIMARY KEY,
          productId        TEXT NOT NULL,
          customerId       TEXT,
          author           TEXT NOT NULL,
          email            TEXT NOT NULL DEFAULT '',
          rating           INTEGER NOT NULL,
          title            TEXT NOT NULL DEFAULT '',
          body             TEXT NOT NULL DEFAULT '',
          verifiedPurchase INTEGER NOT NULL DEFAULT 0,
          status           TEXT NOT NULL DEFAULT 'pending',
          moderatedBy      TEXT NOT NULL DEFAULT '',
          moderatedAt      TEXT NOT NULL DEFAULT '',
          createdAt        TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_reviews_product ON reviews(productId, status);
        CREATE INDEX IF NOT EXISTS idx_reviews_status  ON reviews(status, createdAt DESC);

        CREATE TABLE IF NOT EXISTS coupons (
          id               TEXT PRIMARY KEY,
          code             TEXT NOT NULL UNIQUE,
          description      TEXT NOT NULL DEFAULT '',
          type             TEXT NOT NULL DEFAULT 'percent',
          value            REAL NOT NULL DEFAULT 0,
          minOrder         REAL NOT NULL DEFAULT 0,
          maxDiscount      REAL,
          maxUses          INTEGER,
          usedCount        INTEGER NOT NULL DEFAULT 0,
          perCustomerLimit INTEGER NOT NULL DEFAULT 0,
          categoryId       TEXT,
          brand            TEXT NOT NULL DEFAULT '',
          startsAt         TEXT NOT NULL DEFAULT '',
          expiresAt        TEXT NOT NULL DEFAULT '',
          active           INTEGER NOT NULL DEFAULT 1,
          createdAt        TEXT NOT NULL,
          updatedAt        TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_coupons_code ON coupons(code);
      `);
    },
  },
];

// Document collections persisted in `collection_records`
const DOC_COLLECTIONS = [
  'shifts',
  'staffRequests',
  'resets',
  'outbox',
  'devices',
  'challenges',
  'totp',
  'stockMovements',
  'backInStock',
  'paymentEvents',
];

let connection = null;
let cachedStore = null;
let cachedDataVersion = -1;

function runMigrations(conn) {
  conn.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version    INTEGER PRIMARY KEY,
      name       TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);
  const applied = new Set(
    conn.prepare('SELECT version FROM schema_migrations').all().map((r) => r.version)
  );
  const insertMig = conn.prepare(
    'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
  );

  for (const mig of MIGRATIONS) {
    if (applied.has(mig.version)) continue;
    const applyOne = conn.transaction(() => {
      mig.up(conn);
      insertMig.run(mig.version, mig.name, new Date().toISOString());
    });
    applyOne();
  }
}

function open() {
  if (connection) return connection;
  const Driver = loadDriver();
  fs.mkdirSync(config.dataDir, { recursive: true });
  const db = new Driver(DB_FILE);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  runMigrations(db);
  db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run(
    'schema_version',
    String(SCHEMA_VERSION)
  );

  const count = db.prepare('SELECT COUNT(*) AS n FROM settings').get().n;
  if (count === 0) {
    const defaults = emptyStore().settings;
    const insert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
    const seed = db.transaction((entries) => {
      for (const [k, v] of entries) insert.run(k, JSON.stringify(v));
    });
    seed(Object.entries(defaults));
  }

  connection = db;
  cachedStore = null;
  cachedDataVersion = -1;
  return db;
}

function parseJson(raw, fallback) {
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function splitKnown(obj, knownKeys) {
  const extra = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (!knownKeys.has(k) && v !== undefined) extra[k] = v;
  }
  return JSON.stringify(extra);
}

const CAT_KNOWN = new Set([
  'id', 'slug', 'name', 'nameEn', 'nameDe', 'description', 'icon', 'order', 'sortOrder',
  'parentId', 'image', 'seoTitle', 'seoDescription', 'createdAt', 'updatedAt',
]);

const PRD_KNOWN = new Set([
  'id', 'slug', 'name', 'nameEn', 'nameDe', 'brand', 'categoryId', 'price', 'oldPrice',
  'currency', 'warranty', 'barcode', 'sku', 'condition', 'description', 'specs', 'images',
  'spin', 'stock', 'stockQty', 'lowStockThreshold', 'trackInventory', 'featured', 'hidden',
  'visible', 'legacyUrl', 'createdAt', 'updatedAt',
]);

const USR_KNOWN = new Set([
  'id', 'username', 'displayName', 'email', 'passwordHash', 'role', 'mustChangePassword',
  'forcePasswordChange', 'disabledAt', 'provider', 'providerSubject', 'providerBoundAt',
  'lastLoginAt', 'createdAt', 'updatedAt',
]);

const CUS_KNOWN = new Set([
  'id', 'email', 'name', 'phone', 'passwordHash', 'provider', 'providerSubject',
  'wishlist', 'createdAt', 'lastLoginAt',
]);

const ORD_KNOWN = new Set([
  'id', 'number', 'accessToken', 'idempotencyKey', 'customerId', 'status', 'paymentMethod',
  'paymentStatus', 'paymentProvider', 'paymentRef', 'fulfilment', 'deliveryMethod', 'branch',
  'name', 'phone', 'email', 'address', 'city', 'companyName', 'companyTaxId', 'note',
  'couponCode', 'discountAmount', 'deliveryFee', 'lines', 'subtotal', 'total', 'vatAmount',
  'currency', 'locale', 'stockDeducted', 'history', 'proof', 'internalNotes', 'createdAt', 'updatedAt',
]);

function rowToCategory(row) {
  const extra = parseJson(row.extraJson, {});
  return {
    ...extra,
    id: row.id,
    slug: row.slug,
    name: row.name,
    nameEn: row.nameEn,
    nameDe: row.nameDe,
    description: row.description,
    icon: row.icon,
    order: row.sortOrder,
    sortOrder: row.sortOrder,
    parentId: row.parentId ?? null,
    image: row.image || '',
    seoTitle: row.seoTitle || '',
    seoDescription: row.seoDescription || '',
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function rowToProduct(row) {
  const extra = parseJson(row.extraJson, {});
  return {
    ...extra,
    id: row.id,
    slug: row.slug,
    name: row.name,
    nameEn: row.nameEn,
    nameDe: row.nameDe,
    brand: row.brand,
    categoryId: row.categoryId,
    price: row.price,
    oldPrice: row.oldPrice,
    currency: row.currency,
    warranty: row.warranty,
    barcode: row.barcode,
    sku: row.sku || row.barcode || '',
    condition: row.condition || 'new',
    description: row.description,
    specs: parseJson(row.specs, []),
    images: parseJson(row.images, []),
    spin: parseJson(row.spin, []),
    stock: row.stock,
    stockQty: row.stockQty === null || row.stockQty === undefined ? undefined : row.stockQty,
    lowStockThreshold: row.lowStockThreshold ?? 3,
    trackInventory: Boolean(row.trackInventory),
    featured: Boolean(row.featured),
    hidden: Boolean(row.hidden),
    visible: !row.hidden,
    legacyUrl: row.legacyUrl,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function rowToUser(row) {
  const extra = parseJson(row.extraJson, {});
  return {
    ...extra,
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    email: row.email || '',
    passwordHash: row.passwordHash,
    role: row.role,
    mustChangePassword: Boolean(row.mustChangePassword),
    forcePasswordChange: Boolean(row.forcePasswordChange),
    disabledAt: row.disabledAt || '',
    provider: row.provider || '',
    providerSubject: row.providerSubject || '',
    providerBoundAt: row.providerBoundAt || '',
    lastLoginAt: row.lastLoginAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function rowToCustomer(row) {
  const extra = parseJson(row.extraJson, {});
  return {
    ...extra,
    id: row.id,
    email: row.email,
    name: row.name || '',
    phone: row.phone || '',
    passwordHash: row.passwordHash || '',
    provider: row.provider || 'password',
    providerSubject: row.providerSubject || '',
    wishlist: parseJson(row.wishlist, []),
    createdAt: row.createdAt,
    lastLoginAt: row.lastLoginAt,
  };
}

function rowToSession(row) {
  return {
    id: row.id,
    kind: row.kind || (row.customerId ? 'customer' : 'staff'),
    userId: row.userId || undefined,
    customerId: row.customerId || undefined,
    tokenHash: row.tokenHash || '',
    csrf: row.csrf || '',
    ip: row.ip || '',
    ua: row.ua || row.userAgent || '',
    userAgent: row.userAgent || row.ua || '',
    createdAt: row.createdAt,
    lastSeenAt: row.lastSeenAt || row.createdAt,
    expiresAt: row.expiresAt,
  };
}

function rowToOrder(row) {
  const extra = parseJson(row.extraJson, {});
  const subtotal = Number(row.subtotal) || 0;
  return {
    ...extra,
    id: row.id,
    number: row.number,
    accessToken: row.accessToken || '',
    idempotencyKey: row.idempotencyKey || '',
    customerId: row.customerId || undefined,
    status: row.status,
    paymentMethod: row.paymentMethod || 'cod',
    paymentStatus: row.paymentStatus || 'unpaid',
    paymentProvider: row.paymentProvider || '',
    paymentRef: row.paymentRef || '',
    fulfilment: row.fulfilment,
    deliveryMethod: row.deliveryMethod || 'standard',
    branch: row.branch,
    name: row.name,
    phone: row.phone,
    email: row.email,
    address: row.address,
    city: row.city,
    companyName: row.companyName || '',
    companyTaxId: row.companyTaxId || '',
    note: row.note,
    couponCode: row.couponCode || '',
    discountAmount: Number(row.discountAmount) || 0,
    deliveryFee: Number(row.deliveryFee) || 0,
    lines: parseJson(row.lines, []),
    subtotal,
    total: row.total ? Number(row.total) : subtotal + (Number(row.deliveryFee) || 0) - (Number(row.discountAmount) || 0),
    vatAmount: Number(row.vatAmount) || 0,
    currency: row.currency || 'EUR',
    locale: row.locale || 'sq',
    stockDeducted: Boolean(row.stockDeducted),
    history: parseJson(row.history, []),
    proof: parseJson(row.proof, []),
    internalNotes: parseJson(row.internalNotes, []),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function hydrateFromDb(db) {
  const defaults = emptyStore();
  const settings = { ...defaults.settings };
  for (const row of db.prepare('SELECT key, value FROM settings').all()) {
    settings[row.key] = parseJson(row.value, row.value);
  }
  if (!Array.isArray(settings.locations)) settings.locations = [];

  const categories = db
    .prepare('SELECT * FROM categories ORDER BY sortOrder ASC, name ASC')
    .all()
    .map(rowToCategory);

  const products = db
    .prepare('SELECT * FROM products ORDER BY createdAt DESC')
    .all()
    .map(rowToProduct);

  const users = db.prepare('SELECT * FROM users').all().map(rowToUser);
  const customers = db.prepare('SELECT * FROM customers').all().map(rowToCustomer);
  const sessions = db.prepare('SELECT * FROM sessions').all().map(rowToSession);

  const messages = db
    .prepare('SELECT * FROM messages ORDER BY createdAt DESC')
    .all()
    .map((r) => ({
      ...parseJson(r.extraJson, {}),
      id: r.id,
      name: r.name,
      email: r.email,
      phone: r.phone,
      subject: r.subject,
      product: r.product,
      message: r.message,
      locale: r.locale,
      ip: r.ip,
      read: Boolean(r.read),
      createdAt: r.createdAt,
    }));

  const orders = db
    .prepare('SELECT * FROM orders ORDER BY createdAt DESC')
    .all()
    .map(rowToOrder);

  const audit = db
    .prepare('SELECT * FROM audit ORDER BY seq ASC')
    .all()
    .map((r) => ({
      at: r.at,
      action: r.action,
      actor: r.actor,
      ip: r.ip,
      ...parseJson(r.detail, {}),
    }));

  const reviews = db
    .prepare('SELECT * FROM reviews ORDER BY createdAt DESC')
    .all()
    .map((r) => ({
      id: r.id,
      productId: r.productId,
      customerId: r.customerId || null,
      author: r.author,
      email: r.email || '',
      rating: r.rating,
      title: r.title || '',
      body: r.body || '',
      verifiedPurchase: Boolean(r.verifiedPurchase),
      status: r.status || 'pending',
      moderatedBy: r.moderatedBy || '',
      moderatedAt: r.moderatedAt || '',
      createdAt: r.createdAt,
    }));

  const coupons = db
    .prepare('SELECT * FROM coupons ORDER BY createdAt DESC')
    .all()
    .map((r) => ({
      id: r.id,
      code: r.code,
      description: r.description || '',
      type: r.type || 'percent',
      value: Number(r.value) || 0,
      minOrder: Number(r.minOrder) || 0,
      maxDiscount: r.maxDiscount === null ? null : Number(r.maxDiscount),
      maxUses: r.maxUses === null ? null : Number(r.maxUses),
      usedCount: Number(r.usedCount) || 0,
      perCustomerLimit: Number(r.perCustomerLimit) || 0,
      categoryId: r.categoryId || null,
      brand: r.brand || '',
      startsAt: r.startsAt || '',
      expiresAt: r.expiresAt || '',
      active: Boolean(r.active),
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }));

  const docRows = db
    .prepare('SELECT collection, data FROM collection_records ORDER BY collection ASC, seq ASC')
    .all();

  const docBuckets = Object.fromEntries(DOC_COLLECTIONS.map((k) => [k, []]));
  for (const r of docRows) {
    if (docBuckets[r.collection]) {
      const parsed = parseJson(r.data, null);
      if (parsed) docBuckets[r.collection].push(parsed);
    }
  }

  return {
    version: SCHEMA_VERSION,
    settings,
    categories,
    products,
    users,
    customers,
    sessions,
    messages,
    orders,
    audit,
    reviews,
    coupons,
    ...docBuckets,
  };
}

function read() {
  const db = open();
  const currentVersion = db.pragma('data_version', { simple: true });
  if (cachedStore && currentVersion === cachedDataVersion) {
    return deepClone(cachedStore);
  }
  const hydrated = hydrateFromDb(db);
  cachedStore = hydrated;
  cachedDataVersion = currentVersion;
  return deepClone(hydrated);
}

/**
 * Snapshot key per collection so `mutate()` only writes tables that actually
 * changed inside the transaction while remaining 100% atomic.
 */
function snapshotFingerprints(store) {
  const map = new Map();
  map.set('settings', JSON.stringify(store.settings || {}));
  for (const key of COLLECTION_KEYS) {
    map.set(key, JSON.stringify(store[key] || []));
  }
  return map;
}

function writeStore(db, data, beforeFp) {
  const now = new Date().toISOString();
  const changed = (key, val) => !beforeFp || beforeFp.get(key) !== JSON.stringify(val);

  if (changed('settings', data.settings || {})) {
    db.prepare('DELETE FROM settings').run();
    const putSetting = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
    for (const [k, v] of Object.entries(data.settings || {})) {
      putSetting.run(k, JSON.stringify(v));
    }
  }

  const catsChanged = changed('categories', data.categories || []);
  const prdsChanged = changed('products', data.products || []);

  if (catsChanged || prdsChanged) {
    // Temporarily defer foreign keys inside transaction while replacing parent/child rows
    const categoryIds = new Set((data.categories || []).map((c) => c.id));

    if (catsChanged) {
      db.prepare('DELETE FROM products').run();
      db.prepare('DELETE FROM categories').run();
      const putCat = db.prepare(`
        INSERT INTO categories (
          id, slug, name, nameEn, nameDe, description, icon, sortOrder,
          parentId, image, seoTitle, seoDescription, extraJson, createdAt, updatedAt
        ) VALUES (
          @id, @slug, @name, @nameEn, @nameDe, @description, @icon, @sortOrder,
          @parentId, @image, @seoTitle, @seoDescription, @extraJson, @createdAt, @updatedAt
        )
      `);
      (data.categories || []).forEach((c, idx) => {
        const order = Number.isFinite(Number(c.order))
          ? Number(c.order)
          : Number.isFinite(Number(c.sortOrder))
          ? Number(c.sortOrder)
          : idx;
        putCat.run({
          id: c.id,
          slug: c.slug,
          name: c.name,
          nameEn: c.nameEn || '',
          nameDe: c.nameDe || '',
          description: c.description || '',
          icon: c.icon || 'box',
          sortOrder: order,
          parentId: c.parentId || null,
          image: c.image || '',
          seoTitle: c.seoTitle || '',
          seoDescription: c.seoDescription || '',
          extraJson: splitKnown(c, CAT_KNOWN),
          createdAt: c.createdAt || now,
          updatedAt: c.updatedAt || c.createdAt || now,
        });
      });
    } else if (prdsChanged) {
      db.prepare('DELETE FROM products').run();
    }

    if (catsChanged || prdsChanged) {
      const putProd = db.prepare(`
        INSERT INTO products (
          id, slug, name, nameEn, nameDe, brand, categoryId, price, oldPrice, currency,
          warranty, barcode, sku, condition, description, specs, images, spin, stock,
          stockQty, lowStockThreshold, trackInventory, featured, hidden, legacyUrl,
          extraJson, createdAt, updatedAt
        ) VALUES (
          @id, @slug, @name, @nameEn, @nameDe, @brand, @categoryId, @price, @oldPrice, @currency,
          @warranty, @barcode, @sku, @condition, @description, @specs, @images, @spin, @stock,
          @stockQty, @lowStockThreshold, @trackInventory, @featured, @hidden, @legacyUrl,
          @extraJson, @createdAt, @updatedAt
        )
      `);
      for (const p of data.products || []) {
        putProd.run({
          id: p.id,
          slug: p.slug,
          name: p.name,
          nameEn: p.nameEn || '',
          nameDe: p.nameDe || '',
          brand: p.brand || '',
          categoryId: p.categoryId && categoryIds.has(p.categoryId) ? p.categoryId : null,
          price: p.price ?? null,
          oldPrice: p.oldPrice ?? null,
          currency: p.currency || 'EUR',
          warranty: p.warranty || '',
          barcode: p.barcode || '',
          sku: p.sku || p.barcode || '',
          condition: p.condition || 'new',
          description: p.description || '',
          specs: JSON.stringify(p.specs || []),
          images: JSON.stringify(p.images || []),
          spin: JSON.stringify(p.spin || []),
          stock: p.stock || 'in',
          stockQty: p.stockQty === undefined || p.stockQty === null ? null : Math.trunc(Number(p.stockQty)),
          lowStockThreshold: Number.isFinite(Number(p.lowStockThreshold)) ? Math.trunc(Number(p.lowStockThreshold)) : 3,
          trackInventory: p.trackInventory ? 1 : 0,
          featured: p.featured ? 1 : 0,
          hidden: p.hidden ? 1 : 0,
          legacyUrl: p.legacyUrl || '',
          extraJson: splitKnown(p, PRD_KNOWN),
          createdAt: p.createdAt || now,
          updatedAt: p.updatedAt || p.createdAt || now,
        });
      }
    }
  }

  if (changed('users', data.users || [])) {
    db.prepare('DELETE FROM users').run();
    const putUser = db.prepare(`
      INSERT INTO users (
        id, username, displayName, email, passwordHash, role, mustChangePassword,
        forcePasswordChange, disabledAt, provider, providerSubject, providerBoundAt,
        lastLoginAt, extraJson, createdAt, updatedAt
      ) VALUES (
        @id, @username, @displayName, @email, @passwordHash, @role, @mustChangePassword,
        @forcePasswordChange, @disabledAt, @provider, @providerSubject, @providerBoundAt,
        @lastLoginAt, @extraJson, @createdAt, @updatedAt
      )
    `);
    for (const u of data.users || []) {
      putUser.run({
        id: u.id,
        username: u.username,
        displayName: u.displayName || '',
        email: u.email || '',
        passwordHash: u.passwordHash || '',
        role: u.role || 'admin',
        mustChangePassword: u.mustChangePassword ? 1 : 0,
        forcePasswordChange: u.forcePasswordChange ? 1 : 0,
        disabledAt: u.disabledAt || '',
        provider: u.provider || '',
        providerSubject: u.providerSubject || '',
        providerBoundAt: u.providerBoundAt || '',
        lastLoginAt: u.lastLoginAt || null,
        extraJson: splitKnown(u, USR_KNOWN),
        createdAt: u.createdAt || now,
        updatedAt: u.updatedAt || u.createdAt || now,
      });
    }
  }

  if (changed('customers', data.customers || [])) {
    db.prepare('DELETE FROM customers').run();
    const putCustomer = db.prepare(`
      INSERT INTO customers (
        id, email, name, phone, passwordHash, provider, providerSubject,
        wishlist, extraJson, createdAt, lastLoginAt
      ) VALUES (
        @id, @email, @name, @phone, @passwordHash, @provider, @providerSubject,
        @wishlist, @extraJson, @createdAt, @lastLoginAt
      )
    `);
    for (const c of data.customers || []) {
      putCustomer.run({
        id: c.id,
        email: c.email,
        name: c.name || '',
        phone: c.phone || '',
        passwordHash: c.passwordHash || '',
        provider: c.provider || 'password',
        providerSubject: c.providerSubject || '',
        wishlist: JSON.stringify(Array.isArray(c.wishlist) ? c.wishlist : []),
        extraJson: splitKnown(c, CUS_KNOWN),
        createdAt: c.createdAt || now,
        lastLoginAt: c.lastLoginAt || null,
      });
    }
  }

  if (changed('sessions', data.sessions || [])) {
    db.prepare('DELETE FROM sessions').run();
    const putSession = db.prepare(`
      INSERT INTO sessions (
        id, kind, userId, customerId, tokenHash, csrf, ip, ua, userAgent, createdAt, lastSeenAt, expiresAt
      ) VALUES (
        @id, @kind, @userId, @customerId, @tokenHash, @csrf, @ip, @ua, @userAgent, @createdAt, @lastSeenAt, @expiresAt
      )
    `);
    for (const s of data.sessions || []) {
      const kind = s.kind || (s.customerId ? 'customer' : 'staff');
      putSession.run({
        id: s.id || db.id('ses'),
        kind,
        userId: s.userId || null,
        customerId: s.customerId || null,
        tokenHash: s.tokenHash || '',
        csrf: s.csrf || '',
        ip: s.ip || '',
        ua: s.ua || s.userAgent || '',
        userAgent: s.userAgent || s.ua || '',
        createdAt: s.createdAt || now,
        lastSeenAt: s.lastSeenAt || s.createdAt || now,
        expiresAt: s.expiresAt,
      });
    }
  }

  if (changed('messages', data.messages || [])) {
    db.prepare('DELETE FROM messages').run();
    const putMsg = db.prepare(`
      INSERT INTO messages (id, name, email, phone, subject, product, message, locale, ip, read, extraJson, createdAt)
      VALUES (@id, @name, @email, @phone, @subject, @product, @message, @locale, @ip, @read, @extraJson, @createdAt)
    `);
    const msgKnown = new Set(['id', 'name', 'email', 'phone', 'subject', 'product', 'message', 'locale', 'ip', 'read', 'createdAt']);
    for (const m of data.messages || []) {
      putMsg.run({
        id: m.id,
        name: m.name || '',
        email: m.email || '',
        phone: m.phone || '',
        subject: m.subject || '',
        product: m.product || '',
        message: m.message || '',
        locale: m.locale || 'sq',
        ip: m.ip || '',
        read: m.read ? 1 : 0,
        extraJson: splitKnown(m, msgKnown),
        createdAt: m.createdAt || now,
      });
    }
  }

  if (changed('orders', data.orders || [])) {
    db.prepare('DELETE FROM orders').run();
    const putOrder = db.prepare(`
      INSERT INTO orders (
        id, number, accessToken, idempotencyKey, customerId, status, paymentMethod, paymentStatus,
        paymentProvider, paymentRef, fulfilment, deliveryMethod, branch, name, phone, email,
        address, city, companyName, companyTaxId, note, couponCode, discountAmount, deliveryFee,
        lines, subtotal, total, vatAmount, currency, locale, stockDeducted, history, proof,
        internalNotes, extraJson, createdAt, updatedAt
      ) VALUES (
        @id, @number, @accessToken, @idempotencyKey, @customerId, @status, @paymentMethod, @paymentStatus,
        @paymentProvider, @paymentRef, @fulfilment, @deliveryMethod, @branch, @name, @phone, @email,
        @address, @city, @companyName, @companyTaxId, @note, @couponCode, @discountAmount, @deliveryFee,
        @lines, @subtotal, @total, @vatAmount, @currency, @locale, @stockDeducted, @history, @proof,
        @internalNotes, @extraJson, @createdAt, @updatedAt
      )
    `);
    for (const o of data.orders || []) {
      const subtotal = Number(o.subtotal) || 0;
      const deliveryFee = Number(o.deliveryFee) || 0;
      const discountAmount = Number(o.discountAmount) || 0;
      putOrder.run({
        id: o.id,
        number: o.number || o.id,
        accessToken: o.accessToken || '',
        idempotencyKey: o.idempotencyKey || '',
        customerId: o.customerId || null,
        status: o.status || 'new',
        paymentMethod: o.paymentMethod || 'cod',
        paymentStatus: o.paymentStatus || 'unpaid',
        paymentProvider: o.paymentProvider || '',
        paymentRef: o.paymentRef || '',
        fulfilment: o.fulfilment || 'pickup',
        deliveryMethod: o.deliveryMethod || 'standard',
        branch: o.branch || '',
        name: o.name || '',
        phone: o.phone || '',
        email: o.email || '',
        address: o.address || '',
        city: o.city || '',
        companyName: o.companyName || '',
        companyTaxId: o.companyTaxId || '',
        note: o.note || '',
        couponCode: o.couponCode || '',
        discountAmount,
        deliveryFee,
        lines: JSON.stringify(o.lines || []),
        subtotal,
        total: o.total !== undefined ? Number(o.total) : Math.max(0, subtotal + deliveryFee - discountAmount),
        vatAmount: Number(o.vatAmount) || 0,
        currency: o.currency || 'EUR',
        locale: o.locale || 'sq',
        stockDeducted: o.stockDeducted ? 1 : 0,
        history: JSON.stringify(o.history || []),
        proof: JSON.stringify(o.proof || []),
        internalNotes: JSON.stringify(o.internalNotes || []),
        extraJson: splitKnown(o, ORD_KNOWN),
        createdAt: o.createdAt || now,
        updatedAt: o.updatedAt || o.createdAt || now,
      });
    }
  }

  if (changed('audit', data.audit || [])) {
    db.prepare('DELETE FROM audit').run();
    const putAudit = db.prepare(
      'INSERT INTO audit (at, action, actor, ip, detail) VALUES (@at, @action, @actor, @ip, @detail)'
    );
    for (const a of (data.audit || []).slice(-2000)) {
      const { at, action, actor = '', ip = '', ...rest } = a;
      putAudit.run({
        at: at || now,
        action: action || 'unknown',
        actor,
        ip,
        detail: JSON.stringify(rest),
      });
    }
  }

  if (changed('reviews', data.reviews || [])) {
    db.prepare('DELETE FROM reviews').run();
    const putReview = db.prepare(`
      INSERT INTO reviews (
        id, productId, customerId, author, email, rating, title, body,
        verifiedPurchase, status, moderatedBy, moderatedAt, createdAt
      ) VALUES (
        @id, @productId, @customerId, @author, @email, @rating, @title, @body,
        @verifiedPurchase, @status, @moderatedBy, @moderatedAt, @createdAt
      )
    `);
    for (const r of data.reviews || []) {
      putReview.run({
        id: r.id,
        productId: r.productId,
        customerId: r.customerId || null,
        author: r.author || '',
        email: r.email || '',
        rating: Math.min(5, Math.max(1, Math.trunc(Number(r.rating) || 5))),
        title: r.title || '',
        body: r.body || '',
        verifiedPurchase: r.verifiedPurchase ? 1 : 0,
        status: r.status || 'pending',
        moderatedBy: r.moderatedBy || '',
        moderatedAt: r.moderatedAt || '',
        createdAt: r.createdAt || now,
      });
    }
  }

  if (changed('coupons', data.coupons || [])) {
    db.prepare('DELETE FROM coupons').run();
    const putCoupon = db.prepare(`
      INSERT INTO coupons (
        id, code, description, type, value, minOrder, maxDiscount, maxUses,
        usedCount, perCustomerLimit, categoryId, brand, startsAt, expiresAt,
        active, createdAt, updatedAt
      ) VALUES (
        @id, @code, @description, @type, @value, @minOrder, @maxDiscount, @maxUses,
        @usedCount, @perCustomerLimit, @categoryId, @brand, @startsAt, @expiresAt,
        @active, @createdAt, @updatedAt
      )
    `);
    for (const cp of data.coupons || []) {
      putCoupon.run({
        id: cp.id,
        code: String(cp.code || '').toUpperCase(),
        description: cp.description || '',
        type: cp.type || 'percent',
        value: Number(cp.value) || 0,
        minOrder: Number(cp.minOrder) || 0,
        maxDiscount: cp.maxDiscount === null || cp.maxDiscount === undefined ? null : Number(cp.maxDiscount),
        maxUses: cp.maxUses === null || cp.maxUses === undefined ? null : Math.trunc(Number(cp.maxUses)),
        usedCount: Math.trunc(Number(cp.usedCount) || 0),
        perCustomerLimit: Math.trunc(Number(cp.perCustomerLimit) || 0),
        categoryId: cp.categoryId || null,
        brand: cp.brand || '',
        startsAt: cp.startsAt || '',
        expiresAt: cp.expiresAt || '',
        active: cp.active !== false ? 1 : 0,
        createdAt: cp.createdAt || now,
        updatedAt: cp.updatedAt || cp.createdAt || now,
      });
    }
  }

  const delDoc = db.prepare('DELETE FROM collection_records WHERE collection = ?');
  const putDoc = db.prepare(
    'INSERT INTO collection_records (collection, id, seq, data) VALUES (?, ?, ?, ?)'
  );
  for (const col of DOC_COLLECTIONS) {
    const list = Array.isArray(data[col]) ? data[col] : [];
    if (!changed(col, list)) continue;
    delDoc.run(col);
    list.forEach((item, idx) => {
      if (!item || typeof item !== 'object') return;
      const itemId = String(item.id || item.token || item.userId || `${col}_${idx}`);
      putDoc.run(col, itemId, idx, JSON.stringify(item));
    });
  }
}

let queue = Promise.resolve();

function mutate(mutator) {
  const run = queue.then(async () => {
    const db = open();
    const before = read();
    const beforeFp = snapshotFingerprints(before);
    const result = await mutator(before);
    const commit = db.transaction(() => writeStore(db, before, beforeFp));
    commit();
    // Drop the read cache so the next read re-hydrates the authoritative,
    // fully-normalised shape from disk rather than the raw in-memory clone.
    cachedStore = null;
    cachedDataVersion = -1;
    return result;
  });
  queue = run.catch((err) => {
    cachedStore = null;
    cachedDataVersion = -1;
    logger.error({ err }, 'sqlite store mutation failed (rolled back)');
  });
  return run;
}

function isEmpty() {
  const db = open();
  return db.prepare('SELECT COUNT(*) AS n FROM products').get().n === 0;
}

function backupTo(destFile) {
  const db = open();
  fs.mkdirSync(path.dirname(destFile), { recursive: true });
  if (fs.existsSync(destFile)) fs.unlinkSync(destFile);
  const escaped = destFile.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}'`);
}

function close() {
  if (connection) {
    connection.close();
    connection = null;
    cachedStore = null;
    cachedDataVersion = -1;
  }
}

module.exports = {
  read,
  mutate,
  close,
  isEmpty,
  backupTo,
  file: DB_FILE,
  name: 'sqlite',
  raw: open,
};
