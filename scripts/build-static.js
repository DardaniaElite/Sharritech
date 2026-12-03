'use strict';

/**
 * Export the storefront as a static site for GitHub Pages.
 *
 *   node scripts/build-static.js            # build into ./dist
 *   node scripts/build-static.js --out docs # custom output directory
 *
 * GitHub Pages serves files, it cannot run Node, so the rendered pages are
 * written to disk. The admin panel is a Node application and is deliberately
 * *not* exported — see docs/HOSTING.md for the split.
 *
 * What this script guarantees:
 *   - every link that started with "/" is rewritten to relative or prefixed URLs,
 *     so the site works from a project path (/Sharritech/) as well as a domain
 *   - the catalogue is exported in full, not paginated, so plain HTML
 *     navigation and search engines can reach every product
 *   - a 404.html is written for GitHub Pages
 *   - every internal link is checked after the build, so a broken link fails
 *     the build instead of shipping
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const outIndex = args.indexOf('--out');
const OUT = path.resolve(ROOT, outIndex > -1 ? args[outIndex + 1] : 'dist');

// GitHub project pages live under /<repo>/. Anything else (a custom domain, an
// apex user site, or an export for a real server) uses the site root.
const baseArg = args.indexOf('--base');
const BASE_RAW =
  baseArg > -1
    ? String(args[baseArg + 1] ?? '')
    : process.env.SITE_BASE !== undefined
    ? process.env.SITE_BASE
    : '/Sharritech';
const BASE = String(BASE_RAW).replace(/\/+$/, '');

/* Product photos live in uploads/, which is git-ignored runtime content: a
   deploy must never overwrite a shop owner's new photos. The static export
   still ships them, from a committed copy under media/ that nothing writes to
   at runtime. */
const MEDIA_ROOT = 'media';

process.env.SITE_BASE = BASE;

/* The export has no accounts and no sessions, and it must still render the
   checkout shell — a static host cannot take an order, but the cart's "go to
   checkout" button has to point at a page that explains that. This flag is the
   one thing that lets /porosit render without a signed-in shopper, and it is
   set here, by the build, and nowhere else. */
process.env.STATIC_EXPORT = '1';

/* Absolute URLs (canonical, og:url, JSON-LD) are rendered by the app from the
   request it received. In an export that request is always to localhost, so the
   app is told PUBLIC_URL before it loads config and the markup carries the real
   site address instead of 127.0.0.1. */
process.env.PUBLIC_URL = process.env.PUBLIC_URL ||
  `${process.env.PUBLIC_ORIGIN || 'https://dardaniaelite.github.io'}${BASE}`;

const db = require('../src/db');
const { createApp } = require('../src/app');

/* ------------------------------------------------------------------ utils */

const written = [];

function writePage(relativePath, html) {
  const target = path.join(OUT, relativePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, html, 'utf8');
  written.push(relativePath);
}

function rmrf(dir) {
  if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
}

/**
 * Turn absolute, root-relative URLs into something GitHub Pages can serve.
 *
 *   href="/produkte"  ->  href="/Sharritech/produkte.html"
 *   href="/"          ->  href="/Sharritech/"
 *   src="/uploads/x"  ->  src="/Sharritech/uploads/x"
 *
 * Query strings and fragments are preserved.
 */
