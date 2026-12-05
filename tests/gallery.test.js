'use strict';

/**
 * Product gallery navigation and multi-branch store locations.
 *
 * Both were built against defects that were reproduced first:
 *   - the gallery only rendered arrows for products with more than one photo,
 *     but nothing in the export ever had more than one, because the legacy
 *     importer hardcoded `images: [image]` and dropped every extra angle
 *   - the settings form posted `locations[0][name]`, but the body parser ran
 *     with `extended: false`, so those arrived as one literal key and the list
 *     saved as empty — a settings save silently wiped every branch
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sharritech-gallery-'));
process.env.DATA_DIR = dir;
process.env.UPLOAD_DIR = path.join(dir, 'uploads');
process.env.NODE_ENV = 'test';
/* ensureSeedAdmin() reads these. Without them the suite would try to log in
   with the production password and get a 401. */
process.env.ADMIN_USER = 'admin';
process.env.ADMIN_PASSWORD = 'TestAdmin12345';
process.env.RATE_LIMIT = 'false';
process.env.LOG_LEVEL = 'silent';

const { createApp } = require('../src/app');
const store = require('../src/store');
const db = require('../src/db');
const { Client, csrfFrom, signIn } = require('./helpers');

let server;
let base;

before(async () => {
  await store.ensureSeedAdmin();
  fs.mkdirSync(process.env.UPLOAD_DIR, { recursive: true });
  // Real files, so thumbFor() takes its real branch instead of falling back.
  for (const name of ['a', 'b', 'c']) {
    fs.writeFileSync(path.join(process.env.UPLOAD_DIR, `${name}.webp`), Buffer.alloc(8));
    fs.writeFileSync(path.join(process.env.UPLOAD_DIR, `${name}-t.webp`), Buffer.alloc(8));
  }

  const category = await store.createCategory(
    { name: 'Frigoriferë', slug: 'frigorifer', description: 'Ftohtësi' },
    'test'
  );
  const common = {
    categoryId: category.id,
    price: 199,
    stock: 'in',
    visible: true,
    hidden: false,
    currency: 'EUR',
  };

  await db.mutate((s) => {
    s.products.push(
      { ...common, id: 'prd_multi', slug: 'multi-foto', name: 'Frizider me tre foto',
        images: ['/uploads/a.webp', '/uploads/b.webp', '/uploads/c.webp'], specs: [] },
      { ...common, id: 'prd_single', slug: 'nje-foto', name: 'Televizor një foto',
        images: ['/uploads/a.webp'], specs: [] }
    );
    s.settings.locations = [
      { name: 'Nazmi Gashi', address: 'Drenas, Komoran 13050', phone: '+383 45 589 330', hours: '06:00–23:00' },
      { name: 'Drenas M9', address: 'Rr. M9, Komoran, Drenas 13000', phone: '+383 45 589 330', hours: '06:00–23:00' },
    ];
    s.settings.phone = '+383 45 589 330';
  });

  const app = createApp();
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
});

const get = (url) => fetch(base + url).then(async (r) => ({ status: r.status, html: await r.text() }));

