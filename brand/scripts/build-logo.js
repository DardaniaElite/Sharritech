'use strict';

/**
 * Generates every static SharriTech logo asset from one source of geometry.
 *
 *   node brand/scripts/build-logo.js
 *
 * The mark is drawn twice on purpose:
 *
 *   `markSolid()`  — merged path data, for the browser header where a single
 *                    fill means crisp rendering at 21px and no seams.
 *   `markParts()`  — the two strokes as separate elements, for the animated
 *                    reveal, which has to move the ridge and the stem apart.
 *
 * Both come from the same numbers, so the animated logo cannot drift away from
 * the static one.
 */

const fs = require('fs');
const path = require('path');
const wawoff2 = require('/home/user/Sharritech/node_modules/wawoff2');
const opentype = require('/home/user/Sharritech/node_modules/opentype.js');
const sharp = require('/home/user/Sharritech/node_modules/sharp');

const ROOT = path.join(__dirname, '..');
const OUT = { logo: path.join(ROOT, 'logo'), social: path.join(ROOT, 'social'), motion: path.join(ROOT, 'motion') };

// ---------------------------------------------------------------- geometry

/**
 * The mark: Sharri's ridge climbing into a T.
 *
 * One continuous 4.8-unit stroke. It starts on the baseline, rises to a minor
 * peak, drops into the saddle — the valley between the two Sharri ridges — then
 * climbs the major ridge and turns straight down to become the T's stem. The
 * crossbar is set exactly under the crest, where a T's bar belongs.
 *
 * Everything is on a 38 x 36 grid so the icon box is easily squared.
 */
const GRID = { w: 38, h: 36 };
const STROKE = 4.8;
const RIDGE = 'M4 29 L11.4 16.6 L17.8 24.8 L27 10.4 L27 29';
const BAR = { x: 13.0, y: 6.0, w: 26.0, h: 4.8, r: 2.4 };

/** Tight bounds of the drawn artwork, for viewBox trimming. */
const BOUNDS = { x: 4 - STROKE / 2, y: 6.0, w: 35 + STROKE / 2 - (4 - STROKE / 2), h: 29 + STROKE / 2 - 6.0 };

const INK = '#0b1120';
const ACCENT = '#0a7ea4';
const CYAN = '#38b6df';   // accent for dark backgrounds
const WHITE = '#ffffff';

// ------------------------------------------------------------ wordmark path

const WORDMARK_FILE = '/home/user/Sharritech/node_modules/@fontsource/inter/files/inter-latin-800-normal.woff2';
const TRACKING = -32;

async function buildWordmark() {
  const ttf = await wawoff2.decompress(fs.readFileSync(WORDMARK_FILE));
  const font = opentype.parse(ttf.buffer.slice(ttf.byteOffset, ttf.byteOffset + ttf.byteLength));

  let cursor = 0;
  const parts = [];
  for (const ch of 'SharriTech') {
    const glyph = font.charToGlyph(ch);
    if (!glyph || glyph.index === 0) throw new Error(`Inter is missing the glyph "${ch}"`);
    parts.push(glyph.getPath(cursor, 0, font.unitsPerEm));
    cursor += glyph.advanceWidth + TRACKING;
  }
  const combined = new opentype.Path();
  for (const p of parts) combined.commands.push(...p.commands);

  const bb = combined.getBoundingBox();
  return {
    d: combined.toPathData(2),
    x: bb.x1,
    y: bb.y1,
    w: bb.x2 - bb.x1,
    h: bb.y2 - bb.y1,
  };
}

// --------------------------------------------------------------- emitters

/**
 * The mark is drawn on a grid that starts at 4,29 etc. Every emitter below wraps
 * it in a translate that moves its top-left corner to the origin, so a lockup
 * can treat the symbol as a clean 0,0 → w,h box and its neighbours never have
 * to know about the drawing coordinates.
 */
const MARK = {
  w: BOUNDS.w,
  h: BOUNDS.h,
  origin: `translate(${-BOUNDS.x} ${-BOUNDS.y})`,
};

function markBody({ ink = INK, accent = ACCENT }) {
  return `    <g fill="none" stroke="${ink}" stroke-width="${STROKE}" stroke-linecap="round" stroke-linejoin="round"><path d="${RIDGE}"/></g>
    <rect x="${BAR.x}" y="${BAR.y}" width="${BAR.w}" height="${BAR.h}" rx="${BAR.r}" fill="${accent}"/>`;
}

