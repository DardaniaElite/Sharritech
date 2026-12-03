'use strict';

/**
 * A price that does not exist.
 *
 * The owner leaves a price empty when they have not settled one yet; the shop
 * is supposed to answer "price on request" and take an enquiry instead. That
 * only works if "no price" survives as a falsy value all the way to the
 * template, which it did not: formatting turned 0 into the truthy string "€0".
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');

const { makeSandbox } = require('./helpers');

const sandbox = makeSandbox();
const db = require('../src/db');
const { formatPrice } = require('../src/views/helpers');

const UNPRICED = 'prd_unpriced';
const PRICED = 'prd_priced';

before(async () => {
  await db.mutate((s) => {
    s.products = [
      {
        id: UNPRICED,
        slug: 'unpriced-television',
        name: 'Unpriced Television',
        price: 0,
        images: [],
        specs: [],
        stock: 'in',
      },
      {
        id: PRICED,
        slug: 'priced-television',
        name: 'Priced Television',
        price: 399,
        images: [],
        specs: [],
        stock: 'in',
      },
    ];
  });
});

after(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

describe('prices: formatting', () => {
  test('a missing price is null, not a string', () => {
    assert.equal(formatPrice(0), null);
    assert.equal(formatPrice('0'), null);
    assert.equal(formatPrice(null), null);
    assert.equal(formatPrice(''), null);
    assert.equal(formatPrice(undefined), null);
  });

  test('a real price still formats, with cents only when they matter', () => {
    assert.equal(formatPrice(399), '€399');
    assert.equal(formatPrice(12.5), '€12,50');
    assert.equal(formatPrice('156.00'), '€156');
  });

  test('a non-numeric price is null rather than NaN on the page', () => {
    assert.equal(formatPrice('abc'), null);
    assert.equal(formatPrice(Number.NaN), null);
    assert.equal(formatPrice(-5), null);
  });
});

describe('prices: what the page offers', () => {
  let server;
  let base;

  before(async () => {
    const app = require('../src/app').createApp();
    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(() => new Promise((resolve) => server.close(resolve)));

  test('an unpriced product says so and does not show a €0 tag', async () => {
    const html = await (await fetch(`${base}/produkt/unpriced-television`)).text();
    assert.match(html, /Çmim me kërkesë/, 'no "price on request"');
    assert.doesNotMatch(html, /class="price[^"]*">€0</, 'a €0 price tag is on the page');
  });

  test('an unpriced product cannot be added to the cart at zero', async () => {
    const html = await (await fetch(`${base}/produkt/unpriced-television`)).text();
    assert.doesNotMatch(html, /data-add-to-cart/, 'still offering a €0 cart line');
    assert.match(html, /\/kontakt\?produkt=unpriced-television/, 'no way to ask about it');
  });

  test('asking about it seeds the contact form instead of an empty one', async () => {
    const html = await (await fetch(`${base}/kontakt?produkt=unpriced-television`)).text();
    assert.match(html, /value="Unpriced Television"/, 'the subject was not filled in');
    assert.match(html, /dëshiroj çmimin për «Unpriced Television»/, 'the message was not drafted');
  });

  test('a junk product in the query string leaves the form empty, not broken', async () => {
    const res = await fetch(`${base}/kontakt?produkt=${encodeURIComponent('<script>alert(1)</script>')}`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/, 'the query string was echoed into the page');
    assert.match(html, /id="c-subject"/);
  });

  test('structured data does not claim a price of zero', async () => {
    const html = await (await fetch(`${base}/produkt/unpriced-television`)).text();
    assert.doesNotMatch(html, /"price":\s*"?0"?[,}]/, 'Google is told this product costs 0');
  });

  test('a priced product still sells normally', async () => {
    const html = await (await fetch(`${base}/produkt/priced-television`)).text();
    assert.match(html, /class="price">€399</);
    assert.match(html, /data-add-to-cart/);
    assert.match(html, /"price":\s*"?399/);
  });
});
