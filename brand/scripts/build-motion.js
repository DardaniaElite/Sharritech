'use strict';

/**
 * Generates the SharriTech motion assets.
 *
 *   node brand/scripts/build-motion.js
 *
 * The reveal is built out of the logo's own geometry, not applied to it:
 *
 *   1. the crossbar slides in from the left — the accent arrives first,
 *   2. the ridge draws itself up the mountain and down the stem, left to right,
 *      the way a line would be drawn by hand,
 *   3. the wordmark rises the last 6 units with a short, damped settle.
 *
 * The whole thing is 2.4 s and it ends exactly on the resting logo, so it can be
 * dropped in front of a page load without a jump.
 *
 * Motion timing lives in one table below. Retime by editing numbers here, not by
 * hand-editing SVG.
 */

const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'motion');
const STROKE = 4.8;
const RIDGE = 'M4 29 L11.4 16.6 L17.8 24.8 L27 10.4 L27 29';
const RIDGE_LEN = 60.53;

/* The mark's own bounds, repeated from build-logo.js so this file can be read
   on its own. Keep the two in step. */
const B = { x: 1.6, y: 6.0, w: 35.8, h: 25.4 };
const BAR = { x: 13.0, y: 6.0, w: 26.0, h: 4.8, r: 2.4 };

const INK = '#0b1120';
const ACCENT = '#0a7ea4';
const CYAN = '#38b6df';
const WHITE = '#ffffff';

