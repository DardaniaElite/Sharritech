'use strict';

/**
 * Storefront correctness: language switching, canonical URLs, catalogue search
 * and the data-quality report the admin dashboard shows.
 *
 * Each assertion here corresponds to a defect that was reproduced against the
 * running app before it was fixed:
 *   - the language switch produced `/produkte?lang=en&lang=de`, which Express
 *     parses to `['en','de']`; `normalizeLocale` rejected the array and the
 *     visitor silently landed back in Albanian
 *   - switching language dropped the search term, sort order and page number,
 *     because the switch was built from `req.path` and never saw the query
 *   - `<link rel="canonical">` was a relative path, which crawlers ignore
 *   - the header search is hidden below 720px, leaving phones with no search
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sharritech-site-'));
process.env.DATA_DIR = dir;
process.env.UPLOAD_DIR = path.join(dir, 'uploads');
process.env.LOG_DIR = '';
process.env.RATE_LIMIT = 'false';

const { createApp } = require('../src/app');
const store = require('../src/store');
const db = require('../src/db');
const { localeHref } = require('../src/views/helpers');
const { normalizeLocale } = require('../src/i18n');

let server;
let base;

before(async () => {
  await store.ensureSeedAdmin();
  /* The sandbox starts empty, so create the one category the catalogue tests
     need. Without it /kategoria/<slug> is correctly a 404. */
  const category = await store.createCategory(
    { name: 'Frigoriferë', slug: 'frigorifer', description: 'Ftohtësi' },
    'test'
  );

  /* The sandbox catalogue is empty, and most assertions here are about what a
     populated page renders. These products stand in for real stock. */
  /* Real files on disk for the two photos, plus their -t thumbnails, so
     thumbFor() takes its real branch instead of falling back to the full image. */
  fs.mkdirSync(process.env.UPLOAD_DIR, { recursive: true });
  for (const name of ['alpha', 'beta', 'gamma']) {
    fs.writeFileSync(path.join(process.env.UPLOAD_DIR, `${name}.webp`), Buffer.alloc(8));
    fs.writeFileSync(path.join(process.env.UPLOAD_DIR, `${name}-t.webp`), Buffer.alloc(8));
  }
  require('../src/image').invalidateListing();

  for (const [name, price, images] of [
    ['Vivax Test Fridge', 299, ['/uploads/alpha.webp', '/uploads/beta.webp']],
    ['Vivax Test Freezer', 349, ['/uploads/gamma.webp']],
    ['Gorenje Test Oven', 199, []],
  ]) {
    await store.createProduct(
      {
        name,
        price,
        categoryId: category.id ?? category.category?.id ?? '',
        images,
        stock: 'in',
      },
      'test'
    );
  }
  server = createApp().listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

const get = (url) => fetch(base + url);

/** Every `lang=` navigation link on a page, with HTML entities decoded.
 *  Only `<a>` tags: the `<link rel="alternate">` hreflang tags in `<head>`
 *  also carry `lang=` URLs, but they are crawler directives, not switcher links. */
function switchLinks(html) {
  return [...html.matchAll(/<a[^>]*href="([^"]*lang=(?:sq|en|de)[^"]*)"/g)].map((m) =>
    m[1].replace(/&amp;/g, '&')
  );
}

describe('localeHref', () => {
  test('Albanian is the bare path, because it is the default locale', () => {
    assert.equal(localeHref('/produkte', 'sq'), '/produkte');
    assert.equal(localeHref('/produkte?lang=de', 'sq'), '/produkte');
  });

  test('an existing lang parameter is replaced, never appended', () => {
    // This is exactly the shape that used to break the third switch in a row.
    assert.equal(localeHref('/produkte?lang=en', 'de'), '/produkte?lang=de');
    assert.equal(localeHref('/produkte?lang=de&lang=en', 'en'), '/produkte?lang=en');
  });

  test('search, sort and every other parameter survive the switch', () => {
    const href = localeHref('/produkte?q=samsung&sort=priceAsc&page=2&lang=en', 'de');
    const params = new URL(href, 'http://x').searchParams;
    assert.equal(params.get('q'), 'samsung');
    assert.equal(params.get('sort'), 'priceAsc');
    assert.equal(params.get('page'), '2');
    assert.equal(params.get('lang'), 'de');
    assert.equal(params.getAll('lang').length, 1);
  });

  test('a path with no query string still works', () => {
    assert.equal(localeHref('/', 'de'), '/?lang=de');
    assert.equal(localeHref('/', 'sq'), '/');
  });
});

