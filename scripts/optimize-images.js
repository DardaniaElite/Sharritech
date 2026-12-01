'use strict';

/**
 * Optimise every image referenced by the catalogue.
 *
 *   node scripts/optimize-images.js           # report only
 *   node scripts/optimize-images.js --apply   # rewrite files + store
 *
 * For each product image it produces a WebP at <=1400px plus a 520px thumb,
 * updates the store to point at the new file, and reports the byte savings.
 * Originals are kept in uploads/originals/ so nothing is lost.
 */

const fs = require('fs');
const path = require('path');
const config = require('../src/config');
const db = require('../src/db');
const image = require('../src/image');

const APPLY = process.argv.includes('--apply');
const ORIGINALS = path.join(config.uploadDir, 'originals');

function human(bytes) {
  if (bytes > 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  return `${Math.round(bytes / 1024)} kB`;
}

async function main() {
  const store = db.read();
  const targets = new Map(); // absolute file -> public path

  for (const product of store.products) {
    for (const src of product.images || []) {
      const absolute = path.join(config.uploadDir, path.basename(src));
      if (fs.existsSync(absolute)) targets.set(absolute, src);
    }
  }

  console.log(`\nImage optimisation — ${APPLY ? 'APPLY' : 'DRY RUN'}`);
  console.log(`${targets.size} unique image files referenced by ${store.products.length} products\n`);

  let before = 0;
  let after = 0;
  let converted = 0;
  let skipped = 0;
  const mapping = new Map(); // old public path -> new public path
  const failures = [];

  for (const [absolute, publicPath] of targets) {
    const originalSize = fs.statSync(absolute).size;
    before += originalSize;

    // Already optimised by us?
    if (path.extname(absolute).toLowerCase() === '.webp') {
      const thumb = image.thumbPath(publicPath);
      if (image.uploadFileExists(thumb)) {
        after += originalSize;
        skipped += 1;
        continue;
      }
    }

    if (!APPLY) {
      after += Math.round(originalSize * 0.14); // conservative estimate
      converted += 1;
      continue;
    }

    try {
      const buffer = fs.readFileSync(absolute);
      const base = `opt-${image.hash(buffer)}`;
      const result = await image.optimizeBuffer(buffer, base);
      after += result.bytes;
      converted += 1;
      if (publicPath !== result.path) mapping.set(publicPath, result.path);

      // Keep the original, but out of the served directory.
      if (path.extname(absolute).toLowerCase() !== '.webp') {
        fs.mkdirSync(ORIGINALS, { recursive: true });
        const backup = path.join(ORIGINALS, path.basename(absolute));
        if (!fs.existsSync(backup)) fs.copyFileSync(absolute, backup);
        fs.unlinkSync(absolute);
        image.invalidateListing();
      }
    } catch (err) {
      failures.push(`${publicPath}: ${err.message}`);
      after += originalSize;
    }
  }

  const pct = before ? (100 - (after / before) * 100).toFixed(1) : '0';
  console.log(`Converted : ${converted}`);
  console.log(`Untouched : ${skipped}`);
  console.log(`Before    : ${human(before)}`);
  console.log(`After     : ${human(after)}`);
  console.log(`Saved     : ${pct}%`);

  if (failures.length) {
    console.log('\nFailures:');
    for (const line of failures) console.log(`  ! ${line}`);
  }

  if (!APPLY) {
    console.log('\nDry run — re-run with --apply to write.');
    return;
  }

  if (mapping.size) {
    await db.mutate((s) => {
      for (const product of s.products) {
        product.images = (product.images || []).map((src) => mapping.get(src) || src);
      }
      db.logAudit(s, 'system', 'images.optimized', `${converted} files`);
    });
    console.log(`\n✓ Store updated (${mapping.size} image paths rewritten)`);
  } else {
    console.log('\nNo store changes needed.');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
