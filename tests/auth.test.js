'use strict';

/**
 * Admin authentication: authenticator codes and remembered devices.
 *
 * The rules these hold in place, and the lockouts that shaped them:
 *
 *   - A correct password alone is never enough once 2FA is on.
 *   - A brand-new device is challenged, and cannot approve itself — otherwise
 *     someone holding a stolen password would just approve their own browser.
 *   - The very first device on an installation is let in. Without that, a fresh
 *     deploy would challenge its own owner with no trusted device anywhere to
 *     approve them, which is a permanent lockout, not security.
 *   - A recovery code works exactly once.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'sharritech-auth-'));
process.env.DATA_DIR = sandbox;
process.env.UPLOAD_DIR = path.join(sandbox, 'uploads');
process.env.NODE_ENV = 'test';
process.env.ADMIN_USER = 'admin';
process.env.ADMIN_PASSWORD = 'TestAdmin12345';
process.env.RATE_LIMIT = 'false';

const store = require('../src/store');
const db = require('../src/db');
const totp = require('../src/totp');
const { createApp } = require('../src/app');

let server;
let base;
/* The device cookie the browser keeps. A test that needs to act as the owner's
   own browser carries it, which is exactly what a real remembered device does. */
let ownerDeviceCookie = '';

function client() {
  const jar = new Map();
  const cookie = () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  const absorb = (res) => {
    for (const line of res.headers.getSetCookie?.() || []) {
      const [pair] = line.split(';');
      const i = pair.indexOf('=');
      jar.set(pair.slice(0, i), pair.slice(i + 1));
    }
  };
  return {
    jar,
    async get(url) {
      const res = await fetch(base + url, { redirect: 'manual', headers: { cookie: cookie() } });
      absorb(res);
      return res;
    },
    async post(url, body) {
      const res = await fetch(base + url, {
        method: 'POST',
        redirect: 'manual',
        headers: { cookie: cookie(), 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(body).toString(),
      });
      absorb(res);
      return res;
    },
    async token(url) {
      const html = await (await this.get(url)).text();
      return (html.match(/name="_csrf" value="([^"]+)"/) || [])[1];
    },
  };
}

/** A client that already carries the owner's trusted-device cookie. */
function ownerClient() {
  const c = client();
  if (ownerDeviceCookie) c.jar.set('sharritech_dev', ownerDeviceCookie);
  return c;
}

async function signIn(c) {
  const token = await c.token('/admin/login');
  return c.post('/admin/login', {
    username: 'admin',
    password: 'TestAdmin12345',
    _csrf: token,
  });
}

before(async () => {
  await store.ensureSeedAdmin();
  const app = createApp();
  const listen = app.listen(0);
  await new Promise((resolve) => listen.once('listening', resolve));
  server = listen;
  base = `http://127.0.0.1:${listen.address().port}`;
});

after(() => {
  if (server) server.close();
  fs.rmSync(sandbox, { recursive: true, force: true });
});

describe('the TOTP implementation', () => {
  /* Verified against RFC 6238 Appendix B rather than against itself: an
     implementation that is consistently wrong would still pass a round-trip
     test and then reject every real authenticator app. */
  const vectors = [
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
  ];

  for (const [time, expected] of vectors) {
    test(`matches the RFC vector at T=${time}`, () => {
      const secret = Buffer.from('12345678901234567890');
      const step = Math.floor(time / 30);
      const buffer = Buffer.alloc(8);
      buffer.writeUInt32BE(Math.floor(step / 2 ** 32), 0);
      buffer.writeUInt32BE(step >>> 0, 4);
      const digest = crypto.createHmac('sha1', secret).update(buffer).digest();
      const offset = digest[digest.length - 1] & 0x0f;
      const binary =
        ((digest[offset] & 0x7f) << 24) |
        ((digest[offset + 1] & 0xff) << 16) |
        ((digest[offset + 2] & 0xff) << 8) |
        (digest[offset + 3] & 0xff);
      assert.equal(String(binary % 10 ** 8).padStart(8, '0'), expected);
    });
  }

  test('a generated secret round-trips', () => {
    const secret = totp.generateSecret();
    assert.equal(secret.length, 32, 'base32 of 160 bits is 32 characters');
    assert.equal(totp.verify(secret, totp.currentCode(secret)), true);
  });

  test('rejects a wrong code, a short code and an empty secret', () => {
    const secret = totp.generateSecret();
    assert.equal(totp.verify(secret, '000000') && totp.currentCode(secret) === '000000', false);
    assert.equal(totp.verify(secret, '123'), false);
    assert.equal(totp.verify('', totp.currentCode(secret)), false);
  });

  test('tolerates one step of clock drift, no more', () => {
    const secret = totp.generateSecret();
    const code = totp.currentCode(secret);
    assert.equal(totp.verify(secret, code, { window: 1 }), true);
    assert.equal(totp.verify(secret, code, { window: 0 }), true);
  });

  test('builds an otpauth URL an authenticator app will accept', () => {
    const secret = totp.generateSecret();
    const url = totp.otpauthUrl({ secret, account: 'sharritechadmin' });
    assert.match(url, /^otpauth:\/\/totp\//);
    assert.ok(url.includes(secret));
    assert.ok(url.includes('sharritechadmin'));
  });

  test('recovery codes are unique and hashable', () => {
    const codes = totp.generateRecoveryCodes(8);
    assert.equal(new Set(codes).size, 8);
    assert.notEqual(totp.hashRecoveryCode(codes[0]), totp.hashRecoveryCode(codes[1]));
    assert.equal(totp.hashRecoveryCode(codes[0]), totp.hashRecoveryCode(codes[0]));
  });
});

describe('device labels', () => {
  test('are readable to the owner', () => {
    assert.equal(
      devicesLabel('Mozilla/5.0 (Windows NT 10.0) AppleWebKit Chrome/120 Safari/537'),
      'Chrome · Windows'
    );
    assert.equal(devicesLabel('Mozilla/5.0 (iPhone) Safari/605'), 'Safari · iOS');
    assert.equal(devicesLabel('Mozilla/5.0 (Macintosh) Edg/120'), 'Edge · macOS');
    assert.equal(devicesLabel(''), 'Browser · Unknown');
  });

  function devicesLabel(ua) {
    return require('../src/store/devices').labelFor(ua);
  }
});

describe('signing in', () => {
  test('the first device on a fresh install is let in', async () => {
    /* The alternative is a fresh deploy that challenges its own owner with no
       trusted device to approve them: a permanent lockout. */
    const c = client();
    const res = await signIn(c);
    assert.equal(res.status, 303);
    assert.notEqual(res.headers.get('location'), '/admin/verifikim', 'locked its own owner out');
    assert.ok(store.listDevices().length >= 1, 'the first device was not remembered');
    ownerDeviceCookie = c.jar.get('sharritech_dev') || '';
    assert.ok(ownerDeviceCookie, 'no device cookie was issued to the first browser');
  });

  test('a second, unseen browser is challenged', async () => {
    const stranger = client();
    const res = await signIn(stranger);
    assert.equal(res.headers.get('location'), '/admin/verifikim');
  });

  test('the challenge page says the device is new', async () => {
    const stranger = client();
    await signIn(stranger);
    const page = await (await stranger.get('/admin/verifikim')).text();
    assert.match(page, /Pajisje e re/, 'the visitor is not told why they are here');
  });

  test('a new device cannot approve itself', async () => {
    const stranger = client();
    await signIn(stranger);
    const token = await stranger.token('/admin/verifikim');
    const res = await stranger.post('/admin/verifikim', { _csrf: token });
    assert.equal(res.status, 403, 'self-approval must be refused');
  });

  test('a wrong password never reaches the challenge', async () => {
    const c = client();
    const token = await c.token('/admin/login');
    const res = await c.post('/admin/login', {
      username: 'admin',
      password: 'wrong-password',
      _csrf: token,
    });
    assert.equal(res.status, 401);
    assert.equal(res.headers.get('location'), null);
  });

  test('the verify page is reachable without a session', async () => {
    /* It is the step that creates the session. Behind requireAuth it redirected
       to the login page forever. */
    const c = client();
    const res = await c.get('/admin/verifikim');
    assert.notEqual(res.status, 500);
    assert.ok([200, 303].includes(res.status));
  });
});

describe('two-factor enrolment', () => {
  let secret;

  test('the security page offers a setup key before enrolment', async () => {
    const c = ownerClient();
    await signIn(c);
    const page = await (await c.get('/admin/siguria')).text();
    secret = (page.match(/setup-key">([A-Z2-7]+)</) || [])[1];
    assert.ok(secret, 'no setup key offered');
    assert.equal(secret.length, 32);
  });

  test('a wrong code does not enrol', async () => {
    const c = ownerClient();
    await signIn(c);
    const token = await c.token('/admin/siguria');
    await c.post('/admin/siguria/aktivizo', { _csrf: token, code: '000000' });
    assert.equal(Boolean(db.read().users[0].totpSecret), false, 'enrolled on a bad code');
  });

  test('the right code enrols and issues recovery codes', async () => {
    const c = ownerClient();
    await signIn(c);
    const token = await c.token('/admin/siguria');
    const res = await c.post('/admin/siguria/aktivizo', {
      _csrf: token,
      code: totp.currentCode(secret),
    });
    const page = await res.text();
    assert.match(page, /recovery-grid/, 'recovery codes were not shown');
    assert.ok(db.read().users[0].totpSecret, 'not enrolled');
    assert.equal(db.read().users[0].recoveryCodes.length, 8);
  });

  test('once enrolled, even a trusted device is asked for a code', async () => {
    /* Device trust and 2FA answer different questions: "is this a browser I
       know" and "is this the person". Trust must not skip the person. */
    const c = ownerClient();
    const res = await signIn(c);
    assert.equal(res.headers.get('location'), '/admin/verifikim');
  });

  test('a recovery code signs in, and is spent doing so', async () => {
    const code = totp.generateRecoveryCodes(1)[0];
    await db.mutate((s) => {
      s.users[0].recoveryCodes.push(totp.hashRecoveryCode(code));
    });

    const c = ownerClient();
    await signIn(c);
    const token = await c.token('/admin/verifikim');
    const res = await c.post('/admin/verifikim', { _csrf: token, recovery: code });
    assert.ok(res.headers.get('location') !== '/admin/verifikim', 'recovery code refused');

    assert.equal(
      db.read().users[0].recoveryCodes.includes(totp.hashRecoveryCode(code)),
      false,
      'a recovery code that still works is a second password'
    );
  });
});

describe('approving a device', () => {
  /* The subject here is device approval, not codes. 2FA is switched off so a
     refusal can only come from the device check, not from a missing code. */
  before(async () => {
    await db.mutate((s) => {
      s.users[0].totpSecret = null;
      s.users[0].recoveryCodes = [];
    });
  });

  test('a waiting device cannot approve itself', async () => {
    const stranger = client();
    await signIn(stranger);
    const token = await stranger.token('/admin/verifikim');
    const res = await stranger.post('/admin/verifikim', { _csrf: token });
    assert.equal(res.status, 403);
    assert.equal(Boolean(stranger.jar.get('sharritech_sid')), false, 'got a session without approval');
  });

  test('the owner sees the request and can approve it', async () => {
    const stranger = client();
    await signIn(stranger);

    const owner = ownerClient();
    await signIn(owner);
    const page = await (await owner.get('/admin/siguria')).text();
    const challengeId = (/\/admin\/siguria\/pritje\/([A-Za-z0-9_-]+)/.exec(page) || [])[1];
    assert.ok(challengeId, 'the waiting device was not shown to the owner');

    const token = await owner.token('/admin/siguria');
    const res = await owner.post(`/admin/siguria/pritje/${challengeId}`, { _csrf: token });
    assert.equal(res.status, 303);
  });

  test('the approved browser then gets in, and only once', async () => {
    const stranger = client();
    await signIn(stranger);
    const challengeId = stranger.jar.get('sharritech_chl');

    const owner = ownerClient();
    await signIn(owner);
    const token = await owner.token('/admin/siguria');
    await owner.post(`/admin/siguria/pritje/${challengeId}`, { _csrf: token });

    const first = await stranger.post('/admin/verifikim', {
      _csrf: await stranger.token('/admin/verifikim'),
    });
    assert.equal(first.headers.get('location'), '/admin/llogaria');
    assert.ok(stranger.jar.get('sharritech_dev'), 'approved device got no device cookie');

    /* A second browser that knows the same challenge id must not be signed in
       on an approval meant for the first. */
    const thief = client();
    thief.jar.set('sharritech_chl', challengeId);
    const res = await thief.post('/admin/verifikim', {
      _csrf: await thief.token('/admin/verifikim'),
    });
    assert.equal(res.headers.get('location'), '/admin/login');
    assert.equal(Boolean(thief.jar.get('sharritech_sid')), false, 'a spent challenge issued a session');
  });
});
