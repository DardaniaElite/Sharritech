'use strict';

/**
 * Renders the brand in the applications that actually matter to this shop.
 *
 *   node brand/scripts/build-mockups.js
 *
 * These are drawn, not photographed: every pixel here is the real logo, the real
 * type and the real palette, so a mockup cannot flatter a logo that would fail
 * on the site. The header and footer panels use the same measurements as
 * public/css/site.css.
 */

const fs = require('fs');
const path = require('path');
const sharp = require('/home/user/Sharritech/node_modules/sharp');

const OUT = path.join(__dirname, '..', 'mockups');
const wm = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '.build', 'wordmark.json'), 'utf8'));

const FAM = 'Inter, Helvetica, Arial, sans-serif';
const INK = '#0b1120', DARK = '#070d18', ACCENT = '#0a7ea4', CYAN = '#38b6df';
const MUTED = '#64748b', LINE = '#e3e8ef', SURFACE = '#f2f5f9';

/* The mark, at any scale, aligned to its own bounds. */
function mark(x, y, scale, { ink = INK, accent = ACCENT } = {}) {
  return `<g transform="translate(${x} ${y}) scale(${scale}) translate(${-1.6} ${-6})">
    <path d="M4 29 L11.4 16.6 L17.8 24.8 L27 10.4 L27 29" fill="none" stroke="${ink}"
          stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="13" y="6" width="26" height="4.8" rx="2.4" fill="${accent}"/>
  </g>`;
}

/** Wordmark sized to a cap height in px. */
function word(x, y, capH, { ink = INK } = {}) {
  const s = capH / wm.h;
  return `<g transform="translate(${x} ${y}) scale(${s.toFixed(6)}) translate(${-wm.x} ${-wm.y})">
    <path d="${wm.d}" fill="${ink}"/>
  </g>`;
}

function lockup(x, y, h, { ink = INK, accent = ACCENT } = {}) {
  const gap = h * 0.52;
  return `${mark(x, y, h / 25.4, { ink, accent })}${word(x + h * (35.8 / 25.4) + gap, y + (h - h * 0.86) / 2, h * 0.86, { ink })}`;
}

