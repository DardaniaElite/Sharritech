'use strict';

/**
 * Find (and optionally delete) uploaded photos no product references.
 *
 *   node scripts/clean-uploads.js            # report only
 *   node scripts/clean-uploads.js --apply    # delete them
 *
 * Orphans accumulate two ways: a product deleted while its photo stayed on disk
 * (the bug fixed in uploads.remove(), which used to leave every thumbnail
 * behind), and an upload rolled back after a failed validation.
 *
 * Nothing in `uploads/originals/` is touched — that is the archive of the
 * pre-optimisation files, kept on purpose.
 */

const fs = require('fs');
const path = require('path');
const config = require('../src/config');
const db = require('../src/db');

const APPLY = process.argv.includes('--apply');

function human(bytes) {
  return bytes > 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(2)} MB`
    : `${Math.round(bytes / 1024)} kB`;
}

function main() {
  const store = db.read();

  // Every filename a product points at, including its derived thumbnail.
  const keep = new Set();
  for (const product of store.products) {
    for (const image of product.images || []) {
      const name = path.basename(String(image));
      keep.add(name);
      keep.add(name.replace(/(\.[a-z0-9]+)$/i, '-t$1'));
    }
  }

  const dir = config.uploadDir;
  if (!fs.existsSync(dir)) {
    console.log(`\nNo uploads directory at ${dir}.\n`);
    return;
  }

  const orphans = [];
  let bytes = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !/\.(webp|jpe?g|png|gif|avif)$/i.test(entry.name)) continue;
    if (keep.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    const size = fs.statSync(full).size;
    orphans.push({ full, name: entry.name, size });
    bytes += size;
  }

  console.log(`\nUpload cleanup — ${APPLY ? 'APPLY' : 'DRY RUN'}`);
  console.log(`  referenced : ${keep.size} file(s)`);
  console.log(`  orphaned   : ${orphans.length} file(s), ${human(bytes)}`);

  if (!orphans.length) {
    console.log('\n✓ Nothing to clean.\n');
    return;
  }

  for (const orphan of orphans.slice(0, 20)) {
    console.log(`  · ${orphan.name}  (${human(orphan.size)})`);
  }
  if (orphans.length > 20) console.log(`  … and ${orphans.length - 20} more`);

  if (!APPLY) {
    console.log('\nDry run — nothing deleted. Re-run with --apply.\n');
    return;
  }

  let removed = 0;
  for (const orphan of orphans) {
    try {
      fs.unlinkSync(orphan.full);
      removed += 1;
    } catch (err) {
      console.warn(`  ! could not delete ${orphan.name}: ${err.message}`);
    }
  }
  require('../src/image').invalidateListing();
  console.log(`\n✓ Deleted ${removed} file(s), freed ${human(bytes)}.\n`);
}

main();