function rewriteUrls(html, locale = 'sq') {
  const prefix = BASE; // '' when exporting for a real server or custom domain
  let staticFormId = 0;

  /* Every attribute that holds a URL a script may later follow, not just the
     hrefs a browser follows on click. A list here was quietly wrong twice: a
     saved German product reopened in Albanian, and the fifth comparison item
     redirected to a route the static host does not serve. Naming the attributes
     once, and adding the ones this site actually uses, is cheaper than finding
     the next one in production.

     Language switcher links: on a static host, point them at the sibling file
     for that language instead of a ?lang= query nothing can read. */
  const URL_ATTRS = 'href|src|action|data-url|data-image|data-share-url|data-compare-url';
  /* Only the quoted value is rewritten. An earlier version also matched the
     tail of the tag, and because a product page has several data-* attributes
     inside one <button>, a match on data-url ran on past its own closing quote
     and consumed the data-compare-url after it — the header link swallowed the
     toolbar, the toolbar swallowed itself. A lookahead for the closing quote
     keeps every value an island. */
  const localeLinks = (markup) =>
    markup.replace(
      /* The whole quoted value, so that a second query parameter is kept:
         "/produkte?lang=de&sort=newest" has to become
         "/produkte-de.html?sort=newest", not "/produkte-de.html". */
      new RegExp(`((?:${URL_ATTRS})=")([^"?#]*)([^"]*?)([?&]lang=(sq|en|de))&?([^"]*)(?=")`, 'g'),
      (whole, before, path, middle, query, locale, after) => {
        // "/" or "/Sharritech/" (the home page) becomes index[-xx].html
        let base = path.replace(/-[a-z]{2}\.html$/, '.html');
        if (base === '' || base.endsWith('/')) base = `${base}index.html`;
        const target =
          locale === 'sq' ? base : base.replace(/\.html$/, '') + `-${locale}.html`;
        /* Whatever followed the language — a sort order, a search term — is
           still a query this page's own file shows correctly, so it survives as
           a normal query string on the sibling file. */
        const rest = `${middle}${after}`.replace(/^&+|&+$/g, '');
        return `${before}${target}${rest ? `?${rest}` : ''}`;
      }
    );

  return localeLinks(html)
    /* A POST form on a static host has nowhere to go: GitHub Pages answers a
       POST to a file with 405 Method Not Allowed, which is what a visitor saw
       after filling in the enquiry form and pressing Send. The feedback form is
       therefore not submitted at all; a notice points at the phone and email
       that actually work, and js/site.js turns Send into a mailto: draft. */
    /* The whole opening tag is matched, then `action` is dropped from it. The
       action is what turned a GET into a search ("the form now submits, so it
       must be a search box"), and a form is not identifiable from the attributes
       that happen to precede method="post" — the checkout form carries
       data-checkout-form at the end of the tag. */
    .replace(/<form\b[^>]*>/gi, (tag) => {
      if (!/\bmethod="post"/i.test(tag)) return tag;
      const id = staticFormId++;
      const stripped = tag.replace(/\s+action="[^"]*"/i, '').replace(/\bmethod="post"/i, 'method="get"');
      /* The checkout form has somewhere real to go: site.js turns Send into an
         order email. The enquiry form does not, so it gets the notice instead. */
      if (/data-checkout-form/.test(tag)) {
        return stripped.replace(/>$/, ' data-static-checkout>');
      }
      /* A review is not an enquiry: site.js turns it into a review email with
         the product, the stars and the words the visitor chose, so the generic
         "this form cannot be sent" notice would be wrong here. */
      if (/class="review-form"/.test(tag)) {
        return stripped.replace(/>$/, ' data-static-review>');
      }
      return stripped.replace(/>$/, ` data-static-contact="${id}">`);
    })
    /* links and asset references
       data-url / data-image carry the same values for scripts (the saved-items
       heart, the wishlist grid), so a static export has to move them with the
       rest. Left alone they would point at /produkt/… with no .html and at the
       server's /uploads/ path, which a static host does not serve. */
    .replace(new RegExp(`(${URL_ATTRS})="/([^"]*)"`, 'g'), (match, attr, rest) => {
      // already absolute (protocol-relative) — leave alone
      if (rest.startsWith('/')) return match;

      // Split the path from ?query#hash *before* deciding anything, otherwise
      // "/?lang=en" was turned into "/?lang=en.html".
      const match2 = /^([^?#]*)(.*)$/.exec(rest);
      const target = match2[1];
      const tail = match2[2] || '';

      if (target.startsWith('uploads/') || target.startsWith('fonts/')) {
        return `${attr}="${prefix}/${target}"`;
      }
      if (target === '') return `${attr}="${prefix}/${tail}"`;
      if (/\.[a-z0-9]{2,5}$/i.test(target)) {
        // a real file (robots.txt, favicon, manifest) — keep as-is
        return `${attr}="${prefix}/${target}${tail}"`;
      }
      if (attr === 'action') {
        /* A GET form on a static host has no server to submit to. The search
           box is handled client-side; when the page has no catalogue of its
           own (the home page, a product page), the handler needs to know where
           the whole catalogue lives. Every other action is a search action. */
        return 'data-static-form="1" data-static-search-target="' +
          `${prefix}/${target.replace(/\/$/, '')}.html"`;
      }
      // a route: give it its .html extension, because GitHub Pages has no router
      return `${attr}="${prefix}/${target.replace(/\/$/, '')}.html${tail}"`;
    })
    // srcset entries
    .replace(/srcset="([^"]*)"/g, (match, value) => {
      const fixed = value
        .split(',')
        .map((entry) => entry.trim().replace(/^\/(uploads\/[^\s]+)/, `${prefix}/$1`))
        .join(', ');
      return `srcset="${fixed}"`;
    })
    /* A translated page must not claim a URL that only exists as a query
       string. The app renders <link rel="canonical" href="...?lang=en">, which
       is right on a server that reads ?lang=. On a static host it is wrong:
       GitHub Pages ignores the query, so ".../produkte?lang=en" serves the
       Albanian page, and search engines would drop the English page in favour
       of a URL that never shows English. Point the canonical at the file that
       was actually written, and declare the alternates as the sibling files
       that really exist. */
    /* Two cases, one outcome: the canonical must name a file that exists. A
       translated page is rendered with ?lang=xx, which a static host ignores.
       The Albanian page is rendered with a route canonical (".../produkte")
       that only a router serves; Pages 404s it. */
    .replace(
      /<link rel="canonical" href="([^"]*?)"\s*\/?>/g,
      (match, url) => {
        const lang = /\?lang=([a-z]{2})$/.exec(url);
        if (!lang && url.endsWith('.html')) return match;
        const files = localeFiles(url.replace(/\?lang=[a-z]{2}$/, ''));
        return (
          `<link rel="canonical" href="${files[lang ? lang[1] : 'sq']}">` +
          localeAlternates(files)
        );
      }
    )
    /* A CSRF token protects a server-side POST. There is no server here, so the
       token validates nothing — and because it is random by design it would
       also make every build differ, which defeats reviewing the export. */
    .replace(/\s*<input[^>]*name="_csrf"[^>]*>/gi, '')
    // Tell the visitor, in their language, that Send cannot reach anyone here.
    .replace(
      /(<form[^>]*data-static-contact="(\d+)"[^>]*>)/g,
      (match, tag) => `${tag}<p class="static-notice" role="status">${staticNotice(locale)}</p>`
    )
    /* An order form is different: site.js turns Send into an email to the shop,
       so the notice must not say the form goes nowhere. It explains where the
       order is about to go instead. */
    .replace(
      /(<form[^>]*data-static-checkout[^>]*>)/g,
      (match, tag) =>
        `${tag.replace('data-static-checkout', 'data-static-checkout data-shop-email="' +
          escapeHtml(SHOP_EMAIL) + '"')}` +
        `<p class="static-notice" role="status">${checkoutNotice(locale)}</p>`
    )
    /* An account link has nowhere to go here: there is no server holding a
       session. Point it at the checkout shell, which is the page that already
       explains this deployment takes orders by phone, and say so once at the
       top of that page rather than 789 times in a header it cannot satisfy. */
    /* By the time this runs, the earlier passes have already turned /llogaria
       into /Sharritech/llogaria-en.html, so every spelling has to match: with
       or without a base prefix, with the language as a suffix or a query. */
    .replace(
      /(href=")(?:[^"]*\/)?llogaria(?:-(en|de))?(?:\.html)?(?:\?lang=(sq|en|de))?"/g,
      (match, attr, suffixLang) => {
        const files = localeFiles(`${prefix}/porosit`);
        return `${attr}${files[suffixLang || locale]}"`;
      }
    )
    /* Said once, above the form: on this host there is no basket behind it, so
       the visitor should know before typing an address into it. */
    .replace(
      /(<form[^>]*data-static-checkout[^>]*>)/g,
      (match) => `${match}<p class="static-notice" role="status">${accountNotice(locale)}</p>`
    );
}

