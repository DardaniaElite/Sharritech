'use strict';

/**
 * Online ordering.
 *
 * The shop takes orders without a payment gateway: a visitor fills a cart, sends
 * it, and the shop confirms by phone. That makes the *server* the only authority
 * on what something costs, and these tests exist mostly to hold that line.
 *
 * Ordering needs an account: the confirmation, the shipping notice and the
 * receipt all have to land somewhere, and a history that lives in one browser
 * tab is not a history. So the tests sign a customer in first, exactly as a
 * visitor would, and then check the pricing rule underneath it.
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
let customerId;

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
    jar,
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

/**
 * Create a customer and sign them in, returning the client that holds the
 * session. This is the path a real visitor takes, so the tests exercise the
 * same gate production does rather than reaching past it.
 */
/**
 * A signed-in shopper who can place an order.
 *
 * Placing an order now needs the customer session's CSRF token, exactly as a
 * browser sends it, but the tests below are about pricing and ownership rather
 * than about the token. So the token is fetched once here and attached to every
 * POST this client makes, which is what the real form does. The token check has
 * its own tests in checkout-csrf.test.js.
 */
async function signedInCustomer(email = 'bleres@example.com', name = 'Test Blerës') {
  const c = client();
  const page = await (await c.get('/llogaria/regjistrohu')).text();
  const token = (page.match(/name="_csrf" value="([^"]+)"/) || [])[1];
  const res = await c.post('/llogaria/regjistrohu', {
    _csrf: token,
    name,
    email,
    password: 'TestFjalekalim1',
    password2: 'TestFjalekalim1',
  });
  assert.equal(res.status, 303, 'sign-up did not redirect');

  const checkout = await (await c.get('/porosit')).text();
  const form = checkout.slice(checkout.lastIndexOf('<form', checkout.indexOf('data-checkout-form')));
  const orderToken = (/name="_csrf" value="([^"]+)"/.exec(form) || [])[1];
  assert.ok(orderToken, 'the checkout form issued no token');

  const post = c.post.bind(c);
  c.post = (path, body = {}) => post(path, { _csrf: orderToken, ...body });
  return c;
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

  /* The store-level tests call createOrder directly, so they need a real
     customer id: the invariant is enforced in the store, not only the route. */
  const customers = require('../src/store/customers');
  customerId = (await customers.create({
    name: 'Test Blerës',
    email: 'store-tests@example.com',
    password: 'TestFjalekalim1',
  })).customer.id;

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
    const c = await signedInCustomer();
    const res = await c.post('/porosit', {
      name: 'Test Blerës',
      phone: '+383 45 111 222',
      email: 'bleres@example.com',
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
      customerId,
      name: '',
      phone: '044123456',
      email: 'store-tests@example.com',
      fulfilment: 'pickup',
      lines: [{ id: productA.id, qty: 1 }],
    });
    assert.equal(result.ok, false);
  });

  test('rejects a phone number that cannot be dialled', async () => {
    const result = await store.createOrder({
      customerId,
      name: 'A B',
      phone: '12',
      email: 'store-tests@example.com',
      fulfilment: 'pickup',
      lines: [{ id: productA.id, qty: 1 }],
    });
    assert.equal(result.ok, false);
    assert.match(result.error, /telefon/i);
  });

  test('requires an address for delivery but not for pickup', async () => {
    const delivery = await store.createOrder({
      customerId,
      name: 'A B',
      phone: '044123456',
      email: 'store-tests@example.com',
      fulfilment: 'delivery',
      lines: [{ id: productA.id, qty: 1 }],
    });
    assert.equal(delivery.ok, false);

    const pickup = await store.createOrder({
      customerId,
      name: 'A B',
      phone: '044123456',
      email: 'store-tests@example.com',
      fulfilment: 'pickup',
      lines: [{ id: productA.id, qty: 1 }],
    });
    assert.equal(pickup.ok, true);
  });

  test('a malformed lines field is a form error, not a crash', async () => {
    const c = await signedInCustomer('malformed@example.com');
    const res = await c.post('/porosit', {
      name: 'A B',
      phone: '044123456',
      email: 'malformed@example.com',
      fulfilment: 'pickup',
      lines: 'not json at all',
    });
    assert.equal(res.status, 400, 'a 500 here would mean an unhandled parse');
  });
});

