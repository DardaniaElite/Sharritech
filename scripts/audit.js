'use strict';

/**
 * Site auditor. Boots the app in-process, crawls it like a browser, and checks:
 *   1. every route/status
 *   2. every internal <a href> (broken-link check)
 *   3. every <img src> (missing-asset check) + file size budget
 *   4. duplicate <id> attributes
 *   5. missing alt text
 *   6. missing <title> / meta description
 *   7. mixed content / external resources
 *   8. headings: exactly one <h1> per page
 *
 * Exits non-zero when a blocking problem is found, so it can gate a deploy.
 */

const path = require('path');
const fs = require('fs');

process.env.DATA_DIR = process.env.DATA_DIR || 'data';
// The auditor is a crawler: it fetches over a thousand URLs in a few seconds,
// which is exactly what the per-IP rate limiter exists to stop. It is a local,
// first-party process, so it turns the limiter off rather than fighting it.
process.env.RATE_LIMIT = 'false';
// …and it prints its own report, so keep the request log out of stdout.
process.env.LOG_LEVEL = 'error';
process.env.LOG_DIR = '';

const { createApp } = require('../src/app');
const db = require('../src/db');

const PORT = 4321;
const BASE = `http://127.0.0.1:${PORT}`;

const issues = { error: [], warn: [] };
const add = (level, message) => issues[level].push(message);

async function fetchOk(url) {
  const response = await fetch(url, { redirect: 'manual' });
  return response;
}

function extract(html, regex) {
  const out = [];
  let match;
  while ((match = regex.exec(html)) !== null) out.push(match[1]);
  return out;
}


/* ------------------------------------------------------------------ main */

