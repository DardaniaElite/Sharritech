'use strict';

/**
 * Renders the three explored identity directions side by side.
 *
 *   node brand/scripts/build-directions.js
 *
 * These are the real alternatives that were drawn and compared — not one logo
 * recoloured three times. They stay in the repository because a brand decision
 * is only defensible if the options it beat are still visible.
 */

const fs = require('fs');
const path = require('path');
const sharp = require('/home/user/Sharritech/node_modules/sharp');
const wm = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '.build', 'wordmark.json'), 'utf8'));

const OUT = path.join(__dirname, '..', 'presentation');

const INK = '#0b1120';
const ACCENT = '#0a7ea4';
const CYAN = '#38b6df';

/* ---- A: Precision Technology — ridge + crossbar, cyan accent -------------- */
const A_RIDGE = 'M4 29 L11.4 16.6 L17.8 24.8 L27 10.4 L27 29';
const A_BAR = { x: 13, y: 6, w: 26, h: 4.8, r: 2.4 };

/* Relative luminance, only to decide whether a plate takes a light or dark body. */
function isDark(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2] < 0.4;
}

/* ---- B: Premium European Retail — wordmark-led, no symbol ---------------
   Typography carries the whole identity. A thin rule and a letter-spaced
   sub-line are the only marks. */
function directionB({ ink = INK, accent = ACCENT, scale = 1 } = {}) {
  const s = (25.4 * 0.86) / wm.h;
  return `<g transform="scale(${scale})">
    <g transform="translate(0 0) scale(${(s * 1.9).toFixed(6)}) translate(${-wm.x} ${-wm.y})">
      <path d="${wm.d}" fill="${ink}"/>
    </g>
    <!-- the rule sits clear of the baseline: the wordmark's own bbox is 41.5
         units tall at this scale, so a rule at 40 cut through the letterforms -->
    <rect x="0" y="47" width="150" height="1.6" fill="${accent}"/>
    <text x="0" y="64" font-family="monospace" font-size="9.5" letter-spacing="3.4" fill="${ink}" opacity=".62">SHARRI · KOMORAN &amp; LLAPUSHNIK</text>
  </g>`;
}

/* ---- C: Signature Symbol — an S and a T sharing one stroke --------------
   The T's crossbar is the S's top arm, so the two letters are one continuous
   line. Heavier and more badge-like than A, and it needs its plate: without the
   rounded square it loses the silhouette that makes it work as an avatar. */
function directionC({ ink = INK, accent = ACCENT, background = null } = {}) {
  /* A plate and a stroke of the same colour is an invisible letter. When this
     direction sits on its own plate the body has to flip, or the S vanishes and
     what is left is a T floating in a dark square. */
  if (background) ink = isDark(background) ? '#ffffff' : INK;
  const plate = background ? `<rect x="0" y="0" width="72" height="72" rx="18" fill="${background}"/>` : '';
  return `<g>${plate}
    <path d="M20 18 c-7.6 0 -12 4.6 -12 10.2 0 5.6 4.4 8.4 10.6 8.4 4.6 0 6.6 1.6 6.6 4.6 0 3-2.6 4.8-6.4 4.8"
          fill="none" stroke="${ink}" stroke-width="6.6" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M20 18 H56" stroke="${accent}" stroke-width="6.6" stroke-linecap="round"/>
    <path d="M50 18 V52" stroke="${accent}" stroke-width="6.6" stroke-linecap="round"/>
  </g>`;
}

