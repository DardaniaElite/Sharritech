'use strict';

/**
 * Integration tests for the production hardening: compression, request ids,
 * rate limiting, validation-before-upload, and the error contract.
 *
 * Every assertion here maps to a way the app used to misbehave or could have.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { makeSandbox, Client, csrfFrom } = require('./helpers');

const dir = makeSandbox();
process.env.LOG_DIR = ''; // keep test output clean
process.env.RATE_LIMIT_LOGIN = '5';
process.env.RATE_LIMIT_GENERAL = '10000';
process.env.RATE_LIMIT_FORM = '3';

const db = require('../src/db');
const store = require('../src/store');
const { createApp } = require('../src/app');

let server;
let base;

before(async () => {
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
  await store.ensureSeedAdmin();
  await store.createCategory({ name: 'Test' }, 'test');
});

after(() => {
  if (server) server.close();
});

async function loggedIn() {
  const client = new Client(base);
  const page = await client.get('/admin/login');
  await client.post('/admin/login', {
    _csrf: csrfFrom(page.text),
    username: 'admin',
    password: 'TestAdmin12345',
  });
  return client;
}

describe('transport hardening', () => {
  test('HTML responses are gzipped', async () => {
    const client = new Client(base);
    const res = await client.request('GET', '/produkte', {
      headers: { 'accept-encoding': 'gzip' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-encoding'), 'gzip');
  });

  test('every response carries a request id', async () => {
    const client = new Client(base);
    const res = await client.get('/produkte');
    assert.match(res.headers.get('x-request-id') || '', /^[\w-]{8,}$/);
  });

  test('an upstream request id is preserved when it is well formed', async () => {
    const client = new Client(base);
    const res = await client.request('GET', '/produkte', {
      headers: { 'x-request-id': 'abc123def456' },
    });
    assert.equal(res.headers.get('x-request-id'), 'abc123def456');
  });

  test('a junk request id is replaced, not echoed into the logs', async () => {
    // Only well-formed ids are trusted: anything else could inject text into
    // every log line that request produces.
    const client = new Client(base);
    const junk = 'bad id with spaces and <script>';
    const res = await client.request('GET', '/produkte', {
      headers: { 'x-request-id': junk },
    });
    assert.notEqual(res.headers.get('x-request-id'), junk);
    assert.match(res.headers.get('x-request-id') || '', /^[\w-]{8,}$/);
  });
});

describe('error contract', () => {
  test('a missing product is a 404 page, not a 500', async () => {
    const client = new Client(base);
    const res = await client.get('/produkt/nuk-ekziston-kjo');
    assert.equal(res.status, 404);
    assert.match(res.headers.get('content-type'), /html/);
  });

  test('malformed JSON is a 400', async () => {
    const res = await fetch(`${base}/kontakt`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"broken":',
    });
    assert.equal(res.status, 400);
  });

  test('an oversized body is refused with 413, not 500', async () => {
    const res = await fetch(`${base}/kontakt`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: `message=${'x'.repeat(200 * 1024)}`,
    });
    assert.equal(res.status, 413);
  });

  test('no stack trace ever reaches the client', async () => {
    const res = await fetch(`${base}/kontakt`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"broken":',
    });
    const body = await res.text();
    assert.doesNotMatch(body, /at Object\.|node_modules|Error:/);
  });
});

describe('validation', () => {
  test('a product without a name is refused and leaves no orphan photo', async () => {
    const client = await loggedIn();
    const page = await client.get('/admin/produktet/i-re');
    const uploadDir = process.env.UPLOAD_DIR;
    fs.mkdirSync(uploadDir, { recursive: true });
    const before = fs.readdirSync(uploadDir).length;

    const res = await client.post('/admin/produktet/i-re', {
      _csrf: csrfFrom(page.text),
      name: '   ',
      price: 'abc',
    });

    assert.equal(res.status, 400);
    assert.match(res.text, /detyrueshëm/i);
    assert.equal(fs.readdirSync(uploadDir).length, before, 'no file was written');
  });

  test('prices typed the Kosovan way are stored correctly', async () => {
    const client = await loggedIn();
    const page = await client.get('/admin/produktet/i-re');
    await client.post('/admin/produktet/i-re', {
      _csrf: csrfFrom(page.text),
      name: 'Test Çmim Kosovar',
      price: '1.299,50',
      specs: 'Energjia: A++',
    });
    const created = db.read().products.find((p) => p.name === 'Test Çmim Kosovar');
    assert.ok(created, 'product created');
    assert.equal(created.price, 1299.5);
    assert.equal(created.specs[0].label, 'Energjia');
  });

  test('an image URL outside /uploads is silently dropped', async () => {
    const client = await loggedIn();
    const page = await client.get('/admin/produktet/i-re');
    await client.post('/admin/produktet/i-re', {
      _csrf: csrfFrom(page.text),
      name: 'Test Injection',
      images: 'javascript:alert(1)',
    });
    const created = db.read().products.find((p) => p.name === 'Test Injection');
    assert.ok(created);
    assert.deepEqual(created.images, []);
  });
});

describe('public contact form', () => {
  test('a too-short message is rejected before it reaches the inbox', async () => {
    const client = new Client(base);
    const page = await client.get('/kontakt');
    const before = db.read().messages.length;
    const res = await client.post('/kontakt', {
      _csrf: csrfFrom(page.text),
      name: 'Ana',
      message: 'hi',
    });
    assert.equal(res.status, 400);
    assert.equal(db.read().messages.length, before);
  });

  test('a valid message is stored with the visitor language', async () => {
    const client = new Client(base);
    const page = await client.get('/kontakt?lang=de');
    const res = await client.post('/kontakt', {
      _csrf: csrfFrom(page.text),
      name: 'Hans Müller',
      email: 'hans@example.com',
      message: 'Haben Sie den Staubsauger auf Lager?',
      locale: 'de',
    });
    assert.equal(res.status, 303);
    const stored = db.read().messages.find((m) => m.name === 'Hans Müller');
    assert.ok(stored);
    assert.equal(stored.locale, 'de');
  });

  test('the honeypot accepts silently so bots do not learn', async () => {
    const client = new Client(base);
    const page = await client.get('/kontakt');
    const before = db.read().messages.length;
    const res = await client.post('/kontakt', {
      _csrf: csrfFrom(page.text),
      name: 'Spam Bot',
      message: 'buy cheap things now',
      website: 'http://spam.example',
    });
    assert.equal(res.status, 303);
    assert.equal(db.read().messages.length, before, 'honeypot submission was not stored');
  });

  test('repeated submissions are rate limited', async () => {
    const client = new Client(base);
    let limited = false;
    for (let i = 0; i < 6; i += 1) {
      const page = await client.get('/kontakt');
      const res = await client.post('/kontakt', {
        _csrf: csrfFrom(page.text),
        name: `Test ${i}`,
        message: `Mesazhi numër ${i} për testimin e limitit.`,
      });
      if (res.status === 429) {
        limited = true;
        break;
      }
    }
    assert.ok(limited, 'the form limiter engaged');
  });
});

describe('login throttling', () => {
  test('an IP is rate limited after repeated failures', async () => {
    const client = new Client(base);
    let limited = false;
    for (let i = 0; i < 9; i += 1) {
      const page = await client.get('/admin/login');
      const res = await client.post('/admin/login', {
        _csrf: csrfFrom(page.text),
        username: 'admin',
        password: `wrong-${i}`,
      });
      if (res.status === 429) {
        limited = true;
        break;
      }
    }
    assert.ok(limited, 'the login limiter engaged');
  });
});

describe('storage backend', () => {
  test('reports which backend is active', () => {
    assert.ok(['json', 'sqlite'].includes(db.backendName));
    assert.ok(db.file);
  });

  test('a failed mutation does not corrupt the document', async () => {
    const before = db.read().products.length;
    await assert.rejects(
      db.mutate((store) => {
        store.products.push({ id: 'half', name: 'Half written' });
        throw new Error('boom');
      })
    );
    const after = db.read();
    assert.equal(after.products.length, before, 'the partial change was rolled back');
    assert.ok(!after.products.some((p) => p.id === 'half'));
  });

  test('reads are isolated from writes that happen later', async () => {
    const snapshot = db.read();
    const before = snapshot.settings.brandName;
    await db.mutate((store) => {
      store.settings.brandName = 'Changed Later';
    });
    assert.equal(db.read().settings.brandName, 'Changed Later');
    // The old reference must not have been mutated underneath the caller.
    assert.equal(snapshot.settings.brandName, before);
  });
});

describe('logging', () => {
  test('rotating file sink writes and rotates', () => {
    const logDir = path.join(dir, 'logs');
    const sink = require('../src/logger');
    assert.ok(typeof sink.info === 'function');
    // The sink itself is exercised through pino; here we only assert that a
    // configured LOG_DIR creates a writable file.
    const { execFileSync } = require('child_process');
    execFileSync(
      process.execPath,
      [
        '-e',
        `process.env.DATA_DIR='${dir}';process.env.LOG_DIR='${logDir}';
         const log=require('${path.resolve(__dirname, '../src/logger')}');
         log.info('rotation smoke test', {n:1});`,
      ],
      { stdio: 'ignore' }
    );
    assert.ok(fs.existsSync(path.join(logDir, 'app.log')), 'app.log was created');
    const contents = fs.readFileSync(path.join(logDir, 'app.log'), 'utf8');
    assert.match(contents, /rotation smoke test/);
  });
});
