// Dev helper: render sample pages to disk so external validators can inspect them.
process.env.DATA_DIR = process.env.DATA_DIR || 'data';
const fs = require('fs');
const path = require('path');
const { createApp } = require('../src/app');
const db = require('../src/db');
const outDir = process.argv[2] || '/tmp/pages';
const app = createApp();
const server = app.listen(4399, '127.0.0.1', async () => {
  const store = db.read();
  const urls = ['/', '/produkte', '/kontakt', '/rreth-nesh', '/kategoria/tv', '/kategoria/furra',
    `/produkt/${store.products[0].slug}`,
    `/produkt/${(store.products.find((p) => p.specs.length) || store.products[0]).slug}`,
    '/?lang=en', '/?lang=de', '/produkte?sort=priceAsc', '/produkte?q=vivax&lang=en'];
  fs.mkdirSync(outDir, { recursive: true });
  let i = 0;
  for (const url of urls) {
    const res = await fetch(`http://127.0.0.1:4399${url}`);
    fs.writeFileSync(path.join(outDir, `p${String(i++).padStart(2, '0')}.html`), await res.text());
  }
  console.log(`wrote ${i} pages to ${outDir}`);
  server.close();
});