/**
 * The enquiry form cannot be delivered from a static host.
 *
 * Say so plainly and localised, rather than letting someone fill in a form and
 * press Send into a 405. The phone number and email are the real contact routes
 * on this deployment, and both are already on the same page.
 */
/** Where an order goes from a static host: the shop's own inbox. */
const SHOP_EMAIL = 'sharritech@outlook.com';

/**
 * The order form's notice on a static host.
 *
 * Not the enquiry wording: this form does have somewhere to go. Pressing Send
 * opens a mail draft addressed to the shop, with the lines and the visitor's
 * details already in it.
 */
function checkoutNotice(locale) {
  const text = {
    sq: `Katalog statik: kur të dërgoni, hapet email-i juaj me porosinë të gatshme për ${SHOP_EMAIL}. Nëse preferoni, telefononi.`,
    en: `Static catalogue: pressing Send opens your email app with the order ready to go to ${SHOP_EMAIL}. You can always phone instead.`,
    de: `Statischer Katalog: Beim Senden öffnet sich Ihr E-Mail-Programm mit der fertigen Bestellung an ${SHOP_EMAIL}. Sie können auch einfach anrufen.`,
  };
  return escapeHtml(text[locale] || text.sq);
}

/**
 * Accounts are a server feature.
 *
 * The header links to the account page on every page, and the link is right —
 * on the real shop. On a static host there is no session to look up and no
 * order to show, so the link is pointed at the checkout shell, which already
 * explains the catalogue has no basket behind it, and this notice says why.
 */
