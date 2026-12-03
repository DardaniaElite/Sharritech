'use strict';

/**
 * Background removal.
 *
 * This module shipped a bug that damaged 123 of 132 product photos: the flood
 * fill walked through the bright side of a stainless appliance and left a
 * ragged bite out of the silhouette. Nothing caught it, because there was no
 * test — the output "looked like a cutout" and nobody opened the files.
 *
 * So the tests below are mostly about what must SURVIVE. They build synthetic
 * photos where the right answer is known by construction: a known rectangle on
 * a known canvas, then they check that the transparent pixels are outside the
 * rectangle and the opaque pixels cover it.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');

const { cutout, repairMask, floodBackground, canvasLevel, TOLERANCE } = require('../src/cutout');

/** A photo: white canvas, one filled rectangle, optional soft ramp on its edge. */
async function photo({ width = 400, height = 400, canvas = 255, box = [100, 100, 300, 300], shade = 120, ramp = 0 } = {}) {
  const [x0, y0, x1, y1] = box;
  const channels = 3;
  const data = Buffer.alloc(width * height * channels, canvas);
  const put = (x, y, v) => {
    const o = (y * width + x) * channels;
    data[o] = v;
    data[o + 1] = v;
    data[o + 2] = v;
  };
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      let v = canvas - shade;
      if (ramp) {
        /* A soft edge on the left: brighten towards the canvas over `ramp` px,
           which is exactly the shape that used to fool the fill. */
        const d = x - x0;
        if (d < ramp) v = canvas - Math.round(((canvas - v) * d) / ramp);
      }
      put(x, y, v);
    }
  }
  return sharp(data, { raw: { width, height, channels } }).png().toBuffer();
}

/** Alpha at a pixel of a cutout. */
async function alphaAt(buffer, fx, fy) {
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const x = Math.round(info.width * fx);
  const y = Math.round(info.height * fy);
  return data[(y * info.width + x) * info.channels + 3];
}

describe('cutout: the canvas level is measured, not assumed', () => {
  test('a pure white canvas reads as 255', async () => {
    const { data, info } = await sharp(await photo())
      .flatten({ background: '#ffffff' })
      .raw()
      .toBuffer({ resolveWithObject: true });
    assert.equal(canvasLevel(data, info.width, info.height), 255);
  });

  test('a light grey canvas reads as itself, so the fill can still start', async () => {
    /* 26 tolerance against 255 would have treated 240 as product and left a
       visible grey box; against the measured level it is canvas. */
    const { data, info } = await sharp(await photo({ canvas: 240, shade: 80 }))
      .flatten({ background: '#ffffff' })
      .raw()
      .toBuffer({ resolveWithObject: true });
    assert.equal(canvasLevel(data, info.width, info.height), 240);
  });

  test('a product touching one edge does not drag the median', async () => {
    const { data, info } = await sharp(await photo({ box: [0, 100, 300, 300] }))
      .flatten({ background: '#ffffff' })
      .raw()
      .toBuffer({ resolveWithObject: true });
    assert.equal(canvasLevel(data, info.width, info.height), 255);
  });
});

describe('cutout: a soft edge does not become background', () => {
  test('the fill stops at a 40 px ramp instead of walking through it', async () => {
    /* The ramp runs from shade down to the canvas over 40 px. With the old
       tolerance of 26 most of that ramp counted as canvas and the product lost
       its edge. The measured-level fill with an 8 tolerance must stay outside
       all but the last few pixels of it. */
    const file = await photo({ ramp: 40 });
    const { data, info } = await sharp(file)
      .flatten({ background: '#ffffff' })
      .raw()
      .toBuffer({ resolveWithObject: true });
    const level = canvasLevel(data, info.width, info.height);
    const bg = floodBackground(data, info.width, info.height, TOLERANCE, level);

    /* The product spans x 100..300 at y 200. The ramp's last few pixels are
       within 8 of the canvas and legitimately belong to the anti-aliased edge;
       what must not happen is the fill crossing the ramp. Three pixels is that
       edge; the old tolerance ate thirty. */
    let eaten = 0;
    for (let x = 100; x <= 296; x += 1) {
      if (bg[200 * info.width + x]) eaten += 1;
    }
    assert.ok(eaten <= 4, `${eaten} of the 197 ramp pixels were treated as canvas`);
  });
});

