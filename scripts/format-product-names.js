'use strict';

/**
 * Phase 3 — Product name formatter.
 *
 * Corrects ALL-CAPS legacy product names into professional Albanian titles.
 * Fixes known spelling errors, extracts brand names, and preserves model
 * numbers and capacity/dimension info that already appears in the name.
 *
 * Run: node scripts/format-product-names.js           (dry run)
 * Run: node scripts/format-product-names.js --apply  (writes store.json)
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const STORE_FILE = path.join(ROOT, 'data', 'store.json');
const APPLY = process.argv.includes('--apply');

/* ------------------------------------------------------------ corrections */

/** Known spelling fixes (applied case-insensitively on token match). */
const SPELLING_FIXES = {
  'televzior': 'televizor',
  'sasmun': 'samsung',
  'samsun': 'samsung',
  'whirpol': 'whirlpool',
  'whirpool': 'whirlpool',
  'eletrolux': 'electrolux',
  'robatharëse': 'robatharëse',
  'pllaka': 'pllakë',
  'kositese': 'kositëse',
  'furra': 'furrë',
  'frizat': 'frirë',
  'aparatuji': 'aparat uji',
  'trotinet': 'trotinetë',
  'smartwatch': 'smart watch',
};

/**
 * Product-type prefix mapping. Maps ALL-CAPS prefixes to proper Albanian
 * title-case names. Longer/more-specific prefixes are checked first.
 */
const PRODUCT_PREFIXES = [
  // Two-word prefixes (check before single-word)
  'FURRË MONTUESE BASHKË ME PLLAKË',
  'FURRË MONTUESE',
  'ENËLARËSE MONTUESE',
  'ENËLARËSE',
  'RROBALHARËSE',
  'RROBALARËSE',
  'THITHËSE ELEKTRIKE',
  'KOSITESE ELEKTRIKE',
  'SHPORET ELEKTRIK',
  'TELEVIZOR SAMSUNG LED TV',
  'TELEVIZOR PHILIPS LED TV',
  'TELEVIZOR LG UHD',
  // Single-word prefixes
  'TELEVIZOR',
  'TELEVZIOR',
  'FRIGORIFER',
  'FRIZ',
  'KLIMË',
  'KLIMA',
  'MIKROVALË',
  'BOJLER',
  'ASPIRATOR',
  'KOSITESE',
  'SHPORET',
  'PLLAKË MONTUESE',
  'PLLAKË',
  'THITHËSE',
  'TELEFON',
  'TABLET',
  'SMART WATCH',
  'TROTINET',
  'APARAT UJI',
];

/** Map ALL-CAPS prefix → proper title-case name. */
const PREFIX_MAP = {};
PRODUCT_PREFIXES.forEach((raw) => {
  const key = raw.toUpperCase();
  const proper = raw
    .split(' ')
    .map((w) => {
      if (w === 'MONTUESE') return 'montuese';
      if (w === 'ELEKTRIKE') return 'elektrike';
      if (w === 'ELEKTRIK') return 'elektrik';
      if (w === 'BASHKË') return 'bashkë';
      if (w === 'ME') return 'me';
      if (w === 'UJI') return 'uji';
      if (w === 'SMART') return 'Smart';
      if (w === 'WATCH') return 'Watch';
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    })
    .join(' ');
  PREFIX_MAP[key] = proper;
});

/** Brand name corrections — normalizes inconsistent brand spellings. */
const BRAND_FIXES = {
  'HOTPOINT/ARISTON': 'Hotpoint/Ariston',
  'MS ENERGY': 'MS Energy',
  'VIVAX HOME': 'Vivax',
  'SAMSUNG': 'Samsung',
  'SASMUNG': 'Samsung',
  'WHIRLPOOL': 'Whirlpool',
  'WHIRPOL': 'Whirlpool',
  'WHIRP0OL': 'Whirlpool',
  'ELECTROLUX': 'Electrolux',
  'ELETROLUX': 'Electrolux',
  'VIVAX': 'Vivax',
  'VOX': 'Vox',
  'MIDEA': 'Midea',
  'INDESIT': 'Indesit',
  'CANDY': 'Candy',
  'LG': 'LG',
  'PHILIPS': 'Philips',
  'HOTPOINT': 'Hotpoint',
  'ARISTON': 'Ariston',
  'DELON': 'Delon',
  'BANAK': 'Banak',
  'HUGO': 'Hugo',
  'BRUNO': 'Bruno',
  'BECKER': 'Becker',
  'SONASHI': 'Sonashi',
  'LIFELONG': 'Lifelong',
};

/* ------------------------------------------------------------- functions */

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Extract brand from a product name. Returns the corrected brand name or ''.
 * Checks multi-word brands first (VIVAX HOME, HOTPOINT/ARISTON).
 */
function extractBrand(name) {
  const upper = name.toUpperCase();
  // Multi-word brands first
  if (upper.includes('HOTPOINT/ARISTON')) return 'Hotpoint/Ariston';
  if (upper.includes('VIVAX HOME')) return 'Vivax';
  if (upper.includes('MS ENERGY')) return 'MS Energy';

  const brands = Object.keys(BRAND_FIXES)
    .filter((b) => !b.includes(' '))
    .sort((a, b) => b.length - a.length);
  for (const brand of brands) {
    const re = new RegExp('\\b' + escapeRegex(brand) + '\\b', 'i');
    if (re.test(name)) return BRAND_FIXES[brand];
  }
  return '';
}

