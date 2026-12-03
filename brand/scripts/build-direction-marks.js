'use strict';

/**
 * The three directions as standalone SVG marks, so the presentation page can
 * show the actual decisions inline (and scale them for a narrow screen) instead
 * of only linking to a raster sheet.
 *
 *   node brand/scripts/build-direction-marks.js
 *
 * Geometry is imported from build-directions.js by re-declaring nothing: the
 * numbers below are the same constants, and the presentation page is generated
 * from these files, so a change here reaches the page on the next run of
 * build-presentation.js.
 */

const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'presentation', 'directions');
const wm = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '.build', 'wordmark.json'), 'utf8'));

const INK = '#0b1120';
const ACCENT = '#0a7ea4';
const CYAN = '#38b6df';

const A_RIDGE = 'M4 29 L11.4 16.6 L17.8 24.8 L27 10.4 L27 29';
const A_BAR = { x: 13, y: 6, w: 26, h: 4.8, r: 2.4 };
const MARK_H = 25.4;
const s = (MARK_H * 0.86) / wm.h;
const GAP = MARK_H * 0.52;
const LOCKUP_W = 35.8 + GAP + wm.w * s;

function lockupA({ ink = INK, accent = ACCENT } = {}) {
  return `<g>
  <g transform="translate(${-1.6} ${-6})" fill="none" stroke="${ink}" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round">
    <path d="${A_RIDGE}"/>
  </g>
  <rect x="${A_BAR.x - 1.6}" y="${A_BAR.y - 6}" width="${A_BAR.w}" height="${A_BAR.h}" rx="${A_BAR.r}" fill="${accent}"/>
  <g transform="translate(${(35.8 + GAP).toFixed(2)} ${((MARK_H - wm.h * s) / 2).toFixed(2)}) scale(${s.toFixed(6)}) translate(${-wm.x} ${-wm.y})">
    <path d="${wm.d}" fill="${ink}"/>
  </g>
</g>`;
}

function wordOnly({ ink = INK, accent = ACCENT } = {}) {
  const k = 1.9;
  return `<g>
  <g transform="scale(${(s * k).toFixed(6)}) translate(${-wm.x} ${-wm.y})">
    <path d="${wm.d}" fill="${ink}"/>
  </g>
  <rect x="0" y="47" width="150" height="1.6" fill="${accent}"/>
  <text x="0" y="64" font-family="monospace" font-size="9.5" letter-spacing="3.4" fill="${ink}" opacity=".62">SHARRI · KOMORAN &amp; LLAPUSHNIK</text>
</g>`;
}

/* A plate and a stroke in the same colour is an invisible letter — see the same
   guard in build-directions.js. */
function isDark(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2] < 0.4;
}

function sigil({ ink = INK, accent = ACCENT, plate = null } = {}) {
  if (plate) ink = isDark(plate) ? '#ffffff' : INK;
  const p = plate ? `<rect x="0" y="0" width="72" height="72" rx="18" fill="${plate}"/>` : '';
  return `<g>${p}
  <path d="M20 18 c-7.6 0 -12 4.6 -12 10.2 0 5.6 4.4 8.4 10.6 8.4 4.6 0 6.6 1.6 6.6 4.6 0 3-2.6 4.8-6.4 4.8"
        fill="none" stroke="${ink}" stroke-width="6.6" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M20 18 H56" stroke="${accent}" stroke-width="6.6" stroke-linecap="round"/>
  <path d="M50 18 V52" stroke="${accent}" stroke-width="6.6" stroke-linecap="round"/>
</g>`;
}

function svg(w, h, body, { bg = null, label }) {
  const box = bg ? `<rect width="${w}" height="${h}" fill="${bg}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w * 2}" height="${h * 2}" role="img" aria-label="${label}">
<title>${label}</title>
${box}${body}
</svg>
`;
}

fs.mkdirSync(OUT, { recursive: true });

const files = {
  'a-light.svg': svg(200, 30, lockupA(), { label: 'Direction A, Precision Technology' }),
  'a-dark.svg': svg(200, 30, lockupA({ ink: '#ffffff', accent: CYAN }), { label: 'Direction A on midnight' }),
  'b-light.svg': svg(282, 72, wordOnly(), { label: 'Direction B, Premium European Retail' }),
  'b-dark.svg': svg(282, 72, wordOnly({ ink: '#ffffff', accent: CYAN }), { label: 'Direction B on midnight' }),
  'c-light.svg': svg(88, 72, `<g transform="translate(8 0)">${sigil({ plate: INK })}</g>`, { label: 'Direction C, Signature Symbol' }),
  'c-dark.svg': svg(88, 72, `<g transform="translate(8 0)">${sigil({ ink: '#ffffff', accent: CYAN, plate: '#141d30' })}</g>`, { label: 'Direction C on midnight' }),
};

for (const [name, content] of Object.entries(files)) {
  fs.writeFileSync(path.join(OUT, name), content);
}
console.log(`Wrote ${Object.keys(files).length} direction marks to brand/presentation/directions/  (A lockup width ${LOCKUP_W.toFixed(1)} units)`);
