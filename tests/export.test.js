'use strict';

/**
 * The static export is what visitors actually get on GitHub Pages, and until
 * now nothing tested it.
 *
 * That gap had a real cost. The committed export at the repository root went
 * stale while the app kept improving: the live catalogue had no search box, no
 * brand mark and relative canonical URLs, none of which any test noticed,
 * because every test rendered the app in-process and never looked at the files
 * Pages serves.
 *
 * These tests render the export transform directly. They are intentionally
 * about the rewrite rules rather than about running a full build, because a
 * full build needs a catalogue and network-free localhost and takes ~35s.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = fs.readFileSync(path.join(ROOT, 'scripts', 'build-static.js'), 'utf8');

/** Pull named top-level functions out of the build script into one scope. */
function loadFunctions(names) {
  const pieces = names.map(extractFunction);
  // eslint-disable-next-line no-new-func
  const factory = new Function(`${pieces.join('\n')}\nreturn { ${names.join(', ')} };`);
  return factory();
}

/** Slice one function's source, from its declaration to its closing brace. */
function extractFunction(name) {
  const start = SOURCE.indexOf(`function ${name}(`);
  assert.ok(start > -1, `build-static.js no longer defines ${name}()`);
  // Walk braces so a nested function or object literal does not end it early.
  let depth = 0;
  let end = -1;
  for (let i = SOURCE.indexOf('{', start); i < SOURCE.length; i += 1) {
    if (SOURCE[i] === '{') depth += 1;
    else if (SOURCE[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        end = i + 1;
        break;
      }
    }
  }
  assert.ok(end > start, `could not find the end of ${name}()`);
  return SOURCE.slice(start, end);
}

/* staticNotice() calls escapeHtml(), so they must share one scope: pulling a
   function out on its own would leave that reference undefined. */
const { escapeHtml, staticNotice, checkoutNotice, accountNotice, localeFiles } = (() => {
  const pieces = ['escapeHtml', 'staticNotice', 'checkoutNotice', 'accountNotice', 'localeFiles'].map(
    extractFunction
  );
  const factory = new Function(
    'SHOP_EMAIL',
    `${pieces.join('\n')}\nreturn { escapeHtml, staticNotice, checkoutNotice, accountNotice, localeFiles };`
  );
  return factory('info@sharritech.com');
})();

/* rewriteUrls() closes over BASE, MEDIA_ROOT and SHOP_EMAIL. Building it through
   Function() with those as parameters exercises the real transform without a
   full build, which is what makes these tests fast enough to run on every
   commit. */
const rewrite = (() => {
  const source = extractFunction('rewriteUrls');
  const factory = new Function(
    'BASE',
    'MEDIA_ROOT',
    'SHOP_EMAIL',
    'escapeHtml',
    'staticNotice',
    'checkoutNotice',
    'accountNotice',
    'localeFiles',
    `${source}\nreturn rewriteUrls;`
  );
  /* The build also moves photo URLs from /uploads/ to /media/ right after the
     rewrite (toMedia in build-static.js), so a test that skips that step is not
     testing what ships. */
  const toMedia = (markup) => markup.split('/uploads/').join('/media/');
  return (markup, locale = 'sq') =>
    toMedia(
      factory(
        '',
        'media',
        'info@sharritech.com',
        escapeHtml,
        staticNotice,
        checkoutNotice,
        accountNotice,
        localeFiles
      )(markup, locale)
    );
})();

describe('static export: account links', () => {
  /* Accounts live on the server, so /llogaria has no file behind it here. Every
     page carries that link in its header, so leaving it alone meant 789 broken
     links — the build refused the export, which is how this was found. */
  test('the header account link points at a file that exists', () => {
    const out = rewrite('<a class="icon-btn account-btn" href="/llogaria">x</a>');
    assert.match(out, /href="\/porosit\.html"/);
  });

  test('a translated page links to its own language', () => {
    const out = rewrite('<a href="/llogaria?lang=de">x</a>', 'de');
    assert.match(out, /porosit-de\.html/);
  });

  test('the already-suffixed spelling is caught too', () => {
    /* By the time this rule runs, the generic rewrite has turned the URL into a
       language-suffixed file name. Missing that spelling is the bug that made
       the first two attempts fail silently. */
    const out = rewrite('<a href="/llogaria-en.html">x</a>', 'en');
    assert.match(out, /porosit-en\.html/);
  });

  test('the checkout page says why the form cannot be sent here', () => {
    const out = rewrite('<form class="checkout-layout" action="/porosit" data-static-checkout>');
    assert.match(out, /Llogaritë dhe porositë online/);
  });
});

