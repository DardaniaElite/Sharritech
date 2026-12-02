'use strict';

/**
 * Online ordering.
 *
 * The shop takes orders without a payment gateway: a visitor fills a cart, sends
 * it, and the shop confirms by phone. That makes the *server* the only authority
 * on what something costs, and these tests exist mostly to hold that line.
 *
 * The cart lives in localStorage, so the browser can claim any price it likes.
 * `POST /porosit` therefore re-reads every price from the catalogue and ignores
 * the posted body except for ids and quantities. A regression here would let a
 * visitor buy a €400 fridge for €1 and would not show up in any visual check.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'sharritech-orders-'));
process.env.DATA_DIR = sandbox;
process.env.UPLOAD_DIR = path.join(sandbox, 'uploads');
process.env.NODE_ENV = 'test';
process.env.ADMIN_USER = 'admin';
process.env.ADMIN_PASSWORD = 'TestAdmin12345';
process.env.RATE_LIMIT = 'false';

const store = require('../src/store');
const db = require('../src/db');
const { createApp } = require('../src/app');

let app;
let server;
let base;
let productA;
let productB;

/** A cookie-aware client, enough for CSRF and the admin session. */
function client() {
  const jar = new Map();
  const headers = () => ({
    cookie: [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; '),
  });
  const absorb = (res) => {
    for (const line of res.headers.getSetCookie?.() || []) {
      const [pair] = line.split(';');
      const i = pair.indexOf('=');
      jar.set(pair.slice(0, i), pair.slice(i + 1));
    }
  };
  return {
    async get(url) {
      const res = await fetch(base + url, { redirect: 'manual', headers: headers() });
      absorb(res);
      return res;
    },
    async post(url, body) {
      const res = await fetch(base + url, {
        method: 'POST',
        redirect: 'manual',
        headers: { ...headers(), 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(body).toString(),
      });
      absorb(res);
      return res;
    },
  };
}

before(async () => {
  await store.ensureSeedAdmin();
  const category = await store.createCategory({ name: 'Aspiratorë', slug: 'aspirator' });
  const categoryId = (category.category || category).id;
  productA = (await store.createProduct({
    name: 'Aspirator Test',
    slug: 'aspirator-test',
    price: 250,
    categoryId,
    stock: 'in',
  })).product;
  productB = (await store.createProduct({
    name: 'Friz Test',
    slug: 'friz-test',
    price: 400,
    categoryId,
    stock: 'in',
  })).product;

  app = createApp();
  const listen = app.listen(0);
  await new Promise((resolve) => listen.once('listening', resolve));
  server = listen;
  base = `http://127.0.0.1:${listen.address().port}`;
});

after(() => {
  if (server) server.close();
  fs.rmSync(sandbox, { recursive: true, force: true });
});

describe('pricing is decided by the server', () => {
  test('a tampered price in the request is ignored', async () => {
    const priced = store.priceLines([{ id: productB.id, qty: 1, unit: 1, price: 1, total: 1 }]);
    assert.equal(priced.ok, true);
    assert.equal(priced.lines[0].unit, 400, 'the catalogue price must win');
    assert.equal(priced.subtotal, 400);
  });

  test('a tampered order total on the wire is ignored too', async () => {
    const c = client();
    const res = await c.post('/porosit', {
      name: 'Test Blerës',
      phone: '+383 45 111 222',
      fulfilment: 'pickup',
      lines: JSON.stringify([{ id: productB.id, qty: 1, price: 1, total: 1, subtotal: 1 }]),
    });
    assert.equal(res.status, 303);
    const order = store.listOrders()[0];
    assert.equal(order.subtotal, 400);
  });

  test('quantity multiplies the catalogue price', () => {
    const priced = store.priceLines([{ id: productA.id, qty: 3 }]);
    assert.equal(priced.subtotal, 750);
    assert.equal(priced.count, 3);
  });

  test('a repeated id is one line, not two', () => {
    const priced = store.priceLines([
      { id: productA.id, qty: 1 },
      { id: productA.id, qty: 5 },
    ]);
    assert.equal(priced.lines.length, 1, 'duplicate ids must collapse');
  });
});

describe('bad input is refused, never stored', () => {
  const cases = [
    ['no lines', { name: 'A B', phone: '044123456', lines: [] }],
    ['zero quantity', { name: 'A B', phone: '044123456', lines: [{ id: 'x', qty: 0 }] }],
    ['negative quantity', { name: 'A B', phone: '044123456', lines: [{ id: 'x', qty: -5 }] }],
    ['absurd quantity', { name: 'A B', phone: '044123456', lines: [{ id: 'x', qty: 9999 }] }],
    ['unknown product', { name: 'A B', phone: '044123456', lines: [{ id: 'nope', qty: 1 }] }],
  ];

  for (const [label, payload] of cases) {
    test(`rejects ${label}`, () => {
      const result = store.priceLines(payload.lines);
      assert.equal(result.ok, false);
    });
  }

  test('rejects a missing name', async () => {
    const result = await store.createOrder({
      name: '',
      phone: '044123456',
      fulfilment: 'pickup',
      lines: [{ id: productA.id, qty: 1 }],
    });
    assert.equal(result.ok, false);
  });

  test('rejects a phone number that cannot be dialled', async () => {
    const result = await store.createOrder({
      name: 'A B',
      phone: '12',
      fulfilment: 'pickup',
      lines: [{ id: productA.id, qty: 1 }],
    });
    assert.equal(result.ok, false);
    assert.match(result.error, /telefon/i);
  });

  test('requires an address for delivery but not for pickup', async () => {
    const delivery = await store.createOrder({
      name: 'A B',
      phone: '044123456',
      fulfilment: 'delivery',
      lines: [{ id: productA.id, qty: 1 }],
    });
    assert.equal(delivery.ok, false);

    const pickup = await store.createOrder({
      name: 'A B',
      phone: '044123456',
      fulfilment: 'pickup',
      lines: [{ id: productA.id, qty: 1 }],
    });
    assert.equal(pickup.ok, true);
  });

  test('a malformed lines field is a form error, not a crash', async () => {
    const c = client();
    const res = await c.post('/porosit', {
      name: 'A B',
      phone: '044123456',
      fulfilment: 'pickup',
      lines: 'not json at all',
    });
    assert.equal(res.status, 400, 'a 500 here would mean an unhandled parse');
  });
});

describe('a placed order reaches the shop', () => {
  test('the checkout page renders a form that posts to /porosit', async () => {
    const res = await client().get('/porosit');
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /action="\/porosit/);
    assert.match(html, /name="lines"/);
  });

  test('the cart page renders even with no items', async () => {
    const res = await client().get('/shporta');
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /data-cart-empty/);
  });

  test('the price lookup endpoint returns catalogue prices', async () => {
    const res = await client().get(`/api/shporta?ids=${productA.id},${productB.id}`);
    const data = await res.json();
    const byId = Object.fromEntries(data.products.map((p) => [p.id, p]));
    assert.equal(byId[productA.id].price, 250);
    assert.equal(byId[productB.id].price, 400);
  });

  test('the price lookup ignores unknown ids instead of leaking the catalogue', async () => {
    const res = await client().get('/api/shporta?ids=nope');
    const data = await res.json();
    assert.deepEqual(data.products, []);
  });

  test('a confirmed order shows its number and total', async () => {
    const c = client();
    const res = await c.post('/porosit', {
      name: 'Arben Krasniqi',
      phone: '+383 45 333 444',
      fulfilment: 'pickup',
      lines: JSON.stringify([{ id: productA.id, qty: 2 }]),
    });
    assert.equal(res.status, 303);
    const confirmation = await (await c.get(res.headers.get('location'))).text();
    assert.match(confirmation, /ST-\d{4}-\d{4}/);
    assert.match(confirmation, /€500/);
  });

  test('the admin lists the order with the phone number to call', async () => {
    const c = client();
    const loginPage = await (await c.get('/admin/login')).text();
    const token = (loginPage.match(/name="_csrf" value="([^"]+)"/) || [])[1];
    assert.ok(token, 'no CSRF token on the login page');

    const login = await c.post('/admin/login', {
      username: 'admin',
      password: 'TestAdmin12345',
      _csrf: token,
    });
    assert.equal(login.status, 303);

    const page = await (await c.get('/admin/porosite')).text();
    assert.match(page, /ST-\d{4}-\d{4}/, 'no order listed');
    assert.match(page, /\+383 45 333 444/, 'the number to call is missing');
  });

  test('an order can be moved through its statuses, and the history records it', async () => {
    const order = store.listOrders()[0];
    await store.setOrderStatus(order.id, 'confirmed', { by: 'admin' });
    const after = store.getOrder(order.id);
    assert.equal(after.status, 'confirmed');
    assert.ok(after.history.length >= 2);
    assert.equal(after.history.at(-1).status, 'confirmed');
  });

  test('an invented status is refused', async () => {
    const order = store.listOrders()[0];
    const result = await store.setOrderStatus(order.id, 'shipped-to-mars');
    assert.equal(result.ok, false);
  });

  test('orders survive a reload of the store', () => {
    const reloaded = db.read().orders;
    assert.ok(Array.isArray(reloaded));
    assert.ok(reloaded.length >= 1);
  });

  test('deleting an order removes it', async () => {
    const order = store.listOrders()[0];
    const result = await store.deleteOrder(order.id);
    assert.equal(result.ok, true);
    assert.equal(store.getOrder(order.id), null);
  });
});
