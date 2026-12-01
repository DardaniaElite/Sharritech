'use strict';

/**
 * One-time importer: turns the hand-made static pages (265 HTML files, each one
 * a product) into structured catalogue data.
 *
 *   node scripts/migrate-legacy.js            # dry run, prints a summary
 *   node scripts/migrate-legacy.js --apply    # writes into data/store.json
 *
 * It is idempotent: products are matched by legacyUrl / barcode and skipped if
 * already imported, so you can run it again after adding files.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
process.env.DATA_DIR = process.env.DATA_DIR || 'data';

const db = require('../src/db');

const APPLY = process.argv.includes('--apply');

/* ------------------------------------------------------------ categories */

// Legacy page -> category metadata. Order matters: first match wins.
const CATEGORY_PAGES = [
  { slug: 'tv', name: 'Televizorë', nameEn: 'Televisions', nameDe: 'Fernseher', icon: 'fa-tv', file: 'TV.html' },
  { slug: 'frigorifer', name: 'Frigoriferë', nameEn: 'Refrigerators', nameDe: 'Kühlschränke', icon: 'fa-snowflake', file: 'Frigorifer.html' },
  { slug: 'frizat', name: 'Frizera', nameEn: 'Freezers', nameDe: 'Gefriertruhen', icon: 'fa-icicles', file: 'frizat.html' },
  { slug: 'lavatriqe', name: 'Lavatriçe', nameEn: 'Washing machines', nameDe: 'Waschmaschinen', icon: 'fa-soap', file: 'lavatriqe.html' },
  { slug: 'enelarese', name: 'Enëlarëse', nameEn: 'Dishwashers', nameDe: 'Geschirrspüler', icon: 'fa-utensils', file: 'enelarese.html' },
  { slug: 'shporet', name: 'Shporet', nameEn: 'Cookers', nameDe: 'Herde', icon: 'fa-fire', file: 'Shporetelektrik.html' },
  { slug: 'thithese', name: 'Thithëse', nameEn: 'Extractor hoods', nameDe: 'Dunstabzugshauben', icon: 'fa-wind', file: 'thithese.html' },
  { slug: 'bojler', name: 'Bojlerë', nameEn: 'Water heaters', nameDe: 'Warmwasserbereiter', icon: 'fa-tint', file: 'bojler.html' },
  { slug: 'klima', name: 'Klima', nameEn: 'Air conditioners', nameDe: 'Klimaanlagen', icon: 'fa-fan', file: 'klima.html' },
  { slug: 'mikroval', name: 'Mikrovalë', nameEn: 'Microwaves', nameDe: 'Mikrowellen', icon: 'fa-square-poll-vertical', file: 'mikroval.html' },
  { slug: 'telefon', name: 'Telefona', nameEn: 'Phones', nameDe: 'Telefone', icon: 'fa-mobile-screen', file: 'telefon.html' },
  { slug: 'tablet', name: 'Tablet', nameEn: 'Tablets', nameDe: 'Tablets', icon: 'fa-tablet-screen-button', file: 'tablet.html' },
  { slug: 'trotinet', name: 'Trotinet', nameEn: 'Scooters', nameDe: 'Scooter', icon: 'fa-bicycle', file: 'trotinet.html' },
  { slug: 'kositese', name: 'Kositese', nameEn: 'Lawn mowers', nameDe: 'Rasenmäher', icon: 'fa-scissors', file: 'kositese.html' },
  { slug: 'pllaka', name: 'Pllaka', nameEn: 'Hobs', nameDe: 'Kochfelder', icon: 'fa-table-cells-large', file: 'pllaka.html' },
  { slug: 'smartwatch', name: 'Smartwatch', nameEn: 'Smartwatches', nameDe: 'Smartwatches', icon: 'fa-clock', file: 'smartwatch.html' },
  // These categories had no listing page on the old site; their products were
  // only reachable by direct link. `file` stays null so no listing is expected.
  { slug: 'furra', name: 'Furra', nameEn: 'Ovens', nameDe: 'Backöfen', icon: 'fa-fire-burner', file: null },
  { slug: 'aspirator', name: 'Aspiratorë', nameEn: 'Vacuum cleaners', nameDe: 'Staubsauger', icon: 'fa-broom', file: null },
  { slug: 'aparatuji', name: 'Aparat uji', nameEn: 'Water dispensers', nameDe: 'Wasserspender', icon: 'fa-glass-water', file: null },
];

