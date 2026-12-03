'use strict';

/**
 * The brand assets.
 *
 * These exist because of a specific defect: /favicon.svg used to be a hardcoded
 * blue "ST" string in app.js, so public/favicon.svg — the actual brand file —
 * was dead weight and the tab icon could never follow the logo. A second defect
 * gave every page three copies of the same gradient id when the old mark used a
 * gradient to hide a weak silhouette.
 *
 * So: the files on disk must be the files served, the mark must not need a
 * gradient, and the geometry in the header must match the exported artwork.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { makeSandbox, Client } = require('./helpers');

const sandbox = makeSandbox();
const store = require('../src/store');
const { createApp } = require('../src/app');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

let server;
let base;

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

describe('brand: the icon a browser actually receives', () => {
  test('the served favicon is the file on disk, not a hardcoded string', async () => {
    const onDisk = read('public/favicon.svg');
    const res = await new Client(base).get('/favicon.svg');
    assert.equal(res.status, 200);
    assert.equal(res.text.trim(), onDisk.trim());
  });

  test('the icon carries the brand accent, not the old placeholder blue', async () => {
    const res = await new Client(base).get('/favicon.svg');
    assert.match(res.text, /#38b6df/, 'the crossbar accent is missing');
    assert.doesNotMatch(res.text, /#234fd0/, 'the old placeholder colour is still there');
  });

  test('a .ico exists and is a real icon container', async () => {
    const res = await new Client(base).get('/favicon.ico');
    assert.equal(res.status, 200);
    const body = Buffer.from(res.text, 'binary');
    assert.equal(body.readUInt16LE(0), 0, 'reserved field');
    assert.equal(body.readUInt16LE(2), 1, 'type must be 1 (icon)');
    assert.ok(body.readUInt16LE(4) >= 2, 'at least two sizes must be packed');
  });

  test('the page advertises the icons it actually serves', async () => {
    const html = await (await new Client(base).get('/')).text;
    for (const href of ['/favicon.svg', '/favicon.ico', '/apple-touch-icon.png']) {
      assert.match(html, new RegExp(`href="${href.replace(/\./g, '\\.')}"`), `${href} is not linked`);
    }
  });
});

describe('brand: the symbol', () => {
  test('the mark needs no gradient to be recognisable', () => {
    const layout = read('src/views/layout.js');
    const start = layout.indexOf('const MARK_TEMPLATE');
    const mark = layout.slice(start, layout.indexOf('</svg>', start));
    assert.doesNotMatch(mark, /Gradient|gradient|url\(#/, 'the mark still depends on a gradient');
  });

  test('the header geometry matches the exported artwork', () => {
    const layout = read('src/views/layout.js');
    const logo = read('brand/logo/sharritech-symbol.svg');
    const RIDGE = 'M4 29 L11.4 16.6 L17.8 24.8 L27 10.4 L27 29';
    assert.ok(layout.includes(RIDGE), 'the header ridge differs from the exported one');
    assert.ok(logo.includes(RIDGE), 'the exported symbol lost its own path');
    assert.ok(layout.includes('x="13" y="6" width="26" height="4.8"'), 'the crossbar moved');
  });

  test('there is exactly one mark per page, with no duplicated ids', async () => {
    const html = await (await new Client(base).get('/')).text;
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    const counts = ids.reduce((acc, id) => ({ ...acc, [id]: (acc[id] || 0) + 1 }), {});
    const dupes = Object.entries(counts).filter(([, n]) => n > 1);
    assert.deepEqual(dupes, [], `duplicate ids: ${JSON.stringify(dupes)}`);
  });

  test('the symbol works in one colour', () => {
    const mono = read('brand/logo/sharritech-symbol-black.svg');
    const fills = new Set([...mono.matchAll(/(?:fill|stroke)="(#[0-9a-fA-F]{6})"/g)].map((m) => m[1].toLowerCase()));
    assert.ok(fills.size <= 1, `the monochrome mark uses ${fills.size} colours`);
  });

  test('every logo SVG is editable vector data, not a wrapper around a bitmap', () => {
    for (const file of fs.readdirSync(path.join(ROOT, 'brand', 'logo')).filter((f) => f.endsWith('.svg'))) {
      const svg = read(path.join('brand', 'logo', file));
      assert.doesNotMatch(svg, /<image|data:image\//, `${file} embeds a raster`);
      assert.ok(svg.startsWith('<svg') || svg.trimStart().startsWith('<svg'), `${file} is not a standalone svg`);
    }
  });
});

describe('brand: motion', () => {
  test('the reveal animates the ridge along its own length', () => {
    const svg = read('brand/motion/sharritech-reveal.svg');
    assert.match(svg, /stroke-dasharray="?\s*60\.53/, 'the dash length does not match the path');
    assert.match(svg, /@keyframes st-ridge/);
  });

  test('every motion asset honours prefers-reduced-motion', () => {
    for (const file of fs.readdirSync(path.join(ROOT, 'brand', 'motion')).filter((f) => f.endsWith('.svg'))) {
      const svg = read(path.join('brand', 'motion', file));
      assert.match(svg, /prefers-reduced-motion/, `${file} does not respect reduced motion`);
    }
  });

  test('the animation hides the stroke before the draw, so no cap dot shows', () => {
    const svg = read('brand/motion/sharritech-reveal.svg');
    const ridge = svg.slice(svg.indexOf('@keyframes st-ridge'));
    assert.match(ridge.slice(0, 300), /opacity:\s*0/, 'the leading round cap will be visible at t=0');
  });

  test('the WebM preview is a real EBML/VP8 file', () => {
    const file = path.join(ROOT, 'brand', 'motion', 'sharritech-reveal.webm');
    assert.ok(fs.existsSync(file), 'no WebM preview was built');
    const head = fs.readFileSync(file).subarray(0, 4);
    assert.equal(head.toString('hex'), '1a45dfa3', 'missing the EBML magic');
  });
});

describe('brand: the shop copy', () => {
  test('the returns window is 24 hours in every language', () => {
    const i18n = read('src/i18n.js');
    assert.match(i18n, /brenda 24 orësh/, 'Albanian still says something else');
    assert.match(i18n, /within 24 hours/, 'English still says something else');
    assert.match(i18n, /innerhalb von 24 Stunden/, 'German still says something else');
    assert.doesNotMatch(i18n, /14 ditësh|within 14 days|14 Tagen/, 'a 14-day promise survived the change');
  });
});

/**
 * The mark must survive without its stylesheet.
 *
 * Its colours used to live only in CSS (`stroke: var(--mark-ink)`), so anywhere
 * the rule did not apply — a stale cached stylesheet, a PDF, an email, a page
 * whose :root variables were overridden — the ridge had no stroke and vanished,
 * leaving the crossbar alone: a single dark dash beside the wordmark. That is
 * exactly what a shop owner reported seeing.
 */
