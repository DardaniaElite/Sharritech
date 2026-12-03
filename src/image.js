'use strict';

/**
 * Image pipeline (sharp).
 *
 * Every uploaded photo is:
 *   1. decoded  -> rejects anything that is not a real raster image
 *   2. auto-rotated via EXIF, then EXIF/ICC metadata is stripped
 *   3. laid out on the standard square product canvas (see imagemodel.js), so
 *      a photo added in the admin panel matches the migrated catalogue
 *   4. re-encoded to WebP at a quality that keeps product shots crisp
 *   5. accompanied by a small thumbnail for grids
 *
 * Re-encoding (rather than copying bytes) also neutralises polyglot files and
 * embedded payloads, which is why it matters for security and not just speed.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');
const config = require('./config');
const imagemodel = require('./imagemodel');

/* Matches the framing canvas. Anything smaller here would quietly undo the
   larger canvas in imagemodel.js. */
const MAX_W = 2000;
const MAX_H = 2000;
const THUMB_W = 520;
const QUALITY = 82;

// A cached listing of the uploads directory so templates can ask "does a
// thumbnail exist?" without a stat() per product per request.
let listing = { at: 0, files: new Set() };
const LISTING_TTL = 30 * 1000;

function uploadFileExists(publicPath) {
  const name = path.basename(String(publicPath || ''));
  if (!name) return false;
  if (Date.now() - listing.at > LISTING_TTL) {
    try {
      listing = { at: Date.now(), files: new Set(fs.readdirSync(config.uploadDir)) };
    } catch {
      listing = { at: Date.now(), files: new Set() };
    }
  }
  return listing.files.has(name);
}

function invalidateListing() {
  listing = { at: 0, files: new Set() };
}

function thumbPath(imagePublicPath) {
  const name = path.basename(String(imagePublicPath || ''));
  if (!name) return '';
  return `/uploads/${name.replace(/(\.[a-z0-9]+)$/i, '-t$1')}`;
}

/** Returns the thumb path when it exists, else the full image. */
function thumbFor(imagePublicPath) {
  const candidate = thumbPath(imagePublicPath);
  if (candidate && uploadFileExists(candidate)) return candidate;
  return imagePublicPath;
}

/**
 * Optimise a buffer and write <base>.webp + <base>-t.webp.
 * @returns {{path: string, bytes: number, width: number, height: number}}
 */
async function optimizeBuffer(buffer, baseName) {
  const image = sharp(buffer, { failOn: 'error', limitInputPixels: 40_000_000 }).rotate();
  const meta = await image.metadata();
  if (!meta.width || !meta.height) {
    throw Object.assign(new Error('Skedari nuk është foto e vlefshme.'), { status: 400 });
  }

  // Same framing as the rest of the catalogue: square, centred, soft shadow.
  // If the layout ever fails we still write the plain re-encode rather than
  // rejecting an otherwise valid photo.
  let main;
  let thumb;
  try {
    const framed = await imagemodel.normalize(buffer);
    if (!framed) throw new Error('no layout');
    main = framed.main;
    thumb = framed.thumb;
  } catch {
    main = await image
      .clone()
      .resize({ width: MAX_W, height: MAX_H, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: QUALITY, effort: 4 })
      .toBuffer();
    thumb = await image
      .clone()
      .resize({ width: THUMB_W, height: THUMB_W, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 74, effort: 4 })
      .toBuffer();
  }

  const mainMeta = await sharp(main).metadata();

  fs.mkdirSync(config.uploadDir, { recursive: true });
  const base = baseName || `${Date.now().toString(36)}-${crypto.randomBytes(5).toString('hex')}`;
  const mainName = `${base}.webp`;
  const thumbName = `${base}-t.webp`;

  const write = (name, data) => {
    const target = path.join(config.uploadDir, name);
    const tmp = `${target}.tmp`;
    fs.writeFileSync(tmp, data, { mode: 0o644 });
    fs.renameSync(tmp, target);
  };
  write(mainName, main);
  write(thumbName, thumb);
  invalidateListing();

  return {
    path: `/uploads/${mainName}`,
    thumb: `/uploads/${thumbName}`,
    bytes: main.length,
    width: mainMeta.width,
    height: mainMeta.height,
  };
}

/** Content hash used for de-duplicating identical source images. */
function hash(buffer) {
  return crypto.createHash('sha1').update(buffer).digest('hex').slice(0, 12);
}

module.exports = {
  optimizeBuffer,
  thumbFor,
  thumbPath,
  hash,
  uploadFileExists,
  invalidateListing,
  MAX_W,
  MAX_H,
  THUMB_W,
  QUALITY,
};
