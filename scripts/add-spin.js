'use strict';

/**
 * Attach a turntable to a product.
 *
 *   node scripts/add-spin.js --product dwb-451052b --dir ~/spin-vivax
 *   node scripts/add-spin.js --product prd_mx52ndgy1e2e2dda --files a.jpg b.jpg c.jpg
 *   node scripts/add-spin.js --product dwb-451052b --clear
 *
 * Why a script: the frames have to be in rotation order, and nothing in a
 * filename necessarily says so. A photographer hands over a folder named
 * `01.jpg … 24.jpg` and expects it to spin; alphabetical order is the correct
 * order only because they numbered them. The script sorts by name, says what
 * order it chose, and refuses a set that is too small to be a turntable.
 *
 * What it does NOT do: retouch, crop or remove backgrounds. Every frame goes
 * through the same pipeline as a normal product photo (sniff, re-encode by
 * sharp, random filename), and the frames must already look alike. A spin made
 * of frames with different framing judders, and no server-side step can fix
 * that — it is a photography problem.
 */

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const store = require('../src/store');
const uploads = require('../src/uploads');

/** The minimum in the store's normaliser; kept in step with it deliberately. */
const MIN_FRAMES = 8;

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

function naturalCompare(a, b) {
  /* 2 before 10, which a plain string sort gets wrong and is exactly how frame
     folders get named. */
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function collectFiles() {
  const dir = arg('dir');
  const listed = [];
  const filesIndex = process.argv.indexOf('--files');
  if (filesIndex > -1) {
    for (let i = filesIndex + 1; i < process.argv.length; i += 1) {
      const value = process.argv[i];
      if (value.startsWith('--')) break;
      listed.push(value);
    }
  }

  let files = listed;
  if (dir) {
    files = fs
      .readdirSync(dir)
      .filter((f) => /\.(jpe?g|png|webp|avif)$/i.test(f))
      .map((f) => path.join(dir, f));
  }
  if (!files.length) return [];
  return files.slice().sort((a, b) => naturalCompare(path.basename(a), path.basename(b)));
}

async function main() {
  const key = arg('product');
  if (!key) {
    console.error('\n✖ --product is required (id or slug).\n');
    process.exitCode = 1;
    return;
  }

  /* getProduct accepts an id or a slug, which is what a shop owner has to hand. */
  const product = store.getProduct(key);
  if (!product) {
    console.error(`\n✖ No product matches "${key}".\n`);
    process.exitCode = 1;
    return;
  }

  if (process.argv.includes('--clear')) {
    await store.updateProduct(product.id, { spin: [] });
    console.log(`\nCleared the turntable on ${product.name}. The photos are untouched.\n`);
    return;
  }

  const files = collectFiles();
  if (!files.length) {
    console.error('\n✖ Give a --dir or a list of --files.\n');
    process.exitCode = 1;
    return;
  }
  if (files.length < MIN_FRAMES) {
    console.error(
      `\n✖ ${files.length} frame(s). A turntable needs at least ${MIN_FRAMES}; ` +
        'fewer than that does not read as rotation, so the button would be hidden anyway.\n'
    );
    process.exitCode = 1;
    return;
  }

  /* Every frame must be the same shape. Mixed aspect ratios make the product
     jump between frames, which looks like a loading bug rather than a spin. */
  const shapes = new Set();
  for (const file of files) {
    const meta = await sharp(file).metadata().catch(() => null);
    if (!meta) {
      console.error(`\n✖ Cannot read ${path.basename(file)}.\n`);
      process.exitCode = 1;
      return;
    }
    shapes.add(`${meta.width}x${meta.height}`);
  }
  if (shapes.size > 1) {
    console.error(
      `\n✖ The frames are not all the same size: ${Array.from(shapes).join(', ')}.\n` +
        '  Re-export them at one size — a spin with mixed frames judders.\n'
    );
    process.exitCode = 1;
    return;
  }

  const saved = [];
  for (const [index, file] of files.entries()) {
    /* Behind uploads.persist on purpose: a frame is an upload like any other,
       so it gets the same magic-byte check, the same re-encode, and the same
       random filename. A script that wrote straight to disk would be a second,
       weaker door into the uploads directory. */
    let stored;
    try {
      stored = await uploads.persist(fs.readFileSync(file));
    } catch (error) {
      console.error(`\n\n✖ Frame ${index + 1} (${path.basename(file)}): ${error.message}\n`);
      process.exitCode = 1;
      return;
    }
    saved.push(stored);
    process.stdout.write(`\r  ${index + 1}/${files.length} frames`);
  }
  process.stdout.write('\n');

  await store.updateProduct(product.id, { spin: saved });
  console.log(`\n${saved.length} frames attached to ${product.name}.`);
  console.log('Order (first frame is the front):');
  files.slice(0, 4).forEach((f, i) => console.log(`  ${i + 1}. ${path.basename(f)}`));
  if (files.length > 4) console.log(`  … ${files.length - 4} more`);
  console.log('\nOpen the product page: the 360° button appears under the photo.\n');
}

main().catch((error) => {
  console.error(`\n✖ ${error.message}\n`);
  process.exitCode = 1;
});
