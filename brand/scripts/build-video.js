'use strict';

/**
 * Encodes the reveal frame sequence into a VP8 WebM preview.
 *
 *   node brand/scripts/build-video.js
 *
 * webm-writer is a browser library: it expects a canvas whose toDataURL() gives
 * it a WebP frame, and it decodes that with window.atob. Sharp already encodes
 * WebP, so the canvas is replaced by a base64 data URL and atob is shimmed. No
 * headless browser needed.
 *
 * This is a preview file. The production animation is the SVG, which stays
 * vector and respects prefers-reduced-motion.
 */

const fs = require('fs');
const path = require('path');
const sharp = require('/home/user/Sharritech/node_modules/sharp');

// Minimum shim: the library only reaches for these two browser globals.
global.window = global.window || {};
global.window.atob = (b64) => Buffer.from(b64, 'base64').toString('binary');

const WebMWriter = require('/home/user/Sharritech/node_modules/webm-writer');

const ROOT = path.join(__dirname, '..');
const FRAMES = path.join(ROOT, 'motion', 'frames');

(async () => {
  const files = fs.readdirSync(FRAMES).filter((f) => /^f\d+\.png$/.test(f)).sort();
  if (!files.length) throw new Error('No frames. Run build-previews.js first.');

  const W = 900, H = 500;
  const writer = new WebMWriter({ quality: 0.95, frameRate: 24 });

  for (const name of files) {
    const webp = await sharp(path.join(FRAMES, name))
      .resize({ width: W, height: H, fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 1 } })
      .flatten({ background: '#ffffff' })
      .webp({ quality: 95 })
      .toBuffer();
    /* The library's contract is a canvas: it reads width/height off the object
       and calls toDataURL('image/webp'). Sharp has already produced the WebP, so
       the smallest thing that satisfies the contract is this object. */
    writer.addFrame({
      width: W,
      height: H,
      toDataURL: () => `data:image/webp;base64,${webp.toString('base64')}`,
    });
  }

  /* complete() resolves to a Blob, not a Buffer. */
  const blob = await writer.complete();
  const buffer = Buffer.from(await blob.arrayBuffer());
  const out = path.join(ROOT, 'motion', 'sharritech-reveal.webm');
  fs.writeFileSync(out, buffer);
  console.log(`Wrote sharritech-reveal.webm — ${(buffer.length / 1024).toFixed(0)} KB, ${files.length} frames at 24 fps`);
})().catch((e) => { console.error(e); process.exit(1); });
