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

const CANVAS = 1400; // largest square canvas
const MIN_CANVAS = 600; // smallest, so tiny sources still fill a card
const MARGIN = 0.12; // breathing room on each side
const THUMB = 520;
const THUMB_QUALITY = 80;
const SHADOW_OPACITY = 0.16;
const QUALITY = 86;

/**
 * Turn any product photo into a square, centred, consistent canvas.
 * Returns null when the image is unusable.
 */
async function normalize(buffer) {
  const source = sharp(buffer, { failOn: 'none' }).rotate();
  const meta = await source.metadata();
  if (!meta.width || !meta.height) return null;

  // Find the subject. `trim` removes a uniform border, so a photo whose
  // background is flat shrinks to just the product.
  let subject;
  let croppedInfo = null;
  try {
    const trimmed = await source
      .clone()
      .trim({ threshold: 8 })
      .toBuffer({ resolveWithObject: true });
    subject = trimmed.data;
    croppedInfo = trimmed.info;
  } catch {
    // Uniform image (or trim found nothing) — use the original.
    subject = await source.clone().toBuffer();
    croppedInfo = { width: meta.width, height: meta.height };
  }

  const subW = croppedInfo.width;
  const subH = croppedInfo.height;

  // Did trim touch every edge? That means the product runs to the frame and
  // the original photo is likely cut off.
  const touchesAllEdges =
    subW / meta.width > 0.985 && subH / meta.height > 0.985;

  /**
   * Size the canvas to the subject instead of using one fixed size.
   *
   * With a fixed canvas and "never enlarge", a small photo (a 500x1000 scooter)
   * stayed at its original size and ended up floating in the middle of a huge
   * white box. Sizing the canvas from the subject means every product fills the
   * same share of its frame regardless of the source resolution.
   */
  const longestSide = Math.max(subW, subH);
  const canvas = Math.min(
    CANVAS,
    Math.max(MIN_CANVAS, Math.round(longestSide / (1 - MARGIN * 2)))
  );
  const inner = Math.round(canvas * (1 - MARGIN * 2));

  // Allow a little upscaling so small sources still fill the frame, but cap it
  // so we never invent detail that is not there.
  const scale = Math.min(inner / subW, inner / subH, 2);
  const drawW = Math.max(1, Math.round(subW * scale));
  const drawH = Math.max(1, Math.round(subH * scale));

  const resized = await sharp(subject)
    .resize(drawW, drawH, { fit: 'inside', withoutEnlargement: true })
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
  MIN_CANVAS,
  MARGIN,
  THUMB,
  QUALITY,
  THUMB_QUALITY,
};