describe('cutout: the mask is repaired, not just filled', () => {
  test('a background island inside the product is put back', () => {
    /* A 3x3 bright spot in the middle of a dark panel is a reflection. If the
       fill ever reaches it, it must not become a hole in the product. */
    const W = 50;
    const H = 50;
    const bg = new Uint8Array(W * H);
    for (let x = 0; x < W; x += 1) {
      bg[x] = 1;
      bg[(H - 1) * W + x] = 1;
    }
    for (let y = 0; y < H; y += 1) {
      bg[y * W] = 1;
      bg[y * W + W - 1] = 1;
    }
    /* An island, not touching the frame. */
    for (let y = 24; y < 27; y += 1) {
      for (let x = 24; x < 27; x += 1) bg[y * W + x] = 1;
    }

    const fixed = repairMask(bg, W, H, { open: false });
    assert.equal(fixed[25 * W + 25], 0, 'a small island became a hole in the product');
    assert.equal(fixed[0], 1, 'the real border background was removed');
  });

  test('a large canvas area that does not touch the frame is still background', () => {
    /* A white gap between two parts of the product — the space under a
       dishwasher door, for instance. It is canvas, and it must stay
       transparent, or the photo gets a white patch where the wall should show
       through. */
    const W = 100;
    const H = 100;
    const bg = new Uint8Array(W * H);
    for (let y = 30; y < 70; y += 1) {
      for (let x = 30; x < 70; x += 1) bg[y * W + x] = 1;
    }
    const fixed = repairMask(bg, W, H, { open: false });
    assert.equal(fixed[50 * W + 50], 1, 'a large enclosed canvas area was filled in');
  });

  test('repair does not shrink the product on a clean mask', () => {
    /* Every background pixel touches the frame, which is the normal case. The
       repaired mask must equal the original: the nine photos that were fine
       before must stay fine. */
    const W = 60;
    const H = 60;
    const bg = new Uint8Array(W * H);
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        if (x < 10 || x >= W - 10 || y < 10 || y >= H - 10) bg[y * W + x] = 1;
      }
    }
    const fixed = repairMask(bg, W, H, { open: true });
    assert.deepEqual(Array.from(fixed), Array.from(bg));
  });
});

describe('cutout: end to end', () => {
  test('a dark rectangle on white becomes transparent outside and opaque inside', async () => {
    const result = await cutout(await photo());
    assert.equal(result.ok, true, result.reason);

    /* Trimmed and squared, so the corners are canvas and the middle is product. */
    assert.equal(await alphaAt(result.buffer, 0.02, 0.02), 0, 'the corner is not transparent');
    assert.equal(await alphaAt(result.buffer, 0.98, 0.98), 0, 'the corner is not transparent');
    assert.equal(await alphaAt(result.buffer, 0.5, 0.5), 255, 'the product is not opaque');
  });

  test('the product box survives a soft left edge', async () => {
    /* The original bug, as a test: with a ramp on the left, a cutout used to
       eat the ramp and a stripe of the product. The left third of the product
       must be opaque afterwards. */
    const result = await cutout(await photo({ ramp: 40 }));
    assert.equal(result.ok, true, result.reason);
    assert.equal(await alphaAt(result.buffer, 0.5, 0.5), 255);
    assert.equal(await alphaAt(result.buffer, 0.36, 0.5), 255, 'the left wall was eaten');
  });

  test('a white product is still refused, because a cutout would ghost it', async () => {
    /* White goods have no box to remove and everything to lose: the fill cannot
       tell a white door from a white canvas, so the honest answer is to leave
       the photo alone. MEDIAN_ITEM refuses anything at or above 195. */
    const result = await cutout(await photo({ shade: 30 }));
    assert.equal(result.ok, false);
    assert.match(result.reason, /white|nothing|leaked/);
  });

  test('an unreadable buffer is refused rather than thrown', async () => {
    const result = await cutout(Buffer.from('not an image'));
    assert.equal(result.ok, false);
  });

  test('the output is square and its size is reported', async () => {
    const result = await cutout(await photo({ width: 500, height: 300, box: [120, 60, 380, 240] }));
    assert.equal(result.ok, true, result.reason);
    const meta = await sharp(result.buffer).metadata();
    assert.equal(meta.width, meta.height);
    assert.equal(meta.width, result.width);
    assert.equal(meta.hasAlpha, true);
  });
});
