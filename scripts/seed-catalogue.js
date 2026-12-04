'use strict';

/**
 * Deterministic catalogue & media bootstrapper (`scripts/seed-catalogue.js`).
 *
 * `data/store.json` and `uploads/` are git-ignored runtime state, whereas the
 * repository commits the verified 235-product static export (`cloudflare/`) and
 * the `legacy/` archive + root redirect stubs.
 *
 * On a fresh clone, container boot, or CI run, this script reconstructs the
 * exact 235-product SharriTech catalogue, 19 categories, verified Komoran/Drenas
 * shop settings, legacy URL mappings, and 850 processed cutout WebP images so
 * the dynamic Node/SQLite app has the complete real catalogue out of the box.
 *
 * Usage:
 *   node scripts/seed-catalogue.js            # dry run
 *   node scripts/seed-catalogue.js --apply    # write store + copy uploads if empty
 *   node scripts/seed-catalogue.js --force    # overwrite catalogue & settings
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
process.env.DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
process.env.UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(ROOT, 'uploads');

const config = require('../src/config');
const db = require('../src/db');

const CATEGORY_DEFS = [
  { id: 'cat_tv', slug: 'tv', name: 'Televizorë', nameEn: 'Televisions', nameDe: 'Fernseher', icon: 'tv', order: 0 },
  { id: 'cat_frigorifer', slug: 'frigorifer', name: 'Frigoriferë', nameEn: 'Refrigerators', nameDe: 'Kühlschränke', icon: 'snowflake', order: 1 },
  { id: 'cat_frizat', slug: 'frizat', name: 'Frizera', nameEn: 'Freezers', nameDe: 'Gefriertruhen', icon: 'snowflake', order: 2 },
  { id: 'cat_lavatriqe', slug: 'lavatriqe', name: 'Lavatriçe', nameEn: 'Washing machines', nameDe: 'Waschmaschinen', icon: 'box', order: 3 },
  { id: 'cat_enelarese', slug: 'enelarese', name: 'Enëlarëse', nameEn: 'Dishwashers', nameDe: 'Geschirrspüler', icon: 'grid', order: 4 },
  { id: 'cat_shporet', slug: 'shporet', name: 'Shporet', nameEn: 'Cookers', nameDe: 'Herde', icon: 'flame', order: 5 },
  { id: 'cat_thithese', slug: 'thithese', name: 'Thithëse', nameEn: 'Extractor hoods', nameDe: 'Dunstabzugshauben', icon: 'wind', order: 6 },
  { id: 'cat_bojler', slug: 'bojler', name: 'Bojlerë', nameEn: 'Water heaters', nameDe: 'Warmwasserbereiter', icon: 'droplet', order: 7 },
  { id: 'cat_klima', slug: 'klima', name: 'Klima', nameEn: 'Air conditioners', nameDe: 'Klimaanlagen', icon: 'fan', order: 8 },
  { id: 'cat_mikroval', slug: 'mikroval', name: 'Mikrovalë', nameEn: 'Microwaves', nameDe: 'Mikrowellen', icon: 'box', order: 9 },
  { id: 'cat_telefon', slug: 'telefon', name: 'Telefona', nameEn: 'Phones', nameDe: 'Telefone', icon: 'mobile', order: 10 },
  { id: 'cat_tablet', slug: 'tablet', name: 'Tablets', nameEn: 'Tablets', nameDe: 'Tablets', icon: 'tablet', order: 11 },
  { id: 'cat_trotinet', slug: 'trotinet', name: 'Trotinet', nameEn: 'Scooters', nameDe: 'Scooter', icon: 'bike', order: 12 },
  { id: 'cat_kositese', slug: 'kositese', name: 'Kositese', nameEn: 'Lawn mowers', nameDe: 'Rasenmäher', icon: 'scissors', order: 13 },
  { id: 'cat_pllaka', slug: 'pllaka', name: 'Pllaka', nameEn: 'Hobs', nameDe: 'Kochfelder', icon: 'grid', order: 14 },
  { id: 'cat_smartwatch', slug: 'smartwatch', name: 'Smartwatch', nameEn: 'Smartwatches', nameDe: 'Smartwatches', icon: 'watch', order: 15 },
  { id: 'cat_furra', slug: 'furra', name: 'Furra', nameEn: 'Ovens', nameDe: 'Backöfen', icon: 'flame', order: 16 },
  { id: 'cat_aspirator', slug: 'aspirator', name: 'Aspiratorë', nameEn: 'Vacuum cleaners', nameDe: 'Staubsauger', icon: 'wind', order: 17 },
  { id: 'cat_aparatuji', slug: 'aparatuji', name: 'Aparat uji', nameEn: 'Water dispensers', nameDe: 'Wasserspender', icon: 'droplet', order: 18 },
];

// Normalize category display names back to sq canonical
CATEGORY_DEFS.find((c) => c.slug === 'tablet').name = 'Tablet';

function decodeHtml(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .trim();
}

function parseEuroPrice(text) {
  if (!text) return null;
  const cleaned = decodeHtml(text)
    .replace(/[^\d.,]/g, '')
    .replace(/\.(?=\d{3}\b)/g, '')
    .replace(',', '.');
  const num = Number.parseFloat(cleaned);
  return Number.isFinite(num) ? Math.round(num * 100) / 100 : null;
}

function collectLegacyMap() {
  const slugToLegacy = new Map();
  const legacyDir = path.join(ROOT, 'legacy');
  if (!fs.existsSync(legacyDir)) return slugToLegacy;
  const legacyFiles = fs.readdirSync(legacyDir).filter((f) => f.endsWith('.html'));
  for (const file of legacyFiles) {
    const stubPath = path.join(ROOT, file);
    if (!fs.existsSync(stubPath)) continue;
    const html = fs.readFileSync(stubPath, 'utf8');
    const m = html.match(/\/produkt\/([a-z0-9-]+)\.html/i);
    if (m && !slugToLegacy.has(m[1])) {
      slugToLegacy.set(m[1], file);
    }
  }
  return slugToLegacy;
}

function extractCatalogueFromExport() {
  const cfDir = path.join(ROOT, 'cloudflare');
  const prodDir = path.join(cfDir, 'produkt');
  if (!fs.existsSync(prodDir)) {
    throw new Error('cloudflare/produkt directory not found');
  }

  const now = '2026-01-15T10:00:00.000Z';
  const categoriesBySlug = new Map(
    CATEGORY_DEFS.map((c) => [
      c.slug,
      {
        ...c,
        sortOrder: c.order,
        description: '',
        parentId: null,
        image: '',
        createdAt: now,
        updatedAt: now,
      },
    ])
  );
  const categoriesByName = new Map();
  for (const cat of categoriesBySlug.values()) {
    categoriesByName.set(cat.name.toLowerCase(), cat);
    categoriesByName.set(cat.nameEn.toLowerCase(), cat);
    categoriesByName.set(cat.nameDe.toLowerCase(), cat);
  }

  // Featured slugs from cloudflare/index.html
  const featuredSlugs = new Set();
  const homePath = path.join(cfDir, 'index.html');
  if (fs.existsSync(homePath)) {
    const homeHtml = fs.readFileSync(homePath, 'utf8');
    const featSection = (homeHtml.match(/<section class="section section-alt">[\s\S]*?<\/section>/) || [])[0] || '';
    for (const m of featSection.matchAll(/href="\/produkt\/([a-z0-9-]+)\.html"/g)) {
      featuredSlugs.add(m[1]);
    }
  }

  const slugToLegacy = collectLegacyMap();
  const files = fs
    .readdirSync(prodDir)
    .filter((f) => f.endsWith('.html') && !f.endsWith('-en.html') && !f.endsWith('-de.html'))
    .sort();

  const products = [];
  files.forEach((file, idx) => {
    const slug = file.replace(/\.html$/, '');
    const sqHtml = fs.readFileSync(path.join(prodDir, file), 'utf8');
    const enPath = path.join(prodDir, `${slug}-en.html`);
    const dePath = path.join(prodDir, `${slug}-de.html`);
    const enHtml = fs.existsSync(enPath) ? fs.readFileSync(enPath, 'utf8') : '';
    const deHtml = fs.existsSync(dePath) ? fs.readFileSync(dePath, 'utf8') : '';

    const ldRaw = (sqHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/) || [])[1];
    const ld = ldRaw ? JSON.parse(ldRaw.replace(/\\u003c/g, '<')) : {};

    const id =
      (sqHtml.match(/data-wish-toggle[\s\S]*?data-id="([^"]+)"/) || [])[1] ||
      `prd_${slug.slice(0, 24)}`;
    const name = decodeHtml((sqHtml.match(/<div class="detail-info">[\s\S]*?<h1>([\s\S]*?)<\/h1>/) || [])[1] || ld.name || slug);
    const nameEn = enHtml
      ? decodeHtml((enHtml.match(/<div class="detail-info">[\s\S]*?<h1>([\s\S]*?)<\/h1>/) || [])[1] || '')
      : '';
    const nameDe = deHtml
      ? decodeHtml((deHtml.match(/<div class="detail-info">[\s\S]*?<h1>([\s\S]*?)<\/h1>/) || [])[1] || '')
      : '';

    const catSlugMatch = sqHtml.match(/<nav class="breadcrumb"[\s\S]*?href="\/kategoria\/([a-z0-9-]+)\.html"/);
    let category = catSlugMatch ? categoriesBySlug.get(catSlugMatch[1]) : null;
    if (!category && ld.category) {
      category = categoriesByName.get(String(ld.category).toLowerCase()) || null;
    }

    const brand =
      decodeHtml((sqHtml.match(/data-brand="([^"]*)"/) || [])[1]) ||
      (ld.brand && ld.brand.name) ||
      '';
    const warranty = decodeHtml((sqHtml.match(/data-warranty="([^"]*)"/) || [])[1] || '');
    const barcode =
      decodeHtml((sqHtml.match(/data-barcode="([^"]*)"/) || [])[1]) ||
      ld.gtin13 ||
      ld.sku ||
      '';
    const stockAttr = (sqHtml.match(/data-stock="([^"]*)"/) || [])[1];
    const stock = ['in', 'low', 'out'].includes(stockAttr)
      ? stockAttr
      : ld.offers && /OutOfStock/i.test(ld.offers.availability || '')
      ? 'out'
      : 'in';

    const price =
      ld.offers && typeof ld.offers.price === 'number'
        ? ld.offers.price
        : parseEuroPrice((sqHtml.match(/<div class="price-block">[\s\S]*?<span class="price">([^<]+)<\/span>/) || [])[1]);
    const oldPrice = parseEuroPrice(
      (sqHtml.match(/<div class="price-block">[\s\S]*?<span class="price-old">([^<]+)<\/span>/) || [])[1]
    );

    // Collect images: thumbnails if multi-image, otherwise JSON-LD / main gallery image
    const thumbImgs = [...sqHtml.matchAll(/data-thumb="([^"]+)"/g)].map((m) =>
      m[1].replace(/^\/media\//, '/uploads/')
    );
    const ldImgs = Array.isArray(ld.image)
      ? ld.image.map((src) => String(src).replace(/^\/media\//, '/uploads/'))
      : [];
    const mainImg = (sqHtml.match(/<img src="([^"]+)"[^>]*data-gallery-image>/) || [])[1];
    const images = thumbImgs.length
      ? thumbImgs
      : ldImgs.length
      ? ldImgs
      : mainImg
      ? [mainImg.replace(/^\/media\//, '/uploads/')]
      : [];

    // Description from panel-desc (unless it's the empty fallback)
    const descPanel = (sqHtml.match(/id="panel-desc"[\s\S]*?<p class="pd-text([^"]*)">([\s\S]*?)<\/p>/) || []);
    const description =
      descPanel[1] && descPanel[1].includes('muted') ? '' : decodeHtml(descPanel[2] || '');

    // Specs from spec-table-wide (excluding standard footer rows Barkodi / Gjendja / Garancioni)
    const specs = [];
    const specBlock = (sqHtml.match(/<table class="spec-table spec-table-wide">([\s\S]*?)<\/table>/) || [])[1] || '';
    for (const row of specBlock.matchAll(/<tr><th>([\s\S]*?)<\/th><td[^>]*>([\s\S]*?)<\/td><\/tr>/g)) {
      const label = decodeHtml(row[1].replace(/<[^>]+>/g, ''));
      const value = decodeHtml(row[2].replace(/<[^>]+>/g, ''));
      if (['Barkodi', 'Gjendja', 'Garancioni'].includes(label)) continue;
      if (label && value) specs.push({ label, value });
    }

    const itemDate = new Date(Date.parse(now) + idx * 1000).toISOString();
    products.push({
      id,
      slug,
      name,
      nameEn: nameEn && nameEn !== name ? nameEn : '',
      nameDe: nameDe && nameDe !== name ? nameDe : '',
      brand,
      categoryId: category ? category.id : null,
      price: price ?? null,
      oldPrice: oldPrice && price && oldPrice > price ? oldPrice : null,
      currency: 'EUR',
      warranty,
      barcode,
      sku: barcode || '',
      condition: 'new',
      description,
      specs,
      images,
      spin: [],
      stock,
      stockQty: stock === 'out' ? 0 : stock === 'low' ? 2 : 12,
      lowStockThreshold: 3,
      featured: featuredSlugs.has(slug),
      hidden: false,
      legacyUrl: slugToLegacy.get(slug) || '',
      createdAt: itemDate,
      updatedAt: itemDate,
    });
  });

  const verifiedSettings = {
    brandName: 'SharriTech',
    tagline: 'Elektronikë & Pajisje Shtëpiake',
    phone: '+383 45 589 330',
    whatsapp: '38345589330',
    email: 'sharritech@outlook.com',
    address: 'Komoran, Drenas 13050, Kosovë',
    hours: '06:00–23:00, çdo ditë',
    locations: [
      {
        name: 'Nazmi Gashi',
        address: 'Drenas, Komoran 13050',
        phone: '+383 45 589 330',
        hours: '06:00–23:00, çdo ditë',
        lat: 42.6294,
        lng: 20.8943,
      },
      {
        name: 'Drenas (M9)',
        address: 'Rr. M9, Komoran, Drenas 13000',
        phone: '+383 45 589 330',
        hours: '06:00–23:00, çdo ditë',
        lat: 42.6235,
        lng: 20.901,
      },
    ],
    instagram: '',
    facebook: '',
    heroBadge: 'SharriTech · Kosovë',
    statsYears: 10,
    aboutSq:
      'SharriTech është dyqan i pajisjeve elektronike dhe shtëpiake. Ofrojmë marka kryesore, garanci zyrtare dhe këshillim të sinqertë për të zgjedhur produktin e duhur.\n\nQëllimi ynë është i thjeshtë: çmim i drejtë, shërbim i shpejtë dhe besim afatgjatë.',
    aboutEn:
      'SharriTech is an electronics and home-appliance store in Kosovo. We stock leading brands with official warranty and straightforward advice.\n\nOur goal is simple: fair pricing, fast service and long-term trust.',
    aboutDe:
      'SharriTech ist ein Fachgeschäft für Elektronik und Haushaltsgeräte im Kosovo. Wir führen führende Marken mit offizieller Garantie und ehrlicher Beratung.\n\nUnser Ziel ist einfach: faire Preise, schneller Service und langfristiges Vertrauen.',
    defaultLocale: 'sq',
    cookieNotice: true,
    branchHelper: true,
    announcement: true,
  };

  return {
    categories: [...categoriesBySlug.values()],
    products,
    settings: verifiedSettings,
  };
}

function syncUploads() {
  const srcDir = path.join(ROOT, 'cloudflare', 'uploads');
  if (!fs.existsSync(srcDir)) return 0;
  fs.mkdirSync(config.uploadDir, { recursive: true });
  let copied = 0;
  for (const entry of fs.readdirSync(srcDir)) {
    if (entry === '.gitkeep') continue;
    const target = path.join(config.uploadDir, entry);
    if (!fs.existsSync(target)) {
      fs.copyFileSync(path.join(srcDir, entry), target);
      copied += 1;
    }
  }
  return copied;
}

async function seedIfEmpty({ apply = false, force = false } = {}) {
  const current = db.read();
  const hasProducts = Array.isArray(current.products) && current.products.length > 0;

  if (hasProducts && !force) {
    const copied = apply ? syncUploads() : 0;
    return { skipped: true, products: current.products.length, categories: current.categories.length, copied };
  }

  const extracted = extractCatalogueFromExport();
  if (!apply && !force) {
    return {
      dryRun: true,
      products: extracted.products.length,
      categories: extracted.categories.length,
      withLegacyUrl: extracted.products.filter((p) => p.legacyUrl).length,
      featured: extracted.products.filter((p) => p.featured).length,
    };
  }

  const copied = syncUploads();
  await db.mutate((state) => {
    state.categories = extracted.categories;
    state.products = extracted.products;
    state.settings = { ...state.settings, ...extracted.settings };
  });

  return {
    seeded: true,
    products: extracted.products.length,
    categories: extracted.categories.length,
    copied,
  };
}

if (require.main === module) {
  const apply = process.argv.includes('--apply');
  const force = process.argv.includes('--force');
  seedIfEmpty({ apply, force })
    .then((result) => {
      console.log('Seed catalogue result:', result);
    })
    .catch((err) => {
      console.error('Seed catalogue failed:', err);
      process.exit(1);
    });
}

module.exports = { extractCatalogueFromExport, syncUploads, seedIfEmpty };
