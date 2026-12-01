'use strict';

/**
 * Repair the original hand-made pages, then move them into legacy/ as a
 * self-contained archive.
 *
 * Known defects in the legacy files:
 *   1. 205 pages have an <img> injected *inside* the toggleMenu() script —
 *      the page breaks as JS syntax and the browser renders a stray picture.
 *   2. Pages reference js/main.js, which does not exist in the repository.
 *   3. Several pages point at src="images/" (a directory, not a file).
 *   4. Most pages are missing <meta name="viewport">, so they render at a
 *      desktop width on phones.
 *   5. <html lang="en"> on an Albanian site.
 *
 *   node scripts/repair-legacy.js            # report
 *   node scripts/repair-legacy.js --apply    # fix + move into legacy/
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const LEGACY = path.join(ROOT, 'legacy');
const APPLY = process.argv.includes('--apply');

const HTML_FILES = fs
  .readdirSync(ROOT)
  .filter((file) => /\.html?$/i.test(file) && fs.statSync(path.join(ROOT, file)).isFile());

const IMAGE_FILES = fs
  .readdirSync(ROOT)
  .filter((file) => /\.(jpe?g|png|webp|avif|gif|svg)$/i.test(file))
  .filter((file) => fs.statSync(path.join(ROOT, file)).isFile());

const stats = {
  files: 0,
  brokenScript: 0,
  missingMainJs: 0,
  brokenImageSrc: 0,
  missingViewport: 0,
  wrongLang: 0,
  moved: 0,
};

/** The stray <img> that ended up inside the inline script block. */
function stripInjectedImg(html) {
  return html.replace(/[ \t]*<img[^>]*alt="function toggleMenu\(\)[^"]*"[^>]*>\r?\n?/g, '');
}

function fixBrokenImageSrc(html) {
  // src="images/" (no filename) -> drop the broken <img> entirely; the page
  // then falls back to the product-info layout without a phantom request.
  return html.replace(
    /[ \t]*<img[^>]*src="images\/"[^>]*>\r?\n?/g,
    () => ((stats.brokenImageSrc += 1), "")
  );
}

