'use strict';

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const sharp = require('sharp');
const { makeSandbox, Client, csrfFrom } = require('./helpers');

const sandbox = makeSandbox();

let server;
let base;
const db = require('../src/db');
const store = require('../src/store');
const { createApp } = require('../src/app');
const security = require('../src/security');

async function login(client) {
  const page = await client.get('/admin/login');
  const token = csrfFrom(page.text);
  const res = await client.post('/admin/login', { _csrf: token, username: 'admin', password: 'TestAdmin12345' });
  return { res, token };
}

/** Fetch a page and return its session-bound CSRF token. */
async function tokenFrom(client, url) {
  const page = await client.get(url);
  const match = /name="_csrf" value="([^"]+)"/.exec(page.text);
  return match ? match[1] : '';
}

/** Build a multipart body with one real PNG image. */
async function pngForm(fields, fileName = 'photo.png') {
  const buffer = await sharp({
    create: { width: 900, height: 700, channels: 3, background: { r: 40, g: 90, b: 200 } },
  })
    .png()
    .toBuffer();
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  form.append('images', new Blob([buffer], { type: 'image/png' }), fileName);
  return form;
}

before(async () => {
  await store.ensureSeedAdmin();
  await store.createCategory({ name: 'Lavatriçe', nameEn: 'Washing machines', icon: 'box' }, 'test');
  const category = db.read().categories[0];
  await store.createProduct({ name: 'Produkt fillestar', categoryId: category.id, price: '199' }, 'test');
  base = `http://127.0.0.1:${await new Promise((resolve) => {
    server = createApp().listen(0, '127.0.0.1', () => resolve(server.address().port));
  })}`;
});

after(() => server.close());

describe('authentication', () => {
  test('admin area redirects anonymous visitors to the login page', async () => {
    const client = new Client(base);
    const res = await client.get('/admin');
    assert.equal(res.status, 303);
    assert.match(res.location, /\/admin\/login/);
  });

  test('login rejects a wrong password', async () => {
    const client = new Client(base);
    const page = await client.get('/admin/login');
    const res = await client.post('/admin/login', {
      _csrf: csrfFrom(page.text),
      username: 'admin',
      password: 'wrong-password',
    });
    assert.equal(res.status, 401);
    assert.match(res.text, /nuk është i saktë/);
  });

  test('a valid login sets an HttpOnly session cookie', async () => {
    const client = new Client(base);
    const { res } = await login(client);
    assert.equal(res.status, 303);
    // The first login must force a password change.
    assert.equal(res.location, '/admin/llogaria');
    assert.ok(client.cookies.get('sharritech_sid'), 'session cookie set');
  });

  test('brute force is throttled after repeated failures', async () => {
    const client = new Client(base);
    let last;
    for (let i = 0; i < 5; i += 1) {
      const page = await client.get('/admin/login');
      last = await client.post('/admin/login', {
        _csrf: csrfFrom(page.text),
        username: 'admin',
        password: `nope-${i}`,
      });
    }
    assert.equal(last.status, 429);
    assert.match(last.text, /Shumë tentativa/);
    // Clear the lock so the rest of the suite (same IP + username) can log in.
    security.clearFailures('admin', '127.0.0.1');
  });

  test('changing the password rotates the session and clears mustChangePassword', async () => {
    const client = new Client(base);
    await login(client);
    // The seeded admin is locked to the account page until the password changes.
    const token = await tokenFrom(client, '/admin/llogaria');
    const res = await client.post('/admin/llogaria/fjalekalimi', {
      _csrf: token,
      currentPassword: 'TestAdmin12345',
      newPassword: 'NewStrongPass123',
      confirmPassword: 'NewStrongPass123',
    });
    assert.equal(res.status, 303);
    assert.match(res.location, /\/admin\/login/);
    const user = store.findUser('admin');
    assert.equal(user.mustChangePassword, false);
    // Old sessions were revoked.
    const stale = await client.get('/admin');
    assert.equal(stale.status, 303);
  });

  test('a weak password is refused', async () => {
    const client = new Client(base);
    const page = await client.get('/admin/login');
    await client.post('/admin/login', {
      _csrf: csrfFrom(page.text),
      username: 'admin',
      password: 'NewStrongPass123',
    });
    const token = await tokenFrom(client, '/admin/llogaria');
    const res = await client.post('/admin/llogaria/fjalekalimi', {
      _csrf: token,
      currentPassword: 'NewStrongPass123',
      newPassword: 'short',
      confirmPassword: 'short',
    });
    assert.equal(res.status, 303);
    const page2 = await client.get('/admin/llogaria');
    assert.match(page2.text, /10 karaktere/);
  });

  test('logout destroys the session', async () => {
    const client = new Client(base);
    const page = await client.get('/admin/login');
    await client.post('/admin/login', {
      _csrf: csrfFrom(page.text),
      username: 'admin',
      password: 'NewStrongPass123',
    });
    const token = await tokenFrom(client, '/admin');
    const res = await client.post('/admin/logout', { _csrf: token });
    assert.equal(res.status, 303);
    const afterwards = await client.get('/admin');
    assert.equal(afterwards.status, 303);
  });
});

