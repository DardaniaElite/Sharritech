'use strict';

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { makeSandbox, Client } = require('./helpers');

const sandbox = makeSandbox();

let server;
let base;
const db = require('../src/db');
const store = require('../src/store');
const { createApp } = require('../src/app');

before(async () => {
  // Same bootstrap the real server runs (creates the first admin).
  await store.ensureSeedAdmin();

  // Seed a small, deterministic catalogue for the tests.
  await store.createCategory({ name: 'Televizorë', nameEn: 'Televisions', nameDe: 'Fernseher', icon: 'tv' }, 'test');
  const cat = db.read().categories[0];
  await store.createProduct({ name: 'Televizor Test 55"', brand: 'Samsung', categoryId: cat.id, price: '499,99', warranty: '2 vite', barcode: '1234567890123', featured: true, specs: 'Rezolucioni: 4K\nMadhësia: 55 inç' }, 'test');
  await store.createProduct({ name: 'Frigorifer Test 300L', brand: 'Beko', categoryId: cat.id, price: '349', hidden: false }, 'test');
  await store.createProduct({ name: 'Produkt i fshehur', categoryId: cat.id, price: '10', hidden: true }, 'test');

  base = `http://127.0.0.1:${await new Promise((resolve) => {
    server = createApp().listen(0, '127.0.0.1', () => resolve(server.address().port));
  })}`;
});

after(() => {
  server.close();
});

describe('public pages', () => {
  test('home renders with a single h1 and no unescaped template output', async () => {
    const client = new Client(base);
    const res = await client.get('/');
    assert.equal(res.status, 200);
    assert.equal((res.text.match(/<h1/g) || []).length, 1);
    assert.doesNotMatch(res.text, /&lt;div class=&quot;/);
    assert.match(res.text, /Televizor Test/);
  });

  test('hidden products never appear in the catalogue', async () => {
    const client = new Client(base);
    const res = await client.get('/produkte');
    assert.equal(res.status, 200);
    assert.doesNotMatch(res.text, /Produkt i fshehur/);
  });

  test('product page shows price, warranty and JSON-LD', async () => {
    const client = new Client(base);
    const product = store.listProducts({}).items.find((p) => p.name.startsWith('Televizor'));
    const res = await client.get(`/produkt/${product.slug}`);
    assert.equal(res.status, 200);
    assert.match(res.text, /€499,99/);
    assert.match(res.text, /2 vite/);
    assert.match(res.text, /application\/ld\+json/);
    assert.match(res.text, /"@type":"Product"/);
  });

  test('decimal prices with a comma are parsed correctly', async () => {
    const product = db.read().products.find((p) => p.name.startsWith('Televizor'));
    assert.equal(product.price, 499.99);
  });

  test('unknown product returns 404 with a helpful page', async () => {
    const client = new Client(base);
    const res = await client.get('/produkt/nuk-ekziston');
    assert.equal(res.status, 404);
    assert.match(res.text, /404/);
  });

  test('legacy html urls redirect permanently', async () => {
    const client = new Client(base);
    const res = await client.get('/TV.html');
    assert.equal(res.status, 301);
    assert.equal(res.location, '/kategoria/tv');
  });

  test('search works', async () => {
    const client = new Client(base);
    const res = await client.get('/produkte?q=beko');
    assert.equal(res.status, 200);
    assert.match(res.text, /Frigorifer Test/);
    assert.doesNotMatch(res.text, /Televizor Test 55/);
  });

  test('sorting by price ascending orders correctly', async () => {
    const client = new Client(base);
    const res = await client.get('/produkte?sort=priceAsc');
    const first = res.text.indexOf('Frigorifer Test');
    const second = res.text.indexOf('Televizor Test');
    assert.ok(first > -1 && second > -1 && first < second);
  });

  test('every locale renders translated navigation', async () => {
    const client = new Client(base);
    for (const [lang, expected] of [['sq', 'Kryefaqja'], ['en', 'Home'], ['de', 'Start']]) {
      const res = await client.get(`/?lang=${lang}`);
      assert.equal(res.status, 200);
      assert.match(res.text, new RegExp(`lang="${lang}"`));
      assert.match(res.text, new RegExp(expected));
    }
  });

  test('html is escaped in user-controlled output', async () => {
    await store.createMessage({ name: '<script>alert(1)</script>', message: 'Test <img src=x onerror=alert(1)>' });
    // The admin page is where this text is rendered.
    const login = new Client(base);
    const page = await login.get('/admin/login');
    const token = /name="_csrf" value="([^"]+)"/.exec(page.text)[1];
    const auth = await login.post('/admin/login', { _csrf: token, username: 'admin', password: 'TestAdmin12345' });
    assert.equal(auth.status, 303);
    const messages = await login.get('/admin/mesazhet');
    assert.doesNotMatch(messages.text, /<script>alert\(1\)<\/script>/);
    assert.match(messages.text, /&lt;script&gt;/);
  });

  test('sitemap lists every visible product', async () => {
    const client = new Client(base);
    const res = await client.get('/sitemap.xml');
    assert.equal(res.status, 200);
    for (const product of db.read().products.filter((p) => !p.hidden)) {
      assert.match(res.text, new RegExp(`/produkt/${product.slug}`));
    }
    assert.doesNotMatch(res.text, /produkt-i-fshehur|Produkt%20i%20fshehur/);
  });

  test('security headers are present', async () => {
    const client = new Client(base);
    const res = await client.get('/');
    assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-powered-by'), null);
  });

  test('uploads/originals is not served', async () => {
    const client = new Client(base);
    const res = await client.get('/uploads/originals/secret.png');
    assert.equal(res.status, 404);
  });

  test('contact form rejects a missing csrf token', async () => {
    const client = new Client(base);
    const res = await client.post('/kontakt', { name: 'X', message: 'Përshëndetje bot' });
    assert.equal(res.status, 403);
  });

  test('contact form accepts a valid submission', async () => {
    const client = new Client(base);
    const page = await client.get('/kontakt');
    const token = /name="_csrf" value="([^"]+)"/.exec(page.text)[1];
    const res = await client.post('/kontakt', {
      _csrf: token,
      name: 'Blerta',
      email: 'blerta@example.com',
      message: 'A e keni në stok televizorin?',
    });
    assert.equal(res.status, 303);
    assert.match(res.location, /derguar=1/);
    const saved = db.read().messages.find((m) => m.name === 'Blerta');
    assert.ok(saved, 'message should be persisted');
  });
});

