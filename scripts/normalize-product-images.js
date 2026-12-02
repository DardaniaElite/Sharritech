'use strict';

/**
 * Give every product photo the same presentation.
 *
 *   node scripts/normalize-product-images.js            # report only
 *   node scripts/normalize-product-images.js --apply    # rewrite uploads + store
 *
 * The old shop photos are inconsistent: some fill the frame edge to edge, some
 * are already cropped by the original photographer, some sit off-centre on a
 * grey background. On a grid of cards that looks messy and, worse, a vacuum
 * cleaner whose handle runs off the top edge looks broken.
 *
 * The heavy lifting lives in src/imagemodel.js, which the upload pipeline uses
 * too, so a photo added from the admin panel gets the same treatment.
 *
 * Photos whose subject is physically cut off by the frame cannot be repaired
 * by reframing — no pixels exist. Those are reported so they can be replaced
 * with a proper product shot.
 */

const fs = require('fs');
const path = require('path');
const config = require('../src/config');
const db = require('../src/db');
const { normalize } = require('../src/imagemodel');

const APPLY = process.argv.includes('--apply');

function human(bytes) {
  return bytes > 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(2)} MB`
    : `${Math.round(bytes / 1024)} kB`;
}

async function main() {
  console.log(`\nImage normalisation — ${APPLY ? 'APPLY' : 'DRY RUN'}\n`);

  const store = db.read();
  const products = store.products.filter((p) => p.images && p.images.length);
  console.log(`${products.length} products with photos`);

  let changed = 0;
  let skipped = 0;
  const needsNewPhoto = [];
  let beforeBytes = 0;
  let afterBytes = 0;

  for (const product of products) {
    const publicPath = product.images[0];
    const file = path.join(config.uploadDir, path.basename(publicPath));
    if (!fs.existsSync(file)) {
      skipped += 1;
      continue;
    }

    const original = fs.readFileSync(file);
    let result;
    try {
      result = await normalize(original);
    } catch (error) {
      console.warn(`  ! ${product.name.slice(0, 40)}: ${error.message}`);
      skipped += 1;
      continue;
    }
    if (!result) {
      skipped += 1;
      continue;
    }

    if (result.touchesAllEdges || result.subjectCoverage > 0.92) {
      needsNewPhoto.push({
        name: product.name,
        slug: product.slug,
        coverage: result.subjectCoverage,
      });
    }

    beforeBytes += original.length;
    afterBytes += result.main.length;

    if (APPLY) {
      const base = path.basename(publicPath, path.extname(publicPath));
      const mainName = `${base}.webp`;
      const thumbName = `${base}-t.webp`;

      // Keep the untouched original once, so nothing is lost if this is undone.
      const originalsDir = path.join(config.uploadDir, 'originals');
      fs.mkdirSync(originalsDir, { recursive: true });
      const backup = path.join(originalsDir, `pre-normalise-${mainName}`);
      if (!fs.existsSync(backup)) fs.copyFileSync(file, backup);

      const writeAtomic = (name, data) => {
        const target = path.join(config.uploadDir, name);
        const tmp = `${target}.tmp`;
        fs.writeFileSync(tmp, data, { mode: 0o644 });
        fs.renameSync(tmp, target);
      };
      writeAtomic(mainName, result.main);
      writeAtomic(thumbName, result.thumb);
    }

    changed += 1;
  }

  console.log(`\nProcessed : ${changed}`);
  console.log(`Skipped   : ${skipped}`);
  console.log(`Size      : ${human(beforeBytes)} -> ${human(afterBytes)}`);

  if (needsNewPhoto.length) {
    console.log(
      `\n⚠ ${needsNewPhoto.length} photo(s) are cut off by the original frame.` +
        ` Reframing cannot restore missing pixels — replace these with a proper product shot:`
    );
    for (const item of needsNewPhoto.slice(0, 30)) {
      console.log(`  · ${item.name}`);
    }
    if (needsNewPhoto.length > 30) console.log(`  … and ${needsNewPhoto.length - 30} more`);
  }

  if (!APPLY) {
    console.log('\nDry run — nothing written. Re-run with --apply.');
    return;
  }

  db.invalidateListing?.();
  console.log('\n✓ Uploads rewritten. Restart the app to see the new images.');
}

main().catch((error) => {
  console.error('\n✖ Normalisation failed:', error.message);
  process.exitCode = 1;
});