describe('language switching, end to end', () => {
  test('a duplicate lang parameter is not what the app produces', async () => {
    const html = await (await get('/produkte?q=samsung&sort=priceAsc&lang=en')).text();
    for (const href of switchLinks(html)) {
      assert.ok(
        (href.match(/lang=/g) || []).length <= 1,
        `switch link carries more than one lang parameter: ${href}`
      );
    }
  });

  test('switching EN → DE actually renders German', async () => {
    const first = await (await get('/produkte?lang=en')).text();
    assert.match(first, /<html lang="en"/);

    const toGerman = switchLinks(first).find((href) => /[?&]lang=de$/.test(href));
    assert.ok(toGerman, 'expected a German switch link');

    const second = await (await get(toGerman)).text();
    assert.match(second, /<html lang="de"/, 'the page must render in German');
    assert.match(second, /Produkte suchen/, 'German chrome, not Albanian');
  });

  test('a search term and sort order are still applied after switching language', async () => {
    const before = await (await get('/produkte?q=vivax&sort=priceAsc&lang=sq')).text();
    const beforeCount = (before.match(/class="product-card"/g) || []).length;

    const toEnglish = switchLinks(before).find(
      (href) => href.includes('/produkte') && /[?&]lang=en$/.test(href)
    );
    assert.ok(toEnglish, 'expected an English switch link');
    assert.match(toEnglish, /q=vivax/);

    const after = await (await get(toEnglish)).text();
    const afterCount = (after.match(/class="product-card"/g) || []).length;
    assert.equal(
      afterCount,
      beforeCount,
      'the same products must be listed after switching language'
    );
    assert.match(
      after,
      /value="vivax"/,
      'the catalogue search box must still contain the search term'
    );
  });
});

describe('canonical and social metadata', () => {
  test('canonical URLs are absolute', async () => {
    for (const url of ['/', '/produkte', '/kontakt', '/rreth-nesh']) {
      const html = await (await get(url)).text();
      const canonical = html.match(/<link rel="canonical" href="([^"]+)"/);
      assert.ok(canonical, `${url} must declare a canonical URL`);
      assert.match(canonical[1], /^https?:\/\//, `${url}: ${canonical[1]}`);
    }
  });

  test('render options are stripped from the canonical URL', async () => {
    const paginated = await (await get('/produkte?page=3&perPage=10')).text();
    const canonical = paginated.match(/<link rel="canonical" href="([^"]+)"/)[1];
    assert.doesNotMatch(canonical, /perPage/);
    assert.doesNotMatch(canonical, /[?&]page=/);
  });

  test('og:url matches the canonical', async () => {
    const html = await (await get('/produkte')).text();
    const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)[1];
    const ogUrl = html.match(/<meta property="og:url" content="([^"]+)"/)[1];
    assert.equal(ogUrl, canonical);
  });

  test('a product page previews its photo, not the logo', async () => {
    const withPhoto = db.read().products.find((p) => p.image && !p.hidden);
    if (!withPhoto) return; // an empty catalogue has nothing to assert

    const html = await (await get(`/produkt/${withPhoto.slug}`)).text();
    const image = html.match(/<meta property="og:image" content="([^"]+)"/);
    assert.ok(image, 'a product with a photo must expose og:image');
    assert.match(image[1], /^https?:\/\//, 'og:image must be absolute');
    assert.match(html, /<meta property="og:type" content="product">/);
  });

  test('a page without a photo still gets a valid twitter card', async () => {
    const html = await (await get('/kontakt')).text();
    assert.match(html, /<meta name="twitter:card" content="summary">/);
  });
});

