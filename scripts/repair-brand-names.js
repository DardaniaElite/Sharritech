'use strict';

/**
 * Repair misspelled brand tokens in product titles and backfill empty brands.
 *
 * The legacy site's titles were typed by hand and carry brand names that were
 * transcribed wrongly in the source pages: "SASMUNG" for SAMSUNG, "WHIRPOOL"
 * for WHIRLPOOL. Storefront rendering already guessed at these for display
 * only (see augmentBrand in src/routes/public.js) and never wrote them back, so
 * the misspelling still appeared verbatim in the <title>, the product heading
 * and the admin list — the first thing a customer reads.
 *
 * This script fixes the stored data instead of papering over it at render time:
 *   1. corrects known misspellings in `name`
 *   2. fills `brand` when it is empty, using the same token list the storefront
 *      already trusts
 *   3. leaves slugs alone, because they are public URLs that are already indexed
 *
 * It is idempotent: running it twice changes nothing the second time.
 *
 * Usage:
 *   node scripts/repair-brand-names.js            # report only
 *   node scripts/repair-brand-names.js --apply    # write the changes
 */

process.env.DATA_DIR = process.env.DATA_DIR || 'data';

const db = require('../src/db');
const logger = require('../src/logger');

/** Misspellings seen in the legacy import, mapped to the real brand name. */
const CORRECTIONS = [
  [/\bSASMUNG\b/g, 'SAMSUNG'],
  [/\bSASUNG\b/g, 'SAMSUNG'],
  [/\bSAMSNUG\b/g, 'SAMSUNG'],
  [/\bSAMNSUNG\b/g, 'SAMSUNG'],
  [/\bWHIRPOOL\b/g, 'WHIRLPOOL'],
  [/\bWHIRLPOOL\b/g, 'WHIRLPOOL'],
];

/**
 * Brand tokens that are unambiguously a brand even though the importer's
 * whitelist did not know them. Mirrors EXTRA_BRANDS in src/routes/public.js.
 */
const KNOWN_BRANDS = [
  'SAMSUNG',
  'WHIRLPOOL',
  'BOSCH',
  'LG',
  'BEKO',
  'GORENJE',
  'MIELE',
  'ELECTROLUX',
  'PHILIPS',
  'TCL',
  'HISENSE',
  'DELON',
  'GORENJE',
  'INDESIT',
  'ARISTON',
  'VOX',
  'MIEDA',
  'MIDEA',
  'SONASHI',
  'VIVAX',
  'ORAVA',
  'SINBO',
  'FAVORIT',
  'BEKKER',
  'BECKER',
  'LIFELONG',
  'TESLA',
  'GORENJE',
];

/**
 * Pick the brand a title already names.
 *
 * @param {string} name Product title.
 * @returns {string} The brand token, or '' when the title names none.
 */
function guessBrand(name) {
  const tokens = String(name || '')
    .split(/[\s,/-]+/)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, '').toUpperCase())
    .filter(Boolean);

  // Longest first, so "WHIRLPOOL" wins over a hypothetical "POOL".
  const candidates = KNOWN_BRANDS.slice().sort((a, b) => b.length - a.length);
  for (const brand of candidates) {
    if (tokens.includes(brand)) return brand;
  }
  return '';
}

/**
 * Apply the corrections to one product without mutating the input.
 *
 * @param {object} product
 * @returns {{name: string, brand: string, changed: boolean, reasons: string[]}}
 */
function repair(product) {
  let name = String(product.name || '');
  const reasons = [];

  for (const [pattern, replacement] of CORRECTIONS) {
    const next = name.replace(pattern, replacement);
    if (next !== name) {
      reasons.push(`title: ${name} -> ${next}`);
      name = next;
    }
  }

  let brand = String(product.brand || '').trim();
  if (!brand) {
    const guessed = guessBrand(name);
    if (guessed) {
      brand = guessed;
      reasons.push(`brand: (empty) -> ${guessed}`);
    }
  }

  return {
    name,
    brand,
    changed: reasons.length > 0,
    reasons,
  };
}

async function main() {
  const apply = process.argv.includes('--apply');
  const before = db.read();
  const plan = [];

  for (const product of before.products) {
    const result = repair(product);
    if (result.changed) plan.push({ product, result });
  }

  if (!plan.length) {
    console.log('Nothing to repair: every title and brand looks correct. ✓');
    return;
  }

  console.log(`${plan.length} product(s) need repair${apply ? '' : ' (dry run)'}:\n`);
  for (const { product, result } of plan) {
    console.log(`  ${product.slug}`);
    for (const reason of result.reasons) console.log(`    · ${reason}`);
  }

  if (!apply) {
    console.log('\nRe-run with --apply to write these changes.');
    return;
  }

  const bySlug = new Map(plan.map(({ product, result }) => [product.slug, result]));
  await db.mutate((state) => {
    for (const product of state.products) {
      const result = bySlug.get(product.slug);
      if (!result) continue;
      product.name = result.name;
      product.brand = result.brand;
      product.updatedAt = new Date().toISOString();
    }
  });

  logger.info({ repaired: plan.length }, 'brand names repaired');
  console.log(`\nRepaired ${plan.length} product(s).`);
}

main().catch((error) => {
  logger.error({ err: error }, 'brand repair failed');
  console.error(error);
  process.exitCode = 1;
});
