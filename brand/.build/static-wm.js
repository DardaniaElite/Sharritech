const wawoff2 = require('/home/user/Sharritech/node_modules/wawoff2');
const opentype = require('/home/user/Sharritech/node_modules/opentype.js');
const sharp = require('/home/user/Sharritech/node_modules/sharp');
const fs = require('fs');

async function load(file) {
  const ttf = await wawoff2.decompress(fs.readFileSync(file));
  return opentype.parse(ttf.buffer.slice(ttf.byteOffset, ttf.byteOffset + ttf.byteLength));
}

function word(font, text, track, x = 0, y = 0) {
  let cursor = x;
  const parts = [];
  for (const ch of text) {
    const g = font.charToGlyph(ch);
    parts.push(g.getPath(cursor, y, font.unitsPerEm));
    cursor += g.advanceWidth + track;
  }
  return { d: parts.map((p) => p.toPathData(2)).join(' '), width: cursor - track };
}

(async () => {
  for (const w of [700, 800, 900]) {
    const font = await load(`node_modules/@fontsource/inter/files/inter-latin-${w}-normal.woff2`);
    const H = font.unitsPerEm;
    const { d, width } = word(font, 'SharriTech', -32);
    console.log(`weight ${w}: usWeightClass=${font.tables.os2.usWeightClass} width=${(width/H).toFixed(2)}em`);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="130" viewBox="0 ${-H*0.29} ${width} ${H*0.40}"><path d="${d}" fill="#0b1120"/></svg>`;
    await sharp(Buffer.from(svg)).png().toFile(`/tmp/s-${w}.png`);
  }
  // verify Albanian and German characters exist in this subset
  const f = await load('node_modules/@fontsource/inter/files/inter-latin-800-normal.woff2');
  for (const ch of ['ë','Ë','ç','Ç','ä','ö','ü','ß','€']) {
    process.stdout.write(`${ch}=${f.charToGlyphIndex(ch) ? 'ok' : 'MISSING'} `);
  }
  console.log();
})();