async function main() {
  const store = db.read();
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(PORT, '127.0.0.1', () => resolve(s));
  });

  const pages = new Map(); // url -> html
  const queue = ['/', '/produkte', '/kontakt', '/rreth-nesh'];
  for (const cat of store.categories) queue.push(`/kategoria/${cat.slug}`);
  for (const product of store.products) queue.push(`/produkt/${product.slug}`);
  for (const lang of ['en', 'de']) {
    queue.push(`/?lang=${lang}`, `/produkte?lang=${lang}`, `/kontakt?lang=${lang}`);
  }

  const seen = new Set();
  const external = new Set();

  for (const url of queue) {
    if (seen.has(url)) continue;
    seen.add(url);
    const response = await fetchOk(BASE + url);
    if (response.status !== 200) {
      add('error', `${url} -> HTTP ${response.status}`);
      continue;
    }
    const html = await response.text();
    pages.set(url, html);
  }

  // Every legacy page must 301 somewhere useful: no dead URLs in search results.
  const legacyDir = path.join(__dirname, '..', 'legacy');
  const legacyPages = fs.existsSync(legacyDir)
    ? fs.readdirSync(legacyDir).filter((file) => file.endsWith('.html'))
    : [];
  let redirected = 0;
  for (const file of legacyPages) {
    const response = await fetchOk(`${BASE}/${file}`);
    const location = response.headers.get('location') || '';
    if (![301, 302, 303, 308].includes(response.status)) {
      add('error', `legacy page not redirected: /${file} -> HTTP ${response.status}`);
      continue;
    }
    // The redirect target must itself resolve.
    const target = new URL(location, BASE).pathname;
    const check = await fetchOk(BASE + target);
    if (check.status >= 400) {
      add('error', `legacy redirect target broken: /${file} -> ${target} (HTTP ${check.status})`);
    } else {
      redirected += 1;
    }
  }
  console.log(`Legacy pages redirected and resolving: ${redirected}/${legacyPages.length}`);

  // -------- per-page structural checks
  for (const [url, html] of pages) {
    // <title>
    if (!/<title>[^<]{3,}<\/title>/.test(html)) add('error', `${url}: missing or empty <title>`);
    // meta description
    if (!/<meta name="description" content="[^"]{10,}"/.test(html)) {
      add('warn', `${url}: missing meta description`);
    }
    // single h1
    const h1s = extract(html, /<h1[^>]*>/g);
    if (h1s.length !== 1) add('error', `${url}: has ${h1s.length} <h1> elements`);
    // heading order: no h3 before h2 on the page
    const headings = extract(html, /<h([1-6])[\s>]/g).map(Number);
    let last = 1;
    for (const level of headings) {
      if (level - last > 1 && level > 2) {
        add('warn', `${url}: heading jumps from h${last} to h${level}`);
        break;
      }
      last = level;
    }
    // duplicate ids
    const ids = extract(html, /\sid="([^"]+)"/g);
    const dupes = ids.filter((id, index) => ids.indexOf(id) !== index);
    if (dupes.length) add('error', `${url}: duplicate id(s) ${[...new Set(dupes)].join(', ')}`);

    // images: src present, alt present, file exists
    const imgs = [...html.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
    for (const tag of imgs) {
      const src = (tag.match(/\ssrc="([^"]+)"/) || [])[1];
      if (!src) {
        add('error', `${url}: <img> without src`);
        continue;
      }
      if (!/\salt="[^"]*"/.test(tag)) add('error', `${url}: <img src="${src}"> missing alt`);
      if (src.startsWith('/uploads/')) {
        const file = path.join(__dirname, '..', 'uploads', path.basename(src));
        if (!fs.existsSync(file)) {
          add('error', `${url}: missing image file ${src}`);
        } else {
          const size = fs.statSync(file).size;
          if (size > 600 * 1024) add('warn', `${url}: large image ${src} (${Math.round(size / 1024)} kB)`);
        }
      }
    }

    /* Scripts, photos and stylesheets must be local. A self-referencing
       absolute URL is not "external" — canonical and og:url are rendered as
       absolute addresses on purpose, and they are the page's own address. */
    for (const src of extract(html, /<(?:script|img|source)[^>]+\ssrc="(https?:\/\/[^"]+)"/g)) {
      if (!src.startsWith(BASE)) external.add(src);
    }
    for (const tag of html.match(/<link\b[^>]*>/g) || []) {
      if (!/rel="stylesheet"/.test(tag)) continue;
      const href = tag.match(/\shref="(https?:\/\/[^"]+)"/);
      if (href && !href[1].startsWith(BASE)) external.add(href[1]);
    }
    if (/src="http:\/\//.test(html)) add('error', `${url}: insecure http:// resource (mixed content)`);
  }

  if (external.size) {
    for (const url of external) add('warn', `external resource loaded: ${url}`);
  }

  // -------- link crawl (internal links found on rendered pages)
  const internal = new Set();
  for (const [url, html] of pages) {
    for (const href of extract(html, /<a\b[^>]+href="([^"]+)"/g)) {
      if (href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) continue;
      if (/^https?:\/\//.test(href)) {
        /* Known, deliberate outbound links. A maps link is how a visitor gets
           directions to a branch, so it belongs on the contact page even though
           it leaves the site. */
        const allowed = ['wa.me', 'instagram', 'facebook', 'google.com/maps'];
        if (!href.startsWith(BASE) && !allowed.some((host) => href.includes(host))) {
          add('warn', `${url}: external link ${href}`);
        }
        continue;
      }
      if (!href.startsWith('/')) {
        add('error', `${url}: relative link "${href}" (should be absolute)`);
        continue;
      }
      internal.add(href.split('#')[0]);
    }
  }

  for (const href of internal) {
    if (!href) continue;
    if (pages.has(href)) continue;
    const response = await fetchOk(BASE + href);
    if (response.status >= 400) add('error', `broken internal link: ${href} (HTTP ${response.status})`);
  }

  // -------- assets referenced by CSS
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'site.css'), 'utf8');
  for (const url of extract(css, /url\((['"]?)([^)'"]+)\1\)/g)) {
    if (url.startsWith('data:') || /^https?:/.test(url)) continue;
    const file = path.join(__dirname, '..', 'public', 'css', url.replace(/^\//, ''));
    if (!fs.existsSync(file)) add('warn', `css references missing asset ${url}`);
  }

  // -------- summary
  server.close();

  console.log(`\nAudited ${pages.size} pages, ${internal.size} unique internal links.\n`);
  if (issues.error.length) {
    console.log(`ERRORS (${issues.error.length}):`);
    issues.error.slice(0, 60).forEach((line) => console.log('  ✖ ' + line));
    if (issues.error.length > 60) console.log(`  … and ${issues.error.length - 60} more`);
  }
  if (issues.warn.length) {
    const unique = [...new Set(issues.warn)];
    console.log(`\nWARNINGS (${unique.length}):`);
    unique.slice(0, 40).forEach((line) => console.log('  ⚠ ' + line));
    if (unique.length > 40) console.log(`  … and ${unique.length - 40} more`);
  }
  if (!issues.error.length && !issues.warn.length) console.log('No issues found. ✓');

  console.log(
    `\nResult: ${issues.error.length} error(s), ${new Set(issues.warn).size} warning(s)\n`
  );
  process.exit(issues.error.length ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