describe('static export: enquiry form', () => {
  test('a POST form is rewritten so a static host does not answer 405', () => {
    /* This is the defect: GitHub Pages has no method handler, so a POST to a
       .html file is rejected with 405 Method Not Allowed. A visitor filled in
       the enquiry form, pressed Send, and the request died.

       Asserted on the transformed markup rather than on the rule's source: the
       previous version matched a regex literal in build-static.js, so a
       behaviourally identical rewrite failed the test. */
    const out = rewrite('<form method="post" action="/kontakt"><input></form>');
    assert.match(out, /method="get"/);
    assert.doesNotMatch(out, /method="post"/);
    assert.match(out, /data-static-contact/);
    assert.doesNotMatch(out, /action="\/kontakt"/, 'the action still points at a server');
  });

  test('the checkout form is marked as an order, not as an enquiry', () => {
    /* The checkout form also posts. It must not be given the enquiry treatment:
       site.js turns its Send into an order email, and the notice it gets says
       so. It also must not keep an action, or a static host turns the order
       into a search of the catalogue — which is exactly what happened. */
    const out = rewrite(
      '<form class="checkout-layout" action="/porosit" method="post" data-checkout-form>' +
        '<input name="name"></form>'
    );
    assert.match(out, /method="get"/);
    assert.match(out, /data-static-checkout/);
    assert.match(out, /data-shop-email="info@sharritech\.com"/);
    assert.doesNotMatch(out, /data-static-contact/);
    assert.doesNotMatch(out, /data-static-search-target/, 'the order form would search instead');
    assert.doesNotMatch(out, /action=/);
    assert.match(out, /class="static-notice"/);
  });

  test('an order notice and an enquiry notice do not say the same thing', () => {
    /* "This form cannot be sent" is true of the enquiry form and false of the
       order form, which becomes an email. Confusing the two told visitors their
       order had gone nowhere. */
    for (const locale of ['sq', 'en', 'de']) {
      assert.notEqual(checkoutNotice(locale), staticNotice(locale));
      /* The shop's address, not a domain: it moved from the Hostinger mailbox to
         the Outlook one, and this test is about the notice carrying a way to
         reach the shop, not about which mailbox that is. */
      assert.match(checkoutNotice(locale), /[\w.+-]+@[\w-]+\.[a-z.]+/);
    }
  });

  test('the notice says the form cannot be sent, in all three languages', () => {
    for (const locale of ['sq', 'en', 'de']) {
      const notice = staticNotice(locale);
      assert.ok(notice.length > 40, `${locale} notice is too short to be useful`);
      assert.match(notice, /[\w.+-]+@[\w-]+\.[a-z.]+/, `${locale} notice gives no fallback address`);
    }
  });

  test('the notices are actually different languages, not one copy', () => {
    const seen = new Set(['sq', 'en', 'de'].map(staticNotice));
    assert.equal(seen.size, 3, 'the notice is not translated');
  });

  test('an unknown locale falls back to Albanian rather than rendering blank', () => {
    assert.equal(staticNotice('xx'), staticNotice('sq'));
  });

  test('the notice is escaped, so a stray character cannot break the page', () => {
    assert.equal(escapeHtml('a & b < c > d "e"'), 'a &amp; b &lt; c &gt; d &quot;e&quot;');
  });

  test('a CSRF token is stripped: it verifies nothing without a server', () => {
    /* Rejected-before-it-ships check. A token in the export is dead weight and
       random, so it also made every build differ byte for byte. */
    assert.match(SOURCE, /name="_csrf"/, 'the CSRF strip rule is gone');
  });
});

describe('static export: publishing at the repository root', () => {
  /**
   * Extract the publishToRoot body so the guard can be exercised without
   * deleting anything. The build is destructive by nature, so the test proves
   * the classification, not the deletion.
   */
  const body = (() => {
    const start = SOURCE.indexOf('function publishToRoot()');
    assert.ok(start > -1, 'publishToRoot() is gone');
    return SOURCE.slice(start, SOURCE.indexOf('\nfunction ', start + 10));
  })();

  const protectedMatch = body.match(/const PROTECTED = new Set\(\[([\s\S]*?)\]\)/);
  const publishedMatch = body.match(/const PUBLISHED = (\/.*\/);/);

  test('docker-compose.yml is protected', () => {
    /* This one is not hypothetical: the earlier KEEP-list implementation
       deleted docker-compose.yml, because the list is easy to forget and the
       failure is silent. */
    assert.ok(protectedMatch, 'PROTECTED set is gone');
    assert.match(protectedMatch[1], /'docker-compose\.yml'/);
  });

  test('runtime state and source stay out of reach', () => {
    assert.ok(protectedMatch);
    for (const entry of ['data', 'uploads', 'src', 'tests', 'scripts', 'media', 'docs']) {
      assert.match(protectedMatch[1], new RegExp(`'${entry}'`), `${entry} is not protected`);
    }
  });

  test('only build output matches the delete pattern', () => {
    assert.ok(publishedMatch, 'PUBLISHED pattern is gone');
    const published = eval(publishedMatch[1]); // eslint-disable-line no-eval
    for (const output of [
      'index.html',
      'index-en.html',
      'produkte.html',
      'kontakt-de.html',
      '404.html',
      'produkt',
      'kategoria',
      'css',
      'js',
      'media',
      'robots.txt',
      'sitemap.xml',
      'favicon.svg',
      'TV.html', // a legacy redirect stub, regenerated every build
    ]) {
      assert.ok(published.test(output), `${output} should be replaceable`);
    }
    assert.ok(
      !published.test('docker-compose.yml'),
      'docker-compose.yml must not match the delete pattern'
    );
  });

  test('an unrecognised entry is left alone and reported', () => {
    assert.match(body, /unknown\.push/, 'unknown entries must be collected');
    assert.match(body, /left untouched/, 'unknown entries must be reported');
  });
});

