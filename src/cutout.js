'use strict';

/**
 * Background removal that refuses to damage a product.
 *
 * Every photo in the catalogue is a square white canvas with the item centred
 * and a blurred grey contact shadow underneath. The white canvas is what puts a
 * visible box around the item wherever the surrounding surface is tinted, so a
 * real cutout is worth having.
 *
 * The danger is white goods. A white dishwasher door is the same colour as the
 * canvas, so a flood fill that walks in from the border happily walks straight
 * through the product and leaves a ghost. That is a far worse result than an
 * honest white background, and this catalogue is mostly white fridges, freezers
 * and washing machines.
 *
 * So the fill runs, and then the result is measured: if it removed a large share
 * of what was clearly inside the subject, the item leaked and the photo is
 * rejected. Only photos that survive that check are allowed to become
 * transparent.
 */

const sharp = require('sharp');

/* How far below the measured canvas level still counts as canvas.
 *
 * This used to be 26 against an assumed 255. On a studio shot the canvas is
 * flat 255 — measured gradient between neighbouring pixels: zero — while a
 * stainless panel ramps 255, 251, 249, 244, 239 ... 210 over a hundred pixels of
 * soft edge. A tolerance of 26 therefore accepts the panel as canvas and eats
 * the side of the product; the fill keeps going until it meets something darker
 * than 229, which on a silver dishwasher is a seam, not an edge.
 *
 * 8 stops the fill within the anti-aliased edge and leaves the panel alone. The
 * level itself is measured per photo rather than assumed, because a few sources
 * were shot on light grey and a hard 255 would leave them with a visible box. */
const TOLERANCE = 8;
/* Plain grey this light is the baked-in shadow, not the item. */
const SHADOW_MAX = 232;
/* If the fill ate this much of the subject box, the product leaked. */
const MAX_LOSS = 0.12;
/* Enclosed transparent area, as a share of the item's own box, that means the
   fill tunnelled into the product rather than around it. */
const MAX_HOLE = 0.02;
/**
 * Median luminance above which the item is basically white.
 *
 * A white fridge on a white canvas has no visible box to begin with, so cutting
 * it out buys nothing while risking a ghost of the very product. Those photos
 * stay as they are; the cutout is for the dark and coloured items, which are the
 * ones that actually show a hard edge against a tinted surface.
 *
 * The median rather than the mean: a stainless fridge is mostly bright but has
 * dark handles, seals and a shadow line, and a mean drags it under the cut. The
 * median asks what most of the item's pixels look like, which is the question
 * that matters. Across this catalogue the two groups are cleanly separated —
 * white goods sit at 200-237, everything else at 150 and below.
 */
const WHITE_ITEM = 195;

/**
 * What the canvas actually is on this photo, as a luminance.
 *
 * The median of the frame ring: robust to a product that touches one edge, to a
 * shadow that darkens one corner, and to a canvas that is not pure white. Using
 * 255 everywhere would leave a grey studio background in place, which is the
 * visible box this whole module exists to remove.
 */
function canvasLevel(data, width, height) {
  const samples = [];
  const band = Math.max(1, Math.round(Math.min(width, height) * 0.02));
  const push = (x, y) => {
    const o = (y * width + x) * 3;
    samples.push(Math.min(data[o], data[o + 1], data[o + 2]));
  };
  for (let x = 0; x < width; x += 2) {
    for (let d = 0; d < band; d += 1) {
      push(x, d);
      push(x, height - 1 - d);
    }
  }
  for (let y = 0; y < height; y += 2) {
    for (let d = 0; d < band; d += 1) {
      push(d, y);
      push(width - 1 - d, y);
    }
  }
  if (!samples.length) return 255;
  samples.sort((a, b) => a - b);
  return samples[Math.floor(samples.length / 2)];
}

function isBackgroundPixel(data, i, tolerance = TOLERANCE, level = 255) {
  const o = i * 3;
  const r = data[o];
  const g = data[o + 1];
  const b = data[o + 2];
  const min = Math.min(r, g, b);
  const max = Math.max(r, g, b);
  return min >= level - tolerance && max - min <= tolerance;
}

