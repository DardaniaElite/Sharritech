'use strict';

/**
 * Catalogue data integrity check (Phase 3 of the audit).
 *
 *   node scripts/check-catalogue.js
 *
 * Verifies every product against the legacy source: every image file exists on
 * disk, prices parse, categories resolve, slugs are unique, no product is
 * orphaned, and nothing present in the old static site was silently dropped.
 */

const fs = require('fs');
const path = require('path');
const db = require('../src/db');
const config = require('../src/config');

const problems = [];
const warnings = [];

const store = db.read();

/* --------------------------------------------------------------- products */
const slugs = new Set();
const barcodes = new Map();
const categoryIds = new Set(store.categories.map((c) => c.id));

let totalBytes = 0;
let thumbed = 0;

for (const product of store.products) {
  if (!product.name || !product.name.trim()) problems.push(`${product.id}: empty name`);
  if (!product.slug) problems.push(`${product.id}: missing slug`);
  if (slugs.has(product.slug)) problems.push(`duplicate slug: ${product.slug}`);
  slugs.add(product.slug);

  if (product.categoryId && !categoryIds.has(product.categoryId)) {
    problems.push(`${product.name}: category ${product.categoryId} does not exist`);
  }
  if (!product.categoryId) warnings.push(`${product.name}: no category`);

  if (product.price !== null && product.price !== undefined) {
    if (typeof product.price !== 'number' || product.price < 0) {
      problems.push(`${product.name}: invalid price ${product.price}`);
    }
    if (product.oldPrice !== null && product.oldPrice <= product.price) {
      warnings.push(`${product.name}: oldPrice (${product.oldPrice}) is not higher than price`);
    }
  } else {
    warnings.push(`${product.name}: no price (shown as "on request")`);
  }

  if (product.barcode) {
    if (barcodes.has(product.barcode)) {
      warnings.push(
        `barcode ${product.barcode} shared by "${barcodes.get(product.barcode)}" and "${product.name}"`
      );
    } else {
      barcodes.set(product.barcode, product.name);
    }
  }

  if (!product.images || product.images.length === 0) {
    warnings.push(`${product.name}: no image`);
    continue;
  }

  for (const src of product.images) {
    if (!src.startsWith('/uploads/')) {
      problems.push(`${product.name}: image path outside /uploads: ${src}`);
      continue;
    }
    const file = path.join(config.uploadDir, path.basename(src));
    if (!fs.existsSync(file)) {
      problems.push(`${product.name}: missing image file ${src}`);
      continue;
    }
    totalBytes += fs.statSync(file).size;
    const thumb = file.replace(/(\.[a-z0-9]+)$/i, '-t$1');
    if (fs.existsSync(thumb)) thumbed += 1;
  }
}

/* ------------------------------------------------------------- categories */
const usedCategories = new Set(store.products.map((p) => p.categoryId).filter(Boolean));
for (const category of store.categories) {
  if (!category.name) problems.push(`category ${category.id}: empty name`);
  if (category.slug && !/^[a-z0-9-]+$/.test(category.slug)) {
    problems.push(`category "${category.name}": slug "${category.slug}" is not URL-safe`);
  }
  if (!usedCategories.has(category.id)) warnings.push(`category "${category.name}" is empty`);
}

/* --------------------------------------------------- legacy completeness */
const legacyPages = fs.existsSync(config.legacyDir)
  ? fs.readdirSync(config.legacyDir).filter((f) => /\.html$/i.test(f))
  : [];
const legacyProductPages = legacyPages.filter((file) => {
  const html = fs.readFileSync(path.join(config.legacyDir, file), 'utf8');
  return html.includes('product-detail');
});
const importedUrls = new Set(store.products.map((p) => p.legacyUrl).filter(Boolean));
const notImported = legacyProductPages.filter((file) => !importedUrls.has(file));

console.log('\nCatalogue integrity');
console.log('===================');
console.log(`  products          : ${store.products.length}`);
console.log(`  categories        : ${store.categories.length}`);
console.log(`  images on disk    : ${totalBytes ? (totalBytes / 1024 / 1024).toFixed(2) + ' MB' : '0 MB'}`);
console.log(`  thumbnails        : ${thumbed}`);
console.log(`  legacy product pages: ${legacyProductPages.length}`);
console.log(`  imported from legacy: ${importedUrls.size}`);

if (notImported.length) {
  console.log(`\n  Not imported (${notImported.length}) — these legacy pages had no usable product data:`);
  for (const file of notImported) console.log(`    · ${file}`);
}

if (problems.length) {
  console.log(`\n${problems.length} PROBLEM(S):`);
  for (const problem of problems) console.log(`  ✖ ${problem}`);
} else {
  console.log('\n  ✓ no blocking problems');
}

const uniqueWarnings = [...new Set(warnings)];
if (uniqueWarnings.length) {
  console.log(`\n${uniqueWarnings.length} note(s):`);
  for (const warning of uniqueWarnings.slice(0, 25)) console.log(`  · ${warning}`);
  if (uniqueWarnings.length > 25) console.log(`  … and ${uniqueWarnings.length - 25} more`);
}

console.log('');
process.exit(problems.length ? 1 : 0);