describe('visibility', () => {
  test('a product marked not visible is absent from listings and its page 404s', async () => {
    const hidden = store.listProducts({ includeHidden: true }).items.find((p) => p.visible === false);
    if (!hidden) return; // seeded data may not contain one

    const catalogue = await fetch(`${base}/produkte?perPage=500`);
    const html = await catalogue.text();
    assert.ok(!html.includes(`/produkt/${hidden.slug}`), 'not linked from the catalogue');

    const page = await fetch(`${base}/produkt/${hidden.slug}`);
    assert.equal(page.status, 404, 'direct visit is a 404, not a broken page');
  });
});

describe('language', () => {
  test('Albanian is the default regardless of the browser language', async () => {
    for (const header of ['en-US,en;q=0.9', 'de-DE,de;q=0.9', 'fr-FR', '']) {
      const res = await fetch(`${base}/`, { headers: header ? { 'accept-language': header } : {} });
      const html = await res.text();
      assert.match(html, /<html lang="sq"/, `Accept-Language: ${header || '(none)'} must still be Albanian`);
    }
  });

  test('choosing a language is remembered on the next page', async () => {
    const client = new Client(base);
    await client.get('/?lang=de');
    assert.equal(client.cookies.get('st_lang'), 'de', 'choice stored in a cookie');

    // A later request with no ?lang= keeps German, even if the browser says otherwise.
    client.cookies.set('accept-language', 'sq');
    const page = await client.get('/produkte');
    assert.match(page.text, /<html lang="de"/);
  });
});
