const wawoff2 = require('/home/user/Sharritech/node_modules/wawoff2');
const opentype = require('/home/user/Sharritech/node_modules/opentype.js');
const sharp = require('/home/user/Sharritech/node_modules/sharp');
const fs = require('fs');

async function load(file) {
  const ttf = await wawoff2.decompress(fs.readFileSync(file));
  return opentype.parse(ttf.buffer.slice(ttf.byteOffset, ttf.byteOffset + ttf.byteLength));
}

/** Wordmark as one path, with its real bounding box. */
function wordmark(font, text, track) {
  let cursor = 0;
  const parts = [];
  for (const ch of text) {
    const g = font.charToGlyph(ch);
    parts.push(g.getPath(cursor, 0, font.unitsPerEm));
    cursor += g.advanceWidth + track;
  }
  const path = new opentype.Path();
  for (const p of parts) path.commands.push(...p.commands);
  const bb = path.getBoundingBox();
  return { d: path.toPathData(2), bb, advance: cursor - track, upm: font.unitsPerEm };
}

(async () => {
  const font = await load('node_modules/@fontsource/inter/files/inter-latin-800-normal.woff2');
  const { d, bb, advance, upm } = wordmark(font, 'SharriTech', -32);
  console.log('bbox:', 'x', bb.x1.toFixed(0), 'y', bb.y1.toFixed(0), 'to x', bb.x2.toFixed(0), 'y', bb.y2.toFixed(0));
  const w = bb.x2 - bb.x1, h = bb.y2 - bb.y1;
  console.log('aspect:', (w / h).toFixed(3), '| width in em:', (w / upm).toFixed(3));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${Math.round(1200*h/w)}" viewBox="${bb.x1} ${bb.y1} ${w} ${h}"><path d="${d}" fill="#0b1120"/></svg>`;
  await sharp(Buffer.from(svg)).png().toFile('/tmp/wm-fixed.png');
  fs.writeFileSync('/tmp/wm-meta.json', JSON.stringify({ d, bb, advance, upm, aspect: w / h }));
  console.log('ok');
})();