function accountNotice(locale) {
  const text = {
    sq: 'Llogaritë dhe porositë online kërkojnë faqen e plotë të dyqanit. Këtu mund të shikoni katalogun; porositë merren me telefon ose email.',
    en: 'Accounts and online orders live on the full shop. This is the catalogue; orders are taken by phone or email.',
    de: 'Konten und Online-Bestellungen gibt es im vollständigen Shop. Hier ist der Katalog; Bestellungen nehmen wir per Telefon oder E-Mail an.',
  };
  return escapeHtml(text[locale] || text.sq);
}

function staticNotice(locale) {
  const text = {
    sq: 'Kjo faqe është katalog statik: formulari nuk dërgohet. Na shkruani në sharritech@outlook.com ose telefononi.',
    en: 'This is a static catalogue: the form cannot be sent. Email sharritech@outlook.com or phone us instead.',
    de: 'Dies ist ein statischer Katalog: Das Formular kann nicht gesendet werden. Schreiben Sie an sharritech@outlook.com oder rufen Sie an.',
  };
  return escapeHtml(text[locale] || text.sq);
}


/**
 * The three real files behind one page, keyed by locale.
 *
 * Input is the absolute canonical the app rendered, minus its ?lang= tail:
 *
 *   https://site/Sharritech/           -> index.html / index-en.html / index-de.html
 *   https://site/Sharritech/produkte   -> produkte.html / produkte-en.html / ...
 */
function localeFiles(url) {
  const base = url.endsWith('/') ? `${url}index` : url;
  return {
    sq: `${base}.html`,
    en: `${base}-en.html`,
    de: `${base}-de.html`,
  };
}

/**
 * hreflang alternates for the three files this export writes.
 *
 * Without these, three near-identical pages in different languages look like
 * duplicate content. With them, each language is a distinct, indexable page.
 */
function localeAlternates(files) {
  return ['sq', 'en', 'de']
    .map((code) => `<link rel="alternate" hreflang="${code}" href="${files[code]}">`)
    .concat(`<link rel="alternate" hreflang="x-default" href="${files.sq}">`)
    .join('');
}

/** Minimal escaping for the few strings this script inserts. */
function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ------------------------------------------------------------------- main */

