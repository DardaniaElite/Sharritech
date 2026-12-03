'use strict';

/**
 * Product reviews.
 *
 * The rule is short and the consequences are not, so most of these are about
 * what must NOT happen: an unapproved review must not reach a page, one person
 * must not be able to post five, a name and address must not be published
 * together, and an average must never exist for a product with no reviews.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');

const { makeSandbox } = require('./helpers');

const sandbox = makeSandbox();
const db = require('../src/db');
const reviews = require('../src/store/reviews');

const PRODUCT = 'prd_test_product';

before(async () => {
  await db.mutate((s) => {
    s.products = [
      { id: PRODUCT, slug: 'test-product', name: 'Test Product', images: [], specs: [] },
    ];
    s.reviews = [];
  });
});

after(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

const base = { productId: PRODUCT, rating: 5, body: 'Punon shumë mirë.', name: 'Arben Krasniqi' };

describe('reviews: what a page shows', () => {
  test('a product with no reviews has no rating at all', () => {
    const data = reviews.forProduct(PRODUCT);
    assert.equal(data.count, 0);
    assert.equal(data.average, 0, 'an average must not be invented for an unrated product');
    assert.deepEqual(data.reviews, []);
  });

  test('a review from an account publishes immediately', async () => {
    const result = await reviews.submit({ ...base, customerId: 'cus_1', email: 'a@example.com' });
    assert.equal(result.ok, true);
    assert.equal(result.status, 'approved');
    const data = reviews.forProduct(PRODUCT);
    assert.equal(data.count, 1);
    assert.equal(data.average, 5);
  });

  test('a review from the public form waits, and is not on the page', async () => {
    const result = await reviews.submit({
      productId: PRODUCT,
      rating: 1,
      body: 'Nuk më pëlqeu.',
      name: 'Guest Person',
      email: 'guest@example.com',
    });
    assert.equal(result.ok, true);
    assert.equal(result.status, 'pending');
    const data = reviews.forProduct(PRODUCT);
    assert.equal(data.count, 1, 'an unapproved review leaked onto the page');
    assert.equal(data.average, 5, 'the pending review moved the average');
  });

  test('the owner can see it in the queue, and approving publishes it', async () => {
    const queue = reviews.pending();
    assert.equal(queue.length, 1);
    assert.equal(queue[0].author, 'Guest Person');
    assert.equal(queue[0].rating, 1);

    const decided = await reviews.decide(queue[0].id, 'approve', 'owner');
    assert.equal(decided.ok, true);
    const data = reviews.forProduct(PRODUCT);
    assert.equal(data.count, 2);
    assert.equal(data.average, 3, '5 and 1 average to 3');
    assert.equal(reviews.pending().length, 0, 'an approved review stayed in the queue');
  });

  test('averages round to one decimal and count only rated reviews', async () => {
    await reviews.submit({ ...base, customerId: 'cus_2', rating: 4, body: 'Mirë.' });
    const data = reviews.forProduct(PRODUCT);
    /* 5, 1, 4 → 3.33 */
    assert.equal(data.average, 3.3);
  });
});

describe('reviews: privacy', () => {
  test('a surname is reduced to an initial', () => {
    assert.equal(reviews.publicName('Arben Krasniqi'), 'Arben K.');
    assert.equal(reviews.publicName('Drita'), 'Drita');
    assert.equal(reviews.publicName('  Ana  Maria  Berisha '), 'Ana B.');
    assert.equal(reviews.publicName(''), 'Klient');
  });

  test('the email address never appears in what a page renders', async () => {
    const data = reviews.forProduct(PRODUCT);
    const serialised = JSON.stringify(data);
    assert.doesNotMatch(serialised, /@example\.com/, 'an address leaked into the public shape');
    assert.doesNotMatch(serialised, /arben@|guest@/);
  });

  test('a long body is capped rather than stored unbounded', async () => {
    const long = 'a'.repeat(5000);
    const result = await reviews.submit({ ...base, customerId: 'cus_3', body: long });
    assert.equal(result.ok, true);
    const stored = db.read().reviews.find((r) => r.customerId === 'cus_3');
    assert.equal(stored.body.length, reviews.MAX_BODY);
  });
});

describe('reviews: what is refused', () => {
  test('no rating is refused', async () => {
    const result = await reviews.submit({ ...base, customerId: 'cus_x', rating: 0 });
    assert.equal(result.ok, false);
    assert.match(result.error, /vlerësim/i);
  });

  test('a rating outside 1..5 is refused', async () => {
    assert.equal((await reviews.submit({ ...base, customerId: 'c', rating: 9 })).ok, false);
  });

  test('an empty body is refused', async () => {
    assert.equal((await reviews.submit({ ...base, customerId: 'c2', body: '   ' })).ok, false);
  });

  test('a public review with no name is refused', async () => {
    const result = await reviews.submit({
      productId: PRODUCT,
      rating: 5,
      body: 'Shumë mirë.',
      name: '',
      email: 'someone@example.com',
    });
    assert.equal(result.ok, false);
  });

  test('an unknown product is refused', async () => {
    const result = await reviews.submit({ ...base, productId: 'prd_nope', customerId: 'c3' });
    assert.equal(result.ok, false);
  });

  test('one person cannot review the same product twice', async () => {
    const first = await reviews.submit({ ...base, customerId: 'cus_dup', body: 'I mire.' });
    assert.equal(first.ok, true);
    const second = await reviews.submit({ ...base, customerId: 'cus_dup', body: 'Edhe nje here.' });
    assert.equal(second.ok, false);
    assert.match(second.error, /tashmë/i);
  });

  test('the same email cannot review it twice, signed in or not', async () => {
    const first = await reviews.submit({
      productId: PRODUCT,
      rating: 3,
      body: 'Ne rregull.',
      name: 'Same Person',
      email: 'same@example.com',
    });
    assert.equal(first.ok, true);
    const second = await reviews.submit({
      productId: PRODUCT,
      rating: 5,
      body: 'Perseri.',
      name: 'Same Person',
      email: 'same@example.com',
    });
    assert.equal(second.ok, false);
  });

  test('a rejected review can be submitted again, and a deleted one leaves no trace', async () => {
    const first = await reviews.submit({
      productId: PRODUCT,
      rating: 2,
      body: 'Jo i mire.',
      name: 'Repeat Person',
      email: 'repeat@example.com',
    });
    assert.equal(first.ok, true);
    await reviews.decide(first.review.id, 'reject', 'owner');

    const second = await reviews.submit({
      productId: PRODUCT,
      rating: 4,
      body: 'Ndryshova mendim.',
      name: 'Repeat Person',
      email: 'repeat@example.com',
    });
    assert.equal(second.ok, true, 'a rejected review should not lock the address out for ever');

    await reviews.decide(second.review.id, 'delete', 'owner');
    assert.equal(db.read().reviews.some((r) => r.id === second.review.id), false);
  });
});

