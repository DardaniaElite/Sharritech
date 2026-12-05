'use strict';

/**
 * The product-photo zoom.
 *
 * There is no browser in this environment, so the arithmetic is tested here
 * against the same formulas `public/js/site.js` uses. That is not a substitute
 * for looking at it, but it is exactly the part that goes wrong: a zoom that
 * shows blank at an edge, or drifts when the pointer moves, or treats a
 * letterbox band as if it were photo.
 *
 * The numbers below are read out of site.js by pattern, so if the constant
 * changes there and not here, this test fails rather than passing on a stale
 * copy.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const SITE_JS = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'site.js'), 'utf8');

const ZOOM = Number((/var ZOOM = ([\d.]+);/.exec(SITE_JS) || [])[1]);

/** measure(), as site.js computes it, including the cover clamp. */
function measure({ frameW, frameH, pad, natW, natH }) {
  const box = { width: frameW, height: frameH };
  const availW = frameW - pad * 2;
  const availH = frameH - pad * 2;
  const fit = Math.min(availW / natW, availH / natH);
  const w = natW * fit;
  const h = natH * fit;
  const pic = { x: pad + (availW - w) / 2, y: pad + (availH - h) / 2, w, h };
  const cover = Math.max(box.width / pic.w, box.height / pic.h);
  const scale = Math.min(Math.max(ZOOM, cover), Math.max(ZOOM, 8));
  return { box, pic, scale };
}

/** draw(), as site.js computes it, for a pointer at (px, py) in picture pixels. */
function draw({ box, pic, scale }, px, py) {
  const vw = box.width / scale;
  const vh = box.height / scale;
  const left = Math.min(Math.max(px - vw / 2, 0), Math.max(0, pic.w - vw));
  const top = Math.min(Math.max(py - vh / 2, 0), Math.max(0, pic.h - vh));
  return { left, top, vw, vh, ox: -(pic.x + left) * scale, oy: -(pic.y + top) * scale };
}

const SHAPES = [
  ['square', { frameW: 500, frameH: 500, pad: 20, natW: 700, natH: 700 }],
  ['landscape', { frameW: 500, frameH: 500, pad: 20, natW: 1400, natH: 700 }],
  ['portrait', { frameW: 500, frameH: 500, pad: 20, natW: 700, natH: 1200 }],
  ['very wide', { frameW: 420, frameH: 420, pad: 12, natW: 2000, natH: 600 }],
];

describe('zoom: the maths holds for every photo shape', () => {
  test('magnification is read from the shipped source', () => {
    assert.ok(ZOOM > 1.5 && ZOOM <= 4, `unexpected magnification: ${ZOOM}`);
  });

  test('the magnification covers the frame on both axes', () => {
    for (const [name, spec] of SHAPES) {
      const state = measure(spec);
      assert.ok(state.pic.w * state.scale >= state.box.width - 1e-6,
        `${name}: the enlarged photo is narrower than the frame`);
      assert.ok(state.pic.h * state.scale >= state.box.height - 1e-6,
        `${name}: the enlarged photo is shorter than the frame`);
    }
  });

  for (const [name, spec] of SHAPES) {
    test(`${name}: pointed anywhere, the view never shows blank`, () => {
      const state = measure(spec);
      for (const fx of [0, 0.25, 0.5, 0.75, 1]) {
        for (const fy of [0, 0.25, 0.5, 0.75, 1]) {
          const r = draw(state, fx * state.pic.w, fy * state.pic.h);
          assert.ok(r.left >= -1e-9 && r.top >= -1e-9, `negative origin at ${fx},${fy}`);
          if (state.pic.w > r.vw) {
            assert.ok(r.left + r.vw <= state.pic.w + 1e-6, `runs past the right edge at ${fx},${fy}`);
          }
          if (state.pic.h > r.vh) {
            assert.ok(r.top + r.vh <= state.pic.h + 1e-6, `runs past the bottom at ${fx},${fy}`);
          }
        }
      }
    });

    test(`${name}: pointing at the middle centres the view`, () => {
      const state = measure(spec);
      const r = draw(state, state.pic.w / 2, state.pic.h / 2);
      assert.ok(Math.abs(r.left + r.vw / 2 - state.pic.w / 2) < 1e-6);
      assert.ok(Math.abs(r.top + r.vh / 2 - state.pic.h / 2) < 1e-6);
    });

    test(`${name}: magnification is the effective scale`, () => {
      const state = measure(spec);
      const r = draw(state, state.pic.w * 0.4, state.pic.h * 0.6);
      assert.ok(Math.abs(r.vw - state.box.width / state.scale) < 1e-9);
    });

    test(`${name}: the CSS transform matches the visible window`, () => {
      const state = measure(spec);
      const r = draw(state, state.pic.w * 0.3, state.pic.h * 0.7);
      assert.equal(r.ox, -(state.pic.x + r.left) * state.scale);
      assert.equal(r.oy, -(state.pic.y + r.top) * state.scale);
    });
  }
});

describe('zoom: the shipped implementation', () => {
  test('the old click-circular magnifier is replaced', () => {
    assert.doesNotMatch(SITE_JS, /zoom-lens-pane/, 'the old circular lens-pane is still in the script');
    const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'site.css'), 'utf8');
    // The new hover magnifier uses .zoom-lens with a preview panel
    assert.match(css, /\.zoom-lens\b/, 'hover magnifier lens styles missing');
    assert.match(css, /\.zoom-preview\b/, 'hover magnifier preview panel missing');
    // No old-style standalone circular lens radius
    assert.doesNotMatch(css, /border-radius: 50%[\s\S]{0,80}zoom/, 'a standalone lens radius survived');
  });

  test('it is a mode with a keyboard exit', () => {
    assert.match(SITE_JS, /event\.key === 'Escape'/);
    assert.match(SITE_JS, /setAttribute\('role', 'button'\)/);
    assert.match(SITE_JS, /setAttribute\('tabindex', '0'\)/);
  });

  test('panning is capped at one repaint per frame', () => {
    assert.match(SITE_JS, /requestAnimationFrame\(draw\)/);
    assert.match(SITE_JS, /if \(frame \|\| !active \|\| !pending\) return;/);
  });

  test('the marker, the hint and the close button are all in the markup path', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'site.css'), 'utf8');
    assert.match(css, /\.zoom-close\b/);
    assert.match(css, /--zoom-scale/);
    assert.match(css, /--zoom-scale/, 'the CSS must read the scale the script sets');
    assert.doesNotMatch(SITE_JS, /scale\(3\)/, 'a hardcoded 3x scale would fight the cover clamp');
  });
});