/** Flood the near-white background inwards from every border pixel. */
function floodBackground(data, width, height, tolerance, level = 255) {
  const seen = new Uint8Array(width * height);
  const stack = [];

  const seed = (i) => {
    if (seen[i]) return;
    if (!isBackgroundPixel(data, i, tolerance, level)) return;
    seen[i] = 1;
    stack.push(i);
  };

  for (let x = 0; x < width; x += 1) {
    seed(x);
    seed((height - 1) * width + x);
  }
  for (let y = 0; y < height; y += 1) {
    seed(y * width);
    seed(y * width + width - 1);
  }

  while (stack.length) {
    const i = stack.pop();
    const x = i % width;
    const y = (i - x) / width;
    if (x > 0) seed(i - 1);
    if (x < width - 1) seed(i + 1);
    if (y > 0) seed(i - width);
    if (y < height - 1) seed(i + width);
  }

  return seen;
}

/**
 * Measure transparent area that the border never touches.
 *
 * This is the check that actually catches a leak. Picture a washing machine
 * photographed square on: its front is almost pure white, so the fill that
 * comes in from the left edge slides straight across the door and out the right
 * edge. The machine still "looks" whole in the bounding box, so a simple size
 * test misses it — but the hole it leaves is a transparent region completely
 * surrounded by the product's own pixels, which a clean cutout never has.
 *
 * Holes that touch the border are the canvas itself and are ignored.
 */
function enclosedHole(alpha, width, height, box) {
  const seen = new Uint8Array(width * height);
  const stack = [];
  const push = (i) => {
    if (seen[i]) return;
    if (alpha[i] !== 0) return;
    seen[i] = 1;
    stack.push(i);
  };

  /* Flood the transparent area in from the border of the image. */
  for (let x = 0; x < width; x += 1) {
    push(x);
    push((height - 1) * width + x);
  }
  for (let y = 0; y < height; y += 1) {
    push(y * width);
    push(y * width + width - 1);
  }
  while (stack.length) {
    const i = stack.pop();
    const x = i % width;
    const y = (i - x) / width;
    if (x > 0) push(i - 1);
    if (x < width - 1) push(i + 1);
    if (y > 0) push(i - width);
    if (y < height - 1) push(i + width);
  }

  /* Whatever transparent pixel that flood could not reach is enclosed. */
  let holes = 0;
  for (let y = box.minY; y <= box.maxY; y += 1) {
    for (let x = box.minX; x <= box.maxX; x += 1) {
      const i = y * width + x;
      if (alpha[i] === 0 && !seen[i]) holes += 1;
    }
  }
  const boxArea = Math.max(1, (box.maxX - box.minX + 1) * (box.maxY - box.minY + 1));
  return holes / boxArea;
}

/**
 * The background mask, repaired so it cannot bite into the product.
 *
 * Why a colour test alone is not enough
 * ------------------------------------
 * A flood fill that walks from the border stops at the first non-white pixel.
 * That assumes the product's edge is a step. On a stainless appliance it is a
 * ramp: the left wall of a silver dishwasher runs 195, 205, 220, 231, 239 on its
 * way to the 255 canvas, so a fill that tolerates 229 walks *through the wall*
 * and the "background" ends up being the product. Raising the tolerance fixes
 * that photo and starts eating the highlight on the next one; there is no
 * threshold that separates "bright metal" from "white canvas" because on this
 * catalogue they overlap.
 *
 * The difference is geometric, not tonal: background is ONE region touching the
 * border, and the product is the complement of that region. So after filling,
 * the mask is cleaned up:
 *
 *   1. keep only the background components that touch the frame — a bright patch
 *      in the middle of a black TV is a reflection, not canvas;
 *   2. close it (grow, then shrink by the same amount) so a thin bright seam
 *      along an edge cannot slice a sliver off the product;
 *   3. drop every background region too small to be canvas, which is how the
 *      ragged bites along a silhouette get put back.
 *
 * On a photo with no leak every step is a no-op, so the nine photos that came
 * out well before stay exactly as they were.
 */
