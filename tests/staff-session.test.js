'use strict';

/**
 * The staff session: getting out of it.
 *
 * A courier shares their phone with the next driver, so "sign out" is the one
 * control that has to work every time. It did not: the sign-out POST went to a
 * route that did not exist, then to one that was correct but was bounced by the
 * courier redirect, then to a form with no CSRF token. Each failure was silent —
 * the button appeared to work and the session survived.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { makeSandbox } = require('./helpers');

const sandbox = makeSandbox();
const db = require('../src/db');
const users = require('../src/store/users');
const security = require('../src/security');

let server;
let base;
let courierToken;

before(async () => {
  await db.mutate((s) => {
    s.users = [
      { id: 'usr_courier', username: 'driver', displayName: 'Driver', role: 'courier', passwordHash: 'x' },
      { id: 'usr_admin', username: 'owner', displayName: 'Owner', role: 'admin', passwordHash: 'x' },
    ];
    s.sessions = [];
    s.products = [];
  });
  courierToken = (await users.createSession('usr_courier', { ip: '1', userAgent: 't' })).token;
  const app = require('../src/app').createApp();
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(sandbox, { recursive: true, force: true });
});

const cookie = (token) => ({ cookie: `sharritech_sid=${token}` });
const tokenOf = (html, action) => {
  const re = new RegExp(`action="${action}"[^>]*>\\s*<input type="hidden" name="_csrf" value="([^"]*)"`);
  const match = re.exec(html);
  return match ? match[1] : '';
};

describe('staff session: a courier can sign out', () => {
  test('the duty page offers a sign-out form with a token', async () => {
    const res = await fetch(`${base}/dorezimi`, { headers: cookie(courierToken) });
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /action="\/admin\/logout"/, 'no sign-out action');
    assert.ok(tokenOf(html, '/admin/logout'), 'the sign-out form carries an empty token');
  });

  test('signing out destroys the session server-side', async () => {
    const fresh = (await users.createSession('usr_courier', { ip: '1', userAgent: 't' })).token;
    const html = await (await fetch(`${base}/dorezimi`, { headers: cookie(fresh) })).text();
    const token = tokenOf(html, '/admin/logout');
    assert.ok(token, 'no token to post');

    const res = await fetch(`${base}/admin/logout`, {
      method: 'POST',
      headers: { ...cookie(fresh), 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: token }),
      redirect: 'manual',
    });
    assert.equal(res.status, 303);
    assert.match(res.headers.get('location'), /\/admin\/login/);

    const hash = security.hashToken(fresh);
    assert.equal(
      db.read().sessions.some((s) => s.tokenHash === hash),
      false,
      'the session row survived sign-out'
    );

    /* The old cookie must now be worthless, not just redirected away from. */
    const again = await fetch(`${base}/dorezimi`, { headers: cookie(fresh), redirect: 'manual' });
    assert.equal(again.status, 303);
    assert.match(again.headers.get('location'), /\/admin\/login/);
  });

  test('a courier is still kept out of the admin panel itself', async () => {
    const fresh = (await users.createSession('usr_courier', { ip: '1', userAgent: 't' })).token;
    for (const page of ['/admin', '/admin/porosite', '/admin/perdoruesit', '/admin/cilesimet', '/admin/vleresimet']) {
      const res = await fetch(`${base}${page}`, { headers: cookie(fresh), redirect: 'manual' });
      assert.equal(res.status, 303, `${page} did not bounce a courier`);
      assert.match(res.headers.get('location'), /\/dorezimi/, `${page} did not send them to duty`);
    }
  });

  test('signing out without a token changes nothing', async () => {
    const fresh = (await users.createSession('usr_courier', { ip: '1', userAgent: 't' })).token;
    const before = db.read().sessions.length;
    const res = await fetch(`${base}/admin/logout`, {
      method: 'POST',
      headers: { ...cookie(fresh), 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({}),
      redirect: 'manual',
    });
    assert.equal(res.status, 403, 'a tokenless sign-out was accepted');
    assert.equal(db.read().sessions.length, before);
  });
});

describe('staff session: the duty forms are not open to other sites', () => {
  test('starting a shift needs a token', async () => {
    const fresh = (await users.createSession('usr_courier', { ip: '1', userAgent: 't' })).token;
    const res = await fetch(`${base}/dorezimi/fillo`, {
      method: 'POST',
      headers: { ...cookie(fresh), 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({}),
      redirect: 'manual',
    });
    assert.equal(res.status, 403, 'a shift could be started from another site');
  });

  test('ending a shift needs a token', async () => {
    const fresh = (await users.createSession('usr_courier', { ip: '1', userAgent: 't' })).token;
    const res = await fetch(`${base}/dorezimi/fundo`, {
      method: 'POST',
      headers: { ...cookie(fresh), 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({}),
      redirect: 'manual',
    });
    assert.equal(res.status, 403, 'a shift could be ended from another site');
  });

  test('the page issues the token the forms need, and it works', async () => {
    const fresh = (await users.createSession('usr_courier', { ip: '1', userAgent: 't' })).token;
    const html = await (await fetch(`${base}/dorezimi`, { headers: cookie(fresh) })).text();
    const token = tokenOf(html, '/dorezimi/fillo');
    assert.ok(token, 'the start button has no token');

    const res = await fetch(`${base}/dorezimi/fillo`, {
      method: 'POST',
      headers: { ...cookie(fresh), 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: token }),
      redirect: 'manual',
    });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/dorezimi');
  });
});

describe('staff session: the page it renders', () => {
  test('the duty shell does not link into the admin panel', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'routes', 'duty.js'), 'utf8');
    const hrefs = [...source.matchAll(/href="(\/admin[^"]*)"/g)].map((m) => m[1]);
    assert.deepEqual(hrefs, [], `the courier page links to ${hrefs.join(', ')}`);
  });
});
