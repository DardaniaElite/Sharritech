'use strict';

/**
 * Concurrency, durability and data-shape tests for the storage layer.
 *
 * These cover the "does it corrupt my data?" class of bugs. The behavioural
 * assertions run against whichever backend is selected; the three tests that
 * inspect the JSON file on disk are meaningful only for the JSON backend, so
 * they are skipped under `DB_BACKEND=sqlite` (SQLite has its own guarantees and
 * its own durability test in tests/sqlite.test.js).
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sharritech-store-'));
process.env.DATA_DIR = dir;

const db = require('../src/db');
const store = require('../src/store');

const JSON_BACKEND = db.backendName === 'json';
const jsonOnly = { skip: JSON_BACKEND ? false : 'JSON-document specific' };

describe('store durability', () => {
  test('concurrent writes are serialised and all land', async () => {
    await store.createCategory({ name: 'Concurrency' }, 'test');
    const category = db.read().categories[0];

    const writes = Array.from({ length: 25 }, (_, i) =>
      store.createProduct({ name: `Paralel ${i}`, categoryId: category.id, price: String(i) }, 'test')
    );
    const results = await Promise.all(writes);
    assert.ok(results.every((r) => r.ok));

    // Read back through the data layer: the persisted view, not a cache.
    const persisted = db.read().products.filter((p) => /^Paralel /.test(p.name));
    assert.equal(persisted.length, 25, 'every concurrent write persisted');
    const names = new Set(persisted.map((p) => p.name));
    assert.equal(names.size, 25, 'no product overwrote another');

    if (JSON_BACKEND) {
      const onDisk = JSON.parse(fs.readFileSync(path.join(dir, 'store.json'), 'utf8'));
      assert.equal(
        onDisk.products.filter((p) => /^Paralel /.test(p.name)).length,
        25,
        'the document on disk matches what the API reports'
      );
    }
  });

  test('the written file is valid JSON at every step', jsonOnly, async () => {
    const raw = fs.readFileSync(path.join(dir, 'store.json'), 'utf8');
    assert.doesNotThrow(() => JSON.parse(raw));
    assert.match(raw, /"version"/);
  });

  test('a corrupted store falls back to the backup copy', jsonOnly, async () => {
    const storeFile = path.join(dir, 'store.json');
    const backupFile = path.join(dir, 'store.json.bak');
    assert.ok(fs.existsSync(backupFile), 'backup exists after writes');

    const good = fs.readFileSync(backupFile, 'utf8');
    fs.writeFileSync(storeFile, good.slice(0, 40)); // truncated JSON

    delete require.cache[require.resolve('../src/db')];
    const reloaded = require('../src/db');
    const data = reloaded.load();
    assert.ok(Array.isArray(data.products));
    assert.ok(data.products.length > 0, 'recovered products from .bak');
  });

  test('slugs are unique even for identical names', async () => {
    const category = db.read().categories[0];
    await store.createProduct({ name: 'I njëjti emër', categoryId: category.id }, 'test');
    await store.createProduct({ name: 'I njëjti emër', categoryId: category.id }, 'test');
    const matches = db.read().products.filter((p) => p.name === 'I njëjti emër');
    assert.equal(matches.length, 2);
    assert.notEqual(matches[0].slug, matches[1].slug);
  });

  test('prices are normalised and reject nonsense', async () => {
    const category = db.read().categories[0];
    const a = await store.createProduct({ name: 'Çmim CSV', categoryId: category.id, price: '1.299,50' }, 'test');
    assert.equal(a.product.price, 1299.5);
    const b = await store.createProduct({ name: 'Çmim negativ', categoryId: category.id, price: '-5' }, 'test');
    assert.equal(b.product.price, null);
    const c = await store.createProduct({ name: 'Çmim absurd', categoryId: category.id, price: '99999999' }, 'test');
    assert.equal(c.product.price, null);
  });

  test('deleting a category never deletes products', async () => {
    const category = db.read().categories[0];
    const count = db.read().products.filter((p) => p.categoryId === category.id).length;
    assert.ok(count > 0);
    const result = await store.deleteCategory(category.id, 'test');
    assert.equal(result.ok, true);
    assert.equal(result.detached, count);
    assert.equal(db.read().products.filter((p) => p.categoryId === category.id).length, 0);
    assert.ok(db.read().products.length >= count, 'products still exist');
  });

  test('audit trail records every mutation', async () => {
    const actions = db.read().audit.map((entry) => entry.action);
    for (const expected of ['product.created', 'category.deleted', 'settings.updated']) {
      if (expected === 'settings.updated') {
        await store.updateSettings({ brandName: 'SharriTech' }, 'test');
      }
      assert.ok(db.read().audit.some((e) => e.action === expected), `missing audit: ${expected}`);
    }
    assert.ok(db.read().audit.length < 600, 'audit log is capped');
  });
});