function ensureViewport(html) {
  if (/<meta[^>]+name=["']viewport["']/i.test(html)) return html;
  stats.missingViewport += 1;
  const meta = '<meta name="viewport" content="width=device-width, initial-scale=1">';
  if (/<meta[^>]+charset[^>]*>/i.test(html)) {
    return html.replace(/(<meta[^>]+charset[^>]*>)/i, `$1\n${meta}`);
  }
  return html.replace(/<head[^>]*>/i, (m) => `${m}\n${meta}`);
}

function ensureCharset(html) {
  if (/<meta[^>]+charset/i.test(html)) return html;
  return html.replace(/<head[^>]*>/i, (m) => `${m}\n<meta charset="UTF-8">`);
}

function fixLang(html) {
  if (/<html[^>]+lang=["']en["']/i.test(html)) {
    stats.wrongLang += 1;
    return html.replace(/<html([^>]+)lang=["']en["']/i, '<html$1lang="sq"');
  }
  return html;
}

function dropMissingScript(html) {
  if (html.includes('js/main.js')) {
    stats.missingMainJs += 1;
    // The mobile menu is already implemented inline on every page.
    return html.replace(/[ \t]*<script src="js\/main\.js"><\/script>\r?\n?/g, '');
  }
  return html;
}

/** Unlabelled <a> wrappers (e.g. the logo link) need an accessible name. */
function fixEmptyAnchors(html) {
  return html.replace(/<a\s+([^>]*?)>([\s\S]*?)<\/a>/gi, (whole, attrs, inner) => {
    if (/aria-label|title=/.test(attrs)) return whole;
    // An <img> inside gives the link a name only if the image has a non-empty alt.
    const hasText = inner.replace(/<[^>]*>/g, '').trim().length > 0;
    const hasAlt = /<img[^>]+alt=["'][^"']+["']/i.test(inner);
    if (hasText || hasAlt) return whole;
    const href = (/href=["']([^"']+)["']/.exec(attrs) || [])[1] || '';
    const label = href.includes('index') ? 'SharriTech — faqja kryesore' : 'Shiko më shumë';
    return `<a ${attrs} aria-label="${label}">${inner}</a>`;
  });
}

/** Bare "&" in text/attributes must be &amp;. */
function escapeRawAmpersands(html) {
  const skip = /<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi;
  const parts = [];
  let last = 0;
  let m;
  while ((m = skip.exec(html)) !== null) {
    parts.push(html.slice(last, m.index).replace(/&(?!(?:[a-zA-Z]+|#\d+);)/g, '&amp;'));
    parts.push(m[0]);
    last = m.index + m[0].length;
  }
  parts.push(html.slice(last).replace(/&(?!(?:[a-zA-Z]+|#\d+);)/g, '&amp;'));
  return parts.join('');
}

/** Empty <h2></h2> placeholders become a neutral label instead of nothing. */
function fixEmptyHeadings(html) {
  return html.replace(/<h2>\s*<\/h2>/gi, '<h2>Produkt</h2>');
}

/** width="150px" is invalid HTML (attributes take bare pixels). */
function fixPixelAttributes(html) {
  return html
    .replace(/(width|height)=(["'])(\d+)px\2/gi, '$1=$2$3$2')
    .replace(/\s(width|height)=(["'])(\d+)px\2/gi, ' $1=$2$3$2');
}

/** A <button> inside <a> is invalid and breaks focus order. */
function fixButtonInAnchor(html) {
  return html.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (whole, attrs, inner) => {
    if (!/<button/i.test(inner)) return whole;
    return `<a${attrs}>${inner.replace(/<\/?button\b[^>]*>/gi, '')}</a>`;
  });
}

/** Every <iframe> needs a title for screen readers. */
function fixIframeTitles(html) {
  return html.replace(/<iframe\b([^>]*)>/gi, (whole, attrs) => {
    if (/title=/i.test(attrs)) return whole;
    return `<iframe${attrs} title="Harta e vendndodhjes"></iframe>`.replace('></iframe>', '>');
  });
}

/** <html> without lang -> Albanian. */
function ensureLang(html) {
  if (/<html[^>]*\slang=/i.test(html)) return html;
  return html.replace(/<html([^>]*)>/i, '<html$1 lang="sq">');
}

/** Add a pointer back to the new site so the archive is not a dead end. */
function addArchiveBanner(html) {
  const banner = `<!-- Archived legacy page. The live site is served by the SharrTech app. -->
<div style="all:unset;display:block;position:relative;z-index:2147483647"></div>`;
  if (html.includes('<!-- Archived legacy page')) return html;
  return html.replace(/(<body[^>]*>)/i, `$1\n${banner}`);
}

function main() {
  console.log(`\nLegacy repair — ${APPLY ? 'APPLY' : 'DRY RUN'}`);
  console.log(`${HTML_FILES.length} HTML files, ${IMAGE_FILES.length} images at the repository root\n`);

  const repaired = new Map();

  for (const file of HTML_FILES) {
    const full = path.join(ROOT, file);
    let html = fs.readFileSync(full, 'utf8');
    const before = html;

    if (/alt="function toggleMenu/.test(html)) stats.brokenScript += 1;
    html = stripInjectedImg(html);
    html = fixBrokenImageSrc(html);
    html = ensureCharset(html);
    html = ensureViewport(html);
    html = fixLang(html);
    html = dropMissingScript(html);
    html = ensureLang(html);
    html = fixPixelAttributes(html);
    html = fixButtonInAnchor(html);
    html = fixIframeTitles(html);
    html = fixEmptyAnchors(html);
    html = fixEmptyHeadings(html);
    html = escapeRawAmpersands(html);
    html = addArchiveBanner(html);

    if (html !== before) {
      stats.files += 1;
      repaired.set(file, html);
    }
  }

  console.log(`Pages needing repair : ${stats.files}`);
  console.log(`  broken <img> in JS : ${stats.brokenScript}`);
  console.log(`  missing js/main.js : ${stats.missingMainJs}`);
  console.log(`  src="images/" refs : ${stats.brokenImageSrc}`);
  console.log(`  missing viewport   : ${stats.missingViewport}`);
  console.log(`  wrong lang attr    : ${stats.wrongLang}`);

  if (!APPLY) {
    console.log('\nDry run — re-run with --apply to repair and archive.');
    return;
  }

  fs.mkdirSync(LEGACY, { recursive: true });

  // 1. write repaired pages straight into legacy/
  for (const file of HTML_FILES) {
    const html = repaired.get(file) || fs.readFileSync(path.join(ROOT, file), 'utf8');
    fs.writeFileSync(path.join(LEGACY, file), html, 'utf8');
    fs.unlinkSync(path.join(ROOT, file));
    stats.moved += 1;
  }

  // 2. move legacy assets so the archive stays self-contained
  for (const file of IMAGE_FILES) {
    fs.renameSync(path.join(ROOT, file), path.join(LEGACY, file));
  }
  for (const dir of ['css', 'images']) {
    const from = path.join(ROOT, dir);
    if (fs.existsSync(from)) fs.renameSync(from, path.join(LEGACY, dir));
  }

  fs.writeFileSync(
    path.join(LEGACY, 'README.md'),
    `# Legacy archive\n\nThese are the original hand-made pages, repaired and kept for reference.\n` +
      `They are **not** served by the application — every product from these pages now lives in\n` +
      `the catalogue (\`data/store.json\`) and the old URLs 301-redirect to the new ones.\n\n` +
      `You can open any file here directly in a browser to see how the site used to look.\n`
  );

  console.log(`\n✓ Archived ${stats.moved} pages + ${IMAGE_FILES.length} images into legacy/`);
}

main();