/** The symbol alone, in its own normalised box, optionally on a plate. */
function markSvg({ ink = INK, accent = ACCENT, size = 512, background = null, radius = 0 }) {
  const pad = MARK.h * 0.06;
  const vb = `${-pad} ${-pad} ${MARK.w + pad * 2} ${MARK.h + pad * 2}`;
  const ratio = (MARK.h + pad * 2) / (MARK.w + pad * 2);
  const bg = background ? `<rect x="${-pad}" y="${-pad}" width="${MARK.w + pad * 2}" height="${MARK.h + pad * 2}" ${radius ? `rx="${radius}"` : ''} fill="${background}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="${size}" height="${Math.round(size * ratio)}" role="img" aria-label="SharriTech">
${bg}  <g transform="${MARK.origin}">
${markBody({ ink, accent })}
  </g>
</svg>
`;
}

/**
 * Horizontal lockup.
 *
 * The wordmark's *bounding* height is set to 0.86 of the symbol's height. Because
 * "SharriTech" has ascenders and an i-dot but no descenders, its bounding box is
 * taller than its cap height, so matching the boxes rather than the cap heights
 * is what makes the two read as one object rather than a symbol with a caption.
 */
function lockupSvg(wm, { ink = INK, accent = ACCENT, gap = 0.52 } = {}) {
  const gapUnits = MARK.h * gap;
  const scale = (MARK.h * 0.86) / wm.h;
  const wmW = wm.w * scale;
  const pad = MARK.h * 0.06;
  const w = MARK.w + gapUnits + wmW;
  const h = MARK.h;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${w + pad * 2} ${h + pad * 2}" role="img" aria-label="SharriTech">
  <g transform="${MARK.origin}">
${markBody({ ink, accent })}
  </g>
  <g transform="translate(${(MARK.w + gapUnits).toFixed(3)} ${((h - wm.h * scale) / 2).toFixed(3)}) scale(${scale.toFixed(6)}) translate(${-wm.x} ${-wm.y})">
    <path d="${wm.d}" fill="${ink}"/>
  </g>
</svg>
`;
}

/** Stacked lockup for square and portrait contexts. */
function stackedSvg(wm, { ink = INK, accent = ACCENT } = {}) {
  const wmW = MARK.w * 1.35;
  const scale = wmW / wm.w;
  const gap = MARK.h * 0.3;
  const pad = MARK.h * 0.08;
  const w = Math.max(MARK.w, wmW);
  const h = MARK.h + gap + wm.h * scale;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${w + pad * 2} ${h + pad * 2}" role="img" aria-label="SharriTech">
  <g transform="translate(${((w - MARK.w) / 2).toFixed(3)} 0) ${MARK.origin}">
${markBody({ ink, accent })}
  </g>
  <g transform="translate(${((w - wmW) / 2).toFixed(3)} ${(MARK.h + gap).toFixed(3)}) scale(${scale.toFixed(6)}) translate(${-wm.x} ${-wm.y})">
    <path d="${wm.d}" fill="${ink}"/>
  </g>
</svg>
`;
}

// ------------------------------------------------------------------- main