async function main() {
  const data = db.read();
  console.log(`\nStatic export — ${data.products.length} products, ${data.categories.length} categories`);
  console.log(`Output: ${path.relative(ROOT, OUT)}   Base path: ${BASE || '(site root)'}\n`);

  rmrf(OUT);
  fs.mkdirSync(OUT, { recursive: true });

  // Boot the real application so the pages are produced by exactly the same
  // code that serves them in production — no second renderer to drift.
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const port = server.address().port;
  const origin = `http://127.0.0.1:${port}`;

  const fetchHtml = async (urlPath) => {
    const response = await fetch(origin + urlPath, { redirect: 'manual' });
    const html = await response.text();
    if (response.status >= 500) throw new Error(`${urlPath} → HTTP ${response.status}`);
    return { status: response.status, html };
  };

  const categories = data.categories;
  // The public site hides a product via `hidden` (set when a price is missing);
  // `visible` is a separate admin-side flag. Export only what is public.
  const products = data.products.filter((p) => !p.hidden && p.visible !== false);
  const hiddenCount = data.products.length - products.length;
  if (hiddenCount) console.log(`${hiddenCount} hidden product(s) are not exported`);

  try {
    /* ---- every page, in each language ----
       A static host cannot read ?lang=, so each language gets its own files:
       index.html (Albanian), index-en.html, index-de.html. js/site.js rewrites
       the language links to point at the right sibling file. */
    const LOCALES = ['sq', 'en', 'de'];
    const langQuery = (locale) => (locale === 'sq' ? '' : `lang=${locale}`);
    const langFile = (base, locale) => (locale === 'sq' ? base : base.replace(/\.html$/, `-${locale}.html`));

    /**
     * Point every product-photo URL at the published media/ copy.
     *
     * A plain substring swap beats a per-attribute rule here: photos are
     * referenced from src, srcset, og:image content and JSON-LD, and all of
     * them must move together. media/ sits beside uploads/, so the base path
     * in front of it is already correct either way.
     */
    const toMedia = (markup) => markup.split('/uploads/').join(`/${MEDIA_ROOT}/`);

    const exportPage = async (route, file, extraQuery = '') => {
      for (const locale of LOCALES) {
        const query = [extraQuery, langQuery(locale)].filter(Boolean).join('&');
        const url = query ? `${route}?${query}` : route;
        const page = await fetchHtml(url);
        if (page.status === 404) continue;
        writePage(langFile(file, locale), toMedia(rewriteUrls(page.html, locale)));
      }
    };

    await exportPage('/', 'index.html');
    await exportPage('/produkte', 'produkte.html', 'perPage=400');
    await exportPage('/kontakt', 'kontakt.html');
    await exportPage('/rreth-nesh', 'rreth-nesh.html');
    /* Saved items is a shell that site.js fills from the visitor's own browser
       storage. Exporting it keeps the header's heart link from 404ing on the
       static host; the list itself is still built client-side. */
    await exportPage('/te-preferuar', 'te-preferuar.html');
    /* Same shell pattern as the saved items: the table is built from the
       visitor's own list. */
    await exportPage('/krahaso', 'krahaso.html');
    /* The cart is the one page the header links to from every other page, and
       it is a client-side shell: the server renders an empty cart, js/site.js
       fills it from storage. Without this file every "cart" link in the export
       was a 404 — 781 of them. */
    await exportPage('/shporta', 'shporta.html');
    /* Checkout, for the same reason: the cart links to it. The build rewrites
       its POST to a GET with a notice pointing at the phone number, because a
       static host cannot take an order. */
    await exportPage('/porosit', 'porosit.html');

    for (const category of categories) {
      await exportPage(`/kategoria/${category.slug}`, `kategoria/${category.slug}.html`, 'perPage=400');
    }

    for (const product of products) {
      if (!product.slug) continue;
      await exportPage(`/produkt/${encodeURIComponent(product.slug)}`, `produkt/${product.slug}.html`);
    }

    /* ---- 404 ---- */
    const notFound = await fetchHtml('/nuk-ekziston-kjo-faqe');
    /* This file is served for every unknown URL, so it cannot claim one
       canonical address for itself. Stripping it also keeps the export honest:
       a relative canonical ("/index.html" when the site is built for a domain
       root) is invalid, and an absolute one would point every mistyped URL at
       the home page's canonical. */
    writePage(
      '404.html',
      rewriteUrls(notFound.html)
        .replace(/\s*<link rel="canonical" href="[^"]*"\s*\/?>/gi, '')
        .replace(/\s*<meta property="og:url" content="[^"]*"\s*\/?>/gi, '')
    );

    /* GitHub Pages runs Jekyll over a branch deploy unless .nojekyll exists.
       Jekyll is not a pass-through: it evaluates every file it copies and
       silently omits ones it cannot process, which is the classic cause of a
       page that exists in the repository and still answers 404. The site is
       already-built HTML, so there is nothing for Jekyll to do. */
    writePage('.nojekyll', '');

    /* ---- robots.txt and sitemap.xml, pointing at the public site ---- */
    const publicUrl = `${process.env.PUBLIC_ORIGIN || 'https://dardaniaelite.github.io'}${BASE}`;
    writePage('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${publicUrl}/sitemap.xml\n`);

    /* ---- assets ---- */
    // Every photo a page points at must exist in uploads/, because the export
    // publishes them as real files. A missing one is a broken product card on
    // the live site, so refuse to publish.
    const missingPhotos = [];
    const seen = new Set();
    for (const product of products) {
      for (const src of product.images || []) {
        const name = path.basename(String(src));
        if (seen.has(name)) continue;
        seen.add(name);
        for (const candidate of [name, name.replace(/(\.[a-z0-9]+)$/i, '-t$1')]) {
          if (missingPhotos.some(([n]) => n === candidate)) continue;
          if (!fs.existsSync(path.join(ROOT, 'uploads', candidate))) {
            missingPhotos.push([candidate, product.name]);
          }
        }
      }
    }
    if (missingPhotos.length) {
      console.error(`\n✖ ${missingPhotos.length} product photo(s) referenced by the catalogue are missing:`);
      for (const [file, name] of missingPhotos.slice(0, 15)) console.error(`  ${file}  (${name})`);
      throw new Error('catalogue references photos that are not in uploads/');
    }
    console.log(`Photos verified: ${seen.size} referenced image(s) present`);


    copyDir(path.join(ROOT, 'public', 'css'), path.join(OUT, 'css'));
    copyDir(path.join(ROOT, 'public', 'js'), path.join(OUT, 'js'));
    copyDir(path.join(ROOT, 'public', 'fonts'), path.join(OUT, 'fonts'));
    for (const file of [
      'favicon.ico',
      'favicon.svg',
      'apple-touch-icon.png',
      'icon-192.png',
      'icon-512.png',
      'manifest.webmanifest',
      'hero-products.webp',
    ]) {
      const source = path.join(ROOT, 'public', file);
      if (fs.existsSync(source)) fs.copyFileSync(source, path.join(OUT, file));
    }
    copyDir(path.join(ROOT, 'uploads'), path.join(OUT, 'uploads'), (name) => name !== 'originals');
    copyDir(path.join(OUT, 'uploads'), path.join(OUT, MEDIA_ROOT));
    await shrinkPublishedMedia(path.join(OUT, MEDIA_ROOT));

    writeSitemap(publicUrl);

    console.log(`\nWrote ${written.length} HTML files`);

    /* ---- verify every internal link resolves ---- */
    const broken = checkLinks();
    if (broken.length) {
      console.error(`\n✖ ${broken.length} broken internal link(s):`);
      for (const [from, url] of broken.slice(0, 25)) console.error(`  ${from} -> ${url}`);
      throw new Error('export contains broken links');
    }
    console.log('Every internal link resolves ✓');
    const bytes = dirSize(OUT);
    console.log(`Total size: ${(bytes / 1024 / 1024).toFixed(1)} MB`);

    if (bytes > 1024 * 1024 * 1024) {
      throw new Error('Export exceeds the 1 GB GitHub Pages limit');
    }

    if (args.includes('--publish-root')) publishToRoot();
  } finally {
    server.close();
  }
}

/**
 * The published photos exist for cards (≤ ~300 px) and product pages (≤ ~700
 * px), so shipping the 1400 px master to every visitor wastes bandwidth. The
 * files in media/ are a derived copy — uploads/ keeps the master.
 */
async function shrinkPublishedMedia(dir) {
  if (!fs.existsSync(dir)) return;
  const sharp = require('sharp');
  let saved = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.webp')) continue;
    const file = path.join(dir, entry.name);
    const isThumb = /-t\.webp$/.test(entry.name);
    /* The product page shows a photo up to ~700 CSS px wide. On a 2x screen
       that is 1400 device pixels, so capping the export at 900 meant every
       retina visitor got a visibly soft image made from a file we already had
       at 1400. Publish at native size instead and let the browser downscale,
       which is the direction that keeps detail.
       Thumbnails stay small: they are 74 px on screen and lazy-loaded. */
    const width = isThumb ? 520 : 1400;
    const before = fs.statSync(file).size;
    const buffer = await sharp(file)
      .resize({ width, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: isThumb ? 80 : 90, effort: 5 })
      .toBuffer();
    if (buffer.length < before) {
      fs.writeFileSync(file, buffer);
      saved += before - buffer.length;
    }
  }
  console.log(`Published media optimised: saved ${(saved / 1024 / 1024).toFixed(1)} MB`);
}