/** Wordmark path, generated once by build-logo.js. */
const wmMeta = (() => {
  const file = path.join(__dirname, '..', '.build', 'wordmark.json');
  if (!fs.existsSync(file)) {
    throw new Error('Run brand/scripts/build-logo.js first: it writes .build/wordmark.json');
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'));
})();

/* ------------------------------------------------------------------ timing */

const TIMING = {
  reveal: {
    bar:    { start: 0.15, dur: 0.55 },
    ridge:  { start: 0.38, dur: 1.05 },
    word:   { start: 1.15, dur: 0.62 },
    settle: { start: 1.78, dur: 0.55 },
  },
  compact: {
    bar:    { start: 0.05, dur: 0.34 },
    ridge:  { start: 0.16, dur: 0.68 },
  },
  loop: { period: 6.0 },
};

const pct = (t, total) => `${((t / total) * 100).toFixed(2)}%`;
const cx = (B.x + B.w / 2).toFixed(2);
const cy = (B.y + B.h / 2).toFixed(2);

/* ------------------------------------------------------------- reveal svg */

function revealSvg({ ink = INK, accent = ACCENT, background = null, width = 640 }) {
  const T = 2.4;
  const gap = B.h * 0.52;
  const scale = (B.h * 0.86) / wmMeta.h;
  const wmW = wmMeta.w * scale;
  const totalW = B.w + gap + wmW;
  const pad = 3;
  const W = totalW + pad * 2;
  const H = B.h + pad * 2;

  const bg = background ? `<rect x="0" y="0" width="${W.toFixed(2)}" height="${H.toFixed(2)}" fill="${background}"/>` : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W.toFixed(2)} ${H.toFixed(2)}" width="${width}" height="${Math.round((width * H) / W)}" role="img" aria-label="SharriTech">
  <title>SharriTech</title>
  ${bg}
  <style>
    .st-bar   { animation: st-bar   ${TIMING.reveal.bar.dur}s cubic-bezier(.22,1,.36,1) ${TIMING.reveal.bar.start}s both; }
    .st-ridge { animation: st-ridge ${TIMING.reveal.ridge.dur}s cubic-bezier(.36,.62,.28,1) ${TIMING.reveal.ridge.start}s both; }
    .st-word  { animation: st-word  ${TIMING.reveal.word.dur}s cubic-bezier(.22,1,.36,1) ${TIMING.reveal.word.start}s both; }
    .st-settle{ animation: st-settle ${TIMING.reveal.settle.dur}s cubic-bezier(.22,1,.36,1) ${TIMING.reveal.settle.start}s both; }

    @keyframes st-bar {
      from { transform: translateX(-9px); opacity: 0; }
      60%  { opacity: 1; }
      to   { transform: translateX(0); opacity: 1; }
    }
    /* A path with stroke-dashoffset equal to its own length still paints a dot:
       the round cap sits at the start point. Hiding the stroke for the first
       instant is what makes the reveal begin from nothing. */
    @keyframes st-ridge {
      0%   { stroke-dashoffset: ${RIDGE_LEN}; opacity: 0; }
      2%   { stroke-dashoffset: ${RIDGE_LEN}; opacity: 1; }
      100% { stroke-dashoffset: 0; opacity: 1; }
    }
    @keyframes st-word {
      from { transform: translateY(6px); opacity: 0; }
      to   { transform: translateY(0); opacity: 1; }
    }
    /* A 1% breathe at the very end: enough to feel alive, far too small to be a
       "logo animation". */
    @keyframes st-settle {
      from { transform: scale(1); }
      45%  { transform: scale(1.012); }
      to   { transform: scale(1); }
    }
    @media (prefers-reduced-motion: reduce) {
      .st-bar, .st-ridge, .st-word, .st-settle { animation: none !important; }
      .st-ridge { stroke-dashoffset: 0 !important; }
    }
  </style>

  <g transform="translate(${pad} ${pad})">
    <g class="st-settle" style="transform-origin:${(B.w / 2).toFixed(2)}px ${(B.h / 2).toFixed(2)}px">
      <g transform="translate(${-B.x} ${-B.y})">
        <path class="st-ridge" d="${RIDGE}" fill="none" stroke="${ink}" stroke-width="${STROKE}"
              stroke-linecap="round" stroke-linejoin="round"
              stroke-dasharray="${RIDGE_LEN}" stroke-dashoffset="0"/>
        <rect class="st-bar" x="${BAR.x}" y="${BAR.y}" width="${BAR.w}" height="${BAR.h}"
              rx="${BAR.r}" fill="${accent}" style="transform-origin:${(BAR.x + BAR.w / 2).toFixed(2)}px ${(BAR.y + BAR.h / 2).toFixed(2)}px"/>
      </g>
    </g>
    <g class="st-word" style="transform-origin:${(B.w + gap + wmW / 2).toFixed(2)}px ${(B.h / 2).toFixed(2)}px">
      <g transform="translate(${(B.w + gap).toFixed(3)} ${((B.h - wmMeta.h * scale) / 2).toFixed(3)}) scale(${scale.toFixed(6)}) translate(${-wmMeta.x} ${-wmMeta.y})">
        <path d="${wmMeta.d}" fill="${ink}"/>
      </g>
    </g>
  </g>
</svg>
`;
}

/* ------------------------------------------------------------ compact mark */

/**
 * Compact mark, for loading states and app splash screens.
 *
 * `once` plays the draw and stops on the finished symbol — that is the splash.
 * `loop` is the promotional version: the ridge draws, the bar lands, everything
 * holds for a few seconds, then it wipes out cleanly from the start. The hold is
 * what makes it a brand loop rather than a nervous tic.
 */
function compactSvg({ ink = WHITE, accent = CYAN, background = null, width = 256, once = true }) {
  const pad = 2.2;
  const W = B.w + pad * 2;
  const H = B.h + pad * 2;
  const bg = background ? `<rect width="${W.toFixed(2)}" height="${H.toFixed(2)}" fill="${background}"/>` : '';

  const drawRule = once
    ? `stroke-dasharray: ${RIDGE_LEN}; animation: c-draw ${TIMING.compact.ridge.dur}s cubic-bezier(.36,.62,.28,1) ${TIMING.compact.ridge.start}s both;`
    : `stroke-dasharray: ${RIDGE_LEN}; animation: c-draw-loop ${TIMING.loop.period}s cubic-bezier(.5,0,.2,1) 0s infinite;`;
  const barRule = once
    ? `animation: c-bar ${TIMING.compact.bar.dur}s cubic-bezier(.22,1,.36,1) ${TIMING.compact.bar.start}s both;`
    : `animation: c-bar-loop ${TIMING.loop.period}s cubic-bezier(.5,0,.2,1) 0s infinite;`;

  const keyframes = once
    ? `    @keyframes c-draw {
      0%   { stroke-dashoffset: ${RIDGE_LEN}; opacity: 0; }
      4%   { stroke-dashoffset: ${RIDGE_LEN}; opacity: 1; }
      100% { stroke-dashoffset: 0; opacity: 1; }
    }
    @keyframes c-bar {
      from { opacity: 0; transform: translateX(-6px); }
      to   { opacity: 1; transform: translateX(0); }
    }`
    : `    /* 0–15% draw · hold to 82% · 82–90% fade · rest empty */
    @keyframes c-draw-loop {
      0%        { stroke-dashoffset: ${RIDGE_LEN}; opacity: 0; }
      1%        { stroke-dashoffset: ${RIDGE_LEN}; opacity: 1; }
      15%       { stroke-dashoffset: 0; opacity: 1; }
      82%       { stroke-dashoffset: 0; opacity: 1; }
      90%, 100% { stroke-dashoffset: 0; opacity: 0; }
    }
    @keyframes c-bar-loop {
      0%        { opacity: 0; transform: translateX(-6px); }
      15%       { opacity: 1; transform: translateX(0); }
      82%       { opacity: 1; transform: translateX(0); }
      90%, 100% { opacity: 0; transform: translateX(-6px); }
    }`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W.toFixed(2)} ${H.toFixed(2)}" width="${width}" height="${Math.round((width * H) / W)}" role="img" aria-label="SharriTech">
  <title>SharriTech</title>
  ${bg}
  <style>
    .c-ridge { ${drawRule} }
    .c-bar   { ${barRule} }
${keyframes}
    @media (prefers-reduced-motion: reduce) {
      .c-ridge, .c-bar { animation: none !important; opacity: 1 !important; }
      .c-ridge { stroke-dashoffset: 0 !important; }
    }
  </style>
  <g transform="translate(${pad} ${pad}) translate(${-B.x} ${-B.y})">
    <path class="c-ridge" d="${RIDGE}" fill="none" stroke="${ink}" stroke-width="${STROKE}"
          stroke-linecap="round" stroke-linejoin="round" stroke-dashoffset="0"/>
    <rect class="c-bar" x="${BAR.x}" y="${BAR.y}" width="${BAR.w}" height="${BAR.h}" rx="${BAR.r}" fill="${accent}"/>
  </g>
</svg>
`;
}

/* -------------------------------------------------------------------- main */

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const write = (name, body) => {
    fs.writeFileSync(path.join(OUT, name), body);
    console.log('  ' + name);
  };

  console.log('Motion assets:');
  write('sharritech-reveal.svg', revealSvg({}));
  write('sharritech-reveal-dark.svg', revealSvg({ ink: WHITE, accent: CYAN, background: '#070d18' }));
  write('sharritech-reveal-light.svg', revealSvg({ ink: INK, accent: ACCENT, background: '#f2f5f9' }));
  write('sharritech-compact.svg', compactSvg({ once: true }));
  write('sharritech-compact-loop.svg', compactSvg({ once: false }));
  write('sharritech-compact-dark.svg', compactSvg({ ink: INK, accent: ACCENT, background: '#ffffff', once: true }));

  console.log(`\nWrote 6 motion assets to brand/motion/`);
})().catch((e) => { console.error(e); process.exit(1); });