describe('static export: the committed root export is not stale', () => {
  /**
   * GitHub Pages serves `main` at `/`, so the HTML committed at the repository
   * root *is* the live site. It is not a build artefact that CI regenerates:
   * nothing rebuilds it, so it silently drifts from the app.
   *
   * That is exactly what happened. The live catalogue had no search box and no
   * brand mark for as long as the app had them, and every gate stayed green,
   * because nothing compared the two.
   *
   * These assertions are cheap and catch the drift on the page that matters.
   */
  const index = (() => {
    const file = path.join(ROOT, 'index.html');
    if (!fs.existsSync(file)) return null;
    return fs.readFileSync(file, 'utf8');
  })();

  test('the root export exists', () => {
    assert.ok(index, 'index.html is missing from the repository root: Pages would 404');
  });

  test('it carries the current brand mark, not a pre-refresh header', () => {
    assert.match(index, /class="brand-mark-svg"/, 'the committed export predates the brand refresh');
  });

  test('its brand-mark gradient ids are unique', () => {
    /* The mark renders three times per page. A shared gradient id is invalid
       HTML and makes url(#...) resolve to whichever copy came first. */
    const ids = [...index.matchAll(/id="(sharriMarkGradient[^"]*)"/g)].map((m) => m[1]);
    assert.ok(ids.length >= 3, `expected three brand marks, found ${ids.length}`);
    assert.equal(new Set(ids).size, ids.length, `duplicate gradient ids: ${ids.join(', ')}`);
  });

  test('every url(#...) reference resolves to an id in the same document', () => {
    const ids = new Set([...index.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
    for (const [, ref] of index.matchAll(/url\(#([^)]+)\)/g)) {
      assert.ok(ids.has(ref), `url(#${ref}) points at an id that is not in the page`);
    }
  });

  test('its canonical URL is absolute and matches the published origin', () => {
    const canonical = index.match(/<link rel="canonical" href="([^"]+)"/);
    assert.ok(canonical, 'no canonical link');
    assert.match(
      canonical[1],
      /^https:\/\/dardaniaelite\.github\.io\/Sharritech\//,
      `canonical is not the published origin: ${canonical[1]}`
    );
  });

  test('the canonical names a file that exists, not a route', () => {
    /* The app renders ".../produkte" for the Albanian page, which is correct
       behind a router and a 404 on Pages. */
    const canonical = index.match(/<link rel="canonical" href="([^"]+)"/)[1];
    const rel = canonical.replace('https://dardaniaelite.github.io/Sharritech/', '') || 'index.html';
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `canonical names a missing file: ${rel}`);
  });

  test('translated pages declare canonicals and alternates that exist', () => {
    /* A ?lang=en canonical is a URL Pages cannot serve: it ignores the query
       and returns the Albanian page, so search engines would index English
       content under Albanian markup. */
    for (const file of ['index-en.html', 'index-de.html']) {
      const full = path.join(ROOT, file);
      if (!fs.existsSync(full)) continue;
      const html = fs.readFileSync(full, 'utf8');

      const canonical = html.match(/<link rel="canonical" href="([^"]+)"/);
      assert.ok(canonical, `${file} has no canonical`);
      assert.doesNotMatch(canonical[1], /\?lang=/, `${file} canonical still uses ?lang=`);

      for (const [, href] of html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)) {
        assert.doesNotMatch(href, /\?lang=/, `${file} alternate still uses ?lang=`);
      }
      const alternates = [...html.matchAll(/<link rel="alternate" hreflang="([a-z-]+)" href="([^"]+)"/g)];
      assert.ok(alternates.length >= 3, `${file} declares fewer than three alternates`);
    }
  });

  test('the export ships no server-only form', () => {
    /* A POST to a file on Pages is a 405, and a CSRF token verifies nothing
       without a server. Neither belongs in the export. */
    assert.doesNotMatch(index, /method="post"/i);
    assert.doesNotMatch(index, /name="_csrf"/);
  });
});