/* ---------------------------------------------------------------- header */
function headerMock() {
  const W = 1240, H = 300;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="${SURFACE}"/>

  <!-- announcement strip -->
  <rect x="0" y="0" width="${W}" height="34" fill="${INK}"/>
  <g font-family="${FAM}" font-size="11" fill="#c8d3e3">
    <text x="40" y="22">Dërgesa 1–3 ditë në Kosovë</text>
    <text x="228" y="22" fill="#7f8fa8">·</text>
    <text x="244" y="22">Pagesa në dorëzim</text>
    <text x="392" y="22" fill="#7f8fa8">·</text>
    <text x="408" y="22">+383 45 589 330</text>
  </g>

  <!-- header -->
  <rect x="0" y="34" width="${W}" height="86" fill="#ffffff"/>
  <rect x="0" y="119" width="${W}" height="1" fill="${LINE}"/>
  ${lockup(40, 67, 26)}

  <!-- nav -->
  <g font-family="${FAM}" font-size="14" fill="#39465c">
    <text x="330" y="83">Produktet</text>
    <text x="418" y="83">Kategoritë</text>
    <text x="518" y="83">Ofertat</text>
    <text x="590" y="83">Porositë e mia</text>
    <text x="706" y="83">Kontakt</text>
  </g>

  <!-- search -->
  <rect x="860" y="56" width="250" height="38" rx="10" fill="${SURFACE}" stroke="${LINE}"/>
  <g font-family="${FAM}" font-size="12.5" fill="#9aa7b8">
    <circle cx="882" cy="75" r="5.6" fill="none" stroke="#9aa7b8" stroke-width="1.6"/>
    <line x1="886" y1="79" x2="890" y2="83" stroke="#9aa7b8" stroke-width="1.6" stroke-linecap="round"/>
    <text x="902" y="79">Kërko produkte…</text>
  </g>
  <!-- account + cart -->
  <circle cx="1148" cy="75" r="17" fill="${SURFACE}"/>
  <text x="1148" y="80" font-family="${FAM}" font-size="12" font-weight="700" fill="${ACCENT}" text-anchor="middle">A</text>
  <circle cx="1200" cy="75" r="17" fill="${SURFACE}"/>
  <path d="M1192 70 h4 l3 11 h9 l3-8 h-14" fill="none" stroke="#39465c" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="1201" cy="85" r="1.7" fill="#39465c"/>

  <!-- hero -->
  <rect x="0" y="120" width="${W}" height="150" fill="${INK}"/>
  <g font-family="${FAM}">
    <text x="40" y="172" font-size="11" fill="${CYAN}" letter-spacing="2.6" font-weight="600">ELEKTRONIKË &amp; PAJISJE SHTËPIAKE</text>
    <text x="40" y="212" font-size="30" font-weight="700" fill="#ffffff" letter-spacing="-0.7">Pajisje për shtëpinë tuaj</text>
    <rect x="40" y="232" width="150" height="38" rx="10" fill="${ACCENT}"/>
    <text x="115" y="256" font-size="13" font-weight="600" fill="#ffffff" text-anchor="middle">Shiko produktet</text>
  </g>

  <text x="40" y="290" font-family="monospace" font-size="10.5" fill="#94a3b8">Header — mark 26px, wordmark cap height 22.4px, gap 13.5px. Matches public/css/site.css.</text>
</svg>`;
}

/* ---------------------------------------------------------------- footer */
function footerMock() {
  const W = 1240, H = 330;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="${SURFACE}"/>
  <rect x="0" y="0" width="${W}" height="286" fill="${INK}"/>
  ${lockup(40, 44, 24, { ink: '#ffffff', accent: CYAN })}
  <g font-family="${FAM}" font-size="11.5" fill="#8494ad">
    <text x="40" y="96">Komoran &amp; Llapushnik · Kosovë</text>
    <text x="40" y="116">+383 45 589 330 · info@sharritech.com</text>
  </g>
  <g font-family="${FAM}" font-size="11" fill="#8494ad">
    <text x="300" y="52" font-weight="600" fill="#ffffff">Dyqani</text>
    <text x="300" y="76">Produktet</text>
    <text x="300" y="96">Kategoritë</text>
    <text x="300" y="116">Ofertat</text>
    <text x="440" y="52" font-weight="600" fill="#ffffff">Ndihmë</text>
    <text x="440" y="76">Transporti dhe kthimi</text>
    <text x="440" y="96">Garanci</text>
    <text x="440" y="116">Kontakt</text>
    <text x="600" y="52" font-weight="600" fill="#ffffff">Llogaria</text>
    <text x="600" y="76">Hyr</text>
    <text x="600" y="96">Porositë e mia</text>
  </g>
  <line x1="40" y1="222" x2="${W - 40}" y2="222" stroke="#1e2a42"/>
  <g font-family="${FAM}" font-size="10.5" fill="#5d6b82">
    <text x="40" y="252">© 2026 SharriTech</text>
    <text x="${W - 40}" y="252" text-anchor="end">Kushtet · Privatësia</text>
  </g>
  <text x="40" y="318" font-family="monospace" font-size="10.5" fill="#94a3b8">Footer — the mark inverts to white, the crossbar to cyan (#38b6df, 8.27:1).</text>
</svg>`;
}