describe('product gallery', () => {
  test('a product with several photos gets arrows, a counter and thumbnails', async () => {
    const { status, html } = await get('/produkt/multi-foto');
    assert.equal(status, 200);

    assert.match(html, /data-gallery-prev/, 'no previous arrow');
    assert.match(html, /data-gallery-next/, 'no next arrow');
    assert.match(html, /data-gallery-count/, 'no photo counter');
    assert.match(html, />1 \/ 3</, 'counter does not start at the first photo');
    assert.equal((html.match(/class="thumb"/g) || []).length, 3);
  });

  test('the arrows are labelled in the page language', async () => {
    const sq = await get('/produkt/multi-foto');
    assert.match(sq.html, /aria-label="Foto e mëparshme"/);
    assert.match(sq.html, /aria-label="Foto tjetër"/);

    const en = await get('/produkt/multi-foto?lang=en');
    assert.match(en.html, /aria-label="Previous photo"/);
    assert.match(en.html, /aria-label="Next photo"/);

    const de = await get('/produkt/multi-foto?lang=de');
    assert.match(de.html, /aria-label="Vorheriges Foto"/);
  });

  test('a single-photo product renders no arrows or counter', async () => {
    /* All 235 real products are in this state today, so this is the common
       case: an arrow that cannot go anywhere would be a broken control. */
    const { html } = await get('/produkt/nje-foto');
    assert.doesNotMatch(html, /data-gallery-prev/);
    assert.doesNotMatch(html, /data-gallery-next/);
    assert.doesNotMatch(html, /data-gallery-count/);
    assert.match(html, /data-gallery-image/, 'the photo itself must still render');
  });

  test('only one thumbnail is in the tab order at a time', async () => {
    /* The strip is one stop for keyboard users, not three. */
    const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'site.js'), 'utf8');
    assert.match(js, /thumb\.tabIndex = current \? 0 : -1/);
  });

  test('the gallery script wires arrows, keys and swipe', async () => {
    const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'site.js'), 'utf8');
    assert.match(js, /data-gallery-prev/, 'no arrow wiring');
    assert.match(js, /data-gallery-next/, 'no arrow wiring');
    assert.match(js, /ArrowRight/, 'keyboard arrow keys not handled');
    assert.match(js, /touchstart/, 'swipe not handled');
  });
});

