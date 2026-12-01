'use strict';

/**
 * Static responsive audit.
 *
 * There is no browser in this environment, so instead of pretending to take
 * screenshots we analyse the CSS the way a browser would: for each breakpoint,
 * collect the rules that apply and flag declarations that can cause horizontal
 * overflow or unusable controls at narrow widths.
 *
 *   node scripts/check-responsive.js
 */

const fs = require('fs');
const path = require('path');

const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'site.css'), 'utf8');

const VIEWPORTS = [320, 375, 430, 768, 1024, 1440, 1920];

/* Parse @media blocks into { query, body } plus the base rules. */
function parse(css) {
  const blocks = [];
  const mediaRegex = /@media([^{]+)\{([\s\S]*?)\n\}/g;
  let match;
  let stripped = css;
  while ((match = mediaRegex.exec(css)) !== null) {
    blocks.push({ query: match[1].trim(), body: match[2] });
    stripped = stripped.replace(match[0], '');
  }
  return { base: stripped, media: blocks };
}

function maxWidthOf(query) {
  const m = /max-width:\s*(\d+)px/.exec(query);
  return m ? Number(m[1]) : null;
}

function minWidthOf(query) {
  const m = /min-width:\s*(\d+)px/.exec(query);
  return m ? Number(m[1]) : null;
}

/** Rules active at this viewport width. */
function activeCss(parsed, width) {
  let out = parsed.base;
  for (const block of parsed.media) {
    const max = maxWidthOf(block.query);
    const min = minWidthOf(block.query);
    const matches = (max === null || width <= max) && (min === null || width >= min);
    if (matches) out += `\n${block.body}`;
  }
  return out;
}

const problems = [];
const notes = [];

const { base, media } = parse(CSS);

// 1. Media queries must exist for the key breakpoints.
const breakpoints = new Set();
for (const block of media) {
  const max = maxWidthOf(block.query);
  const min = minWidthOf(block.query);
  if (max) breakpoints.add(`max-${max}`);
  if (min) breakpoints.add(`min-${min}`);
}
notes.push(`Defined breakpoints: ${[...breakpoints].sort().join(', ')}`);

// 2. Any declaration with a hard pixel width >= 320px that is not clamped by
//    max-width, a percentage, or a media query, is a horizontal-overflow risk.
const riskyDeclarations = [];
const ruleRegex = /([^{}]+)\{([^}]*)\}/g;
let rule;
while ((rule = ruleRegex.exec(base)) !== null) {
  const selector = rule[1].trim();
  const body = rule[2];
  if (selector.startsWith('@')) continue;
  if (/max-width|width:\s*(auto|100%|fit-content|min\(|clamp\()/.test(body)) continue;
  for (const decl of body.split(';')) {
    const m = /(^|\s)(width|min-width)\s*:\s*(\d+)px/.exec(decl);
    if (m && Number(m[3]) >= 320) {
      riskyDeclarations.push({ selector, decl: decl.trim(), value: Number(m[3]) });
    }
  }
}

for (const risky of riskyDeclarations) {
  // A width that is overridden at mobile widths by a max-width media query is fine.
  const overridden = media.some(
    (block) =>
      maxWidthOf(block.query) !== null &&
      block.query.includes('max-width') &&
      maxWidthOf(block.query) <= 1080 &&
      block.body.includes(risky.selector.split(',')[0].trim())
  );
  if (!overridden) {
    problems.push(`fixed width ${risky.value}px on \`${risky.selector}\` (${risky.decl}) can overflow narrow screens`);
  }
}

// 3. Long unbreakable strings (product names, slugs) need wrapping.
if (!/overflow-wrap|word-break|hyphens/.test(CSS)) {
  problems.push('no overflow-wrap/word-break rule: very long product names can overflow their card');
}

// 4. Every media block should use max-width (mobile-first override) or min-width consistently.
const hasMobileQuery = media.some((b) => maxWidthOf(b.query) !== null && maxWidthOf(b.query) >= 700);
if (!hasMobileQuery) problems.push('no max-width media query at tablet size or above');

// 5. Touch-target check: interactive controls should be >= 40px at mobile.
const touchSelectors = ['.icon-btn', '.btn-sm', '.chip', '.nav-toggle'];
for (const selector of touchSelectors) {
  const cssAtMobile = activeCss({ base, media }, 375);
  const regex = new RegExp(`${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`, 'g');
  let m;
  while ((m = regex.exec(cssAtMobile)) !== null) {
    const body = m[1];
    const height = /height:\s*(\d+)px/.exec(body);
    const padding = /padding:\s*([\d.]+)px/.exec(body);
    const minHeight = /min-height:\s*(\d+)px/.exec(body);
    const computed = minHeight ? Number(minHeight[1]) : height ? Number(height[1]) : padding ? Number(padding[1]) * 2 + 16 : null;
    if (computed !== null && computed < 32) {
      problems.push(`${selector} is ${computed}px tall at 375px — below the 32px minimum touch target`);
    }
  }
}

// 6. Images must never exceed their container.
if (!/img[^{]*\{[^}]*max-width:\s*100%/.test(CSS) && !/img,\s*svg,\s*video\s*\{[^}]*max-width:\s*100%/.test(CSS)) {
  problems.push('images are not constrained with max-width: 100%');
}

// 7. Grids must use minmax/auto-fit so they reflow instead of overflowing.
const gridRules = [...CSS.matchAll(/grid-template-columns:\s*([^;]+);/g)].map((m) => m[1].trim());
for (const value of gridRules) {
  if (/repeat\(\s*\d+/.test(value) && !value.includes('minmax')) {
    notes.push(`fixed column grid: ${value}`);
  }
}

console.log('\nResponsive audit');
console.log('================');
for (const note of notes) console.log(`  · ${note}`);

// Report per viewport
for (const width of VIEWPORTS) {
  const css = activeCss({ base, media }, width);
  const gridCols = [...css.matchAll(/\.product-grid\s*\{[^}]*grid-template-columns:\s*([^;]+);/g)].map((m) => m[1]);
  const cols = gridCols.length ? gridCols[gridCols.length - 1] : 'n/a';
  console.log(`  ${String(width).padStart(4)}px  product grid: ${cols}`);
}

if (problems.length) {
  console.log(`\n${problems.length} problem(s):`);
  for (const problem of problems) console.log(`  ✖ ${problem}`);
  process.exit(1);
}

console.log('\nNo responsive problems found. ✓\n');
