const sharp = require('/home/user/Sharritech/node_modules/sharp');

// V3 refined: a single ridge that climbs and turns into the T's stem.
const OPTS = {
  // r1 — tighter footprint, sharper left peak
  r1: { ridge: 'M4 29 L10.6 17.4 L16.6 24.6 L26 10.2 L26 29', bar: [16.0, 5.4, 20.0], vb: [0, 0, 38, 36] },
  // r2 — bar overhangs left further, reads more like a T
  r2: { ridge: 'M4 29 L11.4 16.6 L17.8 24.8 L27 10.4 L27 29', bar: [13.0, 6.0, 26.0], vb: [0, 0, 40, 36] },
  // r3 — taller, narrower, more vertical gesture
  r3: { ridge: 'M4.6 30 L10.2 19.6 L15.6 26.4 L23.4 11.6 L23.4 30', bar: [14.6, 6.4, 17.6], vb: [0, 0, 34, 36] },
};

function svg(o, { ink = '#0b1120', accent = '#0a7ea4', size = 300 } = {}) {
  const [vw, vh] = [o.vb[2], o.vb[3]];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size * vh / vw}" viewBox="${o.vb.join(' ')}" fill="none">
    <path d="${o.ridge}" stroke="${ink}" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="${o.bar[0]}" y="${o.bar[1]}" width="${o.bar[2]}" height="4.8" rx="2.4" fill="${accent}"/>
  </svg>`;
}
(async () => {
  for (const [n, o] of Object.entries(OPTS)) {
    await sharp(Buffer.from(svg(o))).png().toFile(`/tmp/ref-${n}.png`);
    await sharp(Buffer.from(svg(o, { size: 28 }))).resize({ width: 224, kernel: 'nearest' }).png().toFile(`/tmp/ref-${n}-28.png`);
  }
  console.log('ok');
})();