// Prefix fallbacks for product files that don't appear in a category page.
const PREFIX_TO_CATEGORY = {
  tv: 'tv',
  frigo: 'frigorifer',
  frizi: 'frizat',
  lavatriqe: 'lavatriqe',
  enelarese: 'enelarese',
  shporet: 'shporet',
  thithese: 'thithese',
  bojler: 'bojler',
  klima: 'klima',
  mikro: 'mikroval',
  mikroval: 'mikroval',
  telefon: 'telefon',
  tablet: 'tablet',
  trotinet: 'trotinet',
  kositese: 'kositese',
  pllaka: 'pllaka',
  smartwatch: 'smartwatch',
  furra: 'furra',
  aspirator: 'aspirator',
  aparatuji: 'aparatuji',
};

const KNOWN_BRANDS = [
  'PHILIPS', 'SAMSUNG', 'LG', 'VIVAX', 'VOX', 'BOSCH', 'BEKO', 'GORENJE', 'MIELE',
  'WHIRLPOOL', 'ELECTROLUX', 'INDESIT', 'CANDY', 'SIEMENS', 'TESLA', 'HISENSE',
  'TCL', 'SONY', 'PANASONIC', 'SHARP', 'TOSHIBA', 'HAIER', 'MIDEA', 'ARÇELIK',
  'ARCELIK', 'GRUNDIG', 'AEG', 'XIAOMI', 'HUAWEI', 'APPLE', 'GORENJE', 'FOX',
  'MABE', 'KUPPERSBUSCH', 'FAVORIT', 'SEVERIN', 'SINBO', 'FAGOR', 'ORAVA',
];

/* ------------------------------------------------------------- utilities */