function repairMask(bg, width, height, opts = {}) {
  const open = opts.open ?? true;
  const minRegion = opts.minRegion ?? 0.0008;
  const grow = opts.grow ?? 3;

  const out = new Uint8Array(bg); // 1 = background
  const total = width * height;

  /* Everything that is NOT background is product, plus any background island
     that does not reach the frame. A label keeps it simple: 0 product,
     1 background, 2 unknown-yet island. */
  const label = new Uint8Array(total);
  const stack = [];
  const components = [];

  /* Seed from the frame, exactly like the fill did. */
  for (let x = 0; x < width; x += 1) {
    for (const y of [0, height - 1]) {
      const i = y * width + x;
      if (out[i] && !label[i]) {
        label[i] = 1;
        stack.push(i);
      }
    }
  }
  for (let y = 0; y < height; y += 1) {
    for (const x of [0, width - 1]) {
      const i = y * width + x;
      if (out[i] && !label[i]) {
        label[i] = 1;
        stack.push(i);
      }
    }
  }

  const floodFrom = (seedList) => {
    for (const i of seedList) {
      if (out[i] && !label[i]) {
        label[i] = 1;
        stack.push(i);
      }
    }
    while (stack.length) {
      const i = stack.pop();
      const x = i % width;
      const y = (i - x) / width;
      if (x > 0 && out[i - 1] && !label[i - 1]) { label[i - 1] = 1; stack.push(i - 1); }
      if (x < width - 1 && out[i + 1] && !label[i + 1]) { label[i + 1] = 1; stack.push(i + 1); }
      if (y > 0 && out[i - width] && !label[i - width]) { label[i - width] = 1; stack.push(i - width); }
      if (y < height - 1 && out[i + width] && !label[i + width]) { label[i + width] = 1; stack.push(i + width); }
    }
  };
  floodFrom([]);

  /* Any background pixel the frame never reached is an island inside the
     product. Collect its size, then decide. */
  const island = new Uint8Array(total);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      if (!out[i] || label[i]) continue;
      /* Walk this island and record it. */
      const cells = [];
      label[i] = 2;
      stack.push(i);
      while (stack.length) {
        const j = stack.pop();
        cells.push(j);
        const jx = j % width;
        const jy = (j - jx) / width;
        const step = (k) => {
          if (out[k] && !label[k]) { label[k] = 2; stack.push(k); }
        };
        if (jx > 0) step(j - 1);
        if (jx < width - 1) step(j + 1);
        if (jy > 0) step(j - width);
        if (jy < height - 1) step(j + width);
      }
      components.push(cells);
    }
  }

  /* Put back any island too small to be canvas. A reflection on a dark panel is
     a few hundred pixels; canvas is millions. */
  const smallEnough = Math.max(64, Math.round(total * minRegion));
  for (const cells of components) {
    const isCanvas = cells.length > smallEnough;
    for (const i of cells) {
      island[i] = isCanvas ? 1 : 0;
    }
  }

  /* Rebuild: background is what the frame reached plus the islands big enough
     to be canvas. Everything else is product. */
  for (let i = 0; i < total; i += 1) {
    out[i] = label[i] === 1 || island[i] === 1 ? 1 : 0;
  }

  if (!open) return out;

  /* Closing: grow the product into the background by `grow`, then shrink it
     back. This bridges a seam — a one-pixel bright line between two panels —
     without giving back any area, and saves a sliver from being cut off. */
  const eroded = new Uint8Array(total);
  const radius = Math.max(1, Math.round(grow));
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      if (!out[i]) continue; // product stays product
      /* A background pixel touching the product becomes product. */
      let touches = false;
      for (let dy = -radius; dy <= radius && !touches; dy += 1) {
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        for (let dx = -radius; dx <= radius; dx += 1) {
          const xx = x + dx;
          if (xx < 0 || xx >= width) continue;
          if (!out[yy * width + xx]) { touches = true; break; }
        }
      }
      eroded[i] = touches ? 0 : 1;
    }
  }

  /* Dilate the product back by the same radius, so only seams and slivers are
     filled. */
  const result = new Uint8Array(eroded);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      if (!eroded[i]) continue;
      for (let dy = -radius; dy <= radius; dy += 1) {
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        for (let dx = -radius; dx <= radius; dx += 1) {
          const xx = x + dx;
          if (xx < 0 || xx >= width) continue;
          result[yy * width + xx] = 1;
        }
      }
    }
  }
  return result;
}

