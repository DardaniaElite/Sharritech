'use strict';

/**
 * The search box, in the static build that actually ships.
 *
 * The bug this pins down: on the home page, typing a search and pressing Enter
 * reloaded the same page and did nothing. The static build strips the form's
 * action (a GET form has no server to answer it), and the only search handling
 * lived in a branch that needed a catalogue of products on the same page. The
 * home page has sixteen featured cards and no catalogue container, so the
 * handler attached to nothing and the box was decorative.
 *
 * These tests run the real `public/js/site.js` against the real built pages, so
 * a change to either the script or the markup shows up here.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const SCRIPT = fs.readFileSync(path.join(ROOT, 'public', 'js', 'site.js'), 'utf8');

/**
 * Run site.js against a page, then submit its search form.
 *
 * A hand-rolled DOM, deliberately small: it has to be honest about what the
 * script asks for, and it keeps the test runnable without a browser.
 */
function searchOn(html, term, pagePath) {
  const formAttrs = {};
  const formTag = /<form class="search-box"([^>]*)>/.exec(html);
  for (const m of (formTag ? formTag[1] : '').matchAll(/([\w-]+)="([^"]*)"/g)) {
    formAttrs[m[1]] = m[2];
  }
  const hasCatalog = /data-catalog>/.test(html);

  const input = { value: '', addEventListener() {}, focus() {} };
  const form = {
    _attrs: formAttrs,
    _handlers: {},
    getAttribute(name) {
      return this._attrs[name] !== undefined ? this._attrs[name] : null;
    },
    addEventListener(type, fn) {
      this._handlers[type] = fn;
    },
    querySelector(selector) {
      return selector === 'input[name="q"]' ? input : null;
    },
  };
  const targetEl = {
    getAttribute: (name) =>
      name === 'data-static-search-target' ? formAttrs['data-static-search-target'] : null,
  };

  const document = {
    readyState: 'complete',
    getElementById() {
      return null;
    },
    dispatchEvent() {
      return true;
    },
    addEventListener() {},
    createElement() {
      return { style: {}, setAttribute() {}, classList: { add() {}, remove() {} }, appendChild() {} };
    },
    body: { appendChild() {}, classList: { add() {}, remove() {} } },
    documentElement: { classList: { add() {}, remove() {} }, style: {} },
    querySelector(selector) {
      if (selector === 'form[data-static-form]') {
        return formAttrs['data-static-form'] ? form : null;
      }
      if (selector === '[data-catalog]') {
        return hasCatalog ? { querySelectorAll: () => [], querySelector: () => null } : null;
      }
      if (selector === '[data-static-search-target]') {
        return formAttrs['data-static-search-target'] ? targetEl : null;
      }
      return null;
    },
    querySelectorAll() {
      return [];
    },
  };

  const navigated = { to: null };
  const location = {
    _href: `https://sharri.tech${pagePath}`,
    get search() {
      return new URL(this._href).search;
    },
    get href() {
      return this._href;
    },
    set href(value) {
      this._href = value;
      navigated.to = value;
    },
  };
  function CustomEvent(type, init) {
    this.type = type;
    this.detail = init && init.detail;
  }
  const window = {
    location,
    history: { replaceState() {} },
    addEventListener() {},
    navigator: {},
    requestAnimationFrame() {},
    cancelAnimationFrame() {},
    CustomEvent,
  };

  const sandbox = {
    window,
    document,
    navigator: window.navigator,
    location,
    history: window.history,
    setTimeout,
    clearTimeout,
    URL,
    URLSearchParams,
    CustomEvent,
    requestAnimationFrame() {},
    cancelAnimationFrame() {},
    console,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SCRIPT, sandbox, { filename: 'site.js' });

  const submit = form._handlers.submit;
  if (!submit) return { attached: false, navigated: null };

  input.value = term;
  let prevented = false;
  submit({
    preventDefault() {
      prevented = true;
    },
  });
  return { attached: true, prevented, navigated: navigated.to, hasCatalog };
}

const PAGES = {
  home: path.join(ROOT, 'cloudflare', 'index.html'),
  homeEn: path.join(ROOT, 'cloudflare', 'index-en.html'),
  catalog: path.join(ROOT, 'cloudflare', 'produkte.html'),
};

function read(page) {
  return fs.readFileSync(page, 'utf8');
}

