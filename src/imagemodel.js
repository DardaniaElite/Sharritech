'use strict';

/**
 * Product photo presentation, shared by the CLI normaliser and the upload
 * pipeline so that a photo added in the admin panel looks exactly like the
 * 235 photos that were migrated from the old shop.
 *
 * The rule is simple: a product photo is a square white canvas with the
 * product centred, a consistent margin, and a soft contact shadow. Nothing is
 * ever cropped away, so the whole item is always visible on a card.
 */

const sharp = require('sharp');

/**
 * Largest square canvas.
 *
 * 1400 was the cap while every source photo was itself 1400px wide: a bigger
 * canvas could only invent detail. Now that replacement photos arrive at 2000px
 * and above, the cap is what would throw that detail away — sharp does the
 * downscale, so a 2052px source lands at 2000 rather than being crushed to 1400
 * and then upscaled again by the browser on a high-density screen.
 *
 * Products whose sources are still small keep their own canvas: it is sized from
 * the subject (see below), so nothing is enlarged to reach this.
 */
const CANVAS = 2000;

/**
 * The canvas the catalogue was built at before larger sources arrived.
 *
 * Enlargement is measured against this, not against CANVAS. A source at or above
 * it gains nothing from being stretched — it already has the detail — while a
 * genuinely small source still gets the up-to-2x it always had. Without this
 * distinction, raising the ceiling quietly upscaled every 1400px photo in the
 * catalogue to 2000: more pixels, no more detail, slightly softer.
 */
const BASE_CANVAS = 1400;
const MIN_CANVAS = 360; // smallest canvas worth writing
const UPSCALE = 2; // how far a small source may be enlarged to fill its frame
/**
 * Breathing room on each side.
 *
 * This was 0.12, which spends 24% of every canvas on white nothing. Measured
 * across the catalogue, products filled only ~77% of their frame, which is why
 * the photos read as small and cheap next to a shop like gjirafa50.
 *
 * 0.04 still leaves the shadow room and keeps the item off the corners, but the
 * product now fills ~92% of the frame, so the same pixels look considerably
 * bigger on screen. Because the canvas is sized from the subject, shrinking the
 * margin also shrinks dead space rather than adding detail: this is framing, not
 * upscaling.
 */
const MARGIN = 0.04;
const THUMB = 520;
const THUMB_QUALITY = 80;
const SHADOW_OPACITY = 0.16;
/* 86 produced ~16 kB files from 1400 px sources: heavily compressed for the
   size, which is a large part of why the photos looked soft. 92 is still a
   sensible storefront weight and keeps the product edges and text crisp. */
const QUALITY = 92;

/**
 * Find the rectangle that actually holds the product.
 *
 * `trim()` is not enough: shop photos are usually JPEG-white rather than pure
 * white, so trim matches nothing, keeps the whole frame and the empty space
 * around a product gets treated as part of it. That is what put a chest freezer
 * in the top corner of its own card.
 *
 * So: flatten onto white, blur away sensor noise, threshold everything close to
 * white to fully white, then read the bounding box of the inverse. Rows and
 * columns are judged with a tolerance so a single stray pixel cannot stretch
 * the box back out to the frame.
 */
async function subjectBox(buffer) {
  const SAMPLE = 320; // analysis resolution; the crop itself still uses full size
  const flat = await sharp(buffer, { failOn: 'none' })
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize({ width: SAMPLE, height: SAMPLE, fit: 'inside' })
    .greyscale()
    .blur(1.2)
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { data, info } = flat;
  const { width, height } = info;

  // A pixel is "product" when it is clearly darker than the background.
  const INK = 245;
  const FILL = 0.004; // ≥0.4% of a row/column must be ink to count

  const colInk = new Uint32Array(width);
  const rowInk = new Uint32Array(height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[y * width + x] < INK) {
        colInk[x] += 1;
        rowInk[y] += 1;
      }
    }
  }

  const minCol = Math.max(2, Math.floor(width * FILL));
  const minRow = Math.max(2, Math.floor(height * FILL));

  let left = 0;
  while (left < width && colInk[left] < minCol) left += 1;
  let right = width - 1;
  while (right > left && colInk[right] < minCol) right -= 1;
  let top = 0;
  while (top < height && rowInk[top] < minRow) top += 1;
  let bottom = height - 1;
  while (bottom > top && rowInk[bottom] < minRow) bottom -= 1;

  const found = left < right && top < bottom;
  if (!found) return null;

  // Back to full-resolution pixels.
  const full = await sharp(buffer, { failOn: 'none' }).rotate().metadata();
  const scale = full.width / width;
  return {
    left: Math.round(left * scale),
    top: Math.round(top * scale),
    width: Math.max(1, Math.round((right - left + 1) * scale)),
    height: Math.max(1, Math.round((bottom - top + 1) * scale)),
    touchesEdges: left <= 1 || top <= 1 || right >= width - 2 || bottom >= height - 2,
  };
}

/**
 * Turn any product photo into a square, centred, consistent canvas.
 * Returns null when the image is unusable.
 */