describe('static export: URL rewriting', () => {
  /* These three rules each shipped a bug that only showed on the published
     site, because every test rendered the app and never looked at the file
     Pages serves. */

  test('a script-readable URL attribute is rewritten, not left for the server', () => {
    /* data-url is what the saved-items heart stores; data-compare-url is where
       a full comparison redirects. Left as "/produkt/x" they 404 on a static
       host: there is no router to add .html. */
    const out = rewrite('<i data-url="/produkt/a" data-compare-url="/krahaso" data-image="/uploads/a.webp">');
    assert.match(out, /data-url="\/produkt\/a\.html"/);
    assert.match(out, /data-compare-url="\/krahaso\.html"/);
    assert.match(out, /data-image="\/media\/a\.webp"/);
  });

  test('one attribute value never swallows the one after it', () => {
    /* A product page puts several data-* attributes inside one <button>. An
       earlier rule matched from the first value to the tag's closing ">", so
       rewriting data-url consumed the data-compare-url that followed it, and a
       header link consumed the whole toolbar below it. */
    const out = rewrite(
      '<button data-url="/produkt/a?lang=de" data-price="12" data-compare-url="/krahaso?lang=de">'
    );
    assert.match(out, /data-url="\/produkt\/a-de\.html"/);
    assert.match(out, /data-compare-url="\/krahaso-de\.html"/);
    assert.doesNotMatch(out, /\?lang=/, 'a language query survived the rewrite');
  });

  test('a second query parameter survives the language rewrite', () => {
    /* "/produkte?lang=de&sort=newest" must keep the sort order: the sibling
       file is a real page, and dropping the tail silently reset the visitor's
       choice. */
    assert.equal(
      rewrite('<a href="/produkte?lang=de&sort=newest">x</a>', 'de'),
      '<a href="/produkte-de.html?sort=newest">x</a>'
    );
    assert.equal(
      rewrite('<a href="/kontakt?lang=de&produkt=ABC">x</a>', 'de'),
      '<a href="/kontakt-de.html?produkt=ABC">x</a>'
    );
  });

  test('the home page and a bare route both resolve to a file', () => {
    assert.equal(rewrite('<a href="/?lang=en">x</a>', 'en'), '<a href="/index-en.html">x</a>');
    assert.equal(rewrite('<a href="/te-preferuar?lang=de">x</a>', 'de'), '<a href="/te-preferuar-de.html">x</a>');
  });
});

/**
 * A review form in the static export.
 *
 * GitHub Pages answers a POST to a file with 405, so every POST form has to be
 * rewritten. The review form used to fall through to the generic "enquiry"
 * treatment, which meant a visitor filled in stars and a paragraph and then got
 * an email draft addressed as a general enquiry — their rating was thrown away
 * and the shop never saw it as a review. It now has its own destination.
 */
describe('export: the review form', () => {
  const form = (extra) =>
    `<form class="review-form" method="post" action="/produkt/x/vleresim#vleresime"${extra}>`;

  test('is not left as a POST that a static host would reject', () => {
    const out = rewrite(form(''));
    assert.doesNotMatch(out, /method="post"/i, 'the review form still posts');
    assert.doesNotMatch(out, /action="/, 'the review form still has an action');
  });

  test('is marked as a review, not as a general enquiry', () => {
    const out = rewrite(form(''));
    assert.match(out, /data-static-review/, 'the review form is not marked');
    assert.doesNotMatch(out, /data-static-contact/, 'a review is being handled as an enquiry');
  });

  test('carries no CSRF token into a build that has no server', () => {
    const out = rewrite(`${form('')}<input type="hidden" name="_csrf" value="abc123">`);
    assert.doesNotMatch(out, /_csrf/, 'a meaningless token is in the export');
  });

  test('the contact form keeps its own treatment', () => {
    const out = rewrite('<form class="contact-form" method="post" action="/kontakt">');
    assert.match(out, /data-static-contact/, 'the enquiry form lost its handling');
    assert.doesNotMatch(out, /data-static-review/);
  });

  test('the checkout form keeps its own treatment', () => {
    const out = rewrite('<form method="post" action="/porosia" data-checkout-form>');
    assert.match(out, /data-static-checkout/, 'the checkout form lost its handling');
    assert.doesNotMatch(out, /data-static-review/);
  });
});
