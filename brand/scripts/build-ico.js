'use strict';

/**
 * Packs the favicon PNGs into a single .ico.
 *
 *   node brand/scripts/build-ico.js
 *
 * PNG-compressed ICO entries (the modern form) are just a directory of blobs, so
 * this writes the container directly rather than converting through a converter
 * the build does not have. Windows Vista and later read PNG entries; so does
 * every current browser.
 */

const fs = require('fs');
const path = require('path');
const sharp = require('/home/user/Sharritech/node_modules/sharp');

const LOGO = path.join(__dirname, '..', 'logo');
const SIZES = [16, 32, 48, 64];

(async () => {
  const images = [];
  for (const size of SIZES) {
    const png = await sharp(path.join(LOGO, 'favicon.svg'), { density: 1200 })
      .resize({ width: size, height: size, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    images.push({ size, png });
  }

  const HEADER = 6;
  const ENTRY = 16;
  const header = Buffer.alloc(HEADER);
  header.writeUInt16LE(0, 0);              // reserved
  header.writeUInt16LE(1, 2);              // type 1 = icon
  header.writeUInt16LE(images.length, 4);  // image count

  let offset = HEADER + ENTRY * images.length;
  const entries = [];
  for (const { size, png } of images) {
    const e = Buffer.alloc(ENTRY);
    e.writeUInt8(size === 256 ? 0 : size, 0);   // width  (0 means 256)
    e.writeUInt8(size === 256 ? 0 : size, 1);   // height
    e.writeUInt8(0, 2);                          // palette size
    e.writeUInt8(0, 3);                          // reserved
    e.writeUInt16LE(1, 4);                       // colour planes
    e.writeUInt16LE(32, 6);                      // bits per pixel
    e.writeUInt32LE(png.length, 8);              // size of the PNG blob
    e.writeUInt32LE(offset, 12);                 // offset from the start of the file
    entries.push(e);
    offset += png.length;
  }

  const out = Buffer.concat([header, ...entries, ...images.map((i) => i.png)]);
  fs.writeFileSync(path.join(LOGO, 'favicon.ico'), out);

  /* The browser still asks for /favicon.ico at the site root; serving it from
     public/ means a request that used to 404 now gets the real icon. */
  fs.writeFileSync(path.join(__dirname, '..', '..', 'public', 'favicon.ico'), out);

  console.log(`Wrote favicon.ico — ${SIZES.join('/')} px, ${(out.length / 1024).toFixed(1)} KB`);
})().catch((e) => { console.error(e); process.exit(1); });