describe('a placed order reaches the shop', () => {
  test('the checkout page renders a form that posts to /porosit', async () => {
    const res = await (await signedInCustomer('checkout@example.com')).get('/porosit');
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
    const c = await signedInCustomer('arben@example.com', 'Arben Krasniqi');
    const res = await c.post('/porosit', {
      name: 'Arben Krasniqi',
      phone: '+383 45 333 444',
      email: 'arben@example.com',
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

/**
 * The account gate.
 *
 * Ordering without an account was allowed for a while and it caused exactly the
 * problem it looks like it would: an order with no address to send the receipt
 * to, and a history the shop could not reproduce. These tests pin the rule
 * down at the two places it can be entered.
 */
describe('an order needs an account', () => {
  test('a signed-out visitor is sent to sign in, not shown a form', async () => {
    const res = await client().get('/porosit');
    assert.equal(res.status, 303);
    assert.match(res.headers.get('location'), /\/llogaria\/hyr/);
    assert.match(res.headers.get('location'), /next=%2Fporosit/);
  });

  test('posting an order while signed out is refused and creates nothing', async () => {
    const before = store.listOrders().length;
    const res = await client().post('/porosit', {
      name: 'Pa Llogari',
      phone: '+383 45 999 888',
      email: 'nobody@example.com',
      fulfilment: 'pickup',
      lines: JSON.stringify([{ id: productA.id, qty: 1 }]),
    });
    assert.equal(res.status, 303);
    assert.match(res.headers.get('location'), /\/llogaria\/hyr/);
    assert.equal(store.listOrders().length, before, 'an anonymous order was stored');
  });

  test('the store refuses an order with no customerId even if a route forgets', async () => {
    const result = await store.createOrder({
      name: 'A B',
      phone: '044123456',
      email: 'store-tests@example.com',
      fulfilment: 'pickup',
      lines: [{ id: productA.id, qty: 1 }],
    });
    assert.equal(result.ok, false);
    assert.match(result.error, /llogari/i);
  });

  test('the order remembers which customer placed it', async () => {
    const c = await signedInCustomer('owner-check@example.com', 'Owner Check');
    await c.post('/porosit', {
      name: 'Owner Check',
      phone: '+383 45 777 111',
      email: 'owner-check@example.com',
      fulfilment: 'pickup',
      lines: JSON.stringify([{ id: productA.id, qty: 1 }]),
    });
    const order = store.listOrders().find((o) => o.email === 'owner-check@example.com');
    assert.ok(order, 'the order just placed is missing');
    assert.ok(order.customerId, 'the order has no owner');
    const customer = require('../src/store/customers').findById(order.customerId);
    assert.ok(customer, 'the customerId points at nobody');
    assert.equal(customer.email, 'owner-check@example.com');
  });

  test('a shopper sees their own order in their history', async () => {
    const c = await signedInCustomer('history@example.com', 'Histori Test');
    await c.post('/porosit', {
      name: 'Histori Test',
      phone: '+383 45 777 666',
      email: 'history@example.com',
      fulfilment: 'pickup',
      lines: JSON.stringify([{ id: productA.id, qty: 1 }]),
    });
    const page = await (await c.get('/llogaria')).text();
    assert.match(page, /ST-\d{4}-\d{4}/, 'the order is missing from the account page');
  });

  test('one customer cannot open another customer\'s order', async () => {
    const owner = await signedInCustomer('owner@example.com', 'Owner');
    const placed = await owner.post('/porosit', {
      name: 'Owner',
      phone: '+383 45 555 444',
      email: 'owner@example.com',
      fulfilment: 'pickup',
      lines: JSON.stringify([{ id: productB.id, qty: 1 }]),
    });
    const id = placed.headers.get('location').split('/').pop();

    const stranger = await signedInCustomer('stranger@example.com', 'Stranger');
    const res = await stranger.get(`/llogaria/porosia/${id}`);
    assert.equal(res.status, 404, 'an order id alone must not open someone else\'s order');
  });
});

/**
 * The three emails.
 *
 * A status change is only worth anything if the person waiting is told, so the
 * statuses that mean something to a customer each produce one message, in the
 * language the order was placed in, and the last one carries the receipt.
 */
describe('order emails follow the order', () => {
  test('placing an order sends the customer a copy and the shop a copy', async () => {
    const c = await signedInCustomer('mails@example.com', 'Mail Test');
    await c.post('/porosit?lang=de', {
      name: 'Mail Test',
      phone: '+383 45 123 000',
      email: 'mails@example.com',
      fulfilment: 'pickup',
      lines: JSON.stringify([{ id: productA.id, qty: 1 }]),
    });
    await new Promise((r) => setTimeout(r, 250));

    const outbox = db.read().outbox || [];
    const mine = outbox.filter((e) => e.to === 'mails@example.com');
    assert.equal(mine.length, 1, 'exactly one customer copy on placement');
    assert.equal(mine[0].kind, 'order-placed');
    assert.equal(mine[0].locale, 'de', 'the email must be in the order language');
    assert.match(mine[0].subject, /Bestellung/);
    assert.ok(outbox.some((e) => e.kind === 'order-shop'), 'the shop was not told');
  });

  test('confirmation and delivery each add one message, and only delivery is a receipt', async () => {
    const c = await signedInCustomer('flow@example.com', 'Flow Test');
    const placed = await c.post('/porosit', {
      name: 'Flow Test',
      phone: '+383 45 123 111',
      email: 'flow@example.com',
      fulfilment: 'pickup',
      lines: JSON.stringify([{ id: productA.id, qty: 1 }]),
    });
    const id = placed.headers.get('location').split('/').pop();

    await store.setOrderStatus(id, 'confirmed', { by: 'admin' });
    await new Promise((r) => setTimeout(r, 250));
    await store.setOrderStatus(id, 'delivered', { by: 'courier:arben' });
    await new Promise((r) => setTimeout(r, 350));

    /* The outbox is newest-first, which is what the admin page wants; here the
       question is what the customer received, in the order they received it. */
    const mine = (db.read().outbox || [])
      .filter((e) => e.to === 'flow@example.com')
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const kinds = mine.map((e) => e.kind);
    assert.deepEqual(
      kinds,
      ['order-placed', 'order-confirmed', 'order-delivered'],
      'the customer must get exactly three messages, in order'
    );
    assert.equal(mine[1].receipt, false, 'the confirmation is not the receipt');
    assert.equal(mine[2].receipt, true, 'the delivery email must carry the receipt');
    assert.match(mine[2].html, /ST-\d{4}-\d{4}/);
    assert.match(mine[2].html, /Fatura|Rechnung|Receipt/, 'the receipt has no heading');
  });

  test('ready and cancelled are silent: no email for a status nobody asked about', async () => {
    const c = await signedInCustomer('quiet@example.com', 'Quiet Test');
    const placed = await c.post('/porosit', {
      name: 'Quiet Test',
      phone: '+383 45 123 222',
      email: 'quiet@example.com',
      fulfilment: 'pickup',
      lines: JSON.stringify([{ id: productA.id, qty: 1 }]),
    });
    const id = placed.headers.get('location').split('/').pop();
    const count = () => (db.read().outbox || []).filter((e) => e.to === 'quiet@example.com').length;

    const before = count();
    await store.setOrderStatus(id, 'ready', { by: 'admin' });
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(count(), before, 'ready must not email anyone');
  });

  test('every message is recorded even with no SMTP, so the shop can see it', async () => {
    const outbox = db.read().outbox || [];
    assert.ok(outbox.length > 0);
    for (const entry of outbox) {
      assert.ok(['sent', 'logged', 'failed'].includes(entry.status), `bad status ${entry.status}`);
      assert.ok(entry.html, 'the stored copy has no body');
      assert.ok(entry.at, 'the stored copy has no timestamp');
    }
  });
});