describe('store locations', () => {
  test('every branch is listed on the contact page with its own details', async () => {
    const { html } = await get('/kontakt');
    const cards = [...html.matchAll(/<article class="location">([\s\S]*?)<\/article>/g)].map((m) => m[1]);
    assert.equal(cards.length, 2, 'expected both branches');

    assert.match(cards[0], /Nazmi Gashi/);
    assert.match(cards[0], /Drenas, Komoran 13050/);
    assert.match(cards[1], /Drenas M9/);
    assert.match(cards[1], /Rr\. M9, Komoran, Drenas 13000/);

    for (const card of cards) {
      assert.match(card, /href="tel:\+38345589330"/, 'branch phone is not dialable');
      assert.match(card, /06:00–23:00/, 'branch hours missing');
      /* The template escapes attributes, but `&` here is already a literal
         separator rather than an entity, so accept either spelling. */
      assert.match(card, /href="https:\/\/www\.google\.com\/maps\/search\/\?api=1(?:&amp;|&)query=/, 'no map link');
    }
  });

  test('the branches are localised, not hardcoded Albanian', async () => {
    const en = await get('/kontakt?lang=en');
    assert.match(en.html, /Our stores/);

    const de = await get('/kontakt?lang=de');
    assert.match(de.html, /Unsere Filialen/);
  });

  test('a product page shows where it can be collected', async () => {
    const { html } = await get('/produkt/multi-foto');
    assert.match(html, /class="pickup"/);
    assert.match(html, /Nazmi Gashi/);
    assert.match(html, /Drenas M9/);
  });

  test('an empty branch row is not rendered as a blank card', async () => {
    await db.mutate((s) => {
      s.settings.locations = [
        { name: '', address: '', phone: '', hours: '' },
        { name: 'Nazmi Gashi', address: 'Komoran 13050', phone: '', hours: '' },
      ];
    });
    const { html } = await get('/kontakt');
    assert.equal((html.match(/<article class="location">/g) || []).length, 1);
    assert.match(html, /Nazmi Gashi/);

    // restore for any later test
    await db.mutate((s) => {
      s.settings.locations = [
        { name: 'Nazmi Gashi', address: 'Drenas, Komoran 13050', phone: '+383 45 589 330', hours: '06:00–23:00' },
        { name: 'Drenas M9', address: 'Rr. M9, Komoran, Drenas 13000', phone: '+383 45 589 330', hours: '06:00–23:00' },
      ];
    });
  });
});

describe('saving locations from the admin panel', () => {
  test('the form posts brackets, and the parser understands them', async () => {
    /* The defect was a mismatch between these two: the view wrote
       locations[0][name] while express.urlencoded ran with extended:false, so
       the array never existed and a save wiped the list. */
    const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
    assert.match(
      app,
      /urlencoded\(\{\s*extended:\s*true/,
      'extended:true is required for locations[n][field] to parse'
    );

    const client = new Client(base);
    const loggedIn = await signIn(client);
    assert.equal(loggedIn.status, 303, 'login failed');

    const settingsPage = await client.get('/admin/cilesimet');
    assert.equal(settingsPage.status, 200);
    assert.match(settingsPage.text, /name="locations\[0\]\[name\]"/, 'editor not rendered');

    const saved = await client.post('/admin/cilesimet', {
      _csrf: csrfFrom(settingsPage.text),
      brandName: 'SharriTech',
      phone: '+383 45 589 330',
      'locations[0][name]': 'Nazmi Gashi',
      'locations[0][address]': 'Drenas, Komoran 13050',
      'locations[0][phone]': '+383 45 589 330',
      'locations[0][hours]': '06:00–23:00',
      'locations[1][name]': 'Drenas M9',
      'locations[1][address]': 'Rr. M9, Komoran, Drenas 13000',
      'locations[1][phone]': '+383 45 589 330',
      'locations[1][hours]': '06:00–23:00',
    });
    assert.equal(saved.status, 303);

    const stored = db.read().settings.locations;
    assert.equal(stored.length, 2, `a save wiped the branches: ${JSON.stringify(stored)}`);
    assert.equal(stored[0].name, 'Nazmi Gashi');
    assert.equal(stored[1].name, 'Drenas M9');
  });

  test('the store drops an empty row instead of storing a blank branch', async () => {
    const store = require('../src/store');
    await store.updateSettings(
      {
        locations: [
          { name: 'Nazmi Gashi', address: 'Komoran 13050', phone: '', hours: '' },
          { name: '', address: '', phone: '', hours: '' },
        ],
      },
      'admin'
    );
    assert.equal(db.read().settings.locations.length, 1);
  });
});

describe('in-stock filter', () => {
  /* The catalogue has no stock filter, so a buyer cannot exclude what cannot be
     collected today. gjirafa50 has one; it is useful without a cart. */
  test('marks one product out of stock and excludes it', async () => {
    await db.mutate((s) => {
      const target = s.products.find((p) => p.slug === 'nje-foto');
      if (target) target.stock = 'out';
    });

    const all = await get('/produkte');
    const filtered = await get('/produkte?stock=in');
    const count = (html) => Number((html.match(/class="small muted nowrap">(\d+)/) || [])[1]);

    assert.equal(count(all.html), 2, 'both products should show without the filter');
    assert.equal(count(filtered.html), 1, 'the out-of-stock product should be excluded');
    assert.doesNotMatch(filtered.html, /Televizor një foto/);
  });

  test('the toggle says which state it is in, and how to leave it', async () => {
    const on = await get('/produkte?stock=in');
    assert.match(on.html, /class="stock-toggle active"/);
    assert.match(on.html, /aria-pressed="true"/);
    const onHref = on.html.match(/<a class="stock-toggle active" href="([^"]+)"/);
    assert.ok(onHref, 'the active toggle is not marked active');
    assert.doesNotMatch(onHref[1], /stock=in/, 'the active toggle must link back off');

    const off = await get('/produkte');
    assert.match(off.html, /aria-pressed="false"/);
    assert.match(off.html, /stock=in/, 'the inactive toggle must link to the filtered view');
  });

  test('filtering keeps the search term and sort order', async () => {
    const html = (await get('/produkte?q=frizider&sort=priceAsc')).html;
    const toggle = html.match(/<a class="stock-toggle[^>]*href="([^"]+)"/);
    assert.ok(toggle, 'no stock toggle');
    assert.match(toggle[1], /q=frizider/, 'search term dropped by the toggle');
    assert.match(toggle[1], /sort=priceAsc/, 'sort order dropped by the toggle');
    assert.match(toggle[1], /stock=in/);
  });

  test('it works without JavaScript, because it is a link', async () => {
    const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'site.js'), 'utf8');
    assert.doesNotMatch(js, /stock-toggle/, 'the filter must not need script');
  });
});

describe('photo quality and zoom', () => {
  test('product photos fill their frame instead of floating in white space', () => {
    /* Measured before the fix: products filled ~77% of the canvas because the
       margin was 0.12 on each side, i.e. 24% of every photo was empty. This
       pins the margin so the framing cannot silently regress. */
    const model = require('../src/imagemodel');
    assert.ok(model.MARGIN <= 0.06, `margin is ${model.MARGIN}; the frame is mostly white space again`);
  });

  test('the export publishes photos at the resolution they were shot at', () => {
    /* Capping at 900 px meant a 1400 px master reached the browser as 900, for
       a slot that shows ~700 CSS px (1400 device px on a retina screen). */
    const build = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'build-static.js'), 'utf8');
    const width = build.match(/const width = isThumb \? 520 : (\d+)/);
    assert.ok(width, 'the media sizing rule changed shape');
    assert.ok(Number(width[1]) >= 1400, `export caps photos at ${width[1]}px`);
  });

  test('the gallery offers a zoom, and it is labelled', async () => {
    const { html } = await get('/produkt/multi-foto');
    assert.match(html, /data-zoom-hint/, 'no zoom affordance on the photo');
    assert.match(html, /data-label-zoom="Zmadho"/);
  });

  test('the zoom is available on phones too', () => {
    /* It used to be gated behind "(hover: hover) and (pointer: fine)", which
       switched it off on every phone. A phone has no hover, so the cursor is
       simply never seen there - but tapping to zoom is exactly what a shopper
       on a phone wants. */
    const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'site.js'), 'utf8');
    const zoom = js.slice(js.indexOf('zoom lens'), js.indexOf('auto-submit selects'));
    assert.doesNotMatch(zoom, /hover: hover/, 'the zoom is hidden from touch again');
  });

  test('hovering changes the cursor but does not zoom', () => {
    /* The whole point: nothing is magnified until the visitor clicks. Hover
       that paints a lens is the behaviour this was reported for. */
    const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'site.js'), 'utf8');
    const zoom = js.slice(js.indexOf('image zoom'), js.indexOf('auto-submit selects'));
    const move = zoom.slice(zoom.indexOf("addEventListener('pointermove'"), zoom.indexOf('pointerdown'));
    assert.match(move, /if \(!active\) return;/, 'pointermove does work while not zoomed');
    const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'site.css'), 'utf8');
    assert.match(css, /gallery-main img \{ cursor: zoom-in; \}/, 'no zoom cursor on hover');
  });

  test('pointer moves are coalesced into one frame instead of one per event', () => {
    /* A mouse reports at 500 Hz and up; drawing per event is what made this
       stutter. One rAF in flight at a time is the fix, so it must be pinned. */
    const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'site.js'), 'utf8');
    const zoom = js.slice(js.indexOf('image zoom'), js.indexOf('auto-submit selects'));
    assert.match(zoom, /requestAnimationFrame/, 'no frame scheduling');
    assert.match(zoom, /if \(frame \|\| !active \|\| !pending\) return;/, 'more than one frame can be queued');
    assert.match(zoom, /\{ passive: true \}/, 'listeners block scrolling');
  });

  test('the photo is panned by transform, not by relayout', () => {
    /* The photo is a real <img> at 1x and a translated, scaled copy while
       zoomed. Moving it with --ox/--oy keeps the work on the compositor; doing
       it with background-position or width/height relayouts 700 px of image on
       every pointer event. */
    const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'site.js'), 'utf8');
    const zoom = js.slice(js.indexOf('image zoom'), js.indexOf('auto-submit selects'));
    assert.match(zoom, /setProperty\('--ox'/, 'no compositor hint for the horizontal pan');
    assert.match(zoom, /setProperty\('--oy'/, 'no compositor hint for the vertical pan');
    assert.doesNotMatch(zoom, /backgroundPosition/, 'still repositioning by background');
    const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'site.css'), 'utf8');
    assert.match(css, /translate\(var\(--ox/, 'the stylesheet does not consume the pan offsets');
  });

  test('the zoom is a mode with a keyboard route and a way out', () => {
    const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'site.js'), 'utf8');
    const zoom = js.slice(js.indexOf('image zoom'), js.indexOf('auto-submit selects'));
    assert.match(zoom, /var ZOOM = [\d.]+/, 'no magnification factor');
    assert.match(zoom, /data-zoom', 'on'/, 'no zoom-on state');
    assert.match(zoom, /keydown/, 'no keyboard route to the same thing');
    assert.match(zoom, /Escape/, 'no way out without a pointer');
  });

  test('the old click-circular magnifier is replaced by hover magnifier', () => {
    /* The old disc showed a ninth of the photo at a time: a peephole, not a
       zoom. It was replaced by a hover magnifier that shows a lens following
       the cursor plus a separate preview panel. The old zoom-lens-pane
       approach is gone, replaced by the new .zoom-lens + .zoom-preview
       system. */
    const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'site.css'), 'utf8');
    const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'site.js'), 'utf8');
    // The old zoom-lens-pane approach is gone
    assert.doesNotMatch(js, /zoom-lens-pane/, 'the old circular lens-pane is back in the script');
    // The new hover magnifier uses .zoom-lens and .zoom-preview
    assert.match(css, /\.zoom-lens\b/, 'hover magnifier lens styles missing');
    assert.match(css, /\.zoom-preview\b/, 'hover magnifier preview styles missing');
    assert.match(js, /hover magnifier/i, 'hover magnifier implementation missing');
    assert.match(js, /data-hover-zoom/, 'hover magnifier activation missing');
  });

  test('the card tilt stands down while the zoom is in use', () => {
    /* Two features reading the same pointer gesture at once made the photo
       warp under the magnifier. */
    const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'site.js'), 'utf8');
    assert.match(js, /if \(media\.hasAttribute\('data-zoom'\)\) return;/, 'the tilt runs during zoom');
  });
});