function lockupA({ ink = INK, accent = ACCENT } = {}) {
  const gap = 25.4 * 0.52;
  const s = (25.4 * 0.86) / wm.h;
  return `<g>
    <g transform="translate(${-1.6} ${-6})" fill="none" stroke="${ink}" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round">
      <path d="${A_RIDGE}"/>
    </g>
    <rect x="${A_BAR.x - 1.6}" y="${A_BAR.y - 6}" width="${A_BAR.w}" height="${A_BAR.h}" rx="${A_BAR.r}" fill="${accent}"/>
    <g transform="translate(${(35.8 + gap).toFixed(2)} ${((25.4 - wm.h * s) / 2).toFixed(2)}) scale(${s.toFixed(6)}) translate(${-wm.x} ${-wm.y})">
      <path d="${wm.d}" fill="${ink}"/>
    </g>
  </g>`;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });

  const FAM = 'Inter, Helvetica, Arial, sans-serif';
  const COL = 412;              // column width
  const CARD_W = COL - 56;      // card width inside the column
  const cardH = 168;
  const gapY = 16;              // vertical gap between the light and dark card

  /* Direction A's lockup is ~96 units wide before scaling; 1.0 puts it at about
     300px, which fits CARD_W. Measured rather than guessed. */
  const A_SCALE = 1.0;

  const W = COL * 3 + 56;
  /* The sheet is a document, not a canvas: H is where the last line of the
     verdict ends (738 + 52 + 3 × 27 ≈ 871) plus a 40-unit margin. A fixed
     1080 left a third of the image empty. */
  const H = 918;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="#f2f5f9"/>

  <g font-family="${FAM}">
    <text x="28" y="48" font-size="11.5" letter-spacing="4.4" fill="#8a99ad" font-weight="600">SHARRITECH — IDENTITY EXPLORATION</text>
    <text x="28" y="84" font-size="27" fill="#0b1120" font-weight="700" letter-spacing="-0.6">Three directions, one decision</text>
    <text x="28" y="108" font-size="12" fill="#64748b">Drawn for the same shop, then compared at full size and at 16px before either was refined.</text>
  </g>

  ${['A', 'B', 'C'].map((letter, i) => {
    const x = 28 + i * COL;
    const titles = ['Precision Technology', 'Premium European Retail', 'Signature Symbol'];
    const subs = ['Geometric · restrained · instrument-like', 'Typographic · confident · timeless', 'Distinctive · badge-like · memorable'];
    return `<g font-family="${FAM}">
      <text x="${x}" y="152" font-size="10.5" fill="#0a7ea4" letter-spacing="2.2" font-weight="700">DIRECTION ${letter}</text>
      <text x="${x}" y="176" font-size="17" font-weight="700" fill="#0b1120">${titles[i]}</text>
      <text x="${x}" y="196" font-size="11" fill="#64748b">${subs[i]}</text>
    </g>`;
  }).join('')}

  <!-- ── A ─────────────────────────────────────────────── -->
  <g>
    <rect x="28" y="220" width="${CARD_W}" height="${cardH}" rx="14" fill="#ffffff" stroke="#e3e8ef"/>
    <g transform="translate(${28 + 26} ${220 + (cardH - 25.4 * A_SCALE) / 2}) scale(${A_SCALE})">${lockupA()}</g>

    <rect x="28" y="${220 + cardH + gapY}" width="${CARD_W}" height="${cardH}" rx="14" fill="#070d18"/>
    <g transform="translate(${28 + 26} ${220 + cardH + gapY + (cardH - 25.4 * A_SCALE) / 2}) scale(${A_SCALE})">${lockupA({ ink: '#ffffff', accent: CYAN })}</g>

    <rect x="28" y="${220 + cardH * 2 + gapY * 2}" width="${CARD_W}" height="118" rx="14" fill="#ffffff" stroke="#e3e8ef"/>
    <text x="${28 + 22}" y="${220 + cardH * 2 + gapY * 2 + 22}" font-family="${FAM}" font-size="10" fill="#8a99ad" letter-spacing="1.8">REDUCTION TEST</text>
    <g transform="translate(${28 + 22} ${220 + cardH * 2 + gapY * 2 + 40}) scale(0.92)">${lockupA()}</g>
    <g transform="translate(${28 + 22} ${220 + cardH * 2 + gapY * 2 + 70}) scale(0.55)">${lockupA()}</g>
    <g transform="translate(${28 + 22} ${220 + cardH * 2 + gapY * 2 + 94}) scale(0.26)">${lockupA()}</g>

  </g>

  <!-- ── B ─────────────────────────────────────────────── -->
  <g>
    <rect x="${28 + COL}" y="220" width="${CARD_W}" height="${cardH}" rx="14" fill="#ffffff" stroke="#e3e8ef"/>
    <g transform="translate(${28 + COL + 28} ${220 + 56}) scale(1.02)">${directionB()}</g>

    <rect x="${28 + COL}" y="${220 + cardH + gapY}" width="${CARD_W}" height="${cardH}" rx="14" fill="#070d18"/>
    <g transform="translate(${28 + COL + 28} ${220 + cardH + gapY + 56}) scale(1.02)">${directionB({ ink: '#ffffff', accent: CYAN })}</g>

    <rect x="${28 + COL}" y="${220 + cardH * 2 + gapY * 2}" width="${CARD_W}" height="118" rx="14" fill="#ffffff" stroke="#e3e8ef"/>
    <text x="${28 + COL + 22}" y="${220 + cardH * 2 + gapY * 2 + 22}" font-family="${FAM}" font-size="10" fill="#8a99ad" letter-spacing="1.8">REDUCTION TEST</text>
    <g transform="translate(${28 + COL + 22} ${220 + cardH * 2 + gapY * 2 + 38}) scale(0.5)">${directionB()}</g>
    <text x="${28 + COL + 22}" y="${220 + cardH * 2 + gapY * 2 + 91}" font-family="${FAM}" font-size="10.5" fill="#94a3b8">no symbol — falls back to a letterform</text>
  </g>

  <!-- ── C ─────────────────────────────────────────────── -->
  <g>
    <rect x="${28 + COL * 2}" y="220" width="${CARD_W}" height="${cardH}" rx="14" fill="#ffffff" stroke="#e3e8ef"/>
    <g transform="translate(${28 + COL * 2 + 26} ${220 + 34})">${directionC({ background: INK })}</g>
    <g transform="translate(${28 + COL * 2 + 124} ${220 + 54}) scale(0.82)">${directionC()}</g>
    <g transform="translate(${28 + COL * 2 + 224} ${220 + 100}) scale(0.42)">${directionC({ background: INK })}</g>

    <rect x="${28 + COL * 2}" y="${220 + cardH + gapY}" width="${CARD_W}" height="${cardH}" rx="14" fill="#070d18"/>
    <g transform="translate(${28 + COL * 2 + 34} ${220 + cardH + gapY + 44})">${directionC({ ink: '#ffffff', accent: CYAN })}</g>
    <g transform="translate(${28 + COL * 2 + 128} ${220 + cardH + gapY + 58}) scale(0.86)">${directionC({ ink: '#ffffff', accent: CYAN, background: '#141d30' })}</g>

    <rect x="${28 + COL * 2}" y="${220 + cardH * 2 + gapY * 2}" width="${CARD_W}" height="118" rx="14" fill="#ffffff" stroke="#e3e8ef"/>
    <text x="${28 + COL * 2 + 22}" y="${220 + cardH * 2 + gapY * 2 + 22}" font-family="${FAM}" font-size="10" fill="#8a99ad" letter-spacing="1.8">REDUCTION TEST</text>
    <g transform="translate(${28 + COL * 2 + 26} ${220 + cardH * 2 + gapY * 2 + 38}) scale(0.9)">${directionC()}</g>
    <g transform="translate(${28 + COL * 2 + 104} ${220 + cardH * 2 + gapY * 2 + 58}) scale(0.42)">${directionC({ background: INK })}</g>
    <g transform="translate(${28 + COL * 2 + 152} ${220 + cardH * 2 + gapY * 2 + 66}) scale(0.22)">${directionC({ background: INK })}</g>
    <text x="${28 + COL * 2 + 26}" y="${220 + cardH * 2 + gapY * 2 + 106}" font-family="${FAM}" font-size="10.5" fill="#94a3b8">S and T sharing one stroke</text>
  </g>

  <!-- ── verdict ───────────────────────────────────────── -->
  <g transform="translate(0 ${220 + cardH * 2 + gapY * 2 + 150})">
    <rect x="28" y="-16" width="${W - 56}" height="1.5" fill="#dde4ec"/>
    <text x="28" y="22" font-family="${FAM}" font-size="13.5" font-weight="700" fill="#0b1120">Why A wins</text>
    ${[
      'Its symbol carries the brand\'s own history: the ridge is Sharri, the crossbar is the T of Tech.',
      'It survives every reduction test — one colour, 16px, shopfront signage — on its own.',
      'It gives the motion a natural sequence: a line drawn up a mountain, then a bar landing under the crest.',
      'B leaves the shop with no avatar, and C needs its plate to keep a silhouette.',
    ].map((line, i) => `<g transform="translate(28 ${52 + i * 27})" font-family="${FAM}">
      <circle cx="4" cy="-4" r="2.4" fill="#0a7ea4"/>
      <text x="18" y="0" font-size="12.5" fill="#465873">${line.replace(/&/g, '&amp;').replace(/'/g, '&#39;')}</text>
    </g>`).join('')}
  </g>
</svg>`;

  await sharp(Buffer.from(svg), { density: 200 }).png().toFile(path.join(OUT, 'directions.png'));
  fs.writeFileSync(path.join(OUT, 'directions.svg'), svg);
  console.log(`Wrote brand/presentation/directions.png (${W}x${H})`);
})().catch((e) => { console.error(e); process.exit(1); });