describe('brand: the mark stands on its own', () => {
  const readLayout = () => fs.readFileSync(path.join(__dirname, '..', 'src', 'views', 'layout.js'), 'utf8');

  test('both paths carry their colour as a presentation attribute', () => {
    const source = readLayout();
    const mark = source.slice(source.indexOf('MARK_TEMPLATE'), source.indexOf('</svg>`;', source.indexOf('MARK_TEMPLATE')));
    assert.match(mark, /<path[^>]*stroke="#[0-9a-fA-F]{3,8}"/, 'the ridge has no stroke of its own');
    assert.match(mark, /<rect[^>]*fill="#[0-9a-fA-F]{3,8}"/, 'the crossbar has no fill of its own');
  });

  test('the stylesheet keeps a fallback colour for both', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'site.css'), 'utf8');
    assert.match(css, /stroke:\s*var\(--mark-ink,\s*#[0-9a-fA-F]{3,8}\)/, 'no fallback stroke');
    assert.match(css, /fill:\s*var\(--mark-accent,\s*#[0-9a-fA-F]{3,8}\)/, 'no fallback fill');
  });

  test('the wordmark accent is the mark accent, not a second blue', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'site.css'), 'utf8');
    const rule = /\.brand-name em \{[^}]*\}/.exec(css);
    assert.ok(rule, '.brand-name em rule is missing');
    assert.match(rule[0], /--mark-accent/, 'the wordmark uses a colour that is not the mark accent');
  });

  test('the served page carries the colours inline', async () => {
    const { createApp } = require('../src/app');
    const app = createApp();
    const server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const html = await (await fetch(`${base}/`)).text();
      const svg = html.slice(html.indexOf('brand-mark-svg'), html.indexOf('</svg>', html.indexOf('brand-mark-svg')));
      assert.match(svg, /stroke="#[0-9a-fA-F]{3,8}"/, 'the served mark has no inline stroke');
      assert.match(svg, /fill="#[0-9a-fA-F]{3,8}"/, 'the served crossbar has no inline fill');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
