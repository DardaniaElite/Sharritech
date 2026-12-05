'use strict';

/**
 * Cookie consent and the nearest-branch helper.
 *
 * These exist because the first version of this feature asked for location
 * permission on page load and quietly gated things behind it. A shop that
 * demands a location to show a price looks like it is trying to steal
 * something, and visitors were right to be suspicious.
 *
 * So the rules are the opposite way round now, and these tests hold them there:
 *
 *   - The notice explains what is stored, in the visitor's language, and lists
 *     the actual names rather than a vague "we use cookies".
 *   - It is never modal and never blocks. Declining is one click, and the shop
 *     behaves identically either way.
 *   - Location is asked for only when a button is pressed, is never sent
 *     anywhere, and no part of the site depends on the answer.
 *   - Both features can be turned off from the admin, and the site is fine.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { makeSandbox, Client } = require('./helpers');

const sandbox = makeSandbox();
const db = require('../src/db');
const store = require('../src/store');
const { createApp } = require('../src/app');
const { cookieNotice, branchHelper } = require('../src/views/consent');

let server;
let base;

let product;

before(async () => {
  await store.ensureSeedAdmin();
  const category = await store.createCategory({ name: 'Aspiratorë', slug: 'aspirator' });
  product = (await store.createProduct({
    name: 'Aspirator Test',
    slug: 'aspirator-test',
    price: 250,
    categoryId: (category.category || category).id,
    stock: 'in',
  })).product;

  await db.mutate((s) => {
    s.settings.locations = [
      {
        name: 'Nazmi Gashi',
        address: 'Drenas, Komoran 13050',
        phone: '+383 45 589 330',
        hours: '06:00–23:00, çdo ditë',
        lat: 42.6294,
        lng: 20.8943,
      },
      {
        name: 'Drenas (M9)',
        address: 'Rr. M9, Komoran, Drenas 13000',
        phone: '+383 45 589 330',
        hours: '06:00–23:00, çdo ditë',
        lat: 42.6235,
        lng: 20.901,
      },
    ];
    s.settings.cookieNotice = true;
    s.settings.branchHelper = true;
  });

  const app = createApp();
  const listen = app.listen(0);
  await new Promise((resolve) => listen.once('listening', resolve));
  server = listen;
  base = `http://127.0.0.1:${listen.address().port}`;
});

after(() => {
  if (server) server.close();
});

describe('the cookie notice', () => {
  test('appears on a public page and starts hidden', async () => {
    const client = new Client(base);
    const res = await client.get('/');
    assert.match(res.text, /data-cookie-notice/);
    /* Hidden until the script has read the stored choice, so a visitor who has
       already answered never sees a flash of the banner. */
    assert.match(res.text, /cookie-popup" data-cookie-notice hidden/);
  });

  test('names what is actually stored, not a vague sentence', async () => {
    const html = String(cookieNotice({}));
    for (const name of ['sharritech.cart.v1', 'sharritech.lang', 'sharritech_sid']) {
      assert.ok(html.includes(name), `${name} is not disclosed`);
    }
  });

  test('offers a one-click way to say no', async () => {
    const html = String(cookieNotice({}));
    assert.match(html, /data-cookie-accept/);
    assert.match(html, /data-cookie-reject/);
    /* "Only what is needed" must be a real button, not hidden away. */
    assert.ok(html.indexOf('data-cookie-reject') > -1);
  });

  test('is not a modal and does not block the page', async () => {
    const html = String(cookieNotice({}));
    /* The main popup is a region, not a modal. The preferences dialog is a
       separate optional element that only opens on explicit action. */
    assert.match(html, /cookie-popup" data-cookie-notice[^>]*role="region"/);
    /* The preferences modal is separate and only appears on click. */
    assert.match(html, /data-cookie-prefs[^>]*role="dialog"/);
  });

  test('speaks the visitor’s language', async () => {
    const sq = String(cookieNotice({ locale: 'sq' }));
    const en = String(cookieNotice({ locale: 'en' }));
    const de = String(cookieNotice({ locale: 'de' }));
    assert.match(sq, /Ne përdorim cookie-t/);
    assert.match(en, /We use cookies/);
    assert.match(de, /Wir verwenden Cookies/);
    /* An unknown locale must not produce an empty banner. */
    assert.match(String(cookieNotice({ locale: 'xx' })), /Cookie/);
  });

  test('disappears from every page when switched off', async () => {
    await db.mutate((s) => {
      s.settings.cookieNotice = false;
    });
    const client = new Client(base);
    const home = await client.get('/');
    assert.doesNotMatch(home.text, /data-cookie-notice/);
    /* And the shop is unchanged without it. */
    assert.match(home.text, /Sharri/i);

    await db.mutate((s) => {
      s.settings.cookieNotice = true;
    });
  });
});