/* ----------------------------------------------------------------- mobile */
function mobileMock() {
  const W = 1240, H = 720;
  const PH = 660, PW = 320;
  const phone = (x) => `<g transform="translate(${x} 30)">
    <rect width="${PW}" height="${PH}" rx="38" fill="${INK}"/>
    <rect x="7" y="7" width="${PW - 14}" height="${PH - 14}" rx="32" fill="#ffffff"/>
    <rect x="${PW / 2 - 42}" y="14" width="84" height="20" rx="10" fill="${INK}"/>
    <!-- status bar -->
    <g font-family="${FAM}" font-size="10" fill="#0b1120">
      <text x="28" y="30">9:41</text>
      <text x="${PW - 30}" y="30" text-anchor="end">◐ ▮▮▮</text>
    </g>
    <!-- app header -->
    ${lockup(24, 52, 17)}
    <circle cx="${PW - 36}" cy="60" r="15" fill="${SURFACE}"/>
    <path d="M${PW - 43} 55 h3 l2.5 9 h7 l2.5-6.5 h-11" fill="none" stroke="#39465c" stroke-width="1.5" stroke-linecap="round"/>
    <!-- hero -->
    <rect x="16" y="98" width="${PW - 32}" height="150" rx="16" fill="${INK}"/>
    <g font-family="${FAM}">
      <text x="34" y="132" font-size="9" fill="${CYAN}" letter-spacing="2" font-weight="600">E KRIJUME PËR KOSOVËN</text>
      <text x="34" y="160" font-size="18" font-weight="700" fill="#ffffff" letter-spacing="-0.4">Tech për shtëpinë</text>
      <text x="34" y="180" font-size="11" fill="#9fb0c7">1–3 ditë, dorëzim në derë</text>
      <rect x="34" y="196" width="104" height="30" rx="8" fill="${ACCENT}"/>
      <text x="86" y="215" font-size="11" font-weight="600" fill="#ffffff" text-anchor="middle">Blej tani</text>
    </g>
    <!-- product cards -->
    ${[16, PW / 2 + 4].map((cx, i) => `<g>
      <rect x="${cx}" y="264" width="${PW / 2 - 20}" height="150" rx="12" fill="${SURFACE}"/>
      <rect x="${cx + 14}" y="278" width="${PW / 2 - 48}" height="78" rx="8" fill="#ffffff"/>
      <text x="${cx + 14}" y="376" font-family="${FAM}" font-size="10" fill="#39465c">${i ? 'Lavatriçe 8kg' : 'Frigorifer NoFrost'}</text>
      <text x="${cx + 14}" y="394" font-family="${FAM}" font-size="12" font-weight="700" fill="${INK}">${i ? '449 €' : '389 €'}</text>
    </g>`).join('')}
    <!-- bottom nav -->
    <rect x="16" y="${PH - 62}" width="${PW - 32}" height="46" rx="14" fill="${SURFACE}"/>
    <g font-family="${FAM}" font-size="8.5" fill="#8a99ad" text-anchor="middle">
      <text x="${PW * 0.22}" y="${PH - 32}" fill="${ACCENT}" font-weight="700">Kryefaqja</text>
      <text x="${PW * 0.44}" y="${PH - 32}">Kërko</text>
      <text x="${PW * 0.66}" y="${PH - 32}">Porositë</text>
      <text x="${PW * 0.86}" y="${PH - 32}">Llogaria</text>
    </g>
  </g>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="${SURFACE}"/>
  ${phone(60)}
  <!-- splash -->
  <g transform="translate(${W - PW - 60} 30)">
    <rect width="${PW}" height="${PH}" rx="38" fill="${INK}"/>
    <rect x="7" y="7" width="${PW - 14}" height="${PH - 14}" rx="32" fill="${DARK}"/>
    <g transform="translate(${PW / 2} ${PH / 2 - 10}) translate(${-1.6 * 2.1} ${-6 * 2.1})">
      <g transform="scale(2.1)" fill="none" stroke="#ffffff" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round">
        <path d="M4 29 L11.4 16.6 L17.8 24.8 L27 10.4 L27 29"/>
      </g>
      <rect x="${13 * 2.1}" y="${6 * 2.1}" width="${26 * 2.1}" height="${10.08}" rx="5" fill="${CYAN}"/>
    </g>
    <text x="${PW / 2}" y="${PH / 2 + 92}" font-family="${FAM}" font-size="15" font-weight="700" fill="#ffffff" text-anchor="middle" letter-spacing="-0.3">SharriTech</text>
    <text x="${PW / 2}" y="${PH / 2 + 113}" font-family="${FAM}" font-size="9" fill="#5d6b82" text-anchor="middle" letter-spacing="2.4">KOMORAN · LLAPUSHNIK</text>
  </g>
  <text x="60" y="${H - 22}" font-family="monospace" font-size="10.5" fill="#94a3b8">Mobile — the lockup drops to a 17px mark so the wordmark never becomes unreadable. Splash uses the compact mark on midnight.</text>
</svg>`;
}

