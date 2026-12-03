const sharp = require('/home/user/Sharritech/node_modules/sharp');

const VW = 52, VH = 40;
const BAR = { x: 20.4, y: 7.5, w: 24.0, h: 4.8, r: 2.4 };
const STEM_W = 4.8, STEM_CX = 32.4, STEM_Y = BAR.y + BAR.h, BASE = 32.4;

const VARIANTS = {
  // V1 — ridge runs into the stem's centre line
  v1: { ridge: 'M4 30.4 L12.6 17.8 L19.4 25.4 L32.4 11.8', stem: [STEM_CX - STEM_W / 2, STEM_Y] },
  // V2 — ridge joins the stem's left edge; the stem stays a clean vertical
  v2: { ridge: 'M4 30.4 L12.6 17.8 L19.4 25.4 L30.0 12.0', stem: [STEM_CX - STEM_W / 2, STEM_Y] },
  // V3 — no separate stem: the ridge itself is the stem (bar sits on its apex)
  v3: { ridge: 'M4 30.4 L12.6 17.8 L19.4 25.4 L30.6 11.0 L30.6 32.4', stem: null },
};

function svg(v, { ink = '#0b1120', accent = '#0a7ea4', size = 320 } = {}) {
  const stem = v.stem
    ? `<rect x="${v.stem[0]}" y="${v.stem[1]}" width="${STEM_W}" height="${BASE - v.stem[1]}" rx="${STEM_W / 2}" fill="${ink}"/>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size * VH / VW}" viewBox="0 0 ${VW} ${VH}" fill="none">
    <path d="${v.ridge}" stroke="${ink}" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round"/>
    ${stem}
    <rect x="${BAR.x}" y="${BAR.y}" width="${BAR.w}" height="${BAR.h}" rx="${BAR.r}" fill="${accent}"/>
  </svg>`;
}

(async () => {
  for (const [name, v] of Object.entries(VARIANTS)) {
    await sharp(Buffer.from(svg(v))).png().toFile(`/tmp/var-${name}.png`);
    await sharp(Buffer.from(svg(v, { size: 30 }))).png().toFile(`/tmp/var-${name}-sm.png`);
  }
  // one strip, each at its own scale, for direct comparison
  const strip = `<svg xmlns="http://www.w3.org/2000/svg" width="${VW * 3}" height="${VH}" fill="none">
    ${Object.values(VARIANTS).map((v, i) => `<g transform="translate(${i * VW},0)">
      <path d="${v.ridge}" stroke="#0b1120" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round"/>
      ${v.stem ? `<rect x="${v.stem[0]}" y="${v.stem[1]}" width="${STEM_W}" height="${BASE - v.stem[1]}" rx="${STEM_W / 2}" fill="#0b1120"/>` : ''}
      <rect x="${BAR.x}" y="${BAR.y}" width="${BAR.w}" height="${BAR.h}" rx="${BAR.r}" fill="#0a7ea4"/>
    </g>`).join('')}
  </svg>`;
  await sharp(Buffer.from(strip)).png().toFile('/tmp/var-strip.png');
  console.log('ok');
})();