describe('the nearest-branch helper', () => {
  test('appears on the contact page with the branch coordinates', async () => {
    const client = new Client(base);
    const res = await client.get('/kontakt');
    assert.match(res.text, /data-branch-helper/);
    assert.match(res.text, /data-lat="42.6294"/);
    assert.match(res.text, /data-lng="20.901"/);
  });

  test('says the location is not stored', async () => {
    const html = String(branchHelper({ locations: [{ name: 'A', lat: 1, lng: 2 }] }));
    assert.match(html, /Nuk ruhet/);
  });

  test('asks for nothing until it is pressed', async () => {
    /* The prompt lives in the click handler, not on page load. Nothing in the
       rendered markup can request a position by itself. */
    const html = String(branchHelper({ locations: [{ name: 'A', lat: 1, lng: 2 }] }));
    assert.doesNotMatch(html, /getCurrentPosition/);
    assert.doesNotMatch(html, /watchPosition/);
  });

  test('a decline is handled without a second prompt', async () => {
    /* The error branch reports the branches; it does not fall back to a manual
       city box or ask again. Checked in the shipped script. */
    const script = require('fs').readFileSync(
      require('path').join(__dirname, '..', 'public', 'js', 'site.js'),
      'utf8'
    );
    assert.match(script, /function \(\) \{[\s\S]{0,400}labelDenied/);
    assert.equal((script.match(/getCurrentPosition/g) || []).length, 1, 'only one prompt, ever');
  });

  test('renders nothing without branches that have coordinates', async () => {
    assert.equal(String(branchHelper({ locations: [] })), '');
    assert.equal(String(branchHelper({ locations: [{ name: 'No coords' }] })).includes('data-lat'), false);
  });

  test('an order does not depend on a location', async () => {
    /* The point of the whole redesign: declining costs the visitor nothing.
       An order placed with no location at all goes through. */
    /* An account is needed to order, so make one first — the subject here is
       the missing location, not the missing login. */
    const client = new Client(base);
    const signUp = await client.get('/llogaria/regjistrohu');
    const joinToken = (/name="_csrf" value="([^"]+)"/.exec(signUp.text) || [])[1];
    await client.post('/llogaria/regjistrohu', {
      _csrf: joinToken,
      name: 'Pa Vendndodhje',
      email: 'vendndodhje@example.com',
      password: 'TestFjalekalim1',
      password2: 'TestFjalekalim1',
    });

    const form = await client.get('/porosit');
    assert.equal(form.status, 200);
    const csrf = (/name="_csrf" value="([^"]+)"/.exec(form.text) || [])[1];

    const res = await client.post('/porosit', {
      _csrf: csrf,
      lines: JSON.stringify([{ id: product.id, qty: 1 }]),
      name: 'Pa Vendndodhje',
      phone: '+383 45 111 222',
      email: 'vendndodhje@example.com',
      fulfilment: 'pickup',
      branch: 'Nazmi Gashi',
    });
    assert.equal(res.status, 303, 'an order was refused for lack of a location');
    assert.match(res.location, /\/porosit\/konfirmuar\//);
  });

  test('disappears from the contact page when switched off', async () => {
    await db.mutate((s) => {
      s.settings.branchHelper = false;
    });
    const client = new Client(base);
    const res = await client.get('/kontakt');
    assert.doesNotMatch(res.text, /data-branch-helper/);
    /* The branches themselves are still listed: turning off the helper must not
       hide the shops. */
    assert.match(res.text, /Nazmi Gashi/);
    await db.mutate((s) => {
      s.settings.branchHelper = true;
    });
  });
});

describe('coordinates are validated, not trusted', () => {
  test('a missing coordinate becomes null, not zero', async () => {
    const { settings: saved } = await store.updateSettings({
      locations: [{ name: 'Nowhere', address: 'X', lat: '', lng: '' }],
    }, 'test');
    assert.equal(saved.locations[0].lat, null);
    assert.equal(saved.locations[0].lng, null);
  });

  test('out-of-range and non-numeric values are dropped', async () => {
    const { settings: saved } = await store.updateSettings({
      locations: [
        { name: 'Bad lat', lat: '91', lng: '20' },
        { name: 'Not a number', lat: 'north', lng: '20' },
      ],
    }, 'test');
    assert.equal(saved.locations[0].lat, null);
    assert.equal(saved.locations[1].lat, null);
    /* The valid longitude survives. */
    assert.equal(saved.locations[0].lng, 20);
  });

  test('zero is a real coordinate and is kept', async () => {
    const { settings: saved } = await store.updateSettings({
      locations: [{ name: 'Equator', lat: '0', lng: '0' }],
    }, 'test');
    assert.equal(saved.locations[0].lat, 0);
    assert.equal(saved.locations[0].lng, 0);
  });
});