/* ------------------------------------------------------------ packaging */
function packagingMock() {
  const W = 1240, H = 640;

  /*
   * A box drawn as three quads. The front and side faces share the same vertical
   * edges, so the logo is placed with a simple shear rather than projected by
   * hand — a matrix() with a 0.444 rise over run is the isometric angle, and any
   * text inside it stays readable instead of being mirrored.
   */
  /* A true isometric box: every face is derived from the front rectangle plus
     one depth vector, so the edges actually meet. */
  const F = { x: 130, y: 220, w: 255, h: 305 };
  const D = 168;                       // depth along the back-right axis
  const RISE = 0.40;                   // isometric rise over run
  const dx = D, dy = -D * RISE;        // the depth vector

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="${SURFACE}"/>

  <g>
    <!-- top face -->
    <path d="M${F.x} ${F.y} L${F.x + dx} ${F.y + dy} L${F.x + F.w + dx} ${F.y + dy} L${F.x + F.w} ${F.y} Z"
          fill="#ffffff" stroke="#dfe6ef"/>
    <!-- right face -->
    <path d="M${F.x + F.w} ${F.y} L${F.x + F.w + dx} ${F.y + dy} L${F.x + F.w + dx} ${F.y + F.h + dy} L${F.x + F.w} ${F.y + F.h} Z"
          fill="#e8eef7" stroke="#dfe6ef"/>
    <!-- front face -->
    <rect x="${F.x}" y="${F.y}" width="${F.w}" height="${F.h}" fill="#f6f9fc" stroke="#dfe6ef"/>

    <!-- seam tape along the left edge, where a box is actually sealed -->
    <rect x="${F.x + 22}" y="${F.y}" width="18" height="${F.h}" fill="${ACCENT}" opacity=".11"/>

    <!-- logo on the front, clear of the seam -->
    <g transform="translate(${F.x} ${F.y})">
      ${mark(62, 52, 1.30)}
      ${word(62, 112, 25)}
      <text x="64" y="158" font-family="${FAM}" font-size="7.4" fill="#8a99ad" letter-spacing="2.1">KOMORAN · LLAPUSHNIK</text>
    </g>

    <!-- handling marks, sheared onto the right face -->
    <g transform="translate(${F.x + F.w + 26} ${F.y + 46}) matrix(1 ${-RISE} 0 1 0 0)" font-family="${FAM}" font-size="8" fill="#8595ab">
      <text x="0" y="0">POSHTË</text>
      <text x="0" y="16">PËRPARË</text>
      <text x="0" y="70">FRAGILE</text>
      <text x="0" y="86">SMART TECH</text>
    </g>
  </g>

  <!-- bag -->
  <g transform="translate(700 96)">
    <path d="M100 116 c0-52 18-74 56-74 s56 22 56 74" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>
    <path d="M36 108 h244 l-16 330 h-212 Z" fill="${INK}"/>
    <g transform="translate(66 176)">
      ${mark(0, 0, 1.55, { ink: '#ffffff', accent: CYAN })}
    </g>
    <g transform="translate(66 300)">
      ${word(0, 0, 27, { ink: '#ffffff' })}
    </g>
    <text x="68" y="336" font-family="${FAM}" font-size="8" fill="#7f8fa8" letter-spacing="2.6">KOMORAN · LLAPUSHNIK</text>
  </g>

  <text x="60" y="${H - 30}" font-family="monospace" font-size="10.5" fill="#94a3b8">Delivery box — 0.5h clearance on the front face; handling marks live on the side.</text>
</svg>`;
}

/* ---------------------------------------------------------------- social */
function socialMock() {
  const W = 1240, H = 620;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="${SURFACE}"/>
  <!-- avatar -->
  <g transform="translate(70 60)">
    <circle cx="110" cy="110" r="110" fill="${INK}"/>
    ${mark(62, 74, 2.6, { ink: '#ffffff', accent: CYAN })}
    <text x="110" y="272" font-family="monospace" font-size="10.5" fill="#94a3b8" text-anchor="middle">Profile · 1024²</text>
  </g>

  <!-- post -->
  <g transform="translate(360 40)">
    <rect width="420" height="420" fill="${DARK}"/>
    <text x="42" y="76" font-family="${FAM}" font-size="10" fill="${CYAN}" letter-spacing="3" font-weight="600">SHARRITECH</text>
    <text x="42" y="132" font-family="${FAM}" font-size="30" font-weight="700" fill="#ffffff" letter-spacing="-0.8">Frigoriferë</text>
    <text x="42" y="170" font-family="${FAM}" font-size="30" font-weight="700" fill="#ffffff" letter-spacing="-0.8">me çmim</text>
    <text x="42" y="208" font-family="${FAM}" font-size="30" font-weight="700" fill="${CYAN}" letter-spacing="-0.8">të vjetër?</text>
    <rect x="42" y="240" width="140" height="1.5" fill="#1e2a42"/>
    <text x="42" y="272" font-family="${FAM}" font-size="12" fill="#9fb0c7">Transport falas në Kosovë</text>
    <text x="42" y="294" font-family="${FAM}" font-size="12" fill="#9fb0c7">Pagesa në dorëzim</text>
    ${lockup(42, 330, 22, { ink: '#ffffff', accent: CYAN })}
    <text x="420" y="404" font-family="monospace" font-size="10" fill="#3f4d63" text-anchor="end">@sharritech</text>
  </g>

  <!-- banner -->
  <g transform="translate(830 40)">
    <rect width="340" height="180" rx="12" fill="${ACCENT}"/>
    ${lockup(24, 28, 22, { ink: '#ffffff', accent: '#ffffff' })}
    <text x="24" y="112" font-family="${FAM}" font-size="19" font-weight="700" fill="#ffffff" letter-spacing="-0.4">Zbritje deri 30%</text>
    <text x="24" y="136" font-family="${FAM}" font-size="11" fill="#d6eafb">Në pajisje të zgjedhura shtëpiake</text>
    <rect x="24" y="148" width="96" height="24" rx="6" fill="#ffffff"/>
    <text x="72" y="164" font-family="${FAM}" font-size="10" font-weight="700" fill="${ACCENT}" text-anchor="middle">Shiko ofertat</text>

    <!-- story -->
    <g transform="translate(0 204)">
      <rect width="160" height="270" rx="12" fill="${INK}"/>
      <text x="20" y="40" font-family="${FAM}" font-size="8.5" fill="${CYAN}" letter-spacing="2.2" font-weight="600">ZGJEDH DHE</text>
      <text x="20" y="60" font-family="${FAM}" font-size="15" font-weight="700" fill="#ffffff">Paguj</text>
      <text x="20" y="80" font-family="${FAM}" font-size="15" font-weight="700" fill="#ffffff">në derë</text>
      <rect x="20" y="100" width="80" height="1.5" fill="#1e2a42"/>
      <text x="20" y="126" font-family="${FAM}" font-size="9" fill="#9fb0c7">1–3 ditë</text>
      <text x="20" y="142" font-family="${FAM}" font-size="9" fill="#9fb0c7">në gjithë Kosovën</text>
      ${mark(20, 180, 1.9, { ink: '#ffffff', accent: CYAN })}
    </g>
  </g>

  <text x="60" y="${H - 26}" font-family="monospace" font-size="10.5" fill="#94a3b8">Social — the avatar works alone; on a banner the mark inverts to a single white, crossbar included.</text>
</svg>`;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const files = {
    'header.png': headerMock(),
    'footer.png': footerMock(),
    'mobile.png': mobileMock(),
    'packaging.png': packagingMock(),
    'social.png': socialMock(),
  };
  for (const [name, svg] of Object.entries(files)) {
    await sharp(Buffer.from(svg), { density: 200 }).png().toFile(path.join(OUT, name));
    fs.writeFileSync(path.join(OUT, name.replace('.png', '.svg')), svg);
    console.log('  ' + name);
  }
  console.log(`Wrote ${Object.keys(files).length} mockups to brand/mockups/`);
})().catch((e) => { console.error(e); process.exit(1); });