(async () => {
  for (const dir of Object.values(OUT)) fs.mkdirSync(dir, { recursive: true });

  const wm = await buildWordmark();
  console.log(`wordmark: ${wm.w.toFixed(0)} x ${wm.h.toFixed(0)} units, ${wm.d.length} chars`);

  /* The motion build needs the same outlines. Writing them here rather than
     duplicating the font call keeps one copy of the wordmark in the repository. */
  fs.mkdirSync(path.join(ROOT, '.build'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, '.build', 'wordmark.json'), JSON.stringify(wm));

  const written = [];
  const write = (file, body) => { fs.writeFileSync(file, body); written.push(file); };

  // --- symbol -------------------------------------------------------------
  write(path.join(OUT.logo, 'sharritech-symbol.svg'), markSvg({}));
  write(path.join(OUT.logo, 'sharritech-symbol-dark.svg'), markSvg({ ink: WHITE, accent: CYAN }));
  write(path.join(OUT.logo, 'sharritech-symbol-black.svg'), markSvg({ ink: '#000000', accent: '#000000' }));
  write(path.join(OUT.logo, 'sharritech-symbol-white.svg'), markSvg({ ink: WHITE, accent: WHITE }));

  // --- horizontal lockups -------------------------------------------------
  write(path.join(OUT.logo, 'sharritech-logo.svg'), lockupSvg(wm, {}));
  write(path.join(OUT.logo, 'sharritech-logo-dark.svg'), lockupSvg(wm, { ink: WHITE, accent: CYAN }));
  write(path.join(OUT.logo, 'sharritech-logo-black.svg'), lockupSvg(wm, { ink: '#000000', accent: '#000000' }));
  write(path.join(OUT.logo, 'sharritech-logo-white.svg'), lockupSvg(wm, { ink: WHITE, accent: WHITE }));

  // --- stacked lockup (square contexts) -----------------------------------
  const stackPad = GRID.w * 0.06;
  const markH = BOUNDS.h;
  const wmW = 62;                                  // stacked wordmark width in units
  const scaleS = wmW / wm.w;
  const stackW = wmW + stackPad * 2;
  const stackH = markH + 9 + wm.h * scaleS + stackPad * 2;
  const stacked = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${stackW.toFixed(2)} ${stackH.toFixed(2)}" role="img" aria-label="SharriTech">
  <g transform="translate(${((stackW - BOUNDS.w) / 2).toFixed(2)} ${stackPad})">
    <g fill="none" stroke="${INK}" stroke-width="${STROKE}" stroke-linecap="round" stroke-linejoin="round"><path d="${RIDGE}"/></g>
    <rect x="${BAR.x}" y="${BAR.y}" width="${BAR.w}" height="${BAR.h}" rx="${BAR.r}" fill="${ACCENT}"/>
  </g>
  <g transform="translate(${stackPad} ${(stackPad + markH + 9).toFixed(2)}) scale(${scaleS.toFixed(6)}) translate(${-wm.x} ${-wm.y})">
    <path d="${wm.d}" fill="${INK}"/>
  </g>
</svg>
`;
  write(path.join(OUT.logo, 'sharritech-logo-stacked.svg'), stacked);

  // --- rasters ------------------------------------------------------------
  const rasters = [
    ['sharritech-logo.svg', 'sharritech-logo.png', 1600],
    ['sharritech-logo-dark.svg', 'sharritech-logo-dark.png', 1600],
    ['sharritech-logo-black.svg', 'sharritech-logo-black.png', 1600],
    ['sharritech-logo-white.svg', 'sharritech-logo-white.png', 1600],
    ['sharritech-symbol.svg', 'sharritech-symbol.png', 1024],
    ['sharritech-symbol-dark.svg', 'sharritech-symbol-dark.png', 1024],
    ['sharritech-symbol-black.svg', 'sharritech-symbol-black.png', 1024],
    ['sharritech-symbol-white.svg', 'sharritech-symbol-white.png', 1024],
    ['sharritech-logo-stacked.svg', 'sharritech-logo-stacked.png', 1200],
  ];
  for (const [svgName, pngName, width] of rasters) {
    await sharp(path.join(OUT.logo, svgName), { density: 600 })
      .resize({ width })
      .png({ compressionLevel: 9 })
      .toFile(path.join(OUT.logo, pngName));
    written.push(path.join(OUT.logo, pngName));
  }

  // --- social avatar ------------------------------------------------------
  const avatar = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">
  <rect width="400" height="400" fill="${INK}"/>
  <g transform="translate(200 200) scale(5.6) translate(${-19} ${-18.4})">
    <g fill="none" stroke="${WHITE}" stroke-width="${STROKE}" stroke-linecap="round" stroke-linejoin="round"><path d="${RIDGE}"/></g>
    <rect x="${BAR.x}" y="${BAR.y}" width="${BAR.w}" height="${BAR.h}" rx="${BAR.r}" fill="${CYAN}"/>
  </g>
</svg>
`;
  write(path.join(OUT.social, 'sharritech-avatar.svg'), avatar);
  await sharp(path.join(OUT.social, 'sharritech-avatar.svg'), { density: 300 }).resize({ width: 1024 }).png().toFile(path.join(OUT.social, 'sharritech-avatar.png'));

  // --- favicons -----------------------------------------------------------
  const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="SharriTech">
  <rect width="64" height="64" rx="14" fill="${INK}"/>
  <g transform="translate(32 32) scale(1.42) translate(${-19} ${-18.4})">
    <g fill="none" stroke="${WHITE}" stroke-width="${STROKE}" stroke-linecap="round" stroke-linejoin="round"><path d="${RIDGE}"/></g>
    <rect x="${BAR.x}" y="${BAR.y}" width="${BAR.w}" height="${BAR.h}" rx="${BAR.r}" fill="${CYAN}"/>
  </g>
</svg>
`;
  write(path.join(OUT.logo, 'favicon.svg'), favicon);

  for (const size of [16, 32, 48, 64, 180, 192, 512]) {
    await sharp(path.join(OUT.logo, 'favicon.svg'), { density: 1200 })
      .resize({ width: size, height: size, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toFile(path.join(OUT.logo, `favicon-${size}.png`));
  }

  console.log(`\nWrote ${written.length} logo assets.`);
  console.log(JSON.stringify({ bounds: BOUNDS, grid: GRID, stroke: STROKE }, null, 2));
})().catch((error) => { console.error(error); process.exit(1); });
