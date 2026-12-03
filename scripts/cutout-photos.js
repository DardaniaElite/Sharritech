'use strict';

/**
 * Remove the white canvas from catalogue photos.
 *
 * Run with: node scripts/cutout-photos.js [--dry] [--redo | --undo]
 *
 * Every photo is a square white canvas with the item centred. On a white page
 * that reads as nothing, but as soon as a photo sits on a tinted card, a
 * coloured hover state or a dark detail panel, the canvas becomes a visible
 * box around the product. Removing it lets the item sit on whatever surface the
 * design uses.
 *
 * The work is done by src/cutout.js, which refuses any photo where the fill
 * would eat the product. This script only handles the bookkeeping: it writes
 * the new transparent file, points the product at it, and records what it
 * replaced in data/cutout-manifest.json so the change can be undone exactly.
 */

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const config = require('../src/config');
const store = require('../src/store');
const { cutout } = require('../src/cutout');

const MANIFEST = path.join(__dirname, '..', 'data', 'cutout-manifest.json');

function readManifest() {
  try {
    return JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
  } catch {
    return { generatedAt: null, entries: [] };
  }
}

function writeManifest(manifest) {
  fs.mkdirSync(path.dirname(MANIFEST), { recursive: true });
  fs.writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
}

/** Write the cutout and its thumbnail, returning the public paths. */
async function writeFiles(buffer, baseName) {
  const mainName = `cut-${baseName}.webp`;
  const thumbName = `cut-${baseName}-t.webp`;
  const main = await sharp(buffer).webp({ quality: 92, effort: 5 }).toBuffer();
  const meta = await sharp(main).metadata();
  const thumb = await sharp(buffer).resize(520, 520, { fit: 'inside' }).webp({ quality: 80 }).toBuffer();

  for (const [name, data] of [
    [mainName, main],
    [thumbName, thumb],
  ]) {
    const target = path.join(config.uploadDir, name);
    fs.mkdirSync(config.uploadDir, { recursive: true });
    fs.writeFileSync(`${target}.tmp`, data);
    fs.renameSync(`${target}.tmp`, target);
  }
  return {
    path: `/uploads/${mainName}`,
    thumb: `/uploads/${thumbName}`,
    width: meta.width,
    height: meta.height,
    bytes: main.length,
  };
}

async function main() {
  const dry = process.argv.includes('--dry');
  const redo = process.argv.includes('--redo');
  const undo = process.argv.includes('--undo');
  const products = store.listProducts({ perPage: 500 }).items;

  const manifest = readManifest();
  const done = new Map(manifest.entries.map((entry) => [entry.id, entry]));

  /* --undo: point every product back at the photo it had before, and forget the
     entry. This is the promise the manifest made; until now it was only a
     comment. */
  if (undo) {
    let restored = 0;
    for (const entry of manifest.entries) {
      if (!entry.from) continue;
      if (!dry) {
        await store.updateProduct(entry.id, { images: [entry.from] });
      }
      restored += 1;
    }
    if (!dry) {
      manifest.undoAt = new Date().toISOString();
      manifest.entries = [];
      writeManifest(manifest);
    }
    console.log(`${dry ? 'Would restore' : 'Restored'} ${restored} photo(s) to their originals.`);
    return;
  }

  const stats = { cut: 0, white: 0, eats: 0, other: 0, already: 0, failed: 0 };
  const changed = [];

  for (const product of products) {
    const current = (product.images && product.images[0]) || '';
    if (!current) continue;

    /* Already processed in an earlier run: leave it alone so a second run is
       not a second cutout of an already transparent photo — unless --redo,
       which is for regenerating with fixed code. A redo starts from the
       recorded source, never from the previous cutout. */
    const previous = done.get(product.id);
    if (previous && !redo) {
      stats.already += 1;
      continue;
    }

    const sourceName = previous && redo ? previous.from : current;
    const file = path.join(config.uploadDir, path.basename(sourceName));
    if (!fs.existsSync(file)) continue;

    let source;
    try {
      source = await sharp(file).toBuffer();
    } catch {
      stats.failed += 1;
      continue;
    }

    const result = await cutout(source);
    if (!result.ok) {
      if (String(result.reason).startsWith('white')) stats.white += 1;
      else if (String(result.reason).startsWith('eats')) stats.eats += 1;
      else stats.other += 1;
      continue;
    }

    if (dry) {
      stats.cut += 1;
      changed.push(`${product.name.slice(0, 44)} -> ${result.width}px`);
      continue;
    }

    try {
      const written = await writeFiles(result.buffer, path.basename(sourceName).replace(/\.[a-z0-9]+$/i, ''));
      await store.updateProduct(product.id, {
        images: [written.path, ...(product.images || []).slice(1)],
      });
      /* Replace the entry on a redo: the same product must not appear twice,
         or --undo would restore the wrong source. */
      const entry = {
        id: product.id,
        name: product.name,
        from: sourceName,
        to: written.path,
        width: written.width,
        at: new Date().toISOString(),
      };
      const at = manifest.entries.findIndex((x) => x.id === product.id);
      if (at > -1) manifest.entries[at] = entry;
      else manifest.entries.push(entry);
      done.set(product.id, entry);
      stats.cut += 1;
      changed.push(`${product.name.slice(0, 44)}  ${current} -> ${written.path}`);
    } catch (err) {
      stats.failed += 1;
      console.error('failed:', product.name, err.message);
    }

    /* Save as we go: a cut-out photo is not reproducible from the source once
       the product points at the new file, so the record of what was replaced
       has to survive an interrupted run. */
    if (manifest.entries.length % 10 === 0) {
      manifest.generatedAt = new Date().toISOString();
      writeManifest(manifest);
    }
  }

  manifest.generatedAt = new Date().toISOString();
  if (!dry) writeManifest(manifest);

  console.log(changed.join('\n'));
  console.log('\n' + JSON.stringify(stats, null, 1));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