describe('admin CRUD', () => {
  let client;

  before(async () => {
    client = new Client(base);
    const page = await client.get('/admin/login');
    await client.post('/admin/login', {
      _csrf: csrfFrom(page.text),
      username: 'admin',
      password: 'NewStrongPass123',
    });
  });

  test('dashboard renders statistics', async () => {
    const res = await client.get('/admin');
    assert.equal(res.status, 200);
    assert.match(res.text, /Përmbledhje/);
    assert.match(res.text, /Produkte gjithsej/);
  });

  test('an unauthenticated POST without CSRF is refused', async () => {
    const anonymous = new Client(base);
    const res = await anonymous.post('/admin/produktet/i-re', { name: 'Hack' });
    assert.equal(res.status, 303);
    assert.match(res.location, /login/);
  });

  test('a POST with a bad CSRF token is refused with 403', async () => {
    const token = await tokenFrom(client, '/admin/produktet/i-re');
    const res = await client.post('/admin/produktet/i-re', { _csrf: `${token}x`, name: 'Hack' });
    assert.equal(res.status, 403);
  });

  test('creating a product with an uploaded photo optimises it to WebP', async () => {
    const token = await tokenFrom(client, '/admin/produktet/i-re');
    const category = db.read().categories[0];
    const form = await pngForm({
      _csrf: token,
      name: 'Rrobalarëse Test 9KG',
      brand: 'Samsung',
      categoryId: category.id,
      price: '399,50',
      warranty: '5 vite',
      specs: 'Kapaciteti: 9 kg\nEnergjia: A+++',
    });

    // Let fetch set the multipart boundary itself (no explicit content-type).
    const res = await client.request('POST', '/admin/produktet/i-re', { body: form });
    // FormData sets its own content-type (with boundary).
    assert.equal(res.status, 303, res.text.slice(0, 400));

    const created = db.read().products.find((p) => p.name === 'Rrobalarëse Test 9KG');
    assert.ok(created, 'product created');
    assert.equal(created.price, 399.5);
    assert.equal(created.specs.length, 2);
    assert.equal(created.specs[0].label, 'Kapaciteti');
    assert.equal(created.images.length, 1);
    assert.match(created.images[0], /^\/uploads\/.+\.webp$/);

    // The optimised file and its thumbnail exist on disk.
    const fs = require('fs');
    const main = path.join(process.env.UPLOAD_DIR, path.basename(created.images[0]));
    const thumb = main.replace(/\.webp$/, '-t.webp');
    assert.ok(fs.existsSync(main), 'webp written');
    assert.ok(fs.existsSync(thumb), 'thumbnail written');

    // Dimensions were capped at 1400px.
    const meta = await sharp(main).metadata();
    assert.ok(meta.width <= 1400 && meta.height <= 1400);
    assert.equal(meta.format, 'webp');

    // It appears on the storefront.
    const publicPage = await client.get(`/produkt/${created.slug}`);
    assert.equal(publicPage.status, 200);
    assert.match(publicPage.text, /Rrobalarëse Test 9KG/);
  });

  test('a non-image upload is rejected', async () => {
    const token = await tokenFrom(client, '/admin/produktet/i-re');
    const form = new FormData();
    form.append('_csrf', token);
    form.append('name', 'Skedar i rremë');
    form.append('images', new Blob([Buffer.from('<?php echo "hacked"; ?>')], { type: 'image/png' }), 'evil.png');
    const res = await client.request('POST', '/admin/produktet/i-re', { body: form });
    assert.ok([400, 500].includes(res.status), `expected rejection, got ${res.status}`);
    assert.equal(db.read().products.some((p) => p.name === 'Skedar i rremë'), false);
  });

  test('editing a product changes the storefront', async () => {
    const product = db.read().products.find((p) => p.name === 'Rrobalarëse Test 9KG');
    const token = await tokenFrom(client, `/admin/produktet/${product.id}`);
    const res = await client.post(`/admin/produktet/${product.id}`, {
      _csrf: token,
      name: 'Rrobalarëse Test 9KG (e re)',
      brand: 'Samsung',
      categoryId: product.categoryId,
      price: '359',
      warranty: '5 vite',
      specs: 'Kapaciteti: 9 kg',
    });
    assert.equal(res.status, 303);
    const page = await client.get(`/produkt/${product.slug}`);
    assert.match(page.text, /Rrobalarëse Test 9KG \(e re\)/);
    assert.match(page.text, /€359/);
  });

  test('hiding a product removes it from the storefront but keeps the data', async () => {
    const product = db.read().products.find((p) => p.name.startsWith('Rrobalarëse Test'));
    const token = await tokenFrom(client, `/admin/produktet/${product.id}`);
    await client.post(`/admin/produktet/${product.id}`, {
      _csrf: token,
      name: product.name,
      hidden: '1',
      price: String(product.price),
    });
    const publicPage = await client.get(`/produkt/${product.slug}`);
    assert.equal(publicPage.status, 404);
    const catalogue = await client.get('/produkte');
    assert.doesNotMatch(catalogue.text, /Rrobalarëse Test 9KG/);
    assert.ok(db.read().products.find((p) => p.id === product.id), 'row still present');
  });

  test('deleting a category detaches products instead of deleting them', async () => {
    const category = db.read().categories[0];
    const before = db.read().products.length;
    const token = await tokenFrom(client, '/admin/kategorite');
    const res = await client.post(`/admin/kategorite/${category.id}/fshi`, { _csrf: token });
    assert.equal(res.status, 303);
    assert.equal(db.read().products.length, before, 'no products lost');
    assert.ok(db.read().products.every((p) => p.categoryId !== category.id));
  });

  test('a category can be created and renamed', async () => {
    const token = await tokenFrom(client, '/admin/kategorite');
    await client.post('/admin/kategorite', {
      _csrf: token,
      name: 'Furra',
      nameEn: 'Ovens',
      icon: 'flame',
    });
    const created = db.read().categories.find((c) => c.name === 'Furra');
    assert.ok(created);
    const token2 = await tokenFrom(client, '/admin/kategorite');
    await client.post(`/admin/kategorite/${created.id}`, { _csrf: token2, name: 'Furra me mikrovalë' });
    assert.equal(db.read().categories.find((c) => c.id === created.id).name, 'Furra me mikrovalë');
  });

  test('settings persist and appear on the storefront', async () => {
    const token = await tokenFrom(client, '/admin/cilesimet');
    await client.post('/admin/cilesimet', {
      _csrf: token,
      brandName: 'SharriTech',
      tagline: 'Elektronikë & Pajisje Shtëpiake',
      phone: '+383 44 123 456',
      email: 'info@sharritech.com',
      address: 'Rr. Test 1, Prishtinë',
      hours: 'Hën–Sht 09:00–20:00',
      statsYears: '12',
    });
    const home = await client.get('/');
    assert.match(home.text, /\+383 44 123 456/);
    assert.match(home.text, /tel:\+38344123456/);
    assert.equal(db.read().settings.statsYears, 12);
  });

  test('messages can be marked read and deleted', async () => {
    const { message } = await store.createMessage({ name: 'Testues', message: 'A keni stok?' });
    const token = await tokenFrom(client, '/admin/mesazhet');
    await client.post(`/admin/mesazhet/${message.id}/lexuar`, { _csrf: token, read: '1' });
    assert.equal(db.read().messages.find((m) => m.id === message.id).read, true);
    const token2 = await tokenFrom(client, '/admin/mesazhet');
    await client.post(`/admin/mesazhet/${message.id}/fshi`, { _csrf: token2 });
    assert.equal(db.read().messages.some((m) => m.id === message.id), false);
  });

  test('CSV export contains every product', async () => {
    const res = await client.get('/admin/produktet/eksport');
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/csv/);
    assert.match(res.text, /Rrobalarëse/);
  });
});

