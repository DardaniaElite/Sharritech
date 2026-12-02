'use strict';

/**
 * SQLite backend tests.
 *
 * These run only when the better-sqlite3 module is installed, so a checkout
 * without it still passes on the JSON backend. They assert the things that make
 * SQLite worth having: type round-trips, real transactions, and atomic rollback.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

let available = true;
try {
  require('better-sqlite3');
} catch {
  available = false;
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sharritech-sqlite-'));
process.env.DATA_DIR = dir;
process.env.UPLOAD_DIR = path.join(dir, 'uploads');
process.env.LOG_DIR = '';
process.env.DB_BACKEND = 'sqlite';

const skip = available ? false : 'better-sqlite3 is not installed';

describe('sqlite backend', { skip }, () => {
  let db;
  let backend;

  before(() => {
    db = require('../src/db');
    backend = require('../src/db/sqlite-backend');
  });

  after(() => {
    try {
      backend.close();
    } catch {
      /* already closed */
    }
  });

  test('the backend is selected by DB_BACKEND', () => {
    assert.equal(db.backendName, 'sqlite');
    assert.match(db.file, /store\.db$/);
  });

  test('starts empty but with default settings', () => {
    const store = db.read();
    assert.equal(store.products.length, 0);
    assert.equal(store.settings.brandName, 'SharriTech');
    assert.equal(store.settings.defaultLocale, 'sq');
  });

  test('persists products with types intact', async () => {
    await db.mutate((s) => {
      s.categories.push({
        id: 'cat_tv',
        slug: 'tv',
        name: 'Televizor',
        nameEn: 'TV',
        nameDe: 'TV',
        description: '',
        icon: 'tv',
        sortOrder: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      s.products.push({
        id: 'prd_1',
        slug: 'tv-samsung',
        name: 'Televizor Samsung',
        nameEn: 'Samsung TV',
        nameDe: 'Samsung TV',
        brand: 'Samsung',
        categoryId: 'cat_tv',
        price: 399.5,
        oldPrice: null,
        currency: 'EUR',
        warranty: '2 vjet',
        barcode: '123',
        description: 'Test',
        specs: [{ label: 'Ekran', value: '55"' }],
        images: ['/uploads/a.webp'],
        stock: 'in',
        featured: true,
        hidden: false,
        visible: true,
        legacyUrl: 'tv1.html',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    });

    const store = db.read();
    assert.equal(store.products.length, 1);
    const product = store.products[0];
    // Numbers stay numbers, JSON columns come back as arrays, flags as booleans.
    assert.equal(product.price, 399.5);
    assert.deepEqual(product.specs, [{ label: 'Ekran', value: '55"' }]);
    assert.deepEqual(product.images, ['/uploads/a.webp']);
    assert.equal(product.featured, true);
    assert.equal(product.hidden, false);
    assert.equal(product.categoryId, 'cat_tv');
  });

  test('a throwing mutation is rolled back by SQLite', async () => {
    const before = db.read().products.length;
    await assert.rejects(
      db.mutate((store) => {
        store.products.push({
          id: 'prd_half',
          slug: 'half',
          name: 'Half',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
        throw new Error('deliberate failure');
      })
    );
    const after = db.read();
    assert.equal(after.products.length, before);
    assert.ok(!after.products.some((p) => p.id === 'prd_half'));
  });

  test('concurrent mutations are serialised', async () => {
    await db.mutate((s) => {
      s.categories.push({
        id: 'cat_bojler',
        slug: 'bojler',
        name: 'Bojler',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    });
    const writes = Array.from({ length: 20 }, (_, i) =>
      db.mutate((s) => {
        s.products.push({
          id: `prd_c${i}`,
          slug: `concurrent-${i}`,
          name: `Paralel ${i}`,
          categoryId: 'cat_bojler',
          specs: [],
          images: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
      })
    );
    await Promise.all(writes);
    const stored = db.read().products.filter((p) => /^Paralel /.test(p.name));
    assert.equal(stored.length, 20, 'every concurrent write landed');
  });

  test('settings are stored as typed values, not strings', async () => {
    await db.mutate((s) => {
      s.settings.statsYears = 12;
      s.settings.brandName = 'SharriTech Test';
    });
    const settings = db.read().settings;
    assert.equal(settings.statsYears, 12);
    assert.equal(settings.brandName, 'SharriTech Test');
  });

  test('rows missing a required column are filled, not rejected', async () => {
    // Simulates importing a store.json written by an older version that had no
    // updatedAt on categories.
    await db.mutate((s) => {
      s.categories.push({ id: 'cat_legacy', slug: 'legacy', name: 'Legacy' });
    });
    const found = db.read().categories.find((c) => c.id === 'cat_legacy');
    assert.ok(found, 'the legacy row imported');
    assert.ok(found.updatedAt, 'a default timestamp was filled in');
  });

  test('the WAL journal is enabled for concurrent readers', () => {
    const raw = backend.raw();
    assert.equal(raw.pragma('journal_mode', { simple: true }), 'wal');
  });

  test('the database file is created on disk', () => {
    assert.ok(fs.existsSync(path.join(dir, 'store.db')));
  });
});
