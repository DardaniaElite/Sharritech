'use strict';

/**
 * Placing an order is a state-changing POST made while signed in.
 *
 * It had no token check at all: any page on another site could submit the
 * checkout form with the shopper's cookie attached and create an order in their
 * name. Rate limiting was the only thing in the way.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');

const { makeSandbox } = require('./helpers');

const sandbox = makeSandbox();
const db = require('../src/db');
const customers = require('../src/store/customers');

let server;
let base;
let token;

before(async () => {
  await db.mutate((s) => {
    s.products = [
      {
        id: 'prd_checkout',
        slug: 'checkout-item',
        name: 'Checkout Item',
        price: 100,
        images: [],
        specs: [],
        stock: 'in',
      },
    ];
    s.customers = [];
    s.orders = [];
    s.sessions = [];
  });
  const created = await customers.create({
    name: 'Order Tester',
    email: 'order@example.com',
    password: 'OrderTest12345!',
    locale: 'sq',
  });
  token = await customers.startSession(created.customer ? created.customer.id : created.id, {
    ip: '1',
    userAgent: 't',
  });
  const app = require('../src/app').createApp();
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(sandbox, { recursive: true, force: true });
});

/* A getter, not a constant: a plain object built at module load captures
   `token` while it is still undefined, because before() has not run yet. */
const signedIn = () => ({ cookie: `sharritech_cus=${token}` });

/** The checkout form only, from its opening tag to its closing one. */
const formOf = (html) => {
  const start = html.lastIndexOf('<form', html.indexOf('data-checkout-form'));
  return html.slice(start, html.indexOf('</form>', start));
};

describe('checkout: the order form', () => {
  test('the form carries the session token', async () => {
    const res = await fetch(`${base}/porosit`, { headers: signedIn() });
    assert.equal(res.status, 200);
    const html = await res.text();
    const form = formOf(html);
    const match = /name="_csrf" value="([^"]*)"/.exec(form);
    assert.ok(match, 'the checkout form has no token');
    assert.ok(match[1].length >= 16, 'the checkout token is empty');
  });

  test('an order without a token is refused and nothing is written', async () => {
    const before = db.read().orders.length;
    const res = await fetch(`${base}/porosit`, {
      method: 'POST',
      headers: { ...signedIn(), 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        name: 'Order Tester',
        phone: '044123456',
        email: 'order@example.com',
        city: 'Prishtinë',
        address: 'Rr. Test 1',
        fulfilment: 'delivery',
        lines: JSON.stringify([{ id: 'prd_checkout', qty: 1 }]),
      }),
    });
    assert.equal(res.status, 403, 'a tokenless order was accepted');
    assert.equal(db.read().orders.length, before, 'an order was created anyway');
  });

  test('an order with a wrong token is refused', async () => {
    const before = db.read().orders.length;
    const res = await fetch(`${base}/porosit`, {
      method: 'POST',
      headers: { ...signedIn(), 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        _csrf: 'not-the-token',
        name: 'Order Tester',
        phone: '044123456',
        city: 'Prishtinë',
        address: 'Rr. Test 1',
        fulfilment: 'delivery',
        lines: JSON.stringify([{ id: 'prd_checkout', qty: 1 }]),
      }),
    });
    assert.equal(res.status, 403);
    assert.equal(db.read().orders.length, before);
  });

  test('a real order still goes through, at the price on the server', async () => {
    const html = await (await fetch(`${base}/porosit`, { headers: signedIn() })).text();
    const csrf = /name="_csrf" value="([^"]*)"/.exec(formOf(html))[1];

    const res = await fetch(`${base}/porosit`, {
      method: 'POST',
      headers: { ...signedIn(), 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        _csrf: csrf,
        name: 'Order Tester',
        phone: '044123456',
        email: 'order@example.com',
        city: 'Prishtinë',
        address: 'Rr. Test 1',
        fulfilment: 'delivery',
        lines: JSON.stringify([{ id: 'prd_checkout', qty: 2, price: 1 }]),
      }),
      redirect: 'manual',
    });
    assert.equal(res.status, 303);
    assert.match(res.headers.get('location'), /\/porosit\/konfirmuar\//);

    const order = db.read().orders[db.read().orders.length - 1];
    assert.equal(order.lines[0].qty, 2);
    assert.equal(order.subtotal, 200, 'the posted price was trusted instead of the catalogue price');
  });

  test('an anonymous visitor is sent to sign in, not shown the form', async () => {
    const res = await fetch(`${base}/porosit`, { redirect: 'manual' });
    assert.equal(res.status, 303);
    assert.match(res.headers.get('location'), /\/llogaria\/hyr/);
  });
});
