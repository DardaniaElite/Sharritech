'use strict';

/**
 * Security regression tests. Each one attempts a real attack against the
 * running app and asserts it fails.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { makeSandbox, Client, csrfFrom } = require('./helpers');

const sandbox = makeSandbox();

let server;
let base;
const db = require('../src/db');
const store = require('../src/store');
const security = require('../src/security');
const { createApp } = require('../src/app');

async function adminClient() {
  const client = new Client(base);
  const page = await client.get('/admin/login');
  await client.post('/admin/login', {
    _csrf: csrfFrom(page.text),
    username: 'admin',
    password: 'TestAdmin12345',
  });
  security.clearFailures('admin', '127.0.0.1');
  return client;
}

before(async () => {
  await store.ensureSeedAdmin();
  await store.createCategory({ name: 'Test', icon: 'box' }, 'test');
  await store.createProduct(
    { name: 'Produkt XSS', categoryId: db.read().categories[0].id, price: '10' },
    'test'
  );
  base = `http://127.0.0.1:${await new Promise((resolve) => {
    server = createApp().listen(0, '127.0.0.1', () => resolve(server.address().port));
  })}`;
});

after(() => server.close());

describe('input handling', () => {
  test('script tags in a product name are escaped everywhere', async () => {
    const client = await adminClient();
    const page = await client.get('/admin/produktet/i-re');
    const token = csrfFrom(page.text);
    await client.post('/admin/produktet/i-re', {
      _csrf: token,
      name: '<script>alert("xss")</script>',
      price: '5',
    });
    const product = db.read().products.find((p) => p.name.includes('script'));
    assert.ok(product, 'stored as text');
    const res = await client.get(`/produkt/${product.slug}`);
    assert.doesNotMatch(res.text, /<script>alert\("xss"\)<\/script>/);
    assert.match(res.text, /&lt;script&gt;/);
  });

  test('javascript: urls in settings are not emitted as links', async () => {
    const client = await adminClient();
    const page = await client.get('/admin/cilesimet');
    await client.post('/admin/cilesimet', {
      _csrf: csrfFrom(page.text),
      brandName: 'SharriTech',
      instagram: 'javascript:alert(1)',
      facebook: 'javascript:alert(2)',
    });
    const home = await client.get('/');
    assert.doesNotMatch(home.text, /href="javascript:/);
  });

  test('template-literal payloads cannot break out of attributes', async () => {
    const client = await adminClient();
    const page = await client.get('/admin/produktet/i-re');
    await client.post('/admin/produktet/i-re', {
      _csrf: csrfFrom(page.text),
      name: '" onmouseover="alert(1)" x="',
      price: '3',
    });
    const catalogue = await client.get('/produkte');
    assert.doesNotMatch(catalogue.text, /onmouseover="alert/);
  });
});

describe('access control', () => {
  test('every admin route redirects anonymous users', async () => {
    const anonymous = new Client(base);
    for (const url of [
      '/admin',
      '/admin/produktet',
      '/admin/kategorite',
      '/admin/mesazhet',
      '/admin/cilesimet',
      '/admin/llogaria',
      '/admin/produktet/eksport',
    ]) {
      const res = await anonymous.get(url);
      assert.equal(res.status, 303, `${url} should redirect`);
      assert.match(res.location, /login/);
    }
  });

  test('every admin POST rejects anonymous users', async () => {
    const anonymous = new Client(base);
    const product = db.read().products[0];
    for (const url of [
      '/admin/produktet/i-re',
      `/admin/produktet/${product.id}`,
      `/admin/produktet/${product.id}/fshi`,
      '/admin/kategorite',
      '/admin/cilesimet',
    ]) {
      const res = await anonymous.post(url, { _csrf: 'forged' });
      assert.equal(res.status, 303, `${url} should redirect, got ${res.status}`);
      assert.match(res.location, /login/);
    }
    assert.ok(db.read().products.some((p) => p.id === product.id), 'product survived');
  });

  test('a session token cannot be forged', async () => {
    const client = new Client(base);
    client.cookies.set('sharritech_sid', 'a'.repeat(43));
    const res = await client.get('/admin');
    assert.equal(res.status, 303);
  });

  test('path traversal on product ids does not read files', async () => {
    const client = await adminClient();
    const res = await client.get('/admin/produktet/..%2f..%2fetc%2fpasswd');
    assert.ok([303, 404].includes(res.status), `got ${res.status}`);
    assert.doesNotMatch(res.text, /root:x:0:0/);
  });

  test('path traversal on uploads is refused', async () => {
    const client = new Client(base);
    for (const url of ['/uploads/../package.json', '/uploads/..%2f..%2fserver.js', '/uploads/originals/x.png']) {
      const res = await client.get(url);
      assert.ok([301, 400, 403, 404].includes(res.status), `${url} -> ${res.status}`);
      if (res.status === 200) assert.doesNotMatch(res.text, /"name": "sharritech"|createApp/);
    }
  });
});

describe('upload hardening', () => {
  test('an SVG upload (script vector) is rejected', async () => {
    const client = await adminClient();
    const page = await client.get('/admin/produktet/i-re');
    const form = new FormData();
    form.append('_csrf', csrfFrom(page.text));
    form.append('name', 'SVG attack');
    form.append(
      'images',
      new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], {
        type: 'image/svg+xml',
      }),
      'x.svg'
    );
    const res = await client.request('POST', '/admin/produktet/i-re', { body: form });
    assert.ok(res.status >= 400);
    assert.equal(db.read().products.some((p) => p.name === 'SVG attack'), false);
  });

  test('a polyglot (PHP disguised as PNG) is rejected', async () => {
    const client = await adminClient();
    const page = await client.get('/admin/produktet/i-re');
    const form = new FormData();
    form.append('_csrf', csrfFrom(page.text));
    form.append('name', 'Polyglot');
    form.append(
      'images',
      new Blob([Buffer.from('<?php system($_GET["c"]); ?>')], { type: 'image/png' }),
      'shell.png'
    );
    const res = await client.request('POST', '/admin/produktet/i-re', { body: form });
    assert.ok(res.status >= 400);
    assert.equal(db.read().products.some((p) => p.name === 'Polyglot'), false);
  });

  test('uploads are served with a nosniff header and a locked-down CSP', async () => {
    const fs = require('fs');
    if (!fs.existsSync(process.env.UPLOAD_DIR)) return; // nothing uploaded in this suite
    const files = fs.readdirSync(process.env.UPLOAD_DIR).filter((f) => f.endsWith('.webp'));
    if (!files.length) return;
    const client = new Client(base);
    const res = await client.get(`/uploads/${files[0]}`);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.match(res.headers.get('content-security-policy'), /default-src 'none'/);
  });
});

describe('session handling', () => {
  test('session cookie is HttpOnly and SameSite', async () => {
    const client = new Client(base);
    const page = await client.get('/admin/login');
    const res = await client.post('/admin/login', {
      _csrf: csrfFrom(page.text),
      username: 'admin',
      password: 'TestAdmin12345',
    });
    const raw = res.headers.getSetCookie().join(';');
    assert.match(raw, /HttpOnly/i);
    assert.match(raw, /SameSite=Lax/i);
  });

  test('changing the password invalidates other sessions', async () => {
    // Two independent sessions for the same account.
    const first = new Client(base);
    const second = new Client(base);
    for (const client of [first, second]) {
      const page = await client.get('/admin/login');
      await client.post('/admin/login', {
        _csrf: csrfFrom(page.text),
        username: 'admin',
        password: 'TestAdmin12345',
      });
      security.clearFailures('admin', '127.0.0.1');
    }
    const token = /name="_csrf" value="([^"]+)"/.exec((await first.get('/admin/llogaria')).text)[1];
    await first.post('/admin/llogaria/fjalekalimi', {
      _csrf: token,
      currentPassword: 'TestAdmin12345',
      newPassword: 'AnotherStrong2026',
      confirmPassword: 'AnotherStrong2026',
    });
    const check = await second.get('/admin');
    assert.equal(check.status, 303, 'second session must be revoked');

    // Restore the original password so subsequent tests can log in.
    const restore = new Client(base);
    const loginPage = await restore.get('/admin/login');
    await restore.post('/admin/login', {
      _csrf: csrfFrom(loginPage.text),
      username: 'admin',
      password: 'AnotherStrong2026',
    });
    security.clearFailures('admin', '127.0.0.1');
    const t2 = /name="_csrf" value="([^"]+)"/.exec((await restore.get('/admin/llogaria')).text)[1];
    await restore.post('/admin/llogaria/fjalekalimi', {
      _csrf: t2,
      currentPassword: 'AnotherStrong2026',
      newPassword: 'TestAdmin12345',
      confirmPassword: 'TestAdmin12345',
    });
  });
});

describe('transport hardening', () => {
  test('CSP, frame and sniff headers are set on every page', async () => {
    const client = new Client(base);
    for (const url of ['/', '/produkte', '/kontakt', '/admin/login']) {
      const res = await client.get(url);
      const csp = res.headers.get('content-security-policy');
      assert.match(csp, /default-src 'self'/);
      assert.match(csp, /object-src 'none'/);
      assert.match(csp, /frame-ancestors 'self'/);
      assert.doesNotMatch(
        csp,
        /unsafe-inline|unsafe-eval/,
        `${url}: no inline or eval escape hatches — every style lives in a ` +
          `stylesheet and every script in a file`
      );
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
      assert.equal(res.headers.get('x-powered-by'), null);
    }
  });

  test('no external script or style origins are referenced', async () => {
    const client = new Client(base);
    const res = await client.get('/');
    /* Only resources the browser *loads* matter for the third-party rule:
       scripts, stylesheets, images, frames and media. An absolute <link
       rel="canonical"> or og:url is metadata a crawler reads, not something the
       browser fetches, so it is excluded — canonical URLs must be absolute. */
    const loaded = [
      ...res.text.matchAll(
        /<(script|img|iframe|source|video|audio|embed)\b[^>]*?\ssrc="(https?:\/\/[^"]+)"/g
      ),
    ].map((m) => m[2]);
    /* Stylesheets are the only <link> the browser fetches; rel=canonical,
       rel=alternate and preconnect carry absolute URLs without a request. */
    for (const m of res.text.matchAll(/<link\b[^>]*>/g)) {
      if (!/rel="stylesheet"/.test(m[0])) continue;
      const href = m[0].match(/\shref="(https?:\/\/[^"]+)"/);
      if (href) loaded.push(href[1]);
    }
    const external = loaded.filter(
      (url) => !/wa\.me|instagram\.com|facebook\.com/.test(url)
    );
    assert.deepEqual(external, []);
  });

  test('canonical and og:url are absolute', async () => {
    const client = new Client(base);
    for (const url of ['/', '/produkte', '/kontakt', '/produkt/' + 'nuk-ekziston']) {
      const res = await client.get(url);
      const canonical = res.text.match(/<link rel="canonical" href="([^"]+)"/);
      assert.ok(canonical, `${url} must declare a canonical URL`);
      assert.match(
        canonical[1],
        /^https?:\/\//,
        `${url} canonical must be absolute, got ${canonical[1]}`
      );
    }
  });

  test('switching language keeps the search term, sort and page', async () => {
    const client = new Client(base);
    const res = await client.get('/produkte?q=samsung&sort=priceAsc&lang=en');
    const switches = [...res.text.matchAll(/href="([^"]*lang=(?:sq|en|de)[^"]*)"/g)].map((m) =>
      m[1].replace(/&amp;/g, '&')
    );
    const enToDe = switches.find((href) => href.includes('/produkte') && /[?&]lang=de$/.test(href));
    assert.ok(enToDe, 'expected a German switch link for the catalogue');
    assert.match(enToDe, /q=samsung/, 'search term must survive the switch');
    assert.match(enToDe, /sort=priceAsc/, 'sort order must survive the switch');
    assert.equal(
      (enToDe.match(/lang=/g) || []).length,
      1,
      `exactly one lang parameter, got ${enToDe}`
    );
  });
});