/**
 * Identify capacity/dimension tokens vs model-number tokens.
 * Capacity tokens: pure numeric + unit (L, KG, W, V, CM, MM, INCH, ")
 * Model tokens: alphanumeric with digits, may contain -, /, ., +
 */
function isCapacityToken(token) {
  // Require a unit suffix — standalone numbers are ambiguous and likely
  // dimension codes (e.g. 911, 535, 263 in "KESD7100L 911 535 263").
  // Units: L, KG, W, V, CM, MM, INCH, "
  return /^\d+(?:\.\d+)?(?:l|kg|w|v|cm|mm|inch|")$/i.test(token);
}

/**
 * Tokens that are model-number components (color codes, series names, etc.)
 * that should stay attached to the model, not become extras.
 */
function isModelToken(token) {
  // Short alpha codes: WH, S, N, X, LF, NFX, BG, DS, W, A, etc.
  if (/^[A-Z]{1,3}$/i.test(token) && token.length <= 3) return true;
  // Alphanumeric tokens with digits
  if (/[a-z]/i.test(token) && /\d/.test(token)) return true;
  // Tokens with special chars
  if (/[-/.+]/.test(token) && /\d/.test(token)) return true;
  return false;
}

/**
 * Format a product name into professional Albanian title case.
 * Input: "FRIGORIFER MIDEA MDRD142FGE01 93L"
 * Output: "Frigorifer Midea MDRD142FGE01, 93 L"
 */
function formatName(rawName) {
  if (!rawName || !rawName.trim()) return rawName;
  let name = rawName.trim();

  // Apply spelling fixes (case-insensitive token replacement)
  const tokens = name.split(/\s+/);
  name = tokens
    .map((tok) => {
      const lower = tok.toLowerCase();
      if (SPELLING_FIXES[lower]) return SPELLING_FIXES[lower];
      for (const [from, to] of Object.entries(SPELLING_FIXES)) {
        if (from.includes(' ') && lower.includes(from)) {
          return tok.replace(new RegExp(from, 'i'), to);
        }
      }
      return tok;
    })
    .join(' ');

  // Extract brand
  const brand = extractBrand(name);

  // Find and remove the prefix
  let prefix = '';
  let prefixLength = 0;
  for (const prefixRaw of PRODUCT_PREFIXES) {
    const upper = prefixRaw.toUpperCase();
    if (name.toUpperCase().startsWith(upper)) {
      prefix = PREFIX_MAP[upper];
      prefixLength = upper.length;
      break;
    }
  }

  // Remove prefix from the name
  let rest = prefixLength > 0 ? name.slice(prefixLength).trim() : name;

  // Remove brand from rest (if found)
  if (brand) {
    // Also remove "HOME" after VIVAX
    const brandPattern = brand.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    rest = rest.replace(new RegExp('^' + brandPattern + '(\\s+HOME)?\\s*', 'i'), '').trim();
  }

  // Split remaining tokens into model vs extras
  const remaining = rest.split(/\s+/).filter(Boolean);
  const modelParts = [];
  const extras = [];

  for (const tok of remaining) {
    if (isCapacityToken(tok)) {
      extras.push(tok);
    } else {
      modelParts.push(tok);
    }
  }

  const model = modelParts.join(' ');

  // Format capacity tokens: "93L" → "93 L", "9KG" → "9 kg"
  const formattedExtras = extras.map((e) => {
    const m = e.match(/^(\d+(?:\.\d+)?)(.+)$/i);
    if (m) {
      const unit = m[2].toLowerCase();
      const unitMap = { l: 'L', kg: 'kg', w: 'W', v: 'V', cm: 'cm', mm: 'mm' };
      return `${m[1]} ${unitMap[unit] || unit}`;
    }
    return e;
  });

  // Assemble
  const parts = [];
  if (prefix) parts.push(prefix);
  if (brand) parts.push(brand);
  if (model) parts.push(model);

  let result = parts.join(' ');
  if (formattedExtras.length) {
    result += ', ' + formattedExtras.join(', ');
  }

  // Fallback: if no prefix matched, just title-case
  if (!prefix) {
    result = name
      .split(/\s+/)
      .map((w, i) => {
        if (i === 0) return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
        if (isCapacityToken(w)) return w;
        if (isModelToken(w)) return w.toUpperCase();
        return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
      })
      .join(' ');
  }

  return result;
}

/* --------------------------------------------------------------- main */

function main() {
  const data = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
  const products = data.products || [];

  let changed = 0;
  const changes = [];

  products.forEach((p) => {
    const original = p.name;
    if (!original) return;

    // Only process ALL-CAPS names
    if (original !== original.toUpperCase()) return;

    const formatted = formatName(original);
    if (formatted !== original) {
      p.name = formatted;
      const brand = extractBrand(original);
      if (brand && (!p.brand || p.brand !== brand)) {
        p.brand = brand;
      }
      changed++;
      changes.push(`  "${original}" → "${formatted}"`);
    }
  });

  console.log(`Products processed: ${products.length}`);
  console.log(`Names changed: ${changed}`);
  console.log('\nChanges:');
  changes.forEach((c) => console.log(c));

  if (APPLY) {
    fs.writeFileSync(STORE_FILE, JSON.stringify(data, null, 2) + '\n');
    console.log('\n✓ Applied to store.json');
  } else {
    console.log('\n(dry run — re-run with --apply to write)');
  }
}

main();
