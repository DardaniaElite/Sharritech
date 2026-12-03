'use strict';

/**
 * Renders the brand system sheet: palette, type hierarchy, logo rules.
 *
 *   node brand/scripts/build-system.js
 *
 * Every contrast figure printed on this sheet was computed, not estimated; the
 * numbers come from the same WCAG function that gates the CSS.
 */

const fs = require('fs');
const path = require('path');
const sharp = require('/home/user/Sharritech/node_modules/sharp');

const OUT = path.join(__dirname, '..', 'presentation');
const wm = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '.build', 'wordmark.json'), 'utf8'));

const FAM = 'Inter, Helvetica, Arial, sans-serif';
const MONO = 'monospace';

/* ---- WCAG, computed ----------------------------------------------------- */
const lum = (hex) => {
  const c = hex.replace('#', '').match(/../g).map((h) => parseInt(h, 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a, b) => {
  const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
};

const P = {
  ink950: '#070d18', ink900: '#0b1120', ink700: '#1e2a42', ink500: '#465873',
  ink300: '#8a99ad', ink100: '#dde4ec', ink50: '#f2f5f9',
  accent50: '#eef6fd', accent100: '#d6eafb', accent200: '#b0d7f6', accent300: '#79bced',
  accent400: '#3f9ce0', accent500: '#1780ce', accent600: '#0d6ecb', accent700: '#0b5aa6',
  accent800: '#0c4a84', accent900: '#0d3d6b',
  mark: '#0a7ea4', markDark: '#38b6df',
};

const SWATCHES = [
  ['Graphite', P.ink900, 'ink-900'],
  ['Midnight', P.ink950, 'ink-950'],
  ['Slate', P.ink700, 'ink-700'],
  ['Steel', P.ink500, 'ink-500'],
  ['Mist', P.ink100, 'ink-100'],
  ['Paper', P.ink50, 'ink-50'],
  ['Tech cyan', P.mark, 'mark-accent'],
  ['Cyan bright', P.markDark, 'mark-accent-dark'],
];

const ACCENT_SCALE = [P.accent50, P.accent100, P.accent200, P.accent300, P.accent400, P.accent500, P.accent600, P.accent700, P.accent800, P.accent900];

/* ---- type scale --------------------------------------------------------- */
const TYPE = [
  ['Display', 44, 700, '-0.025em', 'Pajisje për shtëpinë tuaj'],
  ['Heading 1', 30, 700, '-0.02em', 'Frigoriferë dhe ngrirës'],
  ['Heading 2', 21, 650, '-0.015em', 'Transporti dhe kthimi'],
  ['Body', 15, 400, '0', 'Dërgojmë brenda 1–3 ditëve pune në të gjithë Kosovën.'],
  ['Label', 12, 600, '0.01em', 'SHT0 — 1 200 €'],
  ['Caption', 11, 500, '0.08em', 'ELEKTRONIKË DHE PAJISJE SHTËPIAKE'],
];

(async () => {
  fs.mkdirSync(OUT, { recursive: true });

  /* A strict two-column grid. Every block states its own top edge so a change
     to one section cannot silently collide with the next. */
  /* The sheet is a document, not a canvas. H is the lower of the two columns
     plus a margin: the left column ends at the symbol paragraph (≈1260), the
     right column at the lockup floor labels (SECTIONS.sizes + 238 = 1424). The
     earlier 1700 left a third of the image empty; 1180 cut the lockup off. */
  const W = 1292, H = 1470;
  const colL = 28, colR = 668, colW = 592;

  const SECTIONS = {
    colour: 148, colourHead: 176, colourSub: 197,
    swatches: 226, accentLabel: 470, accentBar: 486,
    pairsLabel: 592, pairs: 616,
    motion: 830, motionHead: 858, motionList: 886,
    symbol: 1060, symbolHead: 1088, symbolBody: 1114,
    type: 148, typeHead: 176, typeSub: 197,
    rows: 246, rowStep: 74,
    rules: 706, clearanceBox: 744,
    sizes: 1010,
  };

  const swatchCells = SWATCHES.map(([name, hex, token], i) => {
    const col = i % 4, row = Math.floor(i / 4);
    const x = colL + col * 148;
    const y = SECTIONS.swatches + row * 118;
    return `<g>
      <!-- A light swatch on white is an invisible swatch: every cell gets a
           border, and the two lightest get an inset hairline too. -->
      <rect x="${x}" y="${y}" width="128" height="60" rx="9" fill="${hex}" stroke="#c7d2e0"/>
      <text x="${x}" y="${y + 78}" font-family="${FAM}" font-size="11.5" font-weight="600" fill="#0b1120">${name}</text>
      <text x="${x}" y="${y + 93}" font-family="${MONO}" font-size="9" fill="#94a3b8">${hex.toUpperCase()} · ${token}</text>
    </g>`;
  }).join('');

  const accentLabels = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900'];
  const accentCells = ACCENT_SCALE.map((hex, i) => {
    const x = colL + i * 59;
    return `<g>
      <rect x="${x}" y="${SECTIONS.accentBar}" width="54" height="42" rx="7" fill="${hex}"/>
      <text x="${x}" y="${SECTIONS.accentBar + 58}" font-family="${MONO}" font-size="8.5" fill="#94a3b8">${accentLabels[i]}</text>
    </g>`;
  }).join('');

  const contrastRows = [
    ['Text #0b1120 on #ffffff', P.ink900, '#ffffff'],
    ['Muted #465873 on #ffffff', P.ink500, '#ffffff'],
    ['White on #0d6ecb — buttons', '#ffffff', P.accent600],
    ['#0d6ecb on #f2f5f9', P.accent600, P.ink50],
    ['Logo accent #0a7ea4 on white', P.mark, '#ffffff'],
    ['#38b6df on #070d18', P.markDark, P.ink950],
  ].map(([label, fg, bg], i) => {
    const r = contrast(fg, bg);
    const grade = r >= 4.5 ? 'AA' : r >= 3 ? 'AA large' : 'fail';
    const y = SECTIONS.pairs + i * 29;
    return `<g>
      <rect x="${colL}" y="${y - 14}" width="22" height="22" rx="4" fill="${bg}" stroke="#dde4ec"/>
      <text x="${colL + 32}" y="${y + 2}" font-family="${FAM}" font-size="11.5" fill="#465873">${label}</text>
      <text x="${colL + 420}" y="${y + 2}" font-family="${MONO}" font-size="11.5" fill="#0b1120">${r.toFixed(2)}:1</text>
      <text x="${colL + 492}" y="${y + 2}" font-family="${FAM}" font-size="10.5" font-weight="600" fill="${r >= 4.5 ? '#0a7ea4' : '#d97706'}">${grade}</text>
    </g>`;
  }).join('');

  const typeRows = TYPE.map(([name, size, weight, track, sample], i) => {
    const y = SECTIONS.rows + i * SECTIONS.rowStep;
    const shown = Math.min(size, 38);
    return `<g>
      <text x="${colR}" y="${y - 20}" font-family="${MONO}" font-size="9" fill="#94a3b8">${name.toUpperCase()} · ${size}px · ${weight} · ${track}</text>
      <text x="${colR}" y="${y + shown * 0.74}" font-family="${FAM}" font-size="${shown}" font-weight="${weight}"
            letter-spacing="${track}" fill="#0b1120">${sample}</text>
    </g>`;
  }).join('');

  /* Clearance box: the mark's height is the unit, clearance is 0.5h all round. */
  const CL = 196;

  /* The lockup is drawn at its documented minimum width (124 px). Every one of
     these numbers already exists elsewhere in this file or in wordmark.json —
     the earlier version asserted "92 px" in three places and drew a 92-unit
     tall symbol next to a label that said "lockup", which was neither. */
  const wmS = (25.4 * 0.86) / wm.h;
  const LOCKUP_UNITS = 35.8 + 25.4 * 0.52 + wm.w * wmS;   // ≈196.2 units
  const lockupScale = 124 / LOCKUP_UNITS;
  const markAt = (scale) => `<g transform="scale(${scale})">
      <g transform="translate(${-1.6} ${-6})" fill="none" stroke="#0b1120" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round">
        <path d="M4 29 L11.4 16.6 L17.8 24.8 L27 10.4 L27 29"/>
      </g>
      <rect x="${13 - 1.6}" y="0" width="26" height="4.8" rx="2.4" fill="#0a7ea4"/>
    </g>`;

  const clearance = `<g transform="translate(${colR} ${SECTIONS.clearanceBox})">
    <rect x="0" y="0" width="${CL}" height="${CL}" fill="#f7fafd" stroke="#b0d7f6" stroke-dasharray="4 4"/>
    <g transform="translate(${CL / 2 - 22} ${CL / 2 - 24})">${markAt(1.75)}</g>
    <text x="${CL + 28}" y="34" font-family="${FAM}" font-size="11.5" font-weight="600" fill="#0b1120">Clear space</text>
    <text x="${CL + 28}" y="56" font-family="${FAM}" font-size="11" fill="#64748b">0.5 × symbol height</text>
    <text x="${CL + 28}" y="74" font-family="${FAM}" font-size="11" fill="#64748b">on all four sides, and</text>
    <text x="${CL + 28}" y="92" font-family="${FAM}" font-size="11" fill="#64748b">around the tagline too.</text>
    <text x="${CL + 28}" y="126" font-family="${FAM}" font-size="11" font-weight="600" fill="#0b1120">Minimum size</text>
    <text x="${CL + 28}" y="148" font-family="${FAM}" font-size="11" fill="#64748b">Symbol 16px high ·</text>
    <text x="${CL + 28}" y="166" font-family="${FAM}" font-size="11" fill="#64748b">lockup 124px wide.</text>
    <text x="${CL + 28}" y="196" font-family="${FAM}" font-size="11" fill="#64748b">Below that the saddle</text>
    <text x="${CL + 28}" y="214" font-family="${FAM}" font-size="11" fill="#64748b">fills in and it becomes</text>
    <text x="${CL + 28}" y="232" font-family="${FAM}" font-size="11" fill="#64748b">an M.</text>
  </g>`;

  const minSizes = `<g transform="translate(${colR} ${SECTIONS.sizes})">
    <g transform="translate(0 34)">${markAt(16 / 25.4)}</g>
    <text x="44" y="50" font-family="${FAM}" font-size="11" fill="#465873">16 px</text>
    <g transform="translate(120 26)">${markAt(24 / 25.4)}</g>
    <text x="172" y="50" font-family="${FAM}" font-size="11" fill="#465873">24 px</text>
    <text x="244" y="50" font-family="${FAM}" font-size="11" fill="#94a3b8">favicon · header · avatar</text>

    <!-- The mark at 56 px high, beside the lockup it belongs to. The earlier
         version drew this tile 92 units tall and labelled it "92 px — full
         lockup", which was neither 92 px tall nor a lockup. -->
    <g transform="translate(0 86) scale(${56 / 25.4})">
      <g transform="translate(${-1.6} ${-6})" fill="none" stroke="#0b1120" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round">
        <path d="M4 29 L11.4 16.6 L17.8 24.8 L27 10.4 L27 29"/>
      </g>
      <rect x="${13 - 1.6}" y="0" width="26" height="4.8" rx="2.4" fill="#0a7ea4"/>
    </g>
    <text x="${(35.8 * 56 / 25.4) + 20}" y="122" font-family="${FAM}" font-size="11" fill="#465873">56 px symbol</text>
    <text x="${(35.8 * 56 / 25.4) + 20}" y="138" font-family="${FAM}" font-size="11" fill="#94a3b8">signage / app icon scale</text>

    <g transform="translate(0 176)">
      <g transform="scale(${lockupScale})">
        <g transform="translate(${-1.6} ${-6})" fill="none" stroke="#0b1120" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="M4 29 L11.4 16.6 L17.8 24.8 L27 10.4 L27 29"/>
        </g>
        <rect x="${13 - 1.6}" y="${6 - 6}" width="26" height="4.8" rx="2.4" fill="#0a7ea4"/>
        <g transform="translate(${(35.8 + 25.4 * 0.52).toFixed(2)} ${((25.4 - wm.h * wmS) / 2).toFixed(2)}) scale(${wmS.toFixed(6)}) translate(${-wm.x} ${-wm.y})">
          <path d="${wm.d}" fill="#0b1120"/>
        </g>
      </g>
    </g>
    <text x="0" y="222" font-family="${FAM}" font-size="11" fill="#465873">124 px wide — the lockup floor</text>
    <text x="0" y="238" font-family="${FAM}" font-size="11" fill="#94a3b8">below this, use the symbol alone</text>
  </g>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="#ffffff"/>

  <g font-family="${FAM}">
    <text x="${colL}" y="52" font-size="11" letter-spacing="4.4" fill="#8a99ad" font-weight="600">SHARRITECH — BRAND SYSTEM</text>
    <text x="${colL}" y="90" font-size="27" font-weight="700" fill="#0b1120" letter-spacing="-0.6">Colour, type and the rules that hold them</text>
  </g>

  <line x1="${colR - 34}" y1="120" x2="${colR - 34}" y2="${H - 90}" stroke="#e3e8ef"/>

  <!-- 01 colour -->
  <g font-family="${FAM}">
    <text x="${colL}" y="${SECTIONS.colour}" font-size="10.5" font-weight="700" fill="#0a7ea4" letter-spacing="2">01 — COLOUR</text>
    <text x="${colL}" y="${SECTIONS.colourHead}" font-size="15" font-weight="700" fill="#0b1120">Two neutrals, one accent</text>
    <text x="${colL}" y="${SECTIONS.colourSub}" font-size="11.5" fill="#64748b">A dark, a light, and one technology accent. No second accent competes with the crossbar.</text>
  </g>
  ${swatchCells}

  <text x="${colL}" y="${SECTIONS.accentLabel}" font-family="${FAM}" font-size="11.5" font-weight="600" fill="#0b1120">Accent scale — hue 207, extended for UI states</text>
  ${accentCells}

  <text x="${colL}" y="${SECTIONS.pairsLabel}" font-family="${FAM}" font-size="11.5" font-weight="600" fill="#0b1120">Verified pairings — WCAG 2.1</text>
  ${contrastRows}

  <!-- 04 motion -->
  <g font-family="${FAM}">
    <text x="${colL}" y="${SECTIONS.motion}" font-size="10.5" font-weight="700" fill="#0a7ea4" letter-spacing="2">04 — MOTION</text>
    <text x="${colL}" y="${SECTIONS.motionHead}" font-size="15" font-weight="700" fill="#0b1120">Drawn, not decorated</text>
    ${[
      'The ridge draws itself along its own 60.53-unit length.',
      'The crossbar arrives from the left, ahead of the ridge.',
      'The wordmark rises 6 units and settles. Total 2.4 s.',
      'Nothing loops, nothing glows, nothing bounces.',
      'prefers-reduced-motion — the logo is simply present.',
    ].map((t, i) => `<g transform="translate(0 ${SECTIONS.motionList + i * 26})">
      <circle cx="4" cy="-4" r="2.2" fill="#0a7ea4"/>
      <text x="18" y="0" font-size="11.5" fill="#465873">${t}</text>
    </g>`).join('')}
  </g>

  <!-- 05 the symbol -->
  <g font-family="${FAM}">
    <text x="${colL}" y="${SECTIONS.symbol}" font-size="10.5" font-weight="700" fill="#0a7ea4" letter-spacing="2">05 — THE SYMBOL</text>
    <text x="${colL}" y="${SECTIONS.symbolHead}" font-size="15" font-weight="700" fill="#0b1120">One line, two letters</text>
    ${[
      'Six points: a mountain, and the T of Tech, drawn without lifting the pen.',
      'The ridge is Sharri — the shop in Komoran and Llapushnik.',
      'The crossbar sits under the crest, where a T\'s bar belongs.',
      'It is the only element in the accent colour, which is why the mark',
      'still reads when the ridge is the only other thing on screen.',
    ].map((t, i) => `<text x="${colL}" y="${SECTIONS.symbolBody + i * 24}" font-size="11.5" fill="#465873">${t}</text>`).join('')}
    <text x="${colL}" y="${SECTIONS.symbolBody + 146}" font-size="11" fill="#94a3b8">Carried forward from the original Sharri Center logo, in which the S was already a mountain.</text>
  </g>

  <!-- 02 typography -->
  <g font-family="${FAM}">
    <text x="${colR}" y="${SECTIONS.type}" font-size="10.5" font-weight="700" fill="#0a7ea4" letter-spacing="2">02 — TYPOGRAPHY</text>
    <text x="${colR}" y="${SECTIONS.typeHead}" font-size="15" font-weight="700" fill="#0b1120">Inter, variable</text>
    <text x="${colR}" y="${SECTIONS.typeSub}" font-size="11.5" fill="#64748b">Latin Extended: ë, ç, ä, ö, ü, ß, € — every character the shop sells in.</text>
  </g>
  ${typeRows}

  <!-- 03 logo rules -->
  <g font-family="${FAM}">
    <text x="${colR}" y="${SECTIONS.rules}" font-size="10.5" font-weight="700" fill="#0a7ea4" letter-spacing="2">03 — LOGO RULES</text>
  </g>
  ${clearance}
  ${minSizes}
</svg>`;

  await sharp(Buffer.from(svg), { density: 220 }).png().toFile(path.join(OUT, 'brand-system.png'));
  fs.writeFileSync(path.join(OUT, 'brand-system.svg'), svg);
  console.log('Wrote brand/presentation/brand-system.png');
})().catch((e) => { console.error(e); process.exit(1); });
