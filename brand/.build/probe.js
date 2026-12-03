const wawoff2 = require('/home/user/Sharritech/node_modules/wawoff2');
const opentype = require('/home/user/Sharritech/node_modules/opentype.js');
const fs = require('fs');
const FONT = '/home/user/Sharritech/node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2';
(async () => {
  const ttf = await wawoff2.decompress(fs.readFileSync(FONT));
  const font = opentype.parse(ttf.buffer.slice(ttf.byteOffset, ttf.byteOffset + ttf.byteLength));
  const fv = font.tables.fvar;
  console.log('fvar keys:', Object.keys(fv));
  console.log('axes raw:', JSON.stringify(fv.axes).slice(0, 400));
  console.log('has variation:', typeof font.variation, font.variation && Object.keys(font.variation));
  const g = font.charToGlyph('S');
  console.log('glyph S has isComposite:', g.isComposite);
  // measure a stroke width proxy: S at weight 400 vs forced
  const p1 = g.getPath(0, 0, font.unitsPerEm).toPathData(1);
  console.log('path length chars:', p1.length);
})();
