'use strict';

/**
 * Renders the animation frame sequences to PNG stills and a GIF preview.
 *
 *   node brand/scripts/build-previews.js
 *
 * The GIF is a *preview* of the animation, not the animation itself: it is lossy
 * at 256 colours and it cannot respect prefers-reduced-motion. The SVGs in
 * brand/motion/ are the production assets.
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
const EASE = { out: bezier(0.22, 1, 0.36, 1), draw: bezier(0.36, 0.62, 0.28, 1) };
const TIMING = {
  bar: { start: 0.15, dur: 0.55 },
  ridge: { start: 0.38, dur: 1.05 },
  word: { start: 1.15, dur: 0.62 },
  settle: { start: 1.78, dur: 0.55 },
};
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const progress = (t, seg, ease) => ease(clamp01((t - seg.start) / seg.dur));

function frame(t, { bg = '#ffffff' } = {}) {
  const gap = B.h * 0.52;
  const scale = (B.h * 0.86) / wm.h;
  const wmW = wm.w * scale;
  const pad = 3;
  const W = B.w + gap + wmW + pad * 2;
  const H = B.h + pad * 2;

  const barP = progress(t, TIMING.bar, EASE.out);
  const ridgeP = progress(t, TIMING.ridge, EASE.draw);
  const wordP = progress(t, TIMING.word, EASE.out);
  const settleP = progress(t, TIMING.settle, EASE.out);

  const barX = -9 * (1 - barP);
  const barOpacity = Math.min(1, barP * 1.7);
  const dash = RIDGE_LEN * (1 - ridgeP);
  const ridgeOpacity = t < TIMING.ridge.start + 0.02 ? 0 : 1;
  const wordY = 6 * (1 - wordP);
  const settleScale = 1 + 0.012 * Math.sin(settleP * Math.PI);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <rect width="${W}" height="${H}" fill="${bg}"/>
    <g transform="translate(${pad} ${pad})">
      <g transform="translate(${B.w / 2} ${B.h / 2}) scale(${settleScale.toFixed(5)}) translate(${-B.w / 2} ${-B.h / 2})">
        <g transform="translate(${-B.x} ${-B.y})">
          <path d="${RIDGE}" fill="none" stroke="${INK}" stroke-width="${STROKE}" stroke-linecap="round"
                stroke-linejoin="round" stroke-dasharray="${RIDGE_LEN}" stroke-dashoffset="${dash.toFixed(3)}" opacity="${ridgeOpacity}"/>
          <rect x="${(BAR.x + barX).toFixed(3)}" y="${BAR.y}" width="${BAR.w}" height="${BAR.h}" rx="${BAR.r}"
                fill="${ACCENT}" opacity="${barOpacity.toFixed(3)}"/>
        </g>
      </g>
      <g transform="translate(0 ${wordY.toFixed(3)})" opacity="${wordP.toFixed(3)}">
        <g transform="translate(${B.w + gap} ${(B.h - wm.h * scale) / 2}) scale(${scale.toFixed(6)}) translate(${-wm.x} ${-wm.y})">
          <path d="${wm.d}" fill="${INK}"/>
        </g>
      </g>
    </g>
  </svg>`;
}

(async () => {
  const framesDir = path.join(ROOT, 'motion', 'frames');
  fs.mkdirSync(framesDir, { recursive: true });

  // 24 fps over 2.4 s
  const N = 58;
  const total = 2.4;
  const files = [];
  for (let i = 0; i < N; i += 1) {
    const t = (i / (N - 1)) * total;
    const file = path.join(framesDir, `f${String(i).padStart(3, '0')}.png`);
    await sharp(Buffer.from(frame(t)), { density: 200 })
      .resize({ width: 900 })
      .png({ compressionLevel: 9 })
      .toFile(file);
    files.push(file);
  }

  // A contact sheet — 12 key moments — is what belongs in a presentation.
  const keys = [0, 0.18, 0.34, 0.5, 0.68, 0.86, 1.05, 1.25, 1.45, 1.65, 1.9, 2.4];
  const shots = [];
  for (const t of keys) {
    shots.push(await sharp(Buffer.from(frame(t)), { density: 260 }).resize({ width: 820 }).png().toBuffer());
  }
  const meta = await sharp(shots[0]).metadata();
  const cols = 4, cw = meta.width + 24, ch = meta.height + 40;
  const sheet = sharp({ create: { width: cw * cols, height: ch * 3, channels: 4, background: '#e8edf3' } });
  await sheet
    .composite(shots.map((png, i) => ({ input: png, left: (i % cols) * cw + 12, top: Math.floor(i / cols) * ch + 30 })))
    .png()
    .toFile(path.join(ROOT, 'motion', 'reveal-frames.png'));

  const labels = keys
    .map((t, i) => `<text x="${(i % cols) * cw + 12}" y="${Math.floor(i / cols) * ch + 20}" font-family="monospace" font-size="15" fill="#465873">${t.toFixed(2)} s</text>`)
    .join('');
  const overlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${cw * cols}" height="${ch * 3}">${labels}</svg>`;
  await sharp(path.join(ROOT, 'motion', 'reveal-frames.png'))
    .composite([{ input: Buffer.from(overlay), left: 0, top: 0 }])
    .png()
    .toFile(path.join(ROOT, 'motion', 'reveal-frames-labelled.png'));
  fs.renameSync(path.join(ROOT, 'motion', 'reveal-frames-labelled.png'), path.join(ROOT, 'motion', 'reveal-frames.png'));

  console.log(`Wrote ${N} animation frames + contact sheet.`);
  console.log(`GIF: convert -delay 4 -loop 0 ${framesDir}/f*.png brand/motion/sharritech-reveal.gif`);
})();