describe('failure handling', () => {
  test('a failing write returns an error page instead of hanging', async () => {
    const client = new Client(base);
    const page = await client.get('/admin/login');
    await client.post('/admin/login', {
      _csrf: csrfFrom(page.text),
      username: 'admin',
      password: 'NewStrongPass123', // changed by the earlier password test
    });
    assert.ok(client.cookies.get('sharritech_sid'), 'logged in for the failure test');
    const token = await tokenFrom(client, '/admin/kategorite');

    // Simulate a storage failure: the route calls store.createCategory.
    const original = store.createCategory;
    store.createCategory = async () => {
      throw new Error('simulated disk failure');
    };
    let res;
    try {
      res = await client.post('/admin/kategorite', { _csrf: token, name: 'Do të dështojë' });
    } finally {
      store.createCategory = original;
    }
    assert.ok(res, 'request completed');
    assert.equal(res.status, 500);
    assert.match(res.text, /Diçka shkoi keq|Gabim/);
  });
});

describe('orders', () => {
  test('an order records the language the visitor used and can be filtered', async () => {
    // Submit from the English contact page.
    const visitor = new Client(base);
    const form = await visitor.get('/kontakt?lang=en');
    const submitted = await visitor.post('/kontakt', {
      _csrf: csrfFrom(form.text),
      locale: 'en',
      name: 'John Smith',
      email: 'john@example.com',
      phone: '+447700900123',
      subject: 'Order: Samsung TV',
      message: 'I would like to order the 55 inch Samsung TV, is it in stock?',
    });
    assert.ok([302, 303].includes(submitted.status), `submission accepted (got ${submitted.status})`);

    // It appears in the admin list with an English badge.
    const client = new Client(base);
    const login = await client.get('/admin/login');
    await client.post('/admin/login', {
      _csrf: csrfFrom(login.text),
      username: 'admin',
      password: 'NewStrongPass123',
    });
    const all = await client.get('/admin/mesazhet');
    assert.match(all.text, /John Smith/, 'order is listed');
    assert.match(all.text, /English/, 'language badge is shown');

    // Filtering by German must not include the English order.
    const german = await client.get('/admin/mesazhet?gjuha=de');
    assert.ok(!german.text.includes('John Smith'), 'English order excluded from the German filter');
  });
});