async function normalize(buffer) {
  const source = sharp(buffer, { failOn: 'none' }).rotate();
  const meta = await source.metadata();
  if (!meta.width || !meta.height) return null;

  const box = await subjectBox(buffer);
  let subject;
  let subW;
  let subH;
  let touchesAllEdges;

  if (box) {
    // The sampled box can be a pixel or two out at full resolution, and sharp
    // rejects an extract that runs past the image, so clamp both ends.
    const left = Math.max(0, Math.min(box.left, meta.width - 1));
    const top = Math.max(0, Math.min(box.top, meta.height - 1));
    subW = Math.max(1, Math.min(box.width, meta.width - left));
    subH = Math.max(1, Math.min(box.height, meta.height - top));
    subject = await source
      .clone()
      .flatten({ background: '#ffffff' })
      .extract({ left, top, width: subW, height: subH })
      .toBuffer();
    touchesAllEdges = box.touchesEdges;
  } else {
    // Nothing stood out from the background: keep the frame as it is.
    subW = meta.width;
    subH = meta.height;
    subject = await source.clone().flatten({ background: '#ffffff' }).toBuffer();
    touchesAllEdges = true;
  }

  /**
   * Size the canvas to the subject instead of using one fixed size.
   *
   * With a fixed canvas and "never enlarge", a small photo (a 500x1000 scooter)
   * stayed at its original size and ended up floating in the middle of a huge
   * white box. Sizing the canvas from the subject means every product fills the
   * same share of its frame regardless of the source resolution.
   */
  const longestSide = Math.max(subW, subH);

  /**
   * How much this subject may be enlarged.
   *
   * A small source still gets to fill its frame, but it must not be blown up to
   * the canvas ceiling: a 1400px photo stretched to a 2000px canvas is the same
   * bytes with more pixels, which reads as soft, not as sharp. Raising CANVAS
   * for the sake of the new 2000px+ photos would otherwise have quietly made
   * every small photo worse — plenty of the older catalogue is exactly that
   * size. So the headroom is now the source's own detail, capped by the ceiling.
   */
  const upscaleCap = Math.max(1, Math.min(UPSCALE, BASE_CANVAS / longestSide));

  // This has to be decided BEFORE the canvas size: measuring only the subject
  // made a 100x100 source blow up into a 600x600 canvas, which left the product
  // a tiny speck with its shadow floating underneath.
  const canvas = Math.min(
    CANVAS,
    Math.max(MIN_CANVAS, Math.round((longestSide * upscaleCap) / (1 - MARGIN * 2)))
  );
  const inner = Math.round(canvas * (1 - MARGIN * 2));

  // The real scale: whatever fits the canvas, capped so nothing is invented.
  const fit = Math.min(inner / subW, inner / subH, upscaleCap);
  const drawW = Math.max(1, Math.round(subW * fit));
  const drawH = Math.max(1, Math.round(subH * fit));

  // No withoutEnlargement here: fit already caps how far anything is enlarged,
  // and letting sharp clamp again would shrink the product without shrinking
  // the shadow, leaving a gap between them.
  const resized = await sharp(subject)
    .resize(drawW, drawH, {
      fit: 'inside',
      kernel: 'lanczos3',
    })
    .toBuffer();

  const left = Math.round((canvas - drawW) / 2);
  const top = Math.round((canvas - drawH) / 2 - canvas * 0.01);

  // Soft shadow under the product: a blurred ellipse, so the item looks like it
  // is sitting on a surface rather than pasted onto a flat panel.
  const shadowW = Math.round(drawW * 0.66);
  const shadowH = Math.max(16, Math.round(canvas * 0.028));
  const shadow = Buffer.from(
    `<svg width="${shadowW}" height="${shadowH}" xmlns="http://www.w3.org/2000/svg">
       <ellipse cx="${shadowW / 2}" cy="${shadowH / 2}" rx="${shadowW / 2}" ry="${shadowH / 2}"
                fill="#0b1120" fill-opacity="${SHADOW_OPACITY}"/>
     </svg>`
  );

  // Sit the shadow just under the product, overlapping slightly so it reads as
  // a contact shadow rather than a shape floating in empty space.
  const productBottom = top + drawH;
  const shadowTop = Math.min(
    Math.round(productBottom - shadowH * 0.45),
    canvas - shadowH - 4
  );

  const composed = await sharp({
    create: {
      width: canvas,
      height: canvas,
      channels: 3,
      background: { r: 255, g: 255, b: 255 },
    },
  })
    .composite([
      {
        input: await sharp(shadow).blur(Math.round(shadowH * 0.4)).png().toBuffer(),
        left: Math.round((canvas - shadowW) / 2),
        top: Math.max(0, shadowTop),
      },
      { input: resized, left, top },
    ])
    .webp({ quality: QUALITY, effort: 5 })
    .toBuffer();

  const thumb = await sharp(composed)
    .resize(THUMB, THUMB, { fit: 'inside' })
    .webp({ quality: THUMB_QUALITY, effort: 4 })
    .toBuffer();

  return {
    main: composed,
    thumb,
    touchesAllEdges,
    sourceRatio: meta.width / meta.height,
    subjectCoverage: (subW * subH) / (meta.width * meta.height),
  };
}



module.exports = {
  normalize,
  CANVAS,
  BASE_CANVAS,
  MIN_CANVAS,
  MARGIN,
  THUMB,
  QUALITY,
  THUMB_QUALITY,
};
