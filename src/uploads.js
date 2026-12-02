'use strict';

/**
 * Image uploads without native dependencies.
 *
 * Security notes:
 *  - the file extension is derived from the *sniffed magic bytes*, never from
 *    the client-supplied filename or mimetype (blocks `shell.php.jpg`, SVG XSS
 *    and content-type spoofing)
 *  - stored under a random name in a dedicated directory, served as static
 *    files with a fixed image/* content type
 *  - size and count limits, plus an optional pixel-dimension sanity check
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const config = require('./config');
const image = require('./image');
const logger = require('./logger');

const SIGNATURES = [
  { ext: '.jpg', mime: 'image/jpeg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    ext: '.png',
    mime: 'image/png',
    test: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  },
  {
    ext: '.gif',
    mime: 'image/gif',
    test: (b) => b.slice(0, 3).toString('ascii') === 'GIF',
  },
  {
    ext: '.webp',
    mime: 'image/webp',
    test: (b) => b.slice(0, 4).toString('ascii') === 'RIFF' && b.slice(8, 12).toString('ascii') === 'WEBP',
  },
  {
    ext: '.avif',
    mime: 'image/avif',
    test: (b) => b.slice(4, 8).toString('ascii') === 'ftyp' && /avi[fs]/.test(b.slice(8, 12).toString('ascii')),
  },
];

function sniff(buffer) {
  if (!buffer || buffer.length < 12) return null;
  return SIGNATURES.find((sig) => sig.test(buffer)) || null;
}

function ensureUploadDir() {
  fs.mkdirSync(config.uploadDir, { recursive: true });
}

/**
 * Multer instance that keeps files in memory so we can validate the bytes
 * before anything touches the disk.
 */
function makeUploader() {
  return multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: config.uploads.maxBytes,
      files: config.uploads.maxFiles,
      fields: 40,
      fieldSize: 100 * 1024,
    },
    fileFilter(req, file, done) {
      // Cheap first pass; real validation happens on the buffer.
      if (!/^image\/(jpeg|png|webp|gif|avif)$/i.test(file.mimetype || '')) {
        return done(Object.assign(new Error('Vetëm foto (JPG, PNG, WEBP, GIF, AVIF) lejohen.'), { status: 400 }));
      }
      return done(null, true);
    },
  });
}

/**
 * Persist a validated buffer. The file is sniffed (magic bytes) and then fully
 * re-encoded by sharp, so the bytes on disk are always a clean WebP we produced
 * ourselves — never the client's original file.
 */
async function persist(buffer) {
  const signature = sniff(buffer);
  if (!signature) {
    throw Object.assign(new Error('Skedari nuk është foto e vlefshme.'), { status: 400 });
  }

  /* Reject absurd pixel counts before sharp allocates anything.
   *
   * A few kilobytes of PNG header can declare 30000x30000 pixels; decoding it
   * needs gigabytes of memory. sharp's own limitInputPixels also catches this,
   * but it throws a bare Error that surfaced as a 500. Checking here means the
   * admin gets a 400 that explains the problem, and the heap is never touched.
   * Images whose dimensions cannot be read are still passed to sharp, which
   * fails cleanly on genuinely broken files. */
  const size = dimensions(buffer, signature);
  if (size && size.width * size.height > config.uploads.maxPixels) {
    throw Object.assign(
      new Error(
        `Foto është shumë e madhe (${size.width}×${size.height}). Kufiri është ${Math.round(
          Math.sqrt(config.uploads.maxPixels)
        )}×${Math.round(Math.sqrt(config.uploads.maxPixels))} piksel.`
      ),
      { status: 400 }
    );
  }

  ensureUploadDir();
  const base = `${Date.now().toString(36)}-${crypto.randomBytes(5).toString('hex')}`;
  try {
    const result = await image.optimizeBuffer(buffer, base);
    return result.path;
  } catch (err) {
    /* Anything the decoder refuses is a bad upload, not a server fault: the
       file arrived from the client and failed our format requirements. */
    if (err && err.status) throw err;
    logger.warn({ message: err.message }, 'image re-encode rejected an upload');
    throw Object.assign(
      new Error('Fotoja nuk mund të përpunohej. Provoni një foto tjetër (JPG ose PNG).'),
      { status: 400 }
    );
  }
}

function remove(publicPath) {
  const match = /^\/uploads\/([a-z0-9._-]+)$/i.exec(String(publicPath || ''));
  if (!match) return false;

  const target = path.join(config.uploadDir, path.basename(match[1]));
  // Guard: never leave the uploads directory.
  if (!target.startsWith(config.uploadDir + path.sep)) return false;

  // Derive the thumbnail from the *filename*, not from the absolute path:
  // replacing an extension on the full path is what silently missed the
  // thumbnail and left it orphaned on disk for ever.
  const name = path.basename(target);
  const thumbName = name.replace(/(\.[a-z0-9]+)$/i, '-t$1');
  const thumb = path.join(config.uploadDir, thumbName);

  try {
    let removed = false;
    if (fs.existsSync(target)) {
      fs.unlinkSync(target);
      removed = true;
    }
    if (
      thumb !== target &&
      thumb.startsWith(config.uploadDir + path.sep) &&
      fs.existsSync(thumb)
    ) {
      fs.unlinkSync(thumb);
      removed = true;
    }
    if (removed) image.invalidateListing();
    return removed;
  } catch (err) {
    logger.error({ message: err.message, file: name }, 'upload removal failed');
  }
  return false;
}

/** Best-effort pixel dimensions (used only to reject absurd files). */
function dimensions(buffer, signature) {
  try {
    if (signature.ext === '.png' && buffer.length > 24) {
      return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
    }
    if (signature.ext === '.gif' && buffer.length > 10) {
      return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
    }
    if (signature.ext === '.jpg') {
      let offset = 2;
      while (offset < buffer.length - 9) {
        if (buffer[offset] !== 0xff) {
          offset += 1;
          continue;
        }
        const marker = buffer[offset + 1];
        const length = buffer.readUInt16BE(offset + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          return { width: buffer.readUInt16BE(offset + 7), height: buffer.readUInt16BE(offset + 5) };
        }
        offset += 2 + length;
      }
    }
  } catch {
    /* dimensions are best-effort only */
  }
  return null;
}

module.exports = { makeUploader, persist, remove, sniff, dimensions, ensureUploadDir };