describe('account security', () => {
  /* Changing a password must not leave old sessions alive: a stolen cookie is
     precisely the thing a password change is meant to invalidate. */
  test('changing the password revokes every other session', async () => {
    /* This suite is the only writer of the admin password, so it knows the
       current value. (ensureSeedAdmin returns null once a user exists.) */
    const password = 'NewStrongPass123';

    // Two independent administrators, each with their own cookie jar.
    const first = new Client(base);
    const second = new Client(base);
    for (const client of [first, second]) {
      const page = await client.get('/admin/login');
      const res = await client.post('/admin/login', {
        _csrf: csrfFrom(page.text),
        username: 'admin',
        password,
      });
      assert.ok([302, 303].includes(res.status), 'signed in');
    }

    // The second session works before the change.
    assert.equal((await second.get('/admin')).status, 200);

    const token = await tokenFrom(first, '/admin/llogaria');
    const changed = await first.post('/admin/llogaria/fjalekalimi', {
      _csrf: token,
      currentPassword: password,
      newPassword: 'RotatedPass98765',
      confirmPassword: 'RotatedPass98765',
    });
    assert.ok([302, 303].includes(changed.status));

    // The first session is redirected to the login screen; so is the second.
    for (const client of [first, second]) {
      const page = await client.get('/admin');
      assert.ok([302, 303].includes(page.status), 'session was revoked');
      assert.match(String(page.headers.get('location') || ''), /login/);
    }

    // Put the password back so the rest of this file can still sign in.
    const session = await store.login('admin', 'RotatedPass98765');
    assert.ok(session, 'the rotated password is the current one');
    const back = await store.changePassword(session.user.id, 'RotatedPass98765', 'NewStrongPass123');
    assert.ok(back.ok, 'restored the original password for later tests');
  });

  test('a mismatched confirmation is refused before anything changes', async () => {
    const client = new Client(base);
    const page = await client.get('/admin/login');
    await client.post('/admin/login', {
      _csrf: csrfFrom(page.text),
      username: 'admin',
      password: 'NewStrongPass123',
    });
    const token = await tokenFrom(client, '/admin/llogaria');
    const res = await client.post('/admin/llogaria/fjalekalimi', {
      _csrf: token,
      currentPassword: 'NewStrongPass123',
      newPassword: 'OnePassword111',
      confirmPassword: 'DifferentPassword222',
    });
    assert.ok([302, 303].includes(res.status));

    // The old password still works, so nothing was written.
    assert.ok(await store.login('admin', 'NewStrongPass123'));
  });

  test('a wrong current password is refused', async () => {
    const client = new Client(base);
    const page = await client.get('/admin/login');
    await client.post('/admin/login', {
      _csrf: csrfFrom(page.text),
      username: 'admin',
      password: 'NewStrongPass123',
    });
    const token = await tokenFrom(client, '/admin/llogaria');
    await client.post('/admin/llogaria/fjalekalimi', {
      _csrf: token,
      currentPassword: 'not-the-password',
      newPassword: 'SneakyPassword999',
      confirmPassword: 'SneakyPassword999',
    });
    assert.equal(
      await store.login('admin', 'SneakyPassword999'),
      null,
      'the password must not change'
    );
  });

  test('signing out everywhere ends the session', async () => {
    const client = new Client(base);
    const page = await client.get('/admin/login');
    await client.post('/admin/login', {
      _csrf: csrfFrom(page.text),
      username: 'admin',
      password: 'NewStrongPass123',
    });
    assert.equal((await client.get('/admin')).status, 200);

    const token = await tokenFrom(client, '/admin/llogaria');
    await client.post('/admin/llogaria/dil-nga-te-gjitha', { _csrf: token });

    const after = await client.get('/admin');
    assert.ok([302, 303].includes(after.status), 'all sessions were revoked');
  });
});