describe('reviews: partial ratings', () => {
  test('a rating value that is not a number is treated as no rating', async () => {
    const result = await reviews.submit({ ...base, customerId: 'cus_nan', rating: 'five' });
    assert.equal(result.ok, false);
  });

  test('score summarises several products in one pass', async () => {
    const map = reviews.summariesFor([PRODUCT, 'prd_other']);
    const entry = map.get(PRODUCT);
    assert.ok(entry && entry.count > 0);
    assert.equal(map.has('prd_other'), false, 'a product with no reviews should have no entry');
  });
});

/**
 * Over HTTP, because the rule lives in the route: what a signed-in shopper gets,
 * what a guest gets, and that a failure returns the paragraph they typed rather
 * than an error page.
 */
describe('reviews: the form, over HTTP', () => {
  let server;
  let base;

  before(async () => {
    await db.mutate((s) => {
      s.products = [{ id: PRODUCT, slug: 'test-product', name: 'Test Product', images: [], specs: [] }];
      s.reviews = [];
      s.customers = [];
    });
    const { createApp } = require('../src/app');
    const app = createApp();
    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(() => new Promise((resolve) => server.close(resolve)));

  const tokenFrom = (text) => {
    const match = /name="_csrf" value="([^"]+)"/.exec(text);
    return match ? match[1] : '';
  };

  test('the product page carries a real form, not a link to the contact page', async () => {
    const text = await (await fetch(`${base}/produkt/test-product`)).text();
    assert.match(text, /name="rating" value="5"/, 'no star input');
    assert.match(text, /name="body"/, 'no body field');
    assert.match(text, /\/produkt\/test-product\/vleresim/, 'the form does not post to the review route');

    /* The old "write a review" control was a link to the contact page with the
       product in the query string. A contact link is legitimate elsewhere on a
       product page (an unpriced item sends you there), so this checks the
       review block itself rather than the whole document. */
    const section = text.slice(text.indexOf('id="vleresime"'));
    assert.ok(section.length > 0, 'the reviews section is missing');
    assert.doesNotMatch(section, /kontakt\?produkt=/, 'the review section still points at the contact form');
  });

  test('a guest review redirects to "pending" and does not appear', async () => {
    const page = await (await fetch(`${base}/produkt/test-product`)).text();
    const res = await fetch(`${base}/produkt/test-product/vleresim`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        _csrf: tokenFrom(page),
        rating: '4',
        body: 'Shume mire, faleminderit.',
        name: 'Guest Over Http',
        email: 'guest-http@example.com',
      }),
      redirect: 'manual',
    });
    assert.equal(res.status, 303);
    assert.match(res.headers.get('location'), /vleresim=pritje/);

    /* The page a visitor actually lands on is the redirect target, which is
       where the confirmation lives; the review itself must not be in either. */
    const landed = await (await fetch(`${base}/produkt/test-product?vleresim=pritje`)).text();
    assert.doesNotMatch(landed, /Shume mire, faleminderit/, 'a pending review appeared on the page');
    assert.match(landed, /Vlerësimi u dërgua dhe shfaqet/, 'no confirmation shown');

    const plain = await (await fetch(`${base}/produkt/test-product`)).text();
    assert.doesNotMatch(plain, /Shume mire, faleminderit/, 'a pending review appeared on a plain visit');
  });

  test('a missing rating comes back with the text still in the form', async () => {
    const page = await (await fetch(`${base}/produkt/test-product`)).text();
    const res = await fetch(`${base}/produkt/test-product/vleresim`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        _csrf: tokenFrom(page),
        rating: '',
        body: 'Kjo fjali duhet te mbijetoj, jo te humbas.',
        name: 'Kthim Test',
      }),
    });
    assert.equal(res.status, 400);
    const text = await res.text();
    assert.match(text, /Kjo fjali duhet te mbijetoj/, 'the typed review was thrown away');
    assert.match(text, /alert-err/, 'no error shown');
  });

  test('a post without a CSRF token is refused', async () => {
    const before = db.read().reviews.length;
    const res = await fetch(`${base}/produkt/test-product/vleresim`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ rating: '5', body: 'No token here.', name: 'X' }),
      redirect: 'manual',
    });
    assert.equal(res.status, 303);
    assert.match(res.headers.get('location'), /vleresim=c/);
    assert.equal(db.read().reviews.length, before);
  });
});
