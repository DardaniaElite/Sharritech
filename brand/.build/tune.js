const wawoff2 = require('/home/user/Sharritech/node_modules/wawoff2');
const opentype = require('/home/user/Sharritech/node_modules/opentype.js');
const sharp = require('/home/user/Sharritech/node_modules/sharp');
const fs = require('fs');

const FONT = '/home/user/Sharritech/node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2';
const TRACK = -30;

async function load(wght = 800) {
  const ttf = await wawoff2.decompress(fs.readFileSync(FONT));
  const font = opentype.parse(ttf.buffer.slice(ttf.byteOffset, ttf.byteOffset + ttf.byteLength));
  const coords = {};
  for (const a of font.tables.fvar.axes) coords[a.tag] = wght;
  font.variation.set(coords);
  return font;
}

function word(font, text, x = 0, y = 0) {
  let cursor = x;
  const parts = [];
  for (const ch of text) {
    const g = font.charToGlyph(ch);
    parts.push(g.getPath(cursor, y, font.unitsPerEm));
    cursor += g.advanceWidth + TRACK;
  }
  return { d: parts.map((p) => p.toPathData(2)).join(' '), width: cursor - TRACK };
}

(async () => {
  for (const wght of [700, 800, 900]) {
    const font = await load(wght);
    const { d, width } = word(font, 'SharriTech');
    const H = font.unitsPerEm;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="140" viewBox="0 ${-H*0.30} ${width} ${H*0.42}">
      <path d="${d}" fill="#0b1120"/></svg>`;
    await sharp(Buffer.from(svg)).png().toFile(`/tmp/wm-${wght}.png`);
    console.log('wght', wght, 'width', (width / H).toFixed(2), 'em');
  }
})();