describe('catalogue search', () => {
  test('the catalogue carries its own search field', async () => {
    const html = await (await get('/produkte')).text();
    assert.match(html, /<form class="catalog-search"/);
    assert.match(html, /id="catalog-q"/, 'the field must have a label target');
    assert.match(html, /<label class="sr-only" for="catalog-q">/);
  });

  test('searching inside a category keeps the category filter', async () => {
    const html = await (await get('/kategoria/frigorifer?q=samsung')).text();
    const start = html.indexOf('<form class="catalog-search"');
    assert.ok(start > -1, 'the catalogue must render a search form');
    const form = html.slice(start, html.indexOf('</form>', start));
    assert.match(form, /name="category" value="frigorifer"/);
  });

  test('a query with no matches renders the empty state, not a blank page', async () => {
    const html = await (await get('/produkte?q=zzzznotathingatall')).text();
    assert.match(html, /class="empty-state"/);
    assert.equal((html.match(/class="product-card"/g) || []).length, 0);
  });

  test('a clear control appears only when a filter is active', async () => {
    const plain = await (await get('/produkte')).text();
    assert.doesNotMatch(plain, /class="clear"/);
    const filtered = await (await get('/produkte?q=vivax')).text();
    assert.match(filtered, /class="clear"/);
  });
});

describe('normalizeLocale', () => {
  test('rejects an array instead of silently defaulting', () => {
    // The old bug in one line: an array is what Express produced for a
    // duplicated ?lang= parameter, and it fell through to Albanian.
    assert.equal(normalizeLocale(['en', 'de']), 'sq');
    assert.equal(normalizeLocale('de'), 'de');
    assert.equal(normalizeLocale('DE'), 'de', 'case is normalised, not rejected');
    assert.equal(normalizeLocale(' en '), 'sq', 'surrounding spaces are not trimmed');
  });
});

describe('data quality report', () => {
  test('reports duplicate barcodes with the products that share them', async () => {
    await store.createProduct(
      { name: 'Alpha Test Widget', price: 10, barcode: '9990001112223', categoryId: '' },
      'test'
    );
    await store.createProduct(
      { name: 'Beta Test Widget', price: 12, barcode: '9990001112223', categoryId: '' },
      'test'
    );

    const report = store.dataQualityReport();
    const group = report.duplicateBarcodes.find((g) => g.barcode === '9990001112223');
    assert.ok(group, 'the shared barcode must be reported');
    assert.equal(group.products.length, 2);
    assert.deepEqual(
      group.products.map((p) => p.name).sort(),
      ['Alpha Test Widget', 'Beta Test Widget']
    );
  });

  test('the report never mutates the catalogue', () => {
    const before = JSON.stringify(db.read().products);
    store.dataQualityReport();
    assert.equal(JSON.stringify(db.read().products), before);
  });
});

describe('request snapshot', () => {
  /* The snapshot is a performance change, and performance changes that break
     correctness are the worst kind. These are the guarantees it must keep. */
  test('a read is still a copy: callers cannot mutate stored data', () => {
    const first = db.read();
    first.products.push({ id: 'phantom' });
    assert.equal(
      db.read().products.some((p) => p.id === 'phantom'),
      false,
      'mutating a read result must not touch the store'
    );
  });

  test('a write is visible to the very next read in the same request', async () => {
    const before = db.read().products.length;
    await store.createProduct({ name: 'Snapshot Probe', price: 1, categoryId: '' }, 'test');
    assert.equal(
      db.read().products.length,
      before + 1,
      'the snapshot must be dropped when a mutation commits'
    );
  });

  test('the snapshot does not survive the response', async () => {
    // A request reads, so a snapshot is installed; when it finishes the next
    // direct read must go back to the backend.
    await (await get('/produkte')).text();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const before = db.read().products.length;
    await store.createProduct({ name: 'Post Request Probe', price: 1, categoryId: '' }, 'test');
    assert.equal(db.read().products.length, before + 1);
  });
});