/**
 * Remove the canvas from one photo.
 *
 * @returns {{ok: boolean, reason?: string, buffer?: Buffer, width?: number, height?: number}}
 */
async function cutout(buffer) {
  const src = sharp(buffer, { failOn: 'none' }).rotate().flatten({ background: '#ffffff' });
  /* Refuse, do not throw. An upload can be anything; a caller iterating over a
     catalogue should get "unreadable" back and carry on, not unwrap a promise
     rejection for a file sharp cannot parse. */
  let meta;
  try {
    meta = await src.metadata();
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
  if (!meta.width || !meta.height) return { ok: false, reason: 'unreadable' };

  const width = meta.width;
  const height = meta.height;
  const { data } = await src.raw().toBuffer({ resolveWithObject: true });

  const level = canvasLevel(data, width, height);
  const raw = floodBackground(data, width, height, TOLERANCE, level);
  /* See repairMask(): the colour fill alone walks through bright metal. */
  const bg = repairMask(raw, width, height);

  /* How bright is the item itself? Measured before anything is removed, on
     pixels that are clearly not canvas, as a median. */
  const histogram = new Uint32Array(256);
  let lumCount = 0;
  for (let i = 0; i < width * height; i += 1) {
    const o = i * 3;
    const g = Math.min(data[o], data[o + 1], data[o + 2]);
    if (g >= 250) continue;
    histogram[g] += 1;
    lumCount += 1;
  }
  let itemLuminance = 255;
  if (lumCount) {
    const half = Math.floor(lumCount / 2);
    let running = 0;
    for (let v = 0; v < 256; v += 1) {
      running += histogram[v];
      if (running >= half) {
        itemLuminance = v;
        break;
      }
    }
  }
  if (itemLuminance >= WHITE_ITEM) {
    return { ok: false, reason: `white item (${itemLuminance})`, itemLuminance };
  }

  /* The decisive test: run the same fill at a strict tolerance.
   *
   * A pure-white canvas is about 255, so both passes remove it. But the front of
   * a white washing machine sits around 245-252 with real shading, which only
   * the loose pass treats as canvas. So "how much did the loose pass remove that
   * the strict pass kept, inside the item" is a direct measure of how much
   * product the cutout is about to eat.
   */
  const strictBg = floodBackground(data, width, height, 2, level);
  let strictKept = 0;
  let eatenByLoose = 0;
  for (let i = 0; i < width * height; i += 1) {
    if (!strictBg[i]) {
      strictKept += 1;
      if (bg[i]) eatenByLoose += 1;
    }
  }
  const eaten = strictKept ? eatenByLoose / strictKept : 1;
  if (eaten > MAX_LOSS) {
    return { ok: false, reason: `eats white body ${(eaten * 100).toFixed(0)}%`, eaten };
  }

  /* Where is the item, ignoring the canvas? Measured on a tighter tolerance so
     the soft shadow does not count as subject. */
  const solid = new Uint8Array(width * height);
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      if (bg[i]) continue;
      const o = i * 3;
      const g = Math.min(data[o], data[o + 1], data[o + 2]);
      if (g >= SHADOW_MAX) continue; // shadow, not item
      solid[i] = 1;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < minX || maxY < minY) return { ok: false, reason: 'nothing found' };

  /* The leak test. Take the subject box, and ask how much of the box was
     originally darker than the canvas but is now background. On a white
     dishwasher that share collapses; on a black TV it barely moves. */
  let boxPixels = 0;
  let boxLost = 0;
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const i = y * width + x;
      const o = i * 3;
      const g = Math.min(data[o], data[o + 1], data[o + 2]);
      if (g >= 250) continue; // was canvas already
      boxPixels += 1;
      if (bg[i]) boxLost += 1;
    }
  }
  const loss = boxPixels ? boxLost / boxPixels : 1;
  if (loss > MAX_LOSS) {
    return { ok: false, reason: `leaked ${(loss * 100).toFixed(0)}%`, loss };
  }

  /* Alpha: transparent canvas, item opaque, and a feathered edge only in a thin
     ring around the canvas.
   *
   * This used to feather every pixel brighter than SHADOW_MAX, wherever it was.
   * On a stainless appliance that is most of the product: the wall of the Vivax
   * dishwasher runs up to 239, which produced an alpha of 166 — a semi-
   * transparent wall, which is the pale halo that made the photo look damaged.
   * The feather exists for the drop shadow under the item, and the shadow is
   * always adjacent to the canvas, so a ring is enough. Inside the ring the
   * product is fully opaque however bright it is. */
  const ring = new Uint8Array(width * height);
  const RING = 4;
  let frontier = [];
  for (let i = 0; i < width * height; i += 1) {
    if (bg[i]) {
      ring[i] = 1;
      frontier.push(i);
    }
  }
  for (let step = 0; step < RING && frontier.length; step += 1) {
    const next = [];
    for (const i of frontier) {
      const x = i % width;
      const y = (i - x) / width;
      const visit = (j) => {
        if (ring[j]) return;
        ring[j] = 1;
        next.push(j);
      };
      if (x > 0) visit(i - 1);
      if (x < width - 1) visit(i + 1);
      if (y > 0) visit(i - width);
      if (y < height - 1) visit(i + width);
    }
    frontier = next;
  }

  const out = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const o = i * 4;
    const s = i * 3;
    out[o] = data[s];
    out[o + 1] = data[s + 1];
    out[o + 2] = data[s + 2];
    if (bg[i]) {
      out[o + 3] = 0;
    } else if (!ring[i] || solid[i]) {
      /* Product interior, or a dark edge pixel: fully opaque. */
      out[o + 3] = 255;
    } else {
      /* Bright and near the canvas: the soft edge of the item or its shadow. */
      const g = Math.min(data[s], data[s + 1], data[s + 2]);
      out[o + 3] = Math.max(0, Math.min(255, Math.round(((255 - g) / (255 - SHADOW_MAX)) * 255)));
    }
  }

  const png = await sharp(out, { raw: { width, height, channels: 4 } })
    .png({ compressionLevel: 9 })
    .toBuffer();

  /* Ask the finished alpha whether the fill tunnelled. */
  const hole = enclosedHole(
    (() => {
      const a = new Uint8Array(width * height);
      for (let i = 0; i < width * height; i += 1) a[i] = out[i * 4 + 3] === 0 ? 0 : 1;
      return a;
    })(),
    width,
    height,
    { minX, minY, maxX, maxY }
  );
  if (hole > MAX_HOLE) {
    return { ok: false, reason: `hole ${(hole * 100).toFixed(1)}%`, hole };
  }

  /* Trim to the item so it fills the same share of its square as every other
     photo in the catalogue. Without this a cutout keeps the old canvas margins
     and the product suddenly looks smaller than its neighbours. */
  const PAD = 0.04;
  const trimmed = await sharp(png)
    .trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 1 })
    .toBuffer({ resolveWithObject: true });
  const side = Math.max(trimmed.info.width, trimmed.info.height);
  const canvas = Math.round(side / (1 - PAD * 2));
  const squared = await sharp({
    create: { width: canvas, height: canvas, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([
      {
        input: trimmed.data,
        left: Math.round((canvas - trimmed.info.width) / 2),
        top: Math.round((canvas - trimmed.info.height) / 2),
      },
    ])
    .png({ compressionLevel: 9 })
    .toBuffer();

  return {
    ok: true,
    buffer: squared,
    width: canvas,
    height: canvas,
    loss,
    hole,
    eaten,
  };
}

module.exports = { cutout, repairMask, floodBackground, canvasLevel, MAX_LOSS, TOLERANCE, SHADOW_MAX };
