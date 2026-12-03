'use strict';

/**
 * Test harness: boots the real app on an ephemeral port with a throwaway data
 * directory, and gives tests a cookie-aware HTTP client.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

function makeSandbox() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sharritech-test-'));
  process.env.DATA_DIR = dir;
  process.env.UPLOAD_DIR = path.join(dir, 'uploads');
  process.env.NODE_ENV = 'test';
  process.env.ADMIN_USER = 'admin';
  process.env.ADMIN_PASSWORD = 'TestAdmin12345';
  process.env.LOGIN_MAX_ATTEMPTS = '3';
  process.env.LOGIN_LOCK_MINUTES = '1';
  return dir;
}

/** A tiny client that remembers cookies and never follows redirects silently. */
class Client {
  constructor(base) {
    this.base = base;
    this.cookies = new Map();
  }

  cookieHeader() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  /** Behaves like a browser cookie jar: honours Max-Age/Expires and deletion. */
  storeCookies(response) {
    const raw = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
    for (const line of raw) {
      const parts = line.split(';').map((chunk) => chunk.trim());
      const index = parts[0].indexOf('=');
      if (index <= 0) continue;
      const name = parts[0].slice(0, index).trim();
      const value = parts[0].slice(index + 1).trim();
      const expired = parts.some((attr) => /^max-age=0$/i.test(attr)) ||
        parts.some((attr) => /^expires=/i.test(attr) && new Date(attr.slice(8)) < new Date());
      if (value === '' || expired) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  async request(method, url, { form, body, headers = {} } = {}) {
    const init = {
      method,
      redirect: 'manual',
      headers: { cookie: this.cookieHeader(), ...headers },
    };
    if (form) {
      init.body = new URLSearchParams(form).toString();
      init.headers['content-type'] = 'application/x-www-form-urlencoded';
    } else if (body) {
      init.body = body;
    }
    const response = await fetch(this.base + url, init);
    this.storeCookies(response);
    const text = await response.text();
    return { status: response.status, location: response.headers.get('location'), text, headers: response.headers };
  }

  get(url, opts) {
    return this.request('GET', url, opts);
  }

  post(url, form, opts = {}) {
    return this.request('POST', url, { ...opts, form });
  }
}

/** Pull the first CSRF token (or the session-bound one) out of a page. */
function csrfFrom(html) {
  const match = /name="_csrf" value="([^"]+)"/.exec(html);
  return match ? match[1] : '';
}

/** Extract every <img src> that points into /uploads. */
function uploadImages(html) {
  return [...html.matchAll(/<img[^>]+src="(\/uploads\/[^"]+)"/g)].map((m) => m[1]);
}

/**
 * The first device cookie seen by this test process.
 *
 * A brand-new browser cannot sign itself in — that is the allowlist working.
 * The first one is let through, and it is the browser an owner would approve
 * every later device from. Tests share it here rather than re-implementing the
 * approval dance in each file; `tests/auth.test.js` covers the challenge
 * itself, including every case where it has to refuse.
 */
const trustedDevices = new Map();

/** Remember the first device cookie a client gets, keyed by test app. */
function rememberDevice(base, client) {
  const device = client.cookies.get('sharritech_dev');
  if (device && !trustedDevices.has(base)) trustedDevices.set(base, device);
}

/** A client carrying the remembered device, i.e. the owner's own browser. */
function ownerClient(base) {
  const client = new Client(base);
  const device = trustedDevices.get(base);
  if (device) client.cookies.set('sharritech_dev', device);
  return client;
}

/**
 * Sign in, and if this browser is waiting for approval, ask the owner's
 * remembered browser to approve it and then collect the result.
 */
async function signIn(client, { username = 'admin', password = 'TestAdmin12345' } = {}) {
  rememberDevice(client.base, client);
  const device = trustedDevices.get(client.base);
  if (device && !client.cookies.has('sharritech_dev')) {
    client.cookies.set('sharritech_dev', device);
  }

  const page = await client.get('/admin/login');
  const res = await client.post('/admin/login', {
    _csrf: csrfFrom(page.text),
    username,
    password,
  });
  rememberDevice(client.base, client);

  if (res.status !== 303 || !/verifikim/.test(res.location || '')) return res;

  const waiting = client.cookies.get('sharritech_chl');
  const owner = ownerClient(client.base);
  if (!waiting || !owner.cookies.has('sharritech_dev')) return res;

  const ownerPage = await owner.get('/admin/siguria');
  if (!ownerPage.text.includes('/siguria/pritje/')) return res;
  await owner.post(`/admin/siguria/pritje/${waiting}`, { _csrf: csrfFrom(ownerPage.text) });

  const challenge = await client.get('/admin/verifikim');
  return client.post('/admin/verifikim', { _csrf: csrfFrom(challenge.text) });
}

module.exports = { makeSandbox, Client, csrfFrom, uploadImages, signIn, ownerClient, rememberDevice };