/**
 * Every href/src that points into the exported site must exist on disk.
 * A missing file here means a 404 for a real visitor, so the build fails.
 */
function checkLinks() {
  const htmlFiles = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && full.endsWith('.html')) htmlFiles.push(full);
    }
  };
  walk(OUT);

  const broken = [];
  for (const file of htmlFiles) {
    const html = fs.readFileSync(file, 'utf8');
    for (const match of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      let url = match[1];
      /* BASE is '' for a domain-root build, so the old guard `|| !BASE`
         skipped every single link exactly when the site was being built for
         its real address. The check now strips BASE only when there is one, and
         verifies root-relative links in both cases. */
      if (BASE && url.startsWith(BASE)) url = url.slice(BASE.length);
      else if (!url.startsWith('/')) continue; // external or relative
      if (url.startsWith('//')) continue;
      const [target] = url.split(/[?#]/);
      const relative = path.relative(OUT, file);
      if (target === '' || target === '/') {
        if (!fs.existsSync(path.join(OUT, 'index.html'))) broken.push([relative, url]);
        continue;
      }
      const resolved = path.join(OUT, target);
      const exists =
        fs.existsSync(resolved) ||
        (target.endsWith('/') && fs.existsSync(path.join(resolved, 'index.html')));
      if (!exists) broken.push([relative, url]);
    }
  }
  return broken;
}

/**
 * Build sitemap.xml from the files that were actually written.
 *
 * GitHub Pages serves static files, so every URL must carry its .html
 * extension — a sitemap listing /produkte would point at a 404.
 */
function writeSitemap(publicUrl) {
  const urls = written
    .filter((file) => file.endsWith('.html') && file !== '404.html')
    .map((file) => {
      const pathPart = file === 'index.html' ? '' : file;
      return `${publicUrl}/${pathPart}`.replace(/\/(index\.html)$/, '/');
    })
    .sort();

  const today = new Date().toISOString().slice(0, 10);
  const body = urls
    .map((url) => `<url><loc>${url}</loc><lastmod>${today}</lastmod></url>`)
    .join('');
  const xml = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</urlset>`;
  fs.writeFileSync(path.join(OUT, 'sitemap.xml'), xml, 'utf8');
  console.log(`Sitemap: ${urls.length} URLs`);
}

/**
 * Write a tiny redirect page for every old flat URL (/TV.html, /tv10.html).
 *
 * GitHub Pages cannot answer with a 301, so each stub carries a canonical link
 * for search engines plus an instant client-side redirect for visitors. A stub
 * is never written over a real page, and never points at itself.
 */
function writeLegacyRedirects() {
  const CATEGORY_URLS = {
    'TV.html': 'kategoria/tv.html',
    'Frigorifer.html': 'kategoria/frigorifer.html',
    'frizat.html': 'kategoria/frizat.html',
    'lavatriqe.html': 'kategoria/lavatriqe.html',
    'enelarese.html': 'kategoria/enelarese.html',
    'Shporetelektrik.html': 'kategoria/shporet.html',
    'thithese.html': 'kategoria/thithese.html',
    'bojler.html': 'kategoria/bojler.html',
    'klima.html': 'kategoria/klima.html',
    'mikroval.html': 'kategoria/mikroval.html',
    'telefon.html': 'kategoria/telefon.html',
    'tablet.html': 'kategoria/tablet.html',
    'trotinet.html': 'kategoria/trotinet.html',
    'kositese.html': 'kategoria/kositese.html',
    'pllaka.html': 'kategoria/pllaka.html',
    'smartwatch.html': 'kategoria/smartwatch.html',
    'kontakti.html': 'kontakt.html',
  };

  const pairs = { ...CATEGORY_URLS };
  for (const product of db.read().products) {
    if (product.legacyUrl && product.slug && !product.hidden) {
      pairs[product.legacyUrl] = `produkt/${product.slug}.html`;
    }
  }

  const template = (target) => `<!doctype html>
<html lang="sq">
<head>
<meta charset="utf-8">
<title>SharriTech — zhvendosur</title>
<link rel="canonical" href="${process.env.PUBLIC_SITE || 'https://dardaniaelite.github.io/Sharritech'}/${target}">
<meta name="robots" content="noindex,follow">
<meta http-equiv="refresh" content="0; url=${BASE}/${target}">
<script>location.replace("${BASE}/${target}" + location.search + location.hash);</script>
<style>body{font-family:system-ui,sans-serif;padding:48px;text-align:center;line-height:1.6}</style>
</head>
<body>
<p>Kjo faqe është zhvendosur. <a href="${BASE}/${target}">Vazhdoni këtu</a>.</p>
<p lang="en">This page has moved. <a href="${BASE}/${target}">Continue here</a>.</p>
</body>
</html>
`;

  let count = 0;
  for (const [source, target] of Object.entries(pairs)) {
    if (source.includes('/') || path.basename(source) === target) continue;
    const targetFile = path.join(ROOT, target);
    if (!fs.existsSync(targetFile)) continue; // never point at a missing page
    fs.writeFileSync(path.join(ROOT, source), template(target), 'utf8');
    count += 1;
  }
  return count;
}

function copyDir(from, to, filter) {
  if (!fs.existsSync(from)) return;
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (filter && !filter(entry.name)) continue;
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(source, target, filter);
    else if (entry.isFile()) fs.copyFileSync(source, target);
  }
}

function dirSize(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    total += entry.isDirectory() ? dirSize(full) : fs.statSync(full).size;
  }
  return total;
}

/**
 * Install the finished build at the repository root.
 *
 * GitHub Pages is configured as "source: main, path /", so whatever sits in
 * the root is what visitors get. Writing the build there keeps the existing
 * URL working without touching repository settings.
 *
 * The previous implementation kept a hardcoded KEEP list of source files and
 * deleted every other top-level entry. That is a trap: the list goes stale the
 * moment anyone adds a file next to it, and the failure mode is silent data
 * loss. It already ate docker-compose.yml once.
 *
 * So the rule is inverted. Deletion is only ever allowed on paths the build
 * itself produces, and anything this script does not recognise is reported and
 * left alone rather than removed.
 */
function publishToRoot() {
  /* Directories and files that are never part of the published export: either
     source, or runtime state that must survive a deploy. */
  const PROTECTED = new Set([
    '.git', '.gitignore', '.dockerignore', '.env.example', '.htmlvalidate.json',
    'Dockerfile', 'docker-compose.yml', 'Procfile', 'README.md', 'docs',
    'eslint.config.js', 'legacy', 'media', 'node_modules', 'package-lock.json',
    'package.json', 'public', 'render.yaml', 'scripts', 'server.js', 'src',
    'stylelint.config.js', 'tests', 'uploads', 'data', 'dist', '.github', '.arena',
    '.env', 'build.log', 'logs', 'coverage', '.nojekyll',
  ]);

  /* What a published export is made of. Only these may be replaced or removed.
     Every root-level .html is generated, including the 250-odd legacy redirect
     stubs written by writeLegacyRedirects(). */
  const PUBLISHED = /^(.*\.html|produkt|kategoria|css|js|fonts|media|robots\.txt|sitemap\.xml|favicon\.svg|\.nojekyll)$/;

  let removed = 0;
  const unknown = [];
  for (const entry of fs.readdirSync(ROOT)) {
    if (PROTECTED.has(entry)) continue;
    if (!PUBLISHED.test(entry)) {
      unknown.push(entry);
      continue;
    }
    fs.rmSync(path.join(ROOT, entry), { recursive: true, force: true });
    removed += 1;
  }

  if (unknown.length) {
    console.warn(
      `  ⚠ not published, left untouched: ${unknown.join(', ')}`
    );
  }

  let installed = 0;
  const install = (from, to) => {
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
      const source = path.join(from, entry.name);
      const target = path.join(to, entry.name);
      if (entry.isDirectory()) {
        fs.mkdirSync(target, { recursive: true });
        install(source, target);
      } else if (entry.isFile()) {
        fs.copyFileSync(source, target);
        installed += 1;
      }
    }
  };
  install(OUT, ROOT);

  // Old flat URLs must keep working, otherwise their search rankings are lost.
  const redirects = writeLegacyRedirects();
  console.log(`  ${redirects} legacy redirect page(s)`);

  console.log(`\nPublished to repository root: ${removed} stale entries removed, ${installed} files written`);
}

main().catch((error) => {
  console.error('\n✖ Static export failed:', error.message);
  process.exitCode = 1;
});