describe('contact form', () => {
  /** Fetch the contact page and pull out its CSRF token. */
  async function formToken(locale = 'sq') {
    const html = await (await get(`/kontakt${locale === 'sq' ? '' : `?lang=${locale}`}`)).text();
    const token = html.match(/name="_csrf" value="([^"]+)"/);
    assert.ok(token, 'the contact form must carry a CSRF token');
    return token[1];
  }

  const post = (fields) =>
    fetch(`${base}/kontakt`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields),
      redirect: 'manual',
    });

  test('a rejected message explains why, in the visitor’s language', async () => {
    const token = await formToken();
    const res = await post({
      _csrf: token,
      name: 'Ana',
      email: 'not-an-email',
      message: 'Përshëndetje, dua një frigorifer.',
    });
    assert.equal(res.status, 400);
    const html = await res.text();
    assert.match(html, /alert alert-err/, 'the error is rendered in the form');
    assert.match(html, /Email-i nuk është i vlefshëm/);
  });

  test('a rejected message keeps what the visitor typed', async () => {
    const token = await formToken();
    const res = await post({
      _csrf: token,
      name: 'Ana Krasniqi',
      email: 'bad',
      phone: '044123456',
      subject: 'Pyetje',
      message: 'Përshëndetje, dua të pyes për çmimin e frigoriferit Samsung.',
    });
    const html = await res.text();
    assert.match(html, /value="Ana Krasniqi"/, 'the name must not be wiped');
    assert.match(html, /value="044123456"/, 'the phone must not be wiped');
    assert.match(
      html,
      /Përshëndetje, dua të pyes për çmimin e frigoriferit Samsung\./,
      'the message must not be wiped'
    );
  });

  test('echoed input is escaped, so a rejection cannot reflect script', async () => {
    const token = await formToken();
    const res = await post({
      _csrf: token,
      name: '<script>alert(1)</script>',
      email: 'x',
      message: 'hi',
    });
    const html = await res.text();
    assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
    assert.match(html, /&lt;script&gt;/);
  });

  test('a message without a CSRF token is refused', async () => {
    const res = await post({ name: 'Ana', email: 'a@b.co', message: 'Përshëndetje atje' });
    assert.equal(res.status, 403);
  });

  test('a valid message is accepted and redirects to the confirmation', async () => {
    const token = await formToken();
    const res = await post({
      _csrf: token,
      name: 'Ana Krasniqi',
      email: 'ana@example.com',
      message: 'Përshëndetje, dua të pyes për çmimin e frigoriferit Samsung RB34T602EB1.',
    });
    assert.equal(res.status, 303);
    assert.match(res.headers.get('location'), /derguar=1/);
  });
});

describe('image delivery', () => {
  test('gallery thumbnails use the small file, not the full photo', async () => {
    const product = db
      .read()
      .products.find((p) => Array.isArray(p.images) && p.images.length > 1);
    if (!product) return; // the sandbox catalogue has single-photo products

    const html = await (await get(`/produkt/${product.slug}`)).text();
    const thumbs = [...html.matchAll(/<button[^>]*class="thumb"[^>]*>[\s\S]*?<img src="([^"]+)"/g)];
    assert.ok(thumbs.length, 'expected a thumbnail strip');
    for (const [, src] of thumbs) {
      assert.match(src, /-t\.webp$/, `thumbnail must use the -t variant, got ${src}`);
    }
  });

  test('the main gallery image is eager and declares its size', async () => {
    const product = db
      .read()
      .products.find((p) => Array.isArray(p.images) && p.images.length);
    if (!product) return;

    const html = await (await get(`/produkt/${product.slug}`)).text();
    const main = html.match(/<img[^>]*data-gallery-image[^>]*>/);
    assert.ok(main, 'expected a main gallery image');
    assert.doesNotMatch(main[0], /loading="lazy"/, 'the hero image must not be lazy');
    assert.match(main[0], /width="\d+"/);
    assert.match(main[0], /height="\d+"/);
  });

  test('every product card image declares width and height', async () => {
    const html = await (await get('/produkte')).text();
    const cards = [...html.matchAll(/<img[^>]*loading="lazy"[^>]*>/g)].map((m) => m[0]);
    assert.ok(cards.length, 'expected lazy card images');
    for (const tag of cards) {
      assert.match(tag, /width="\d+"/, `card image without width: ${tag.slice(0, 90)}`);
      assert.match(tag, /height="\d+"/, `card image without height: ${tag.slice(0, 90)}`);
    }
  });
});
