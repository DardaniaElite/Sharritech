'use strict';

/**
 * Render a representative set of pages to disk so a validator can inspect them.
 *
 *   node scripts/dump-pages.js [outDir]
 *   npm run test:html        # this, then html-validate
 *
 * Covers the storefront in all three languages, a product page, a category,
 * the contact page, and the admin login — the pages most likely to break when a
 * template changes.
 */

const fs = require('fs');
const path = require('path');

// This script prints its own summary; keep the request log out of it, and do
// not let the render loop trip the rate limiter.
process.env.LOG_LEVEL = process.env.LOG_LEVEL || 'error';
process.env.RATE_LIMIT = 'false';

const { createApp } = require('../src/app');
const db = require('../src/db');
const config = require('../src/config');

const outDir = process.argv[2] || '/tmp/sharritech-pages';

async function main() {
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const store = db.read();

  const urls = [
    '/',
    '/produkte',
    '/kontakt',
    '/rreth-nesh',
    '/?lang=en',
    '/?lang=de',
    '/produkte?sort=priceAsc',
    '/produkte?q=vivax&lang=en',
    '/produkte?page=2',
    '/admin/login',
    '/nuk-ekziston-kjo-faqe',
  ];
  if (store.categories[0]) urls.push(`/kategoria/${store.categories[0].slug}`);
  if (store.products[0]) urls.push(`/produkt/${store.products[0].slug}`);
  const withSpecs = store.products.find((p) => (p.specs || []).length);
  if (withSpecs) urls.push(`/produkt/${withSpecs.slug}`);

  fs.mkdirSync(outDir, { recursive: true });
  let index = 0;
  for (const url of urls) {
    const res = await fetch(base + url);
    const html = await res.text();
    const file = path.join(outDir, `page-${String(index).padStart(2, '0')}.html`);
    fs.writeFileSync(file, html);
    index += 1;
  }

  server.close();
  console.log(`\nWrote ${index} page(s) to ${outDir}`);
  console.log(`Validate with: npx html-validate "${outDir}/*.html"\n`);
  if (config.env !== 'test') process.exitCode = 0;
}

main().catch((err) => {
  console.error('✖ Could not render pages:', err.message);
  process.exitCode = 1;
});
