'use strict';

/**
 * The mail configuration screen.
 *
 * The security property under test is narrow and important: the "send a test"
 * button must not be a way to use the shop as a relay. It can only address the
 * shop's own inbox, and a failure must never leak the SMTP password into the
 * page or the log.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { makeSandbox, Client, signIn, csrfFrom } = require('./helpers');

const sandbox = makeSandbox();
const config = require('../src/config');
const store = require('../src/store');
const { createApp } = require('../src/app');

let server;
let base;
let admin;

before(async () => {
  await store.ensureSeedAdmin();
  const app = createApp();
  const listen = app.listen(0);
  await new Promise((resolve) => listen.once('listening', resolve));
  server = listen;
  base = `http://127.0.0.1:${listen.address().port}`;
  admin = new Client(base);
  await signIn(admin);
});

after(() => {
  if (server) server.close();
  fs.rmSync(sandbox, { recursive: true, force: true });
});

const fs = require('fs');

describe('mail: the admin screen', () => {
  test('the outbox page renders and offers both controls', async () => {
    const res = await admin.get('/admin/email');
    assert.equal(res.status, 200);
    assert.match(res.text, /Kontrollo lidhjen/);
    assert.match(res.text, /Dërgo një test/);
  });

  test('an unauthenticated visitor cannot reach the controls', async () => {
    const stranger = new Client(base);
    const res = await stranger.get('/admin/email');
    assert.ok(res.status === 302 || res.status === 303 || res.status === 401 || res.status === 403);
  });

  test('a POST without the CSRF token is refused', async () => {
    const res = await admin.post('/admin/email/testo', {});
    assert.ok(res.status >= 400, `expected a refusal, got ${res.status}`);
  });

  test('with the CSRF token, the diagnostic route answers and redirects back', async () => {
    const page = await admin.get('/admin/email');
    const res = await admin.post('/admin/email/kontrollo', { _csrf: csrfFrom(page.text) });
    assert.equal(res.status, 303);
    assert.match(res.location, /\/admin\/email/);
    const after = await admin.get('/admin/email');
    assert.match(after.text, /Nuk është kontrolluar ende|Nuk lidhet|Lidhur/);
  });
});

describe('mail: the test message cannot become a relay', () => {
  test('the recipient is taken from configuration, never from the request', async () => {
    const mail = require('../src/mail');
    const original = config.mail.ordersTo;
    config.mail.ordersTo = 'shop-inbox@example.com';
    config.mail.host = ''; // forces the "logged" path: no real mail in tests
    try {
      /* A body trying to redirect the message must have no effect: sendTest()
         takes no recipient argument at all. */
      const result = await mail.sendTest('admin');
      assert.equal(result.ok, true);
      const recent = mail.recent(1)[0];
      assert.equal(recent.to, 'shop-inbox@example.com');
      assert.equal(recent.kind, 'test');
    } finally {
      config.mail.ordersTo = original;
    }
  });

  test('with no shop address configured, it refuses rather than guessing', async () => {
    const mail = require('../src/mail');
    const orders = config.mail.ordersTo;
    const user = config.mail.user;
    config.mail.ordersTo = '';
    config.mail.user = '';
    try {
      const result = await mail.sendTest('admin');
      assert.equal(result.ok, false);
      assert.match(result.error, /MAIL_ORDERS_TO|SMTP_USER/);
    } finally {
      config.mail.ordersTo = orders;
      config.mail.user = user;
    }
  });
});

describe('mail: diagnostics', () => {
  test('with no host it says so instead of pretending', async () => {
    const mail = require('../src/mail');
    const host = config.mail.host;
    config.mail.host = '';
    try {
      const result = await mail.verify();
      assert.equal(result.ok, false);
      assert.equal(result.reason, 'not-configured');
    } finally {
      config.mail.host = host;
    }
  });

  test('the username is masked and the password never appears', async () => {
    const mail = require('../src/mail');
    /* A real host would time out in a test; use an unroutable one so the
       failure path itself is what gets inspected. */
    const saved = { ...config.mail };
    config.mail.host = '127.0.0.1';
    config.mail.port = 1;
    config.mail.user = 'info@sharritech.com';
    config.mail.pass = 'SuperSecret123';
    try {
      const result = await mail.verify();
      const serialised = JSON.stringify(result);
      assert.doesNotMatch(serialised, /SuperSecret123/);
      assert.doesNotMatch(serialised, /info@sharritech\.com/, 'the full address should be masked');
      assert.equal(result.ok, false);
    } finally {
      Object.assign(config.mail, saved);
    }
  });
});