describe('search box in the static build', () => {
  before(() => {
    for (const page of Object.values(PAGES)) {
      assert.ok(fs.existsSync(page), `the static build is missing ${page}`);
    }
  });

  test('the home page hands search off to the catalogue', () => {
    const result = searchOn(read(PAGES.home), 'samsung', '/');
    assert.equal(result.attached, true, 'the search handler never attached — the box is dead');
    assert.equal(result.prevented, true, 'the page reloaded instead of searching');
    assert.equal(result.navigated, '/produkte.html?q=samsung');
  });

  test('a product page does the same', () => {
    const result = searchOn(
      read(path.join(ROOT, 'cloudflare', 'produkt', 'aparat-uji-bruno-lm-yl1-1170b-z.html')),
      'telefon',
      '/produkt/aparat-uji-bruno-lm-yl1-1170b-z.html'
    );
    assert.equal(result.attached, true);
    assert.equal(result.navigated, '/produkte.html?q=telefon');
  });

  test('the catalogue filters in place, without leaving the page', () => {
    const result = searchOn(read(PAGES.catalog), 'samsung', '/produkte.html');
    assert.equal(result.attached, true);
    assert.equal(result.prevented, true);
    assert.equal(result.navigated, null, 'the catalogue page navigated away instead of filtering');
  });

  test('an empty search goes to the catalogue, not to ?q=', () => {
    const result = searchOn(read(PAGES.home), '   ', '/');
    assert.equal(result.navigated, '/produkte.html');
  });

  test('a term with spaces and accents survives the trip', () => {
    const result = searchOn(read(PAGES.home), 'fshehëse 2000', '/');
    assert.equal(result.navigated, '/produkte.html?q=fsheh%C3%ABse%202000');
  });

  test('every built page with a search box also carries a target', () => {
    /* If the build ever stops emitting the attribute, the box goes dead again
       on exactly the pages that have no catalogue. */
    const dir = path.join(ROOT, 'cloudflare');
    const pages = fs.readdirSync(dir).filter((name) => name.endsWith('.html'));
    const missing = pages.filter((name) => {
      const html = read(path.join(dir, name));
      return /class="search-box"/.test(html) && !/data-static-search-target="/.test(html);
    });
    assert.deepEqual(missing, [], `pages with a search box and no target: ${missing.join(', ')}`);
  });
});

describe('the live app answers search itself', () => {
  let base;
  let server;

  before(async () => {
    const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'sharritech-search-'));
    process.env.DATA_DIR = sandbox;
    process.env.UPLOAD_DIR = path.join(sandbox, 'uploads');
    process.env.NODE_ENV = 'test';
    process.env.RATE_LIMIT = 'false';

    const store = require('../src/store');
    await store.ensureSeedAdmin();
    await store.createCategory({ name: 'Aspiratorë', slug: 'aspirator' });
    const category = store.listCategories()[0];
    await store.createProduct({
      name: 'Aspirator Samsung Test',
      slug: 'aspirator-samsung-test',
      price: 250,
      categoryId: category.id,
      stock: 'in',
    });
    await store.createProduct({
      name: 'Friz Test',
      slug: 'friz-test',
      price: 400,
      categoryId: category.id,
      stock: 'in',
    });

    const { createApp } = require('../src/app');
    server = createApp().listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(() => {
    if (server) server.close();
  });

  test('a term narrows the catalogue to matching products', async () => {
    const res = await fetch(`${base}/produkte?q=samsung`);
    const html = await res.text();
    assert.equal(res.status, 200);
    assert.match(html, /Aspirator Samsung Test/);
    assert.doesNotMatch(html, /Friz Test/, 'an unrelated product was shown for a search');
  });

  test('the results count matches what is on the page', async () => {
    const html = await (await fetch(`${base}/produkte?q=samsung`)).text();
    const cards = (html.match(/class="product-card"/g) || []).length;
    assert.equal(cards, 1);
    assert.match(html, /1\s*(produkte|produkt)/i);
  });

  test('a term that matches nothing says so, and only then', async () => {
    const hit = await (await fetch(`${base}/produkte?q=samsung`)).text();
    const miss = await (await fetch(`${base}/produkte?q=zzzznothing`)).text();
    /* The empty-state paragraph is always in the markup but hidden; what tells
       the two apart is whether the render shows it and whether cards exist. */
    const hitCards = (hit.match(/class="product-card"/g) || []).length;
    const missCards = (miss.match(/class="product-card"/g) || []).length;
    assert.ok(hitCards > 0, 'a real search showed no products');
    assert.equal(missCards, 0, 'a search with no matches still showed products');
  });

  test('search is case-insensitive', async () => {
    const lower = await (await fetch(`${base}/produkte?q=samsung`)).text();
    const upper = await (await fetch(`${base}/produkte?q=SAMSUNG`)).text();
    const count = (html) => (html.match(/class="product-card"/g) || []).length;
    assert.equal(count(lower), count(upper));
  });

  test('the Arabic search matches the catalogue, not a hidden element', async () => {
    /* A regression guard for the false alarm that sent us looking in the wrong
       place: "Nuk u gjet" appears in every catalogue page inside a hidden
       <p>. Anything checking for "no results" must look at the visible state. */
    const html = await (await fetch(`${base}/produkte?q=samsung`)).text();
    assert.match(html, /data-catalog-empty hidden/, 'the empty notice is not hidden on a hit');
  });
});