describe('Cloudflare readiness', () => {
  test('the Cloudflare build refuses to ship a link to the old host', () => {
    /* The export bakes the host into every link and canonical. A build made for
       github.io/<repo>/ is wrong on a custom domain in three separate ways, so
       the script must verify rather than trust. */
    const sh = fs.readFileSync(path.join(__dirname, '..', 'deliver', 'cf', 'build.sh'), 'utf8');
    assert.match(sh, /leftover \/Sharritech\/ prefixes/);
    assert.match(sh, /canonicals not on/);
    assert.match(sh, /exit 1/, 'the script never fails');
  });

  test('the Cloudflare build passes an empty base and the real origin', () => {
    /* Root-relative links come from SITE_BASE being empty. If someone "tidies"
       that to /Sharritech or omits it, every link on the custom domain breaks.
       The heavy end-to-end check is deliver/cf/build.sh, which verifies all 775
       pages; a full 45 MB rebuild does not belong in the unit suite. */
    const sh = fs.readFileSync(path.join(__dirname, '..', 'deliver', 'cf', 'build.sh'), 'utf8');
    assert.match(sh, /^SITE_BASE= \\$/m, 'the build is not told to use the domain root');
    assert.match(sh, /PUBLIC_ORIGIN="\$SITE"/);
    assert.match(sh, /PUBLIC_SITE="\$SITE"/);
    assert.match(sh, /cp "deliver\/cf\/\$f" "\$OUT\/\$f"/, 'control files are not copied in');
  });

  test('the 404 page claims no canonical address', () => {
    /* It answers for every unknown URL, so it cannot name one address for
       itself. An absolute canonical would point every mistyped URL at the home
       page; a relative one is invalid markup. */
    const build = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'build-static.js'), 'utf8');
    const from = build.indexOf("'404.html'");
    const block = build.slice(from, build.indexOf("writePage('.nojekyll'", from));
    assert.ok(block.includes('link rel="canonical"'), 'the block no longer mentions a canonical');
    assert.ok(block.includes('.replace('), 'no stripping happens');
    assert.ok(block.includes('og:url'), 'og:url is left pointing at one address');
  });

  test('the security headers ship with the static export', () => {
    const headers = fs.readFileSync(path.join(__dirname, '..', 'deliver', 'cf', '_headers'), 'utf8');
    for (const h of ['Content-Security-Policy', 'Strict-Transport-Security', 'X-Content-Type-Options']) {
      assert.ok(headers.includes(h), `${h} missing from _headers`);
    }
    assert.match(headers, /\/media\/\*[\s\S]*immutable/, 'photos are not cached long');
  });
});
