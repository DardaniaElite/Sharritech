'use strict';

/**
 * Renders the reveal animation as a filmstrip so it can actually be looked at.
 *
 *   node brand/scripts/verify-motion.js
 *
 * CSS animation in an SVG cannot be sampled by a rasteriser, so this rebuilds
 * the same keyframes in JavaScript and emits one PNG per frame. It is a proof
 * that the timing table produces a readable sequence — not the shipped asset.
 */

const fs = require('fs');
const path = require('path');
const sharp = require('/home/user/Sharritech/node_modules/sharp');

const ROOT = path.join(__dirname, '..');
const wm = JSON.parse(fs.readFileSync(path.join(ROOT, '.build', 'wordmark.json'), 'utf8'));

const STROKE = 4.8;
const RIDGE = 'M4 29 L11.4 16.6 L17.8 24.8 L27 10.4 L27 29';
const RIDGE_LEN = 60.53;
const B = { x: 1.6, y: 6.0, w: 35.8, h: 25.4 };
const BAR = { x: 13.0, y: 6.0, w: 26.0, h: 4.8, r: 2.4 };

const INK = '#0b1120';
const ACCENT = '#0a7ea4';

/* The same easings the SVG uses, evaluated in JS. cubic-bezier(x1,y1,x2,y2) */
function bezier(x1, y1, x2, y2) {
  const A = (a, b) => 1 - 3 * b + 3 * a;
  const Bf = (a, b) => 3 * b - 6 * a;
  const C = (a) => 3 * a;
  const calc = (t, a, b) => ((A(a, b) * t + Bf(a, b)) * t + C(a)) * t;
  const slope = (t, a, b) => 3 * A(a, b) * t * t + 2 * Bf(a, b) * t + C(a);
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i += 1) {
      const err = calc(t, x1, x2) - x;
      const d = slope(t, x1, x2);
      if (Math.abs(err) < 1e-6 || Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    return calc(t, y1, y2);
  };
}

const EASE = {
  out: bezier(0.22, 1, 0.36, 1),
  draw: bezier(0.36, 0.62, 0.28, 1),
};

const TIMING = {
  bar: { start: 0.15, dur: 0.55 },
  ridge: { start: 0.38, dur: 1.05 },
  word: { start: 1.15, dur: 0.62 },
  settle: { start: 1.78, dur: 0.55 },
};

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const progress = (t, seg, ease) => ease(clamp01((t - seg.start) / seg.dur));

function frame(t) {
  const gap = B.h * 0.52;
  const scale = (B.h * 0.86) / wm.h;
  const wmW = wm.w * scale;
  const totalW = B.w + gap + wmW;
  const pad = 3;
  const W = totalW + pad * 2;
  const H = B.h + pad * 2;

  const barP = progress(t, TIMING.bar, EASE.out);
  const ridgeP = progress(t, TIMING.ridge, EASE.draw);
  const wordP = progress(t, TIMING.word, EASE.out);
  const settleP = progress(t, TIMING.settle, EASE.out);

  const barX = -9 * (1 - barP);
  const barOpacity = Math.min(1, barP * 1.7);
  const dash = RIDGE_LEN * (1 - ridgeP);
  // the round cap paints a dot while fully dashed out — hide the stroke until
  // the draw has actually started
  const ridgeOpacity = t < TIMING.ridge.start + 0.02 ? 0 : 1;
  const wordY = 6 * (1 - wordP);
  const wordOpacity = wordP;

  // settle: scale 1 → 1.012 → 1
  const settleScale = 1 + 0.012 * Math.sin(settleP * Math.PI);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <rect width="${W}" height="${H}" fill="#ffffff"/>
    <g transform="translate(${pad} ${pad})">
      <g transform="translate(${(B.w / 2).toFixed(2)} ${(B.h / 2).toFixed(2)}) scale(${settleScale.toFixed(5)}) translate(${(-B.w / 2).toFixed(2)} ${(-B.h / 2).toFixed(2)})">
        <g transform="translate(${-B.x} ${-B.y})">
          <path d="${RIDGE}" fill="none" stroke="${INK}" stroke-width="${STROKE}" stroke-linecap="round"
                stroke-linejoin="round" stroke-dasharray="${RIDGE_LEN}" stroke-dashoffset="${dash.toFixed(3)}"
                opacity="${ridgeOpacity}"/>
          <rect x="${(BAR.x + barX).toFixed(3)}" y="${BAR.y}" width="${BAR.w}" height="${BAR.h}" rx="${BAR.r}"
                fill="${ACCENT}" opacity="${barOpacity.toFixed(3)}"/>
        </g>
      </g>
      <g transform="translate(0 ${wordY.toFixed(3)})" opacity="${wordOpacity.toFixed(3)}">
        <g transform="translate(${(B.w + gap).toFixed(3)} ${((B.h - wm.h * scale) / 2).toFixed(3)}) scale(${scale.toFixed(6)}) translate(${-wm.x} ${-wm.y})">
          <path d="${wm.d}" fill="${INK}"/>
        </g>
      </g>
    </g>
  </svg>`;
}

(async () => {
  const times = [0, 0.18, 0.34, 0.5, 0.68, 0.86, 1.05, 1.25, 1.45, 1.65, 1.9, 2.4];
  const frames = [];
  for (const t of times) {
    const png = await sharp(Buffer.from(frame(t)), { density: 300 }).png().toBuffer();
    const meta = await sharp(png).metadata();
    frames.push({ t, png, w: meta.width, h: meta.height });
  }

  // one filmstrip, 4 across
  const cols = 4;
  const cw = frames[0].w + 20;
  const ch = frames[0].h + 34;
  const rows = Math.ceil(frames.length / cols);
  const sheet = sharp({
    create: { width: cw * cols, height: ch * rows, channels: 4, background: '#e8edf3' },
  });
  const composites = frames.map((f, i) => ({
    input: f.png,
    left: (i % cols) * cw + 10,
    top: Math.floor(i / cols) * ch + 26,
  }));
  await sheet.composite(composites).png().toFile('/tmp/reveal-strip.png');

  // per-frame labels drawn as a second pass
  const labels = frames
    .map((f, i) => {
      const x = (i % cols) * cw + 10;
      const y = Math.floor(i / cols) * ch + 8;
      return `<text x="${x}" y="${y}" font-family="monospace" font-size="13" fill="#465873">t = ${f.t.toFixed(2)}s</text>`;
    })
    .join('');
  const overlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${cw * cols}" height="${ch * rows}">${labels}</svg>`;
  await sharp('/tmp/reveal-strip.png')
    .composite([{ input: Buffer.from(overlay), left: 0, top: 0 }])
    .png()
    .toFile('/tmp/reveal-strip-final.png');

  console.log(`Rendered ${frames.length} frames to /tmp/reveal-strip-final.png (${cw * cols}x${ch * rows})`);
})().catch((e) => { console.error(e); process.exit(1); });