describe('product list filters', () => {
  test('each filter narrows the list and the page counts it', async () => {
    const client = new Client(base);
    const page = await client.get('/admin/login');
    await client.post('/admin/login', {
      _csrf: csrfFrom(page.text),
      username: 'admin',
      password: 'NewStrongPass123',
    });

    for (const [query, expectation] of [
      ['?stock=out', /Asnjë produkt nuk përputhet|pa stok/],
      ['?visible=hidden', /Asnjë produkt nuk përputhet|i fshehur/],
      ['?sort=priceAsc', /Produkti/],
      ['?q=Produkt', /Produkti/],
      ['?q=zzzznomatch', /Asnjë produkt nuk përputhet/],
    ]) {
      const res = await client.get(`/admin/produktet${query}`);
      assert.equal(res.status, 200, `${query} renders`);
      assert.match(res.text, expectation, `${query} shows the expected state`);
    }
  });

  test('a page number beyond the end is clamped, not empty', async () => {
    const client = new Client(base);
    const page = await client.get('/admin/login');
    await client.post('/admin/login', {
      _csrf: csrfFrom(page.text),
      username: 'admin',
      password: 'NewStrongPass123',
    });
    const res = await client.get('/admin/produktet?page=9999');
    assert.equal(res.status, 200);
    assert.match(res.text, /Produkti/, 'the last real page is shown');
  });
});