function stripTags(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeEntities(str) {
  return stripTags(str);
}

/**
 * Where a legacy page lives.
 *
 * The archive comes first: once the generated site is published at the
 * repository root, the root holds redirect stubs and rendered pages that share
 * filenames with the originals (TV.html, index.html). Reading those instead of
 * the archive silently produced a 10-product catalogue.
 */
function resolveLegacy(file) {
  for (const dir of [path.join(ROOT, 'legacy'), ROOT]) {
    const candidate = path.join(dir, file);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function parseCategoryCards(file) {
  if (!file) return [];
  const resolved = resolveLegacy(file);
  if (!resolved) return [];
  const html = fs.readFileSync(resolved, 'utf8');
  const cards = [];
  const cardRegex = /<div class="card">([\s\S]*?)<\/div>\s*<\/div>\s*<\/div>/gi;
  let match;
  while ((match = cardRegex.exec(html)) !== null) {
    const chunk = match[1];
    const href = (chunk.match(/href="([^"]+)"/i) || [])[1];
    const img = (chunk.match(/<img[^>]+src="([^"]+)"/i) || [])[1];
    const title = (chunk.match(/class="card-title"[^>]*>([\s\S]*?)<\/h3>/i) || [])[1];
    const price = (chunk.match(/class="card-price"[^>]*>([\s\S]*?)<\/span>/i) || [])[1];
    const warranty = (chunk.match(/Garancioni:\s*([^<]*)</i) || [])[1];
    if (href) {
      cards.push({
        href: href.trim(),
        img: img ? img.trim() : '',
        title: decodeEntities(title),
        price: decodeEntities(price),
        warranty: decodeEntities(warranty),
      });
    }
  }
  return cards;
}

function parseProductPage(file) {
  const full = resolveLegacy(file);
  if (!full) return null;
  const html = fs.readFileSync(full, 'utf8');

  const name = decodeEntities((html.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i) || [])[1]);
  // First <img> inside .product-image, falling back to the first image of the page.
  const imageBlock = (html.match(/class="product-image"[\s\S]*?<\/div>/i) || [])[0] || '';
  const image =
    (imageBlock.match(/<img[^>]+src="([^"]+)"/i) || [])[1] ||
    (html.match(/<img[^>]+src="([^"]+\.(?:jpe?g|png|webp|avif|gif))"/i) || [])[1] ||
    '';

  const listHtml = (html.match(/<div class="product-info"[\s\S]*?<ul>([\s\S]*?)<\/ul>/i) || [])[1] || '';
  const items = [];
  const liRegex = /<li>([\s\S]*?)<\/li>/gi;
  let li;
  while ((li = liRegex.exec(listHtml)) !== null) {
    const text = decodeEntities(li[1]);
    if (text) items.push(text);
  }

  const findItem = (label) => {
    const entry = items.find((text) => new RegExp(`^\\s*${label}`, 'i').test(text));
    if (!entry) return '';
    return entry.split(':').slice(1).join(':').trim();
  };

  const price = findItem('Cmimi|Çmimi') || decodeEntities((html.match(/class="price"[^>]*>([\s\S]*?)<\/span>/i) || [])[1]);
  const warranty = findItem('Garancioni');
  const barcode = findItem('Barkodi');

  const specs = items
    .filter((text) => !/^(Cmimi|Çmimi|Garancioni|Barkodi)\s*:/i.test(text.replace('Cmimi:', 'Cmimi:')))
    .map((text) => {
      const parts = text.split(/:\s*/);
      if (parts.length < 2) return null;
      return { label: parts[0].trim(), value: parts.slice(1).join(': ').trim() };
    })
    .filter(Boolean);

  const description = decodeEntities(
    (html.match(/class="description"[^>]*>([\s\S]*?)<\/(?:p|div)>/i) || [])[1]
  );

  return { name, image, price, warranty, barcode, specs, description, items };
}

function parsePrice(raw) {
  if (!raw) return null;
  const cleaned = String(raw).replace(/[^\d.,]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.');
  const value = Number.parseFloat(cleaned);
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : null;
}

function normalizeWarranty(raw) {
  if (!raw) return '';
  const text = String(raw).trim().replace(/\s+/g, ' ');
  const num = text.match(/(\d+)/);
  if (!num) return '';
  const n = Number.parseInt(num[1], 10);
  // "24" almost certainly means months; keep the human string either way.
  if (/vit|vjet|year/i.test(text)) return `${n} vite`;
  if (n <= 10) return `${n} vite`;
  if (n <= 24) return `${n} muaj`;
  return text;
}

function detectBrand(name) {
  const upper = String(name).toUpperCase();
  const hit = KNOWN_BRANDS.find((brand) => upper.includes(brand));
  if (hit) return hit === 'ARCELIK' ? 'ARÇELIK' : hit;
  return '';
}

function detectCategoryFromFile(file, categoryCards = {}) {
  const base = path.basename(file).replace(/\.html?$/i, '');
  for (const [prefix, slug] of Object.entries(PREFIX_TO_CATEGORY)) {
    if (base.toLowerCase().startsWith(prefix)) return slug;
  }
  // Fall back to which category page links to this file.
  for (const [slug, files] of Object.entries(categoryCards)) {
    if (files.has(file)) return slug;
  }
  return null;
}

async function legacyImageToUpload(imagePath) {
  if (!imagePath) return '';
  // Images live in various places: root, images/. We copy them into uploads/
  // so the new app has one predictable media directory.
  const relative = imagePath.replace(/^\.?\//, '');
  const candidates = [
    path.join(ROOT, relative),
    path.join(ROOT, 'images', path.basename(relative)),
    path.join(ROOT, 'legacy', relative),
    path.join(ROOT, 'legacy', 'images', path.basename(relative)),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      const ext = path.extname(candidate).toLowerCase() || '.jpg';
      const hash = crypto.createHash('sha1').update(relative).digest('hex').slice(0, 10);
      const targetName = `legacy-${hash}${ext}`;
      const uploadsDir = path.resolve(ROOT, process.env.UPLOAD_DIR || 'uploads');
      const target = path.join(uploadsDir, targetName);
      if (APPLY) {
        fs.mkdirSync(uploadsDir, { recursive: true });
        if (!fs.existsSync(target)) {
          // Run the photo through the same pipeline the admin upload uses, so an
          // imported shop has optimised WebP images and thumbnails rather than
          // the multi-megabyte originals from the old site.
          const result = await require('../src/image').optimizeBuffer(
            fs.readFileSync(candidate),
            `legacy-${hash}`
          );
          return result.path;
        }
      }
      return `/uploads/${targetName}`;
    }
  }
  return '';
}

/* ------------------------------------------------------------------- main */

function collect() {
  /**
   * The archive under legacy/ is the source of truth. The repository root is
   * only read when the archive does not exist yet (before the first repair),
   * because the root also holds the generated static site once it is published.
   */
  const archiveDir = path.join(ROOT, 'legacy');
  const archiveUsable =
    fs.existsSync(archiveDir) &&
    fs.readdirSync(archiveDir).some((file) => file.endsWith('.html'));
  const archives = archiveUsable ? [archiveDir] : [ROOT].filter((dir) => fs.existsSync(dir));
  const htmlFiles = [];
  for (const dir of archives) {
    for (const file of fs.readdirSync(dir)) {
      if (!file.toLowerCase().endsWith('.html')) continue;
      if (/^(index|kontakti)$/i.test(file.replace(/\.html$/i, ''))) continue;
      if (htmlFiles.includes(file)) continue; // root wins over the archive copy
      htmlFiles.push(file);
    }
  }

  /**
   * A page counts as a category listing only if it actually contains product
   * cards. The original site used some of these filenames for *product* pages
   * (/furra1.html, /aspirator1.html), which silently excluded three real
   * products from the import. Trust the markup, not the filename.
   */
  const hasCards = (file) => {
    const resolved = resolveLegacy(file);
    if (!resolved) return false;
    const html = fs.readFileSync(resolved, 'utf8');
    return (html.match(/class="card"/g) || []).length >= 2;
  };
  const categoryPageFiles = new Set(
    CATEGORY_PAGES.filter((c) => c.file && hasCards(c.file)).map((c) => c.file)
  );
  const categoryCards = {}; // slug -> Set(files)
  for (const category of CATEGORY_PAGES) {
    if (!category.file) continue; // category had no listing page on the old site
    const cards = parseCategoryCards(category.file);
    categoryCards[category.slug] = new Set(cards.map((card) => card.href));
  }

  // A "product page" is any page with a .product-detail block.
  const productFiles = htmlFiles.filter((file) => {
    const resolved = resolveLegacy(file);
    if (!resolved) return false;
    const html = fs.readFileSync(resolved, 'utf8');
    if (!html.includes('product-detail')) return false;
    // A listing page can also mention product-detail in inline script; keep it out
    // only when it genuinely renders cards *and* is declared as a category page.
    if (categoryPageFiles.has(file) && (html.match(/class="card"/g) || []).length >= 2) return false;
    return true;
  });

  const grouped = new Map(); // categorySlug -> card info list
  for (const file of productFiles) {
    const categorySlug = detectCategoryFromFile(file, categoryCards);
    const cardInfo = (categoryCards[categorySlug] || new Set()).has(file)
      ? null
      : null;
    if (!grouped.has(categorySlug || 'uncategorized')) grouped.set(categorySlug || 'uncategorized', []);
    grouped.get(categorySlug || 'uncategorized').push({ file, cardInfo });
  }

  return { productFiles, categoryCards };
}

function cardLookup(slug, file) {
  const category = CATEGORY_PAGES.find((c) => c.slug === slug);
  if (!category || !category.file) return null;
  const cards = parseCategoryCards(category.file);
  return cards.find((card) => card.href === file) || null;
}

async function main() {
  console.log(`\nSharriTech legacy importer — ${APPLY ? 'APPLY' : 'DRY RUN'}\n`);

  const { productFiles } = collect();
  console.log(`Found ${productFiles.length} product pages.`);

  const store = db.read();
  const existingLegacy = new Set(store.products.map((p) => p.legacyUrl).filter(Boolean));
  const existingBarcodes = new Set(store.products.map((p) => p.barcode).filter(Boolean));

  const categoriesToCreate = [];
  const productsToCreate = [];
  const skipped = [];
  const warnings = [];
  const usedSlugs = new Set(store.products.map((p) => p.slug));

  for (const category of CATEGORY_PAGES) {
    if (!store.categories.some((c) => c.slug === category.slug)) {
      categoriesToCreate.push({
        id: db.id('cat'),
        slug: category.slug,
        name: category.name,
        nameEn: category.nameEn,
        nameDe: category.nameDe,
        icon: category.icon,
        description: '',
        order: CATEGORY_PAGES.indexOf(category),
        createdAt: db.nowIso(),
      });
    }
  }

  const categoryBySlug = new Map();
  for (const category of store.categories) categoryBySlug.set(category.slug, category);
  for (const category of categoriesToCreate) categoryBySlug.set(category.slug, category);

  for (const file of productFiles) {
    if (existingLegacy.has(file)) {
      skipped.push(`${file} (already imported)`);
      continue;
    }
    const page = parseProductPage(file);
    if (!page || !page.name) {
      skipped.push(`${file} (no product name)`);
      continue;
    }

    const categorySlug = detectCategoryFromFile(file, {});
    const category = categorySlug ? categoryBySlug.get(categorySlug) : null;
    const card = cardLookup(categorySlug, file);

    const price = parsePrice(page.price || (card && card.price));
    const warranty = normalizeWarranty(page.warranty || (card && card.warranty));
    const name = page.name || (card && card.title) || file.replace(/\.html?$/i, '');
    const barcode = String(page.barcode || '').replace(/\D/g, '');

    // A barcode clash with a *different* name is a data-entry bug in the old
    // site, not a duplicate product — import it and report it instead of
    // silently dropping a real product.
    if (barcode && existingBarcodes.has(barcode)) {
      const clash = store.products.find((p) => p.barcode === barcode);
      const clashInBatch = productsToCreate.find((p) => p.barcode === barcode);
      const otherName = (clash && clash.name) || (clashInBatch && clashInBatch.name) || '';
      if (otherName && otherName.trim().toLowerCase() === name.trim().toLowerCase()) {
        skipped.push(`${file} (duplicate of "${otherName}")`);
        continue;
      }
      warnings.push(`${file}: barcode ${barcode} also used by "${otherName}" — please correct in admin`);
    }

    const image = await legacyImageToUpload(page.image || (card && card.img));

    productsToCreate.push({
      id: db.id('prd'),
      slug: db.uniqueSlug(name, usedSlugs, 'produkt'),
      name,
      nameEn: '',
      nameDe: '',
      brand: detectBrand(name),
      categoryId: category ? category.id : null,
      price,
      oldPrice: null,
      currency: 'EUR',
      warranty,
      barcode,
      description: page.description || '',
      specs: page.specs,
      images: image ? [image] : [],
      stock: 'in',
      featured: false,
      hidden: false,
      legacyUrl: file,
      createdAt: db.nowIso(),
      updatedAt: db.nowIso(),
    });
    usedSlugs.add(productsToCreate[productsToCreate.length - 1].slug);
    if (barcode) existingBarcodes.add(barcode);
  }

  console.log(`Categories: ${categoriesToCreate.length} new, ${store.categories.length} existing`);
  console.log(`Products  : ${productsToCreate.length} new, ${skipped.length} skipped`);
  if (skipped.length) {
    console.log('\nSkipped:');
    for (const line of skipped.slice(0, 20)) console.log(`  - ${line}`);
    if (skipped.length > 20) console.log(`  … and ${skipped.length - 20} more`);
  }

  const byCategory = {};
  for (const product of productsToCreate) {
    const key = product.categoryId
      ? [...categoryBySlug.values()].find((c) => c.id === product.categoryId)?.slug
      : 'uncategorized';
    byCategory[key] = (byCategory[key] || 0) + 1;
  }
  console.log('\nBy category:');
  for (const [slug, count] of Object.entries(byCategory).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${String(count).padStart(4)}  ${slug}`);
  }

  if (warnings.length) {
    console.log('\nWarnings (imported but need a human look):');
    for (const line of warnings) console.log(`  ! ${line}`);
  }

  const missingImage = productsToCreate.filter((p) => !p.images.length).length;
  const missingPrice = productsToCreate.filter((p) => p.price === null).length;
  if (missingImage) console.log(`\n⚠ ${missingImage} products without an image`);
  if (missingPrice) console.log(`⚠ ${missingPrice} products without a price`);

  if (!APPLY) {
    console.log('\nDry run — nothing written. Re-run with --apply to import.');
    return;
  }

  await db.mutate((s) => {
    s.categories.push(...categoriesToCreate);
    s.products.push(...productsToCreate);
    db.logAudit(s, 'system', 'legacy.import', `${productsToCreate.length} products, ${categoriesToCreate.length} categories`);
  });

  /**
   * Tidy up straight after importing.
   *
   * The old site contains placeholder pages ("Produkt", "FURRË MONTUESE" with no
   * data) that would show up as empty cards. Remove those. A page that has a real
   * name but no price is *not* junk — it is hidden from the storefront so the
   * owner can finish it rather than discovering it missing.
   */
  await db.mutate((s) => {
    const isPlaceholder = (p) => {
      const name = String(p.name || '').trim();
      if (/^produkt$/i.test(name)) return true;          // literal placeholder page
      if (!p.images.length && !p.price) return true;     // no photo and no price
      // A generic name with no model number and no price is an unfinished page,
      // e.g. "FURRË MONTUESE". Anything with a model ("… VIVAX BO-658FXHTD") is real.
      if (!p.price && !/\d/.test(name)) return true;
      return false;
    };

    const removed = [];
    s.products = s.products.filter((p) => {
      if (isPlaceholder(p)) {
        removed.push(p.name);
        return false;
      }
      return true;
    });

    // Hide real products that still need a price so they are not sold at €0.
    const hidden = [];
    for (const p of s.products) {
      if (p.price === null || p.price === 0 || p.price === undefined) {
        if (p.visible !== false) {
          p.visible = false;
          hidden.push(p.name);
        }
      }
    }

    // Drop categories that ended up with no products at all.
    const used = new Set(s.products.map((p) => p.categoryId).filter(Boolean));
    const before = s.categories.length;
    s.categories = s.categories.filter((c) => used.has(c.id));
    const emptyCategories = before - s.categories.length;

    db.logAudit(
      s,
      'system',
      'legacy.cleanup',
      `${removed.length} placeholders removed, ${hidden.length} hidden pending price, ${emptyCategories} empty categories removed`
    );

    if (removed.length) console.log(`\nRemoved ${removed.length} placeholder products`);
    if (hidden.length) console.log(`Hid ${hidden.length} products that still need a price:`);
    for (const name of hidden.slice(0, 10)) console.log(`  · ${name} — set a price in the admin panel to publish it`);
    if (emptyCategories) console.log(`Removed ${emptyCategories} empty categories`);
  });

  console.log(`\n✓ Imported into ${db.STORE_FILE}`);
  console.log('  Note: the phone/email placeholders still need to be set in Admin → Cilësimet.\n');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
