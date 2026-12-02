'use strict';

/**
 * Unit tests for the pure modules: validation, error mapping, logging helpers,
 * and the storage primitives.
 *
 * These are fast and have no server, so a regression points straight at the
 * module instead of at an HTTP status code.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Isolate the data directory before anything requires config.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sharritech-unit-'));
process.env.DATA_DIR = dir;
process.env.UPLOAD_DIR = path.join(dir, 'uploads');
process.env.LOG_DIR = '';

const { validate, schemas, price } = require('../src/validation');
const errors = require('../src/errors');
const shapes = require('../src/db/shapes');

describe('validation: prices', () => {
  const parse = (value) => price.parse(value);

  test('accepts both European and US decimal conventions', () => {
    assert.equal(parse('1.299,50'), 1299.5);
    assert.equal(parse('1,299.50'), 1299.5);
    assert.equal(parse('1299,50'), 1299.5);
    assert.equal(parse('1299.50'), 1299.5);
  });

  test('strips currency symbols and spaces', () => {
    assert.equal(parse('€ 399'), 399);
    assert.equal(parse('399 €'), 399);
    assert.equal(parse(' 1 299,00 '), 1299);
  });

  test('rounds to cents', () => {
    assert.equal(parse('10.999'), 11);
    assert.equal(parse('0.014'), 0.01);
  });

  test('rejects nonsense instead of storing NaN', () => {
    assert.equal(parse('abc'), null);
    assert.equal(parse(''), null);
    assert.equal(parse(null), null);
    assert.equal(parse(undefined), null);
    // Negative and absurd values are refused at the edge.
    assert.equal(parse('-5'), null);
    assert.equal(parse('99999999999'), null);
  });
});

describe('validation: product schema', () => {
  test('a partial body still produces a complete product', () => {
    const data = schemas.product.parse({ name: 'Vetëm emri' });
    assert.equal(data.name, 'Vetëm emri');
    assert.equal(data.price, null);
    assert.deepEqual(data.specs, []);
    assert.deepEqual(data.images, []);
    assert.equal(data.stock, 'in');
    assert.equal(data.currency, 'EUR');
    assert.equal(data.featured, false);
  });

  test('a missing name is an error, not an empty product', () => {
    const result = validate(schemas.product, { price: '10' });
    assert.equal(result.ok, false);
    assert.match(result.errors.name, /detyrueshëm/);
  });

  test('strip control characters from text fields', () => {
    const data = schemas.product.parse({ name: 'Aspi\u0000rator\u0007' });
    assert.equal(data.name, 'Aspirator');
  });

  test('specs accept both the form format and {k,v} objects', () => {
    const fromForm = schemas.product.parse({ name: 'X', specs: 'Ekran: 55"\nEnergjia: A++' });
    assert.deepEqual(fromForm.specs, [
      { label: 'Ekran', value: '55"' },
      { label: 'Energjia', value: 'A++' },
    ]);
    const fromApi = schemas.product.parse({ name: 'X', specs: [{ k: 'Ekran', v: '55"' }] });
    assert.deepEqual(fromApi.specs, [{ label: 'Ekran', value: '55"' }]);
  });

  test('specs drop lines without a value', () => {
    const data = schemas.product.parse({ name: 'X', specs: 'Vetëm emër\nA: 1' });
    assert.equal(data.specs.length, 1);
  });

  test('image paths must be local /uploads files', () => {
    const data = schemas.product.parse({
      name: 'X',
      images: '/uploads/a.webp,javascript:alert(1),https://evil.test/x.png,/etc/passwd',
    });
    assert.deepEqual(data.images, ['/uploads/a.webp']);
  });

  test('image list is capped', () => {
    const many = Array.from({ length: 40 }, (_, i) => `/uploads/${i}.webp`).join(',');
    assert.equal(schemas.product.parse({ name: 'X', images: many }).images.length, 12);
  });

  test('stock falls back to "in" for an unknown value', () => {
    assert.equal(schemas.product.parse({ name: 'X', stock: 'kaos' }).stock, 'in');
    assert.equal(schemas.product.parse({ name: 'X', stock: 'out' }).stock, 'out');
  });

  test('currency is upper-cased and validated', () => {
    assert.equal(schemas.product.parse({ name: 'X', currency: 'eur' }).currency, 'EUR');
    assert.equal(schemas.product.parse({ name: 'X', currency: 'nonsense' }).currency, 'EUR');
  });
});

describe('validation: contact form', () => {
  test('accepts a normal message', () => {
    const result = validate(schemas.contactForm, {
      name: 'Ana Krasniqi',
      email: 'ana@example.com',
      message: 'A keni në stok aspiratorin Delon?',
    });
    assert.equal(result.ok, true);
    assert.equal(result.data.locale, 'sq');
  });

  test('rejects a message that is too short', () => {
    const result = validate(schemas.contactForm, { name: 'Ana', message: 'hi' });
    assert.equal(result.ok, false);
    assert.match(result.errors.message, /shkurtër/);
  });

  test('rejects a malformed email', () => {
    const result = validate(schemas.contactForm, {
      name: 'Ana',
      message: 'Përshëndetje',
      email: 'not-an-email',
    });
    assert.equal(result.ok, false);
    assert.match(result.errors.email, /vlefshëm/);
  });

  test('an empty email is allowed (phone-only enquiries)', () => {
    const result = validate(schemas.contactForm, {
      name: 'Ana',
      message: 'Përshëndetje',
      email: '',
    });
    assert.equal(result.ok, true);
  });

  test('keeps newlines in the message', () => {
    const result = validate(schemas.contactForm, {
      name: 'Ana',
      message: 'Rreshti 1\nRreshti 2',
    });
    assert.equal(result.data.message, 'Rreshti 1\nRreshti 2');
  });

  test('only accepts real locales', () => {
    assert.equal(schemas.contactForm.parse({ name: 'Ana', message: 'helloworld', locale: 'de' }).locale, 'de');
    assert.equal(schemas.contactForm.parse({ name: 'Ana', message: 'helloworld', locale: 'xx' }).locale, 'sq');
  });
});

describe('validation: settings', () => {
  test('normalises a phone number for WhatsApp', () => {
    const data = schemas.settings.parse({ whatsapp: '+383 (44) 123-456' });
    assert.equal(data.whatsapp, '+38344123456');
  });

  test('falls back to a sane stats year count', () => {
    assert.equal(schemas.settings.parse({ statsYears: '99' }).statsYears, 99);
    assert.equal(schemas.settings.parse({ statsYears: '999' }).statsYears, 10);
    assert.equal(schemas.settings.parse({}).statsYears, 10);
  });

  test('rejects an invalid contact email', () => {
    const result = validate(schemas.settings, { email: 'nope' });
    assert.equal(result.ok, false);
    assert.ok(result.errors.email);
  });
});

describe('errors', () => {
  test('maps known framework codes to statuses', () => {
    assert.equal(errors.statusFor({ code: 'LIMIT_FILE_SIZE' }), 413);
    assert.equal(errors.statusFor({ code: 'entity.too.large' }), 413);
    assert.equal(errors.statusFor({ code: 'entity.parse.failed' }), 400);
    assert.equal(errors.statusFor({ code: 'ENOENT' }), 404);
    assert.equal(errors.statusFor(new Error('boom')), 500);
  });

  test('an AppError keeps its status and message', () => {
    const err = new errors.AppError('Skedari nuk është foto.', 400);
    assert.equal(errors.statusFor(err), 400);
    assert.equal(err.expose, true);
  });

  test('a 404 helper is phrased for a visitor', () => {
    const err = errors.notFound('Produkti');
    assert.equal(err.status, 404);
    assert.match(err.message, /Produkti/);
  });
});

describe('db shapes', () => {
  test('slugify handles Albanian characters', () => {
    assert.equal(shapes.slugify('Frëskirë Ë Ç'), 'freskire-e-c');
    assert.equal(shapes.slugify('Đakova'), 'dakova');
    assert.equal(shapes.slugify('   '), 'item');
  });

  test('slugify caps length so URLs stay usable', () => {
    assert.ok(shapes.slugify('a'.repeat(200)).length <= 70);
  });

  test('uniqueSlug appends a counter instead of overwriting', () => {
    const taken = new Set(['aspirator']);
    assert.equal(shapes.uniqueSlug('Aspirator', taken), 'aspirator-2');
    taken.add('aspirator-2');
    assert.equal(shapes.uniqueSlug('Aspirator', taken), 'aspirator-3');
  });

  test('ids are prefixed and unique', () => {
    const ids = new Set(Array.from({ length: 200 }, () => shapes.id('prd')));
    assert.equal(ids.size, 200);
    assert.ok([...ids][0].startsWith('prd_'));
  });

  test('the empty store has every collection and no users', () => {
    const store = shapes.emptyStore();
    for (const key of ['users', 'sessions', 'categories', 'products', 'messages', 'audit']) {
      assert.ok(Array.isArray(store[key]), `${key} is an array`);
    }
    assert.equal(store.users.length, 0);
    assert.equal(store.settings.defaultLocale, 'sq');
  });

  test('the audit log is capped', () => {
    const store = shapes.emptyStore();
    for (let i = 0; i < 600; i += 1) shapes.logAudit(store, 'test', 'thing', String(i));
    assert.ok(store.audit.length <= 500);
  });
});

describe('store module layout', () => {
  /* store.js is now a package. These guard the seam: the public entry point must
     keep exposing the whole domain API, and the sub-modules must stay
     independent of each other in one direction only. */
  const store = require('../src/store');

  test('every documented call site still resolves through the entry point', () => {
    const expected = [
      'publicUser', 'findUser', 'ensureSeedAdmin', 'createSession',
      'getSessionByToken', 'destroySession', 'login', 'changePassword',
      'productView', 'localizedName', 'listProducts', 'getProduct',
      'createProduct', 'updateProduct', 'deleteProduct',
      'categoryView', 'listCategories', 'createCategory', 'updateCategory',
      'deleteCategory', 'categoryByIdOrSlug',
      'missingSetup', 'updateSettings', 'createMessage', 'markMessageRead',
      'deleteMessage', 'dashboardStats', 'dataQualityReport',
    ];
    for (const name of expected) {
      assert.equal(typeof store[name], 'function', `store.${name} must be exported`);
    }
  });

  test('users.js does not depend on the catalogue', () => {
    // The whole point of the split: authentication can be reasoned about, and
    // tested, without products existing at all.
    const source = require('fs').readFileSync(
      require('path').join(__dirname, '..', 'src', 'store', 'users.js'),
      'utf8'
    );
    assert.doesNotMatch(source, /require\('\.\/(products|catalog|settings)'\)/);
  });

  test('no sub-module requires the index back', () => {
    const fs = require('fs');
    const path = require('path');
    const dir = path.join(__dirname, '..', 'src', 'store');
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith('.js') || file === 'index.js') continue;
      const source = fs.readFileSync(path.join(dir, file), 'utf8');
      assert.doesNotMatch(
        source,
        /require\('\.\/index'\)|require\('\.\.\/store'\)/,
        `${file} must not require the index back — that is a dependency cycle`
      );
    }
  });
});
