'use strict';

/**
 * Catalogue health: duplicate barcodes and missing photos, reported for the
 * dashboard so the owner can fix them. Never auto-corrected.
 *
 * Split out of the single store.js. Reached only through src/store/index.js,
 * which re-exports everything, so call sites are unchanged.
 */

const db = require('../db');

/**
 * Surface catalogue problems the shop owner can actually fix.
 *
 * These are real defects in the imported data, not hypotheticals: three
 * barcodes are shared by two different products (one pair is the same washing
 * machine listed twice at two prices), and some products carry no photo at all,
 * which renders an empty card in the grid. Nothing here deletes or rewrites
 * anything — a wrong product is the owner's decision, not the software's.
 *
 * @returns {{duplicateBarcodes: Array<{barcode: string, products: Array<{id: string, name: string, slug: string, price: number|null}>}>, missingImages: number, hiddenWithoutPrice: number}} Report.
 */
function dataQualityReport() {
  const store = db.read();

  const byBarcode = new Map();
  for (const product of store.products) {
    const code = String(product.barcode || '').trim();
    if (!code) continue;
    if (!byBarcode.has(code)) byBarcode.set(code, []);
    byBarcode.get(code).push(product);
  }

  const duplicateBarcodes = [...byBarcode.entries()]
    .filter(([, list]) => list.length > 1)
    .map(([barcode, list]) => ({
      barcode,
      products: list.map((p) => ({
        id: p.id,
        name: p.name,
        slug: p.slug,
        price: p.price ?? null,
      })),
    }));

  return {
    duplicateBarcodes,
    /* Photos live in `images`, an array, not in a scalar `image` field. An
       earlier version of this check looked for `p.image` and therefore reported
       nothing missing even when it was — the exact class of bug this report
       exists to catch. */
    missingImages: store.products.filter(
      (p) => !Array.isArray(p.images) || p.images.length === 0
    ).length,
    hiddenWithoutPrice: store.products.filter((p) => p.hidden && p.price === null).length,
  };
}

module.exports = { dataQualityReport };
