'use strict';

/**
 * The basket, as the browser holds it.
 *
 * There is no browser here, so this lifts the cart functions out of site.js and
 * runs them against a fake localStorage. That is where the reported bug lived:
 * adding an item "did nothing" because the write failed silently — storage
 * blocked, or a full quota — and the page still redrew as though it had worked.
 */

const { test, describe, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const SITE_JS = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'site.js'), 'utf8');

/** The cart block: from CART_KEY to the end of setQty. */
const cartSource = (() => {
  const start = SITE_JS.indexOf('var CART_KEY');
  const end = SITE_JS.indexOf('var setQty');
  assert.ok(start > 0 && end > start, 'the cart block could not be found in site.js');
  const tail = SITE_JS.slice(end);
  return SITE_JS.slice(start, end) + tail.slice(0, tail.indexOf('};') + 2);
})();

function makeCart(storageImpl) {
  const store = storageImpl || {
    data: {},
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(this.data, key) ? this.data[key] : null;
    },
    setItem(key, value) {
      this.data[key] = String(value);
    },
  };
  const document = {
    querySelectorAll: () => [],
    dispatchEvent: () => {},
  };
  const window = {
    localStorage: store,
    CustomEvent: function CustomEvent(type) {
      return { type };
    },
  };
  const factory = new Function(
    'window',
    'document',
    `${cartSource}\nreturn { readCart, writeCart, addToCart, setQty, cartCount };`
  );
  return { api: factory(window, document), storage: store };
}

describe('cart: writing to storage', () => {
  test('adding an item is reported as saved and is there on the next read', () => {
    const { api } = makeCart();
    const saved = api.addToCart('prd_1', 1, { name: 'Aspirator', price: 55 });
    assert.equal(saved, true, 'a successful write was reported as a failure');
    const lines = api.readCart();
    assert.equal(lines.length, 1);
    assert.equal(lines[0].id, 'prd_1');
    assert.equal(lines[0].qty, 1);
    assert.equal(lines[0].price, 55);
  });

  test('adding the same item twice raises the quantity instead of duplicating', () => {
    const { api } = makeCart();
    api.addToCart('prd_1', 1, { name: 'Aspirator' });
    api.addToCart('prd_1', 1, { name: 'Aspirator' });
    const lines = api.readCart();
    assert.equal(lines.length, 1);
    assert.equal(lines[0].qty, 2);
    assert.equal(api.cartCount(), 2);
  });

  test('the quantity is capped rather than growing without limit', () => {
    const { api } = makeCart();
    api.addToCart('prd_1', 50, { name: 'Aspirator' });
    assert.equal(api.readCart()[0].qty, 20);
  });

  test('storage that refuses the write is reported, not swallowed', () => {
    const { api } = makeCart({
      getItem: () => null,
      setItem() {
        throw new Error('QuotaExceededError');
      },
    });
    const saved = api.addToCart('prd_1', 1, { name: 'Aspirator' });
    assert.equal(saved, false, 'a failed write was reported as success');
  });

  test('storage that throws on read degrades to an empty basket', () => {
    const { api } = makeCart({
      getItem() {
        throw new Error('SecurityError');
      },
      setItem() {},
    });
    assert.deepEqual(api.readCart(), []);
    assert.equal(api.cartCount(), 0);
  });

  test('corrupt or hostile stored data is filtered, not rendered', () => {
    const bad = JSON.stringify([
      null,
      { id: 5, qty: 1 },
      { id: 'ok', qty: 2 },
      { id: 'zero', qty: 0 },
      { id: 'neg', qty: -3 },
      'string',
    ]);
    const { api } = makeCart({
      getItem: () => bad,
      setItem() {},
    });
    const lines = api.readCart();
    assert.equal(lines.length, 1, 'invalid lines survived the filter');
    assert.equal(lines[0].id, 'ok');
  });

  test('a quantity that is not a number becomes one', () => {
    const { api } = makeCart({
      getItem: () => JSON.stringify([{ id: 'x', qty: '3' }]),
      setItem() {},
    });
    assert.equal(api.readCart()[0].qty, 3);
  });

  test('removing the last of an item removes the line', () => {
    const { api } = makeCart();
    api.addToCart('prd_1', 1, { name: 'A' });
    api.addToCart('prd_2', 1, { name: 'B' });
    api.setQty('prd_1', 0);
    const lines = api.readCart();
    assert.equal(lines.length, 1);
    assert.equal(lines[0].id, 'prd_2');
  });
});

describe('cart: what the page tells the visitor', () => {
  let html;

  before(async () => {
    const { makeSandbox } = require('./helpers');
    makeSandbox();
    const db = require('../src/db');
    await db.mutate((s) => {
      s.products = [
        { id: 'prd_cart', slug: 'cart-item', name: 'Cart Item', price: 25, images: [], specs: [], stock: 'in' },
      ];
    });
    const app = require('../src/app').createApp();
    const server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    html = await (await fetch(`http://127.0.0.1:${server.address().port}/produkt/cart-item`)).text();
    await new Promise((resolve) => server.close(resolve));
  });

  test('the add button carries the label it will switch to', () => {
    assert.match(html, /data-added-label="[^"]+"/, 'no confirmation label on the button');
  });

  test('the page carries the toast wording, in the shop language', () => {
    assert.match(html, /data-cart-added="[^"]+"/, 'no confirmation message on the page');
    assert.match(html, /data-cart-view="[^"]+"/, 'no basket link label on the page');
    assert.match(html, /data-cart-href="[^"]*shporta/, 'no basket address on the page');
  });

  test('the header badge exists to be incremented', () => {
    assert.match(html, /data-cart-count/, 'the header has no basket badge');
  });

  test('the failure message exists for a browser that cannot store', () => {
    assert.match(html, /data-cart-failed="[^"]+"/, 'no message for a failed save');
  });
});
