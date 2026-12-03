'use strict';

/**
 * Admin panel views — server-rendered, progressive-enhancement forms.
 * Every action also works without JavaScript (real POST + redirect).
 */

const { html, raw, formatPrice, formatDate, formatDateTime, initials, qs, truncate } = require('./helpers');
const { icon, iconPath } = require('./icons');
const { thumbFor } = require('../image');

/* --------------------------------------------------------------- layout */

const NAV = [
  { href: '/admin', icon: 'chart', label: 'Përmbledhje', key: 'dashboard' },
  { href: '/admin/produktet', icon: 'box', label: 'Produktet', key: 'products' },
  { href: '/admin/kategorite', icon: 'grid', label: 'Kategoritë', key: 'categories' },
  { href: '/admin/porosite', icon: 'cart', label: 'Porositë', key: 'orders' },
  { href: '/admin/turne', icon: 'clock', label: 'Turne', key: 'shifts' },
  { href: '/dorezimi', icon: 'truck', label: 'Dorëzimi', key: 'courier' },
  { href: '/admin/mesazhet', icon: 'inbox', label: 'Mesazhet', key: 'messages' },
  { href: '/admin/vleresimet', icon: 'star', label: 'Vlerësimet', key: 'reviews' },
  { href: '/admin/email', icon: 'mail', label: 'Email-et', key: 'outbox' },
  { href: '/admin/cilesimet', icon: 'cog', label: 'Cilësimet', key: 'settings' },
  { href: '/admin/siguria', icon: 'shield', label: 'Siguria', key: 'security' },
  { href: '/admin/llogaria', icon: 'user', label: 'Llogaria', key: 'account' },
];

function adminLayout({ title, active, user, stats, body, flash, topActions = '', wide = false }) {
  const nav = NAV.map(
    (item) => html`
      <a href="${item.href}" ${raw(active === item.key ? 'aria-current="page"' : '')}>
        ${raw(icon(item.icon, { size: 18 }))}
        <span>${item.label}</span>
        ${item.key === 'messages' && stats && stats.unreadMessages > 0
          ? html`<span class="pill">${stats.unreadMessages}</span>`
          : ''}
      </a>
    `
  );

  return html`<!DOCTYPE html>
<html lang="sq">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>${title} — SharriTech Admin</title>
  <link rel="stylesheet" href="/css/site.css">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <meta name="theme-color" content="#0b1120">
</head>
<body class="admin-body">
  <div class="admin-shell">
    <aside class="admin-side">
      <a href="/admin" class="brand">
        <span class="brand-mark">ST</span>
        <span class="brand-text">
          <span class="brand-name">Sharri<em>Tech</em></span>
          <span class="brand-tag">Panel administrimi</span>
        </span>
      </a>
      <nav class="admin-nav" aria-label="Admin">${nav}</nav>
      <div class="admin-side-foot">
        <div class="admin-user">
          <span class="avatar">${initials(user.displayName || user.username)}</span>
          <div class="meta">
            <b>${user.displayName || user.username}</b>
            <span>${user.role === 'admin' ? 'Administrator' : 'Editor'}</span>
          </div>
        </div>
        <form method="post" action="/admin/logout">
          <input type="hidden" name="_csrf" value="${user.__csrf || ''}">
          <button class="btn btn-sm btn-light btn-block" type="submit">
            ${raw(icon('logout', { size: 15 }))} Dilni
          </button>
        </form>
        <a class="btn btn-sm btn-ghost btn-block btn-on-dark" href="/" target="_blank" rel="noopener">
          ${raw(icon('eye', { size: 15 }))} Shiko faqen
        </a>
      </div>
    </aside>

    <div class="admin-main">
      <header class="admin-top">
        <h1>${title}</h1>
        <div class="actions">${topActions}</div>
      </header>
      <div class="admin-content" ${raw(wide ? 'class="admin-content-wide"' : '')}>
        ${user.mustChangePassword
          ? html`<div class="alert-banner">
              ${raw(icon('lock', { size: 17 }))}
              <span>Po përdorni fjalëkalimin e përkohshëm. <a class="link-strong">Ndryshojeni tani</a>.</span>
            </div>`
          : ''}
        ${flash && flash.type
          ? html`<div class="alert ${flash.type === 'error' ? 'alert-err' : flash.type === 'warn' ? 'alert-warn' : 'alert-ok'}">
              ${raw(icon(flash.type === 'error' ? 'alert' : flash.type === 'warn' ? 'info' : 'check', { size: 18 }))}
              <span>${flash.message}</span>
            </div>`
          : ''}
        ${raw(body)}
      </div>
    </div>
  </div>
  <script src="/js/admin.js" defer></script>
</body>
</html>`;
}

/* ----------------------------------------------------------------- login */

/**
 * The Google mark, inline.
 *
 * The brand guidelines for "Sign in with Google" require their mark, the
 * wordmark rendered as text rather than an image, and no other logo in the
 * button. This is the four-colour G at 18 px; the wordmark beside it is the
 * button's own text.
 */
function googleMark() {
  return `<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <path fill="#4285F4" d="M45.1 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h11.8c-.5 2.7-2 5-4.4 6.6v5.5h7.1c4.1-3.8 6.6-9.4 6.6-16.1z"/>
    <path fill="#34A853" d="M24 46c5.9 0 10.9-2 14.5-5.4l-7.1-5.5c-2 1.3-4.5 2.1-7.4 2.1-5.7 0-10.5-3.8-12.2-9H4.5v5.7C8.1 41.1 15.4 46 24 46z"/>
    <path fill="#FBBC05" d="M11.8 28.2c-.4-1.3-.7-2.7-.7-4.2s.3-2.9.7-4.2V14H4.5C3 17.1 2.2 20.4 2.2 24s.9 6.9 2.3 10l7.3-5.8z"/>
    <path fill="#EA4335" d="M24 10.8c3.2 0 6.1 1.1 8.4 3.3l6.3-6.3C34.9 4.1 29.9 2 24 2 15.4 2 8.1 6.9 4.5 14l7.3 5.8c1.7-5.2 6.5-9 12.2-9z"/>
  </svg>`;
}

function loginPage({ csrf, error, notice, username = '', locked = false, googleReady = false }) {
  return html`<!DOCTYPE html>
<html lang="sq">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>Hyrje — SharriTech Admin</title>
  <link rel="stylesheet" href="/css/site.css">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
</head>
<body>
  <div class="login-wrap">
    <div class="login-card">
      <a href="/" class="brand">
        <span class="brand-mark">ST</span>
        <span class="brand-text">
          <span class="brand-name">Sharri<em>Tech</em></span>
          <span class="brand-tag">Panel administrimi</span>
        </span>
      </a>
      <h1>Hyrje</h1>
      <p class="sub">Vetëm për stafin e dyqanit.</p>

      ${notice ? html`<div class="alert alert-warn">${raw(icon('info', { size: 17 }))} ${notice}</div>` : ''}
      ${error ? html`<div class="alert alert-err">${raw(icon('alert', { size: 17 }))} ${error}</div>` : ''}

      <form method="post" action="/admin/login" autocomplete="on">
        <input type="hidden" name="_csrf" value="${csrf || ''}">
        <div class="field">
          <label for="u">Përdoruesi</label>
          <input class="input" id="u" name="username" type="text" value="${username}" required autofocus
                 autocomplete="username" autocapitalize="none" spellcheck="false" ${raw(locked ? 'disabled' : '')}>
        </div>
        <div class="field">
          <label for="p">Fjalëkalimi</label>
          <input class="input" id="p" name="password" type="password" required
                 autocomplete="current-password" ${raw(locked ? 'disabled' : '')}>
        </div>
        <button class="btn btn-block" type="submit" ${raw(locked ? 'disabled' : '')}>
          ${raw(icon('lock', { size: 17 }))} Hyr
        </button>
      </form>

      ${googleReady
        ? html`
          <div class="login-or"><span>ose</span></div>
          <a class="btn btn-block btn-ghost login-google" href="/admin/google">
            ${raw(googleMark())} Vazhdo me Google
          </a>
          <p class="tiny muted mt-10 text-center">
            Vetëm adresa e regjistruar si personel pranohet. Kjo nuk krijon llogari.
          </p>`
        : ''}

      <p class="tiny muted mt-18 text-center">
        <a href="/" class="link-strong">← Kthehu në faqen kryesore</a>
      </p>
    </div>
  </div>
</body>
</html>`;
}

/* ------------------------------------------------------------- dashboard */

function dashboard({ user, stats, recent, messages, missing = [], quality = null }) {
  return adminLayout({
    title: 'Përmbledhje',
    active: 'dashboard',
    user,
    stats,
    body: html`
      ${missing.length
        ? html`
          <div class="alert alert-warn alert-spread">
            <div>
              <strong>Ka të dhëna që duhen plotësuar.</strong>
              Këto fusha kanë ende vlera shembull dhe shfaqen ashtu në faqen publike:
              ${missing.map((field) => html`<span class="chip">${field.label}</span>`)}
            </div>
            <a class="btn btn-sm" href="/admin/cilesimet">Plotëso</a>
          </div>
        `
        : ''}

      ${quality && quality.duplicateBarcodes.length
        ? html`
          <div class="card-box quality-box">
            <div class="card-box-head">
              <h2>${raw(icon('alert', { size: 18 }))} Barkode të përsëritura</h2>
              <span class="tag tag-warn">${quality.duplicateBarcodes.length}</span>
            </div>
            <div class="card-box-body">
              <p class="muted small">
                Këto produkte ndajnë të njëjtin barkod. Shpesh do të thotë që i njëjti
                produkt është regjistruar dy herë, ndonjëherë me çmim tjetër.
                Kontrolloni dhe fshini ose ndryshoni njërin.
              </p>
              <ul class="quality-list">
                ${quality.duplicateBarcodes.map(
                  (group) => html`
                    <li>
                      <span class="mono barcode">${group.barcode}</span>
                      <div class="quality-pair">
                        ${group.products.map(
                          (item) => html`
                            <a href="/admin/produktet/${item.id}">
                              ${item.name}
                              <span class="muted">· ${formatPrice(item.price) || 'pa çmim'}</span>
                            </a>
                          `
                        )}
                      </div>
                    </li>
                  `
                )}
              </ul>
            </div>
          </div>
        `
        : ''}

      ${quality && quality.missingImages
        ? html`
          <div class="alert alert-warn alert-spread">
            <div>
              <strong>${quality.missingImages} produkte pa foto.</strong>
              Në katalog ato shfaqen me një kuti boshe. Shtoni një foto për t'i
              bërë të plotë.
            </div>
            <a class="btn btn-sm" href="/admin/produktet">Shiko</a>
          </div>
        `
        : ''}

      <div class="stat-grid">
        <div class="stat"><span class="ic">${raw(icon('box', { size: 20 }))}</span><div><b>${stats.products}</b><span>Produkte gjithsej</span></div></div>
        <div class="stat"><span class="ic">${raw(icon('grid', { size: 20 }))}</span><div><b>${stats.categories}</b><span>Kategori</span></div></div>
        <div class="stat"><span class="ic">${raw(icon('inbox', { size: 20 }))}</span><div><b>${stats.unreadMessages}</b><span>Porosi të palexuara</span></div></div>
        <div class="stat"><span class="ic">${raw(icon('chart', { size: 20 }))}</span><div><b>${stats.addedThisWeek}</b><span>Shtuar këtë javë</span></div></div>
      </div>

      <div class="stat-grid">
        <div class="stat"><span class="ic">${raw(icon('eye', { size: 20 }))}</span><div><b>${stats.hidden}</b><span>Të fshehur</span></div></div>
        <div class="stat"><span class="ic">${raw(icon('alert', { size: 20 }))}</span><div><b>${stats.outOfStock}</b><span>Pa stok</span></div></div>
        <div class="stat"><span class="ic">${raw(icon('user', { size: 20 }))}</span><div><b>${stats.activeSessions}</b><span>Sesione aktive</span></div></div>
        <div class="stat"><span class="ic">${raw(icon('chat', { size: 20 }))}</span><div><b>${stats.messages}</b><span>Porosi gjithsej</span></div></div>
      </div>

      <div class="card-box">
        <div class="card-box-head">
          <h2>Produktet e fundit</h2>
          <div class="actions"><a class="btn btn-sm btn-ghost" href="/admin/produktet">Të gjitha</a></div>
        </div>
        ${recent.length
          ? html`
            <div class="table-wrap">
              <table class="data">
                <thead><tr><th></th><th>Produkti</th><th>Çmimi</th><th>Shtuar</th><th></th></tr></thead>
                <tbody>
                  ${recent.map(
                    (p) => html`
                      <tr>
                        <td class="thumb-cell">
                          ${p.image
                            ? html`<img src="${thumbFor(p.image)}" alt="" loading="lazy">`
                            : html`<span class="noimg">${raw(icon('image', { size: 17 }))}</span>`}
                        </td>
                        <td>
                          <a class="name" href="/admin/produktet/${p.id}">${p.name}</a>
                          <div class="sub">${p.categoryName || 'Pa kategori'}</div>
                        </td>
                        <td class="mono">${formatPrice(p.price, p.currency) || '—'}</td>
                        <td class="muted">${formatDate(p.createdAt)}</td>
                        <td class="row-actions">
                          <a class="btn btn-sm btn-ghost" href="/admin/produktet/${p.id}">Ndrysho</a>
                        </td>
                      </tr>
                    `
                  )}
                </tbody>
              </table>
            </div>
          `
          : html`<div class="card-box-body muted">Nuk ka produkte ende. <a class="link-strong" href="/admin/produktet/i-re">Shtoni të parin</a>.</div>`}
      </div>

      <div class="card-box">
        <div class="card-box-head">
          <h2>Porositë e fundit</h2>
          <div class="actions"><a class="btn btn-sm btn-ghost" href="/admin/mesazhet">Të gjitha</a></div>
        </div>
        ${messages.length
          ? html`
            <div class="table-wrap">
              <table class="data">
                <thead><tr><th>Nga</th><th>Mesazhi</th><th>Data</th><th></th></tr></thead>
                <tbody>
                  ${messages.map(
                    (m) => html`
                      <tr>
                        <td><b>${m.name}</b><div class="sub">${m.email || m.phone || '—'}</div></td>
                        <td>${truncate(m.message, 76)}</td>
                        <td class="muted">${formatDate(m.createdAt)}</td>
                        <td class="row-actions">
                          ${!m.read ? html`<span class="tag tag-brand">e re</span>` : ''}
                          <a class="btn btn-sm btn-ghost" href="/admin/mesazhet">Shiko</a>
                        </td>
                      </tr>
                    `
                  )}
                </tbody>
              </table>
            </div>
          `
          : html`<div class="card-box-body muted">Nuk ka mesazhe.</div>`}
      </div>
    `,
  });
}

/* -------------------------------------------------------------- products */

function productsList({ user, stats, products, categories, filters, flash, page, pages, total }) {
  const csrf = user.__csrf;

  return adminLayout({
    title: 'Produktet',
    active: 'products',
    user,
    stats,
    flash,
    topActions: html`<a class="btn btn-sm btn-ghost" href="/admin/produktet/eksport">Eksporto CSV</a>
      <a class="btn btn-sm" href="/admin/produktet/i-re">${raw(icon('plus', { size: 16 }))} Produkt i re</a>`,
    body: html`
      <div class="card-box">
        <div class="card-box-head">
          <form method="get" action="/admin/produktet" class="filter-bar">
            <div class="search-box">
              ${raw(icon('search', { size: 17 }))}
              <input type="search" name="q" value="${filters.q || ''}" placeholder="Kërko emër, barkod…">
            </div>
            <div class="select-wrap">
              <select name="category" data-autosubmit>
                <option value="">Të gjitha kategoritë</option>
                ${categories.map(
                  (cat) => html`<option value="${cat.slug}" ${raw(filters.category === cat.slug ? 'selected' : '')}>${cat.name} (${cat.count})</option>`
                )}
              </select>
              ${raw(icon('sliders', { size: 15 }))}
            </div>
            <div class="select-wrap">
              <select name="stock" data-autosubmit>
                <option value="">Stoku: të gjitha</option>
                <option value="in" ${raw(filters.stock === 'in' ? 'selected' : '')}>Në stok</option>
                <option value="low" ${raw(filters.stock === 'low' ? 'selected' : '')}>Stok i ulët</option>
                <option value="out" ${raw(filters.stock === 'out' ? 'selected' : '')}>Pa stok</option>
              </select>
              ${raw(icon('sliders', { size: 15 }))}
            </div>
            <div class="select-wrap">
              <select name="visible" data-autosubmit>
                <option value="">Dukshmëria: të gjitha</option>
                <option value="shown" ${raw(filters.visible === 'shown' ? 'selected' : '')}>Të dukshme</option>
                <option value="hidden" ${raw(filters.visible === 'hidden' ? 'selected' : '')}>Të fshehura</option>
              </select>
              ${raw(icon('sliders', { size: 15 }))}
            </div>
            <button class="btn btn-sm btn-ghost" type="submit">Filtro</button>
          </form>
          <div class="actions"><span class="small muted">${total} produkte</span></div>
        </div>

        ${products.length
          ? html`
            <div class="table-wrap">
              <table class="data">
                <thead>
                  <tr>
                    <th></th>
                    <th>Produkti</th>
                    <th>Kategoria</th>
                    <th>Çmimi</th>
                    <th>Stoku</th>
                    <th>Statusi</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  ${products.map(
                    (p) => html`
                      <tr>
                        <td class="thumb-cell">
                          ${p.image
                            ? html`<img src="${thumbFor(p.image)}" alt="" loading="lazy">`
                            : html`<span class="noimg">${raw(icon('image', { size: 17 }))}</span>`}
                        </td>
                        <td>
                          <a class="name" href="/admin/produktet/${p.id}">${p.name}</a>
                          <div class="sub">${p.brand || '—'}${p.barcode ? ` · ${p.barcode}` : ''}</div>
                        </td>
                        <td class="muted">${p.categoryName || '—'}</td>
                        <td class="mono">${formatPrice(p.price, p.currency) || '—'}</td>
                        <td>
                          ${p.stock === 'out'
                            ? html`<span class="tag tag-err">pa stok</span>`
                            : p.stock === 'low'
                            ? html`<span class="tag tag-warn">i ulët</span>`
                            : html`<span class="tag tag-ok">në stok</span>`}
                        </td>
                        <td>
                          ${p.hidden ? html`<span class="tag">i fshehur</span>` : ''}
                          ${p.featured ? html`<span class="tag tag-brand">top</span>` : ''}
                          ${!p.hidden && !p.featured ? html`<span class="tag tag-ok">publik</span>` : ''}
                        </td>
                        <td class="row-actions">
                          <a class="icon-btn" href="/produkt/${p.slug}" target="_blank" rel="noopener" title="Shiko në faqe">
                            ${raw(icon('eye', { size: 17 }))}
                          </a>
                          <a class="icon-btn" href="/admin/produktet/${p.id}" title="Ndrysho">
                            ${raw(icon('edit', { size: 17 }))}
                          </a>
                          <form method="post" action="/admin/produktet/${p.id}/fshi" data-confirm="Të fshihet «${p.name}»? Ky veprim nuk kthehet.">
                            <input type="hidden" name="_csrf" value="${csrf}">
                            <button class="icon-btn danger-text" type="submit" title="Fshi">
                              ${raw(icon('trash', { size: 17 }))}
                            </button>
                          </form>
                        </td>
                      </tr>
                    `
                  )}
                </tbody>
              </table>
            </div>
          `
          : html`<div class="card-box-body">
              <div class="empty-state">
                ${raw(icon('box', { size: 38, stroke: 1.2 }))}
                <p>Asnjë produkt nuk përputhet me filtrat.</p>
              </div>
            </div>`}
      </div>

      ${pages > 1
        ? html`<nav class="pagination" aria-label="Faqet">
            ${page > 1 ? html`<a href="/admin/produktet${qs({ ...filters, page: page - 1 })}">‹</a>` : ''}
            <span aria-current="page">${page} / ${pages}</span>
            ${page < pages ? html`<a href="/admin/produktet${qs({ ...filters, page: page + 1 })}">›</a>` : ''}
          </nav>`
        : ''}
    `,
  });
}

function productForm({ user, stats, product, categories, flash, isNew, fieldErrors = {} }) {
  const csrf = user.__csrf;

  /**
   * Renders the error under a field and marks the input as invalid.
   * `aria-invalid` + `aria-describedby` is what makes the message reach a screen
   * reader, not just a sighted user.
   */
  const err = (name) =>
    fieldErrors[name]
      ? html`<p class="field-error" id="err-${name}">${fieldErrors[name]}</p>`
      : '';
  const invalid = (name) =>
    fieldErrors[name] ? raw('aria-invalid="true" aria-describedby="err-' + name + '"') : raw('');
  const action = isNew ? '/admin/produktet/i-re' : `/admin/produktet/${product.id}`;
  const images = product.images || [];
  const specsText = (product.specs || []).map((s) => `${s.label}: ${s.value}`).join('\n');

  return adminLayout({
    title: isNew ? 'Produkt i re' : product.name,
    active: 'products',
    user,
    stats,
    flash,
    wide: true,
    topActions: html`
      ${!isNew ? html`<a class="btn btn-sm btn-ghost" href="/produkt/${product.slug}" target="_blank" rel="noopener">${raw(icon('eye', { size: 15 }))} Shiko</a>` : ''}
      <a class="btn btn-sm btn-ghost" href="/admin/produktet">Anulo</a>
      <button class="btn btn-sm" type="submit" form="product-form">${raw(icon('check', { size: 15 }))} Ruaj</button>`,
    body: html`
      <form id="product-form" method="post" action="${action}" enctype="multipart/form-data">
        <input type="hidden" name="_csrf" value="${csrf}">
        <div class="form-grid">
          <div class="card-box">
            <div class="card-box-head"><h2>Informacioni i produktit</h2></div>
            <div class="card-box-body">
              <div class="field">
                <label for="name">Emri (shqip) *</label>
                <input class="input" type="text" id="name" name="name" value="${product.name || ''}" required maxlength="140" ${invalid('name')}>
                ${err('name')}
              </div>
              <div class="field-row">
                <div class="field">
                  <label for="nameEn">Emri (anglisht)</label>
                  <input class="input" type="text" id="nameEn" name="nameEn" value="${product.nameEn || ''}" maxlength="140">
                </div>
                <div class="field">
                  <label for="nameDe">Emri (gjermanisht)</label>
                  <input class="input" type="text" id="nameDe" name="nameDe" value="${product.nameDe || ''}" maxlength="140">
                </div>
              </div>
              <div class="field-row">
                <div class="field">
                  <label for="brand">Marka</label>
                  <input class="input" type="text" id="brand" name="brand" value="${product.brand || ''}" maxlength="60" list="brands">
                  <datalist id="brands">
                    <option value="Samsung"></option><option value="LG"></option><option value="Philips"></option>
                    <option value="Vivax"></option><option value="Vox"></option><option value="Bosch"></option>
                    <option value="Beko"></option><option value="Gorenje"></option><option value="Midea"></option>
                    <option value="Hisense"></option><option value="TCL"></option><option value="Tesla"></option>
                  </datalist>
                </div>
                <div class="field">
                  <label for="categoryId">Kategoria</label>
                  <select class="select" id="categoryId" name="categoryId">
                    <option value="">— Pa kategori —</option>
                    ${categories.map(
                      (cat) => html`<option value="${cat.id}" ${raw(product.categoryId === cat.id ? 'selected' : '')}>${cat.name}</option>`
                    )}
                  </select>
                </div>
              </div>
              <div class="field-row">
                <div class="field">
                  <label for="price">Çmimi (€)</label>
                  <input class="input" id="price" name="price" inputmode="decimal" value="${product.price ?? ''}" placeholder="399.00" ${invalid('price')}>
                  ${err('price')}
                  <span class="hint">Lëreni bosh për «çmim me kërkesë».</span>
                </div>
                <div class="field">
                  <label for="oldPrice">Çmimi i vjetër (€)</label>
                  <input class="input" id="oldPrice" name="oldPrice" inputmode="decimal" value="${product.oldPrice ?? ''}" placeholder="459.00" ${invalid('oldPrice')}>
                  ${err('oldPrice')}
                  <span class="hint">Nëse plotësohet, shfaqet zbritja.</span>
                </div>
              </div>
              <div class="field-row">
                <div class="field">
                  <label for="warranty">Garancioni</label>
                  <input class="input" type="text" id="warranty" name="warranty" value="${product.warranty || ''}" placeholder="2 vite" maxlength="40">
                </div>
                <div class="field">
                  <label for="barcode">Barkodi</label>
                  <input class="input" type="text" id="barcode" name="barcode" value="${product.barcode || ''}" maxlength="40" inputmode="numeric">
                </div>
              </div>
              <div class="field">
                <label for="description">Përshkrimi</label>
                <textarea class="textarea" id="description" name="description" maxlength="4000" rows="4">${product.description || ''}</textarea>
              </div>
              <div class="field">
                <label for="specs">Specifikimet</label>
                <textarea class="textarea" id="specs" name="specs" rows="6" placeholder="Madhësia e ekranit: 55 inç&#10;Rezolucioni: 4K UHD">${specsText}</textarea>
                <span class="hint">Një rresht për specifikim, formati: <code>Emri: Vlera</code></span>
              </div>
            </div>
          </div>

          <div class="form-sticky">
            <div class="card-box">
              <div class="card-box-head"><h2>Publikimi</h2></div>
              <div class="card-box-body">
                <div class="field">
                  <label for="stock">Stoku</label>
                  <select class="select" id="stock" name="stock">
                    <option value="in" ${raw(product.stock === 'in' || !product.stock ? 'selected' : '')}>Në stok</option>
                    <option value="low" ${raw(product.stock === 'low' ? 'selected' : '')}>Stok i ulët</option>
                    <option value="out" ${raw(product.stock === 'out' ? 'selected' : '')}>Pa stok</option>
                  </select>
                </div>
                <label class="checkbox mb-10">
                  <input type="checkbox" name="featured" value="1" ${raw(product.featured ? 'checked' : '')}>
                  <span><b>Produkt kryesor</b><br><span class="hint">Shfaqet në faqen kryesore.</span></span>
                </label>
                <label class="checkbox">
                  <input type="checkbox" name="hidden" value="1" ${raw(product.hidden ? 'checked' : '')}>
                  <span><b>Fshih nga faqja</b><br><span class="hint">I padukshëm për vizitorët.</span></span>
                </label>
              </div>
            </div>

            <div class="card-box">
              <div class="card-box-head"><h2>Fotot</h2></div>
              <div class="card-box-body">
                <label class="dropzone" for="images" data-dropzone>
                  ${raw(icon('upload', { size: 26 }))}
                  <b>Zgjidhni ose tërhiqni foto</b>
                  <span>JPG, PNG, WEBP ose AVIF · max 8 MB</span>
                  <input id="images" name="images" type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
                         multiple hidden data-image-input>
                </label>
                <div class="image-tiles" data-image-tiles>
                  ${images.map(
                    (src, index) => html`
                      <div class="image-tile" data-existing-image>
                        <img src="${src}" alt="">
                        ${index === 0
                          ? html`<span class="primary">Kryesore</span>`
                          : html`<button type="submit" class="make-primary" name="makePrimary" value="${src}"
                                   formaction="/admin/produktet/${product.id}/kryesore">Kryesore</button>`}
                        <button type="submit" class="rm" name="removeImage" value="${src}"
                                formaction="/admin/produktet/${product.id}/fshi-foto"
                                onclick="return confirm('Të fshihet kjo foto?')" title="Fshi foton">
                          ${raw(icon('close', { size: 12 }))}
                        </button>
                      </div>
                    `
                  )}
                </div>
                ${!isNew && images.length === 0 ? html`<p class="hint mt-10">Nuk ka foto. Ngarkoni të paktën një.</p>` : ''}
              </div>
            </div>

            ${!isNew
              ? html`
                <div class="card-box">
                  <div class="card-box-head"><h2>Adresa (URL)</h2></div>
                  <div class="card-box-body">
                    <div class="field">
                      <input class="input" type="text" name="slug" value="${product.slug}" maxlength="80">
                      <span class="hint">/produkt/${product.slug}</span>
                    </div>
                  </div>
                </div>
              `
              : ''}
          </div>
        </div>
      </form>

      ${!isNew
        ? html`
          <div class="card-box card-box-danger">
            <div class="card-box-head"><h2 class="danger-text">Zona e rrezikut</h2></div>
            <div class="card-box-body row-split">
              <p class="small muted">Fshirja e produktit është e përhershme. Fotot mbeten në server.</p>
              <form method="post" action="/admin/produktet/${product.id}/fshi" data-confirm="Të fshihet përgjithmonë «${product.name}»?">
                <input type="hidden" name="_csrf" value="${csrf}">
                <button class="btn btn-sm btn-danger" type="submit">${raw(icon('trash', { size: 15 }))} Fshi produktin</button>
              </form>
            </div>
          </div>
        `
        : ''}
    `,
  });
}

/* ------------------------------------------------------------ categories */

function categoriesPage({ user, stats, categories, flash }) {
  return adminLayout({
    title: 'Kategoritë',
    active: 'categories',
    user,
    stats,
    flash,
    body: html`
      <div class="form-grid">
        <div class="card-box">
          <div class="card-box-head"><h2>Kategoritë ekzistuese</h2></div>
          <div class="table-wrap">
            <table class="data">
              <thead><tr><th>Ikona</th><th>Emri</th><th>Slug</th><th>Produkte</th><th>Rendi</th><th></th></tr></thead>
              <tbody>
                ${categories.map(
                  (cat) => html`
                    <tr>
                      <td class="text-brand">${raw(icon(cat.icon || 'box', { size: 20 }))}</td>
                      <td class="name">${cat.name}</td>
                      <td class="muted mono tiny">${cat.slug}</td>
                      <td><span class="tag">${cat.count}</span></td>
                      <td class="muted">${cat.order}</td>
                      <td class="row-actions">
                        <form method="post" action="/admin/kategorite/${cat.id}/fshi"
                              data-confirm="Të fshihet kategoria «${cat.name}»? Produktet nuk fshihen, mbeten pa kategori.">
                          <input type="hidden" name="_csrf" value="${user.__csrf}">
                          <button class="icon-btn danger-text" type="submit" title="Fshi">${raw(icon('trash', { size: 16 }))}</button>
                        </form>
                      </td>
                    </tr>
                  `
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card-box">
          <div class="card-box-head"><h2>Kategori e re</h2></div>
          <div class="card-box-body">
            <form method="post" action="/admin/kategorite">
              <input type="hidden" name="_csrf" value="${user.__csrf}">
              <div class="field">
                <label for="cat-name">Emri (shqip) *</label>
                <input class="input" id="cat-name" name="name" required maxlength="80" placeholder="Furra me mikrovalë">
              </div>
              <div class="field-row">
                <div class="field">
                  <label for="cat-en">Emri (anglisht)</label>
                  <input class="input" id="cat-en" name="nameEn" maxlength="80">
                </div>
                <div class="field">
                  <label for="cat-de">Emri (gjermanisht)</label>
                  <input class="input" id="cat-de" name="nameDe" maxlength="80">
                </div>
              </div>
              <div class="field-row">
                <div class="field">
                  <label for="cat-icon">Ikona</label>
                  <select class="select" id="cat-icon" name="icon">
                    <option value="box">Kuti</option>
                    <option value="tv">Televizor</option>
                    <option value="snowflake">Frigorifer</option>
                    <option value="droplet">Ujë</option>
                    <option value="flame">Zjarri</option>
                    <option value="wind">Ajër</option>
                    <option value="fan">Ventilator</option>
                    <option value="mobile">Telefon</option>
                    <option value="tablet">Tablet</option>
                    <option value="bike">Trotinet</option>
                    <option value="scissors">Kositese</option>
                    <option value="grid">Pllaka</option>
                    <option value="watch">Ora</option>
                  </select>
                </div>
                <div class="field">
                  <label for="cat-order">Rendi</label>
                  <input class="input" id="cat-order" name="order" type="number" min="0" value="${categories.length}">
                </div>
              </div>
              <div class="field">
                <label for="cat-desc">Përshkrimi</label>
                <input class="input" id="cat-desc" name="description" maxlength="300">
              </div>
              <button class="btn btn-block" type="submit">${raw(icon('plus', { size: 16 }))} Shto kategorinë</button>
            </form>
          </div>
        </div>
      </div>

      <div class="card-box">
        <div class="card-box-head"><h2>Ndrysho kategoritë</h2></div>
        <div class="card-box-body stack-14">
          ${categories.map(
            (cat) => html`
              <form method="post" action="/admin/kategorite/${cat.id}" class="cat-edit-row">
                <input type="hidden" name="_csrf" value="${user.__csrf}">
                <div class="field mb-0">
                  <label class="tiny muted">Emri</label>
                  <input class="input" type="text" name="name" value="${cat.name}" maxlength="80">
                </div>
                <div class="field mb-0">
                  <label class="tiny muted">Anglisht</label>
                  <input class="input" type="text" name="nameEn" value="${cat.nameEn || ''}" maxlength="80">
                </div>
                <div class="field mb-0">
                  <label class="tiny muted">Gjermanisht</label>
                  <input class="input" type="text" name="nameDe" value="${cat.nameDe || ''}" maxlength="80">
                </div>
                <div class="field mb-0 w-max-220">
                  <label class="tiny muted">Rendi</label>
                  <input class="input" name="order" type="number" min="0" value="${cat.order}">
                </div>
                <button class="btn btn-sm" type="submit">Ruaj</button>
              </form>
            `
          )}
        </div>
      </div>
    `,
  });
}

/* -------------------------------------------------------------- messages */

/** Which language a visitor wrote in. Shown so replies go out in the same one. */
const LOCALE_BADGES = {
  sq: { label: 'Shqip', flag: '🇦🇱', cls: 'tag-brand' },
  en: { label: 'English', flag: '🇬🇧', cls: 'tag' },
  de: { label: 'Deutsch', flag: '🇩🇪', cls: 'tag' },
};

function localeBadge(locale) {
  const info = LOCALE_BADGES[locale] || LOCALE_BADGES.sq;
  return html`<span class="tag ${info.cls}" title="Gjuha e vizitorit: ${info.label}">${info.flag} ${info.label}</span>`;
}

/* ------------------------------------------------------------- security */

/**
 * Two-factor enrolment and remembered devices.
 *
 * The QR is an <img> pointing at a data URI rather than an inline SVG, and it is
 * generated here with no dependency: a real QR encoder is a lot of code, so the
 * page offers the setup key and the otpauth link instead, which every
 * authenticator app accepts by paste. The key is the same 32 characters the QR
 * would carry.
 */
function securityPage({
  user, stats, flash, enabled, enrolledAt, secret, otpauth,
  recoveryCodes = null, recoveryLeft = 0, devices = [], currentDeviceId = '',
  pending = [],
}) {
  return adminLayout({
    title: 'Siguria',
    active: 'security',
    user,
    stats,
    flash,
    body: html`
      ${recoveryCodes
        ? html`
          <div class="card-box">
            <div class="card-box-head"><h2>Kodet e rezervës</h2></div>
            <div class="card-box-body">
              <p class="small">
                Ruajini <b>tani</b>. Secili kod punon një herë vetëm, dhe nuk do t'i shihni më —
                ne mbajmë vetëm gjurmë të kriptuar.
              </p>
              <div class="recovery-grid">
                ${recoveryCodes.map((code) => html`<code>${code}</code>`)}
              </div>
              <p class="tiny muted mt-10">
                Pa këto, humbja e telefonit do të thotë humbja e hyrjes në admin.
              </p>
            </div>
          </div>`
        : ''}

      <div class="card-box">
        <div class="card-box-head">
          <h2>Verifikimi me dy hapa (2FA)</h2>
          ${enabled ? html`<span class="tag tag-ok">Aktiv</span>` : html`<span class="tag tag-err">Jo aktiv</span>`}
        </div>
        <div class="card-box-body">
          ${enabled
            ? html`
              <p class="small">
                Aktiv më ${String(enrolledAt).slice(0, 10)}.
                Ju mbeten <b>${recoveryLeft}</b> kode rezerve.
              </p>
              <p class="small muted">
                Hyrja tashmë kërkon fjalëkalim <b>dhe</b> një kod nga aplikacioni. Pajisjet e
                besuara nuk e kërkojnë kodin sa herë, por fjalëkalimin e kërkojnë gjithmonë.
              </p>
              <form method="post" action="/admin/siguria/caktivizo" class="mt-14">
                <label class="field">
                  <span>Fjalëkalimi aktual</span>
                  <input class="input" type="password" name="password" required autocomplete="current-password">
                </label>
                <button class="btn btn-ghost" type="submit">Çaktivizo 2FA</button>
              </form>`
            : html`
              <p class="small">
                Kjo është mbrojtja më e rëndësishme e kontrollit të adminit. Edhe nëse dikush e
                mëson fjalëkalimin, nuk hyn dot pa kodin.
              </p>
              <ol class="steps">
                <li>Instaloni <b>Google Authenticator</b>, <b>Authy</b> ose <b>1Password</b>.</li>
                <li>Shtoni një llogari dhe zgjidhni "shkruaj çelësin" (jo skanim).</li>
                <li>
                  Çelësi: <code class="setup-key">${secret}</code>
                </li>
                <li>Shkruani 6 shifrat që tregon aplikacioni.</li>
              </ol>
              ${otpauth
                ? html`<p class="tiny muted">Ose, nëse aplikacioni e hap vetë, kyçni këtë lidhje:<br>
                    <code class="setup-url">${otpauth}</code></p>`
                : ''}
              <form method="post" action="/admin/siguria/aktivizo" class="mt-14">
                <label class="field">
                  <span>Kodi 6-shifror</span>
                  <input class="input" type="text" name="code" inputmode="numeric"
                         pattern="[0-9]*" maxlength="6" placeholder="123456" required>
                </label>
                <button class="btn" type="submit">Aktivizo 2FA</button>
              </form>`}
        </div>
      </div>

      ${pending.length
        ? html`
          <div class="card-box">
            <div class="card-box-head">
              <h2>Pajisje në pritje</h2>
              <span class="tag tag-warn">${pending.length}</span>
            </div>
            <div class="card-box-body">
              <p class="small">
                Këto pajisje kanë dhënë fjalëkalimin e saktë dhe presin aprovimin tuaj.
                Aprovojini vetëm nëse i njihni — kjo është pika ku një fjalëkalim i vjedhur
                ndalet.
              </p>
              <table class="table mt-14">
                <thead><tr><th>Pajisja</th><th>Kërkuar</th><th></th></tr></thead>
                <tbody>
                  ${pending.map(
                    (item) => html`
                      <tr>
                        <td>
                          ${item.label}
                          <div class="tiny muted">${item.ip || 'pa IP'}</div>
                        </td>
                        <td class="small muted">
                          ${String(item.requestedAt || '').slice(0, 16).replace('T', ' ')}
                        </td>
                        <td class="ta-right">
                          <form method="post" action="/admin/siguria/pritje/${item.id}">
                            <button class="btn btn-sm btn-brand" type="submit">Aprovo</button>
                          </form>
                        </td>
                      </tr>`
                  )}
                </tbody>
              </table>
              <p class="tiny muted mt-10">
                Kërkesa skadon vetë pas 10 minutash, dhe mund të aprovohet vetëm një herë.
              </p>
            </div>
          </div>`
        : ''}

      <div class="card-box">
        <div class="card-box-head"><h2>Pajisjet e besuara</h2></div>
        <div class="card-box-body">
          <p class="small muted">
            Pajisja e parë që hyn aprovohet vetë. Çdo pajisje e re kërkon kod, dhe mbetet e
            besuar derisa ta hiqni nga kjo listë.
          </p>
          ${devices.length
            ? html`<table class="table mt-14">
                <thead>
                  <tr><th>Pajisja</th><th>Herë e fundit</th><th></th></tr>
                </thead>
                <tbody>
                  ${devices.map(
                    (device) => html`
                      <tr>
                        <td>
                          ${device.label || 'Browser'}
                          ${device.id === currentDeviceId ? html`<span class="tag tag-brand">kjo pajisje</span>` : ''}
                          ${device.revokedAt ? html`<span class="tag tag-err">e hequr</span>` : ''}
                        </td>
                        <td class="small muted">${String(device.lastSeenAt || device.createdAt || '').slice(0, 16).replace('T', ' ')}</td>
                        <td class="ta-right">
                          ${device.revokedAt
                            ? ''
                            : html`<form method="post" action="/admin/siguria/pajisjet/${device.id}">
                                <input class="input input-sm" type="password" name="password"
                                       placeholder="Fjalëkalimi" required style="max-width:150px">
                                <button class="btn btn-sm btn-ghost" type="submit">Hiq</button>
                              </form>`}
                        </td>
                      </tr>`
                  )}
                </tbody>
              </table>`
            : html`<p class="muted mt-10">Asnjë pajisje e besuar ende.</p>`}
        </div>
      </div>
    `,
  });
}

/* ------------------------------------------------------------ verification */

/**
 * The step between a correct password and a session.
 *
 * Two different reasons land here: this account has an authenticator enrolled,
 * and/or this browser has never been seen before. Both are shown on one page
 * because a visitor can hit both at once, and asking a question twice is worse
 * than asking it well once.
 *
 * New devices are not approved from this page. Someone holding a stolen
 * password must not be able to approve their own device — the approval has to
 * come from an already-trusted one, in the admin.
 */
function verifyPage({ csrf, needsCode, needsApproval, error, deviceLabel, canApprove }) {
  return `<!DOCTYPE html>
<html lang="sq">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Verifikim — SharriTech</title>
  <meta name="robots" content="noindex">
  <link rel="stylesheet" href="/css/site.css">
</head>
<body class="admin-body">
  <main class="admin-auth">
    <div class="auth-card">
      <div class="auth-brand">
        <span class="brand-name">Sharri<em>Tech</em></span>
        <span class="brand-tag">Verifikim</span>
      </div>

      ${error ? `<div class="alert alert-err" role="alert">${error}</div>` : ''}

      <form method="post" action="/admin/verifikim" class="auth-form">
        <input type="hidden" name="_csrf" value="${csrf}">

        ${needsCode
          ? `<label class="field">
               <span>Kodi nga aplikacioni</span>
               <input class="input" type="text" name="code" inputmode="numeric"
                      autocomplete="one-time-code" pattern="[0-9]*" maxlength="11"
                      placeholder="123456" required autofocus>
               <span class="field-hint">6 shifra nga Google Authenticator, Authy ose 1Password.</span>
             </label>
             <details class="auth-details">
               <summary>Nuk e keni aplikacionin?</summary>
               <p class="tiny muted">Shkruani një nga kodet e rezervës që ruajtët kur e aktivizuat.</p>
               <label class="field">
                 <span>Kod rezerve</span>
                 <input class="input" type="text" name="recovery" maxlength="15" placeholder="XXXXX-XXXXX">
               </label>
             </details>`
          : ''}

        ${needsApproval
          ? `<div class="auth-note">
               <b>Pajisje e re: ${deviceLabel || 'e panjohur'}</b>
               <p class="tiny muted">Kjo pajisje nuk është përdorur më parë për të hyrë në admin.
               ${canApprove
                 ? 'Aprovojeni nga një pajisje tashmë e besuar te Cilësimet → Pajisjet.'
                 : 'Hyni nga një pajisje e besuar dhe aprovojeni te Cilësimet → Pajisjet.'}</p>
             </div>`
          : ''}

        ${needsCode ? `<button class="btn btn-lg btn-block" type="submit">Vazhdo</button>` : ''}
      </form>

      <a class="btn btn-ghost btn-block" href="/admin/login">Kthehu te hyrja</a>
    </div>
  </main>
</body>
</html>`;
}

/* ---------------------------------------------------------------- orders */

const ORDER_STATUS = {
  new: { label: 'E re', cls: 'tag-brand' },
  confirmed: { label: 'Konfirmuar', cls: 'tag-ok' },
  ready: { label: 'Gati', cls: 'tag-ok' },
  delivered: { label: 'Dorëzuar', cls: '' },
  cancelled: { label: 'Anuluar', cls: 'tag-err' },
};

function money(value) {
  const n = Number(value) || 0;
  return `€${n % 1 === 0 ? n : n.toFixed(2)}`;
}

/**
 * The order list.
 *
 * Opens on open orders, because that is the only view with anything to act on.
 * Every row shows enough to decide without opening it: what, how much, where it
 * goes, and how to reach the buyer.
 */
function ordersPage({ user, stats, orders, filter = 'open', flash }) {
  const filters = [
    ['open', 'Në pritje'],
    ['new', 'Të reja'],
    ['delivered', 'Dorëzuar'],
    ['cancelled', 'Anuluar'],
    ['all', 'Të gjitha'],
  ];

  return adminLayout({
    title: 'Porositë',
    active: 'orders',
    user,
    stats,
    flash,
    body: html`
      <div class="card-box">
        <div class="card-box-head">
          <h2>Filtro</h2>
        </div>
        <div class="card-box-body">
          <div class="chip-row">
            ${filters.map(
              (code, label) => html`<a class="chip ${filter === code ? 'chip-active' : ''}"
                href="/admin/porosite${code === 'open' ? '' : `?statusi=${code}`}">${label} (${code === 'open' ? stats.open : code === 'all' ? stats.total : orders.filter((o) => o.status === code).length})</a>`
            )}
          </div>
        </div>
      </div>

      ${orders.length
        ? html`<div class="stack-14">
            ${orders.map((order) => {
              const status = ORDER_STATUS[order.status] || ORDER_STATUS.new;
              return html`
                <div class="card-box">
                  <div class="card-box-head">
                    <div>
                      <h2>
                        ${order.number}
                        <span class="tag ${status.cls}">${status.label}</span>
                        ${order.fulfilment === 'delivery'
                          ? html`<span class="tag">Dorëzim</span>`
                          : html`<span class="tag">Marrje në dyqan</span>`}
                      </h2>
                      <div class="sub small muted mt-4">
                        ${new Date(order.createdAt).toLocaleString('sq')} · ${order.name} · ${order.phone}
                        ${order.branch ? html` · ${order.branch}` : ''}
                      </div>
                    </div>
                    <div class="actions">
                      <b>${money(order.subtotal)}</b>
                    </div>
                  </div>
                  <div class="card-box-body">
                    <table class="table">
                      <tbody>
                        ${order.lines.map(
                          (line) => html`
                            <tr>
                              <td>${line.name} <span class="muted">× ${line.qty}</span></td>
                              <td class="ta-right">${money(line.total)}</td>
                            </tr>`
                        )}
                      </tbody>
                    </table>

                    ${order.fulfilment === 'delivery' && order.address
                      ? html`<p class="small mt-10"><b>Adresa:</b> ${order.address}${order.city ? `, ${order.city}` : ''}</p>`
                      : ''}
                    ${order.note ? html`<p class="small muted mt-10"><b>Shënim:</b> ${order.note}</p>` : ''}

                    <div class="row-mid mt-14" style="gap:8px;flex-wrap:wrap">
                      <a class="btn btn-sm" href="tel:${String(order.phone || '').replace(/\s/g, '')}">Telefononi</a>
                      ${['confirmed', 'ready', 'delivered', 'cancelled']
                        .filter((next) => next !== order.status)
                        .map(
                          (next) => html`<form method="post" action="/admin/porosite/${order.id}/statusi">
                            <input type="hidden" name="statusi" value="${next}">
                            <button class="btn btn-sm btn-ghost" type="submit">${ORDER_STATUS[next].label}</button>
                          </form>`
                        )}
                      <form method="post" action="/admin/porosite/${order.id}/fshi"
                            onsubmit="return confirm('Të fshihet kjo porosi?')">
                        <button class="btn btn-sm btn-ghost" type="submit">Fshi</button>
                      </form>
                    </div>

                    ${Array.isArray(order.history) && order.history.length > 1
                      ? html`<p class="tiny muted mt-10">
                          Historiku: ${order.history.map((h) => `${ORDER_STATUS[h.status] ? ORDER_STATUS[h.status].label : h.status} (${new Date(h.at).toLocaleDateString('sq')})`).join(' → ')}
                        </p>`
                      : ''}
                  </div>
                </div>`;
            })}
          </div>`
        : html`<div class="card-box"><div class="card-box-body">
            <p class="muted">Nuk ka porosi në këtë filtër.</p>
          </div></div>`}
    `,
  });
}

/**
 * What the shop has told its customers.
 *
 * Every order email lands here whether or not SMTP is configured, so this page
 * answers two questions the shop actually asks: "did they get it?" and "what
 * exactly did it say?". The HTML is shown inside a sandboxed iframe rather than
 * injected into this page — it is our own template, but "our own template" is
 * how stored XSS usually starts.
 */
/* --------------------------------------------------------------- shifts */

/** "2 orë 15 min" from milliseconds. */
function dur(ms) {
  const total = Math.max(0, Math.round(Number(ms) / 60000));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!total) return '—';
  return h ? `${h} orë ${m} min` : `${m} min`;
}

function hhmm(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function dayLabel(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString('sq', { day: '2-digit', month: 'short' });
}

/**
 * The owner's view of every shift.
 *
 * This is the one screen where a worker's day is readable — which is exactly
 * why it shows the shift, the stops, the two evidence photos and nothing else
 * about the person. No continuous trail, no home address, no browsing. A shift
 * is a work record, and a work record that starts to look like a life record is
 * a liability rather than a feature.
 */

/**
 * Reviews waiting for a decision.
 *
 * Only pending ones are here, because approved and rejected ones need no action
 * and a list that mixes the three becomes something nobody reads. Each row
 * carries the product it is about, so a decision can be made without opening
 * another tab — and the words are shown in full, not truncated, because
 * approving something you have not read is not reviewing it.
 */
function reviewsPage({ user, stats, flash, pending = [] }) {
  return adminLayout({
    title: 'Vlerësimet',
    active: 'reviews',
    user,
    stats,
    flash,
    body: html`
      ${pending.length
        ? html`<div class="stack-14">
            ${pending.map(
              (review) => html`
                <div class="card-box">
                  <div class="card-box-head">
                    <div>
                      <h2>${review.productName}</h2>
                      <div class="sub small muted mt-4">
                        ${review.author}${review.email ? ` · ${review.email}` : ''} ·
                        ${new Date(review.at).toLocaleString('sq')}
                      </div>
                    </div>
                    <span class="stars">
                      ${[1, 2, 3, 4, 5].map((n) =>
                        raw(
                          `<svg width="15" height="15" viewBox="0 0 24 24" fill="${
                            n <= review.rating ? 'currentColor' : 'none'
                          }" stroke="currentColor" stroke-width="1.6" aria-hidden="true">${iconPath('star')}</svg>`
                        )
                      )}
                    </span>
                  </div>
                  <div class="card-box-body">
                    <p class="review-body">${review.body}</p>
                    <div class="actions mt-14">
                      <form method="post" action="/admin/vleresimet/${review.id}/prano">
                        <input type="hidden" name="_csrf" value="${user.__csrf}">
                        <button class="btn btn-sm" type="submit">Publiko</button>
                      </form>
                      <form method="post" action="/admin/vleresimet/${review.id}/refuzo">
                        <input type="hidden" name="_csrf" value="${user.__csrf}">
                        <button class="btn btn-sm btn-ghost" type="submit">Refuzo</button>
                      </form>
                      <a class="btn btn-sm btn-ghost" href="/produkt/${review.productSlug}"
                         target="_blank" rel="noopener">Shiko produktin</a>
                    </div>
                  </div>
                </div>`
            )}
          </div>`
        : html`<div class="card-box">
            <div class="card-box-body">
              <p class="muted">Nuk ka vlerësime në pritje. Vlerësimet me llogari publikohen vetë;
                këtu shfaqen vetëm ato pa llogari, për t’i miratuar.</p>
            </div>
          </div>`}
    `,
  });
}

function shiftsPage({ user, stats, flash, shifts = [], filter = '', workers = [], requests = [] }) {
  const shown = shifts.filter((s) => (filter ? s.userId === filter : true));
  const live = shifts.filter((s) => s.status === 'on-duty');

  const totals = shown.reduce(
    (acc, s) => {
      const sum = s.summary || {};
      acc.onDuty += Number(sum.onDutyMs) || 0;
      acc.deliveries += Number(sum.deliveries) || 0;
      acc.pickups += Number(sum.pickups) || 0;
      acc.stops += Number(sum.stops) || 0;
      return acc;
    },
    { onDuty: 0, deliveries: 0, pickups: 0, stops: 0 }
  );

  const nameOf = (id) => {
    const w = workers.find((x) => x.id === id);
    return w ? w.displayName || w.username : id;
  };

  return adminLayout({
    title: 'Turne',
    active: 'shifts',
    user,
    stats,
    flash,
    wide: true,
    body: html`
      <div class="card-box">
        <div class="card-box-head">
          <div>
            <h2>Kush është në detyrë</h2>
            <div class="sub small muted mt-4">
              Vendndodhja regjistrohet vetëm ndërsa punëtori është në detyrë dhe faqja e tij është e hapur.
            </div>
          </div>
        </div>
        <div class="card-box-body">
          ${live.length
            ? html`<div class="chip-row">
                ${live.map(
                  (s) => html`<span class="chip chip-active">
                    ${nameOf(s.userId)} · që nga ${hhmm(s.startedAt)}
                  </span>`
                )}
              </div>`
            : html`<p class="muted small">Askush nuk është në detyrë tani.</p>`}

          <div class="chip-row mt-10">
            <a class="chip ${filter ? '' : 'chip-active'}" href="/admin/turne">Të gjithë</a>
            ${workers.map(
              (w) => html`<a class="chip ${filter === w.id ? 'chip-active' : ''}"
                href="/admin/turne?punetori=${w.id}">${w.displayName || w.username}</a>`
            )}
          </div>

          <div class="stat-row">
            <div class="stat"><b>${dur(totals.onDuty)}</b><span>në detyrë</span></div>
            <div class="stat"><b>${totals.stops}</b><span>ndalesa</span></div>
            <div class="stat"><b>${totals.pickups}</b><span>marrje</span></div>
            <div class="stat"><b>${totals.deliveries}</b><span>dorëzime</span></div>
          </div>
        </div>
      </div>

      ${requests.length
        ? html`<div class="card-box">
            <div class="card-box-head">
              <div>
                <h2>Kërkesa për qasje <span class="pill">${requests.length}</span></h2>
                <div class="sub small muted mt-4">
                  Këto njerëz kërkojnë llogari pune. Asnjë llogari nuk krijohet vetë —
                  ju e krijoni këtu, dhe email-i lidhet me hyrjen me Google.
                </div>
              </div>
            </div>
            <div class="card-box-body">
              ${requests.map(
                (r) => html`
                  <div class="request-row">
                    <div>
                      <b>${r.name}</b>
                      <span class="tag">${r.role === 'admin' ? 'Administrator' : 'Dorëzues'}</span>
                      <div class="small muted mt-4">
                        ${r.phone}${r.email ? ` · ${r.email}` : ''} · ${new Date(r.createdAt).toLocaleString('sq')}
                      </div>
                      ${r.note ? html`<p class="small mt-4">${r.note}</p>` : ''}
                    </div>
                    <div class="actions">
                      <form method="post" action="/admin/turne/kerkesa/${r.id}/prano">
                        <input type="hidden" name="_csrf" value="${user.__csrf}">
                        <button class="btn btn-sm" type="submit">Krijo llogarinë</button>
                      </form>
                      <form method="post" action="/admin/turne/kerkesa/${r.id}/refuzo">
                        <input type="hidden" name="_csrf" value="${user.__csrf}">
                        <button class="btn btn-sm btn-ghost" type="submit">Refuzo</button>
                      </form>
                    </div>
                  </div>`
              )}
            </div>
          </div>`
        : ''}

      ${shown.length
        ? html`<div class="stack-14">
            ${shown.map((s) => {
              const sum = s.summary || {};
              const stops = Array.isArray(s.stops) ? s.stops : [];
              const deliveries = Array.isArray(s.deliveries) ? s.deliveries : [];
              return html`
                <div class="card-box">
                  <div class="card-box-head">
                    <div>
                      <h2>
                        ${nameOf(s.userId)}
                        ${s.status === 'on-duty'
                          ? html`<span class="tag tag-ok">në detyrë</span>`
                          : html`<span class="tag">përfunduar</span>`}
                        ${s.purgedAt ? html`<span class="tag tag-warn">e arkivuar</span>` : ''}
                      </h2>
                      <div class="sub small muted mt-4">
                        ${dayLabel(s.startedAt)} · ${hhmm(s.startedAt)} – ${hhmm(s.endedAt) || 'tani'}
                        · ${dur(s.status === 'on-duty' ? Date.now() - new Date(s.startedAt) : sum.onDutyMs)}
                      </div>
                    </div>
                    <div class="actions">
                      ${s.status !== 'on-duty'
                        ? html`<form method="post" action="/admin/turne/${s.id}/harro"
                                onsubmit="return confirm('Të fshihen pozicionet e këtij ndërrimi? Përmbledhja mbetet.')">
                            <input type="hidden" name="_csrf" value="${user.__csrf}">
                            <button class="btn btn-sm btn-ghost" type="submit">Fshi pozicionet</button>
                          </form>`
                        : ''}
                    </div>
                  </div>

                  <div class="card-box-body">
                    <div class="stat-row">
                      <div class="stat"><b>${sum.stops ?? stops.length}</b><span>ndalesa</span></div>
                      <div class="stat"><b>${sum.pickups ?? 0}</b><span>marrje</span></div>
                      <div class="stat"><b>${sum.deliveries ?? deliveries.length}</b><span>dorëzime</span></div>
                      <div class="stat"><b>${dur(sum.longestStopMs)}</b><span>ndalesa më e gjatë</span></div>
                      <div class="stat"><b>${((sum.distanceM || 0) / 1000).toFixed(1)} km</b><span>distanca</span></div>
                    </div>

                    ${stops.length
                      ? html`<table class="duty-table mt-14">
                          <tr><th>Ora</th><th>Lloji</th><th>Ku</th><th>Qëndrimi</th></tr>
                          ${stops.map(
                            (st) => html`<tr>
                              <td class="mono">${hhmm(st.arrivedAt)}</td>
                              <td>${st.kind}</td>
                              <td>${st.label || '—'}</td>
                              <td>${st.leftAt ? dur(st.dwellMs) : html`<span class="tag tag-brand">ende</span>`}</td>
                            </tr>`
                          )}
                        </table>`
                      : html`<p class="muted small mt-10">Nuk ka ndalesa të regjistruara.</p>`}

                    ${deliveries.length
                      ? html`<h3 class="mt-16">Foto dëshmi</h3>
                        <div class="proof-row">
                          ${deliveries.map(
                            (d) => html`<figure class="proof">
                              <img src="/uploads/${d.photo}" alt="Foto e dorëzimit" loading="lazy">
                              <figcaption>
                                ${d.orderId}<br>
                                ${hhmm(d.at)} · ${Number(d.lat).toFixed(4)}, ${Number(d.lng).toFixed(4)}
                                ${d.acc ? html`<br><span class="muted">±${d.acc} m</span>` : ''}
                              </figcaption>
                            </figure>`
                          )}
                        </div>`
                      : ''}
                  </div>
                </div>`;
            })}
          </div>`
        : html`<div class="card-box"><div class="card-box-body">
            <p class="muted">Nuk ka turne të regjistruara ende.</p>
          </div></div>`}
    `,
  });
}

function outboxPage({ user, stats, messages, flash, configured, diagnostic, testResult, fromWarning, mailAdvice = '' }) {
  const STATUS = {
    sent: { label: 'Dërguar', cls: 'tag-ok' },
    logged: { label: 'Regjistruar (pa SMTP)', cls: 'tag-brand' },
    failed: { label: 'Dështoi', cls: 'tag-err' },
    queued: { label: 'Në radhë', cls: '' },
  };

  return adminLayout({
    title: 'Email-et',
    active: 'outbox',
    user,
    stats,
    flash,
    body: html`
      ${configured
        ? ''
        : html`<div class="alert alert-info">
            SMTP nuk është konfiguruar, kështu që email-et regjistrohen këtu por nuk dërgohen.
            Vendosni SMTP_HOST, SMTP_USER dhe SMTP_PASS në .env për t’i dërguar vërtet.
            Udhëzuesi: <code>docs/EMAIL-SETUP.md</code>
          </div>`}

      ${fromWarning
        ? html`<div class="alert alert-warn">
            <b>Adresa e dërguesit.</b> ${fromWarning}
          </div>`
        : ''}

      ${mailAdvice
        ? html`<div class="alert alert-err">
            <b>Çfarë të ndryshoni.</b> ${mailAdvice}
          </div>`
        : ''}

      <div class="card-box">
        <div class="card-box-head">
          <div>
            <h2>Lidhja me serverin e emailit</h2>
            <div class="sub small muted mt-4">
              Kontrollohet pa dërguar asnjë mesazh. Fjalëkalimi nuk shfaqet kurrë.
            </div>
          </div>
        </div>
        <div class="card-box-body">
          ${diagnostic
            ? html`<p class="small">
                ${diagnostic.ok
                  ? html`<span class="tag tag-ok">Lidhur</span>`
                  : html`<span class="tag tag-err">Nuk lidhet</span>`}
                <span class="muted">
                  ${diagnostic.host ? ` ${diagnostic.host}:${diagnostic.port}` : ''}
                  ${diagnostic.user ? ` · ${diagnostic.user}` : ''}
                  ${diagnostic.message ? ` · ${diagnostic.message}` : ''}
                  ${diagnostic.code ? ` (${diagnostic.code})` : ''}
                </span>
              </p>`
            : html`<p class="muted small">Nuk është kontrolluar ende.</p>`}
          ${testResult
            ? html`<p class="small mt-8">
                Testi: ${testResult.ok
                  ? html`<span class="tag tag-ok">pranuar</span>`
                  : html`<span class="tag tag-err">dështoi</span>`}
                ${testResult.error ? html` <span class="muted">${testResult.error}</span>` : ''}
                ${testResult.logged ? html` <span class="muted">(u regjistrua, SMTP mungon)</span>` : ''}
              </p>`
            : ''}
          <div class="actions mt-10">
            <form method="post" action="/admin/email/kontrollo">
              <input type="hidden" name="_csrf" value="${user.__csrf}">
              <button class="btn btn-sm btn-ghost" type="submit">Kontrollo lidhjen</button>
            </form>
            <form method="post" action="/admin/email/testo">
              <input type="hidden" name="_csrf" value="${user.__csrf}">
              <button class="btn btn-sm" type="submit">Dërgo një test</button>
            </form>
          </div>
          <p class="hint mt-10">
            Testi shkon vetëm në adresën e dyqanit (MAIL_ORDERS_TO), kurrë te një klient.
          </p>
        </div>
      </div>

      ${messages.length
        ? html`<div class="stack-14">
            ${messages.map(
              (entry) => html`
                <div class="card-box">
                  <div class="card-box-head">
                    <div>
                      <h2>
                        ${entry.kind === 'order-placed'
                          ? 'Porosi e pranuar'
                          : entry.kind === 'order-confirmed'
                          ? 'Porosi e verifikuar'
                          : entry.kind === 'order-delivered'
                          ? 'Porosi e dorëzuar (me faturë)'
                          : entry.kind === 'order-shop'
                          ? 'Njoftim për dyqanin'
                          : entry.kind === 'password-reset'
                          ? 'Rivendosje fjalëkalimi'
                          : entry.kind || 'Email'}
                        <span class="tag ${(STATUS[entry.status] || {}).cls || ''}">
                          ${(STATUS[entry.status] || {}).label || entry.status}
                        </span>
                        <span class="tag">${entry.locale === 'de' ? 'DE' : entry.locale === 'en' ? 'EN' : 'SQ'}</span>
                      </h2>
                      <div class="sub small muted mt-4">
                        ${new Date(entry.at).toLocaleString('sq')} · ${entry.to} · ${entry.subject}
                      </div>
                    </div>
                  </div>
                  ${entry.error
                    ? html`<div class="card-box-body"><p class="small" style="color:#b91c1c">${entry.error}</p></div>`
                    : ''}
                  <div class="card-box-body">
                    <details>
                      <summary class="small">Shiko email-in</summary>
                      <iframe class="outbox-preview" sandbox="" title="Email" srcdoc="${entry.html || ''}"></iframe>
                    </details>
                  </div>
                </div>`
            )}
          </div>`
        : html`<div class="card-box"><div class="card-box-body">
            <p class="muted">Nuk është dërguar asnjë email ende. Email-et shfaqen këtu sapo të bëhet një porosi.</p>
          </div></div>`}
    `,
  });
}

function messagesPage({ user, stats, messages, flash, localeFilter = '' }) {
  const counts = { sq: 0, en: 0, de: 0 };
  for (const m of messages) {
    const key = LOCALE_BADGES[m.locale] ? m.locale : 'sq';
    counts[key] += 1;
  }
  const shown = localeFilter ? messages.filter((m) => (LOCALE_BADGES[m.locale] ? m.locale : 'sq') === localeFilter) : messages;

  return adminLayout({
    title: 'Porositë & mesazhet',
    active: 'messages',
    user,
    stats,
    flash,
    body: html`
      <div class="card-box">
        <div class="card-box-head">
          <h2>Filtro sipas gjuhës</h2>
        </div>
        <div class="card-box-body">
          <div class="chip-row">
            <a class="chip ${localeFilter ? '' : 'chip-active'}" href="/admin/mesazhet">Të gjitha (${messages.length})</a>
            ${['sq', 'en', 'de'].map(
              (code) => html`<a class="chip ${localeFilter === code ? 'chip-active' : ''}" href="/admin/mesazhet?gjuha=${code}">
                ${LOCALE_BADGES[code].flag} ${LOCALE_BADGES[code].label} (${counts[code]})
              </a>`
            )}
          </div>
          <p class="hint mt-10">Gjuha vjen nga faqja ku vizitori dërgoi formularin, kështu që përgjigjuni në të njëjtën gjuhë.</p>
        </div>
      </div>

      ${shown.length
        ? html`<div class="stack-14">
            ${shown.map(
              (m) => html`
                <div class="card-box">
                  <div class="card-box-head">
                    <div>
                      <h2>${m.name} ${!m.read ? html`<span class="tag tag-brand">e re</span>` : ''}</h2>
                      <div class="sub small muted mt-4">
                        ${localeBadge(m.locale)}
                        · ${m.email || ''}${m.email && m.phone ? ' · ' : ''}${m.phone || ''}
                        · ${formatDateTime(m.createdAt)}
                        ${m.subject ? ` · ${m.subject}` : ''}
                      </div>
                    </div>
                    <div class="actions">
                      <form method="post" action="/admin/mesazhet/${m.id}/lexuar">
                        <input type="hidden" name="_csrf" value="${user.__csrf}">
                        <input type="hidden" name="read" value="${m.read ? '0' : '1'}">
                        <button class="btn btn-sm btn-ghost" type="submit">
                          ${m.read ? 'Shëno si palexuar' : 'Shëno si lexuar'}
                        </button>
                      </form>
                      <form method="post" action="/admin/mesazhet/${m.id}/fshi" data-confirm="Të fshihet mesazhi i ${m.name}?">
                        <input type="hidden" name="_csrf" value="${user.__csrf}">
                        <button class="icon-btn danger-text" type="submit">${raw(icon('trash', { size: 16 }))}</button>
                      </form>
                    </div>
                  </div>
                  <div class="card-box-body pre-line">${m.message}</div>
                  <div class="card-box-body bt">
                    <div class="row-mid gap-10 wrap">
                      <a class="btn btn-sm btn-ghost" href="mailto:${m.email}?subject=Re: ${m.subject || 'SharriTech'}">Përgjigju me email</a>
                      ${m.phone ? html`<a class="btn btn-sm btn-ghost" href="tel:${m.phone}">Telefono</a>` : ''}
                    </div>
                  </div>
                </div>
              `
            )}
          </div>`
        : html`<div class="card-box"><div class="card-box-body">
            <div class="empty-state">${raw(icon('inbox', { size: 38, stroke: 1.2 }))}<p>Nuk ka ${localeFilter ? 'mesazhe në këtë gjuhë' : 'mesazhe'} ende.</p></div>
          </div></div>`}
    `,
  });
}

/* -------------------------------------------------------------- settings */

function settingsPage({ user, stats, settings, flash, missing = [] }) {
  const locations = Array.isArray(settings.locations) ? settings.locations : [];
  const csrf = user.__csrf;
  return adminLayout({
    title: 'Cilësimet',
    active: 'settings',
    user,
    stats,
    flash,
    wide: true,
    body: html`
      ${missing.length
        ? html`
          <div class="alert alert-warn">
            <div>
              <strong>Vlera shembull në përdorim:</strong>
              ${missing.map((field) => html`<span class="chip">${field.label}</span>`)}
              — zëvendësojini me të dhënat e vërteta të dyqanit.
            </div>
          </div>
        `
        : ''}
      <form method="post" action="/admin/cilesimet">
        <input type="hidden" name="_csrf" value="${csrf}">
        <div class="form-grid">
          <div class="card-box">
            <div class="card-box-head"><h2>Të dhënat e dyqanit</h2></div>
            <div class="card-box-body">
              <div class="field-row">
                <div class="field">
                  <label for="s-brand">Emri i dyqanit</label>
                  <input class="input" id="s-brand" name="brandName" value="${settings.brandName}" maxlength="60">
                </div>
                <div class="field">
                  <label for="s-tag">Slogani</label>
                  <input class="input" id="s-tag" name="tagline" value="${settings.tagline}" maxlength="120">
                </div>
              </div>
              <div class="field-row">
                <div class="field">
                  <label for="s-phone">Telefon</label>
                  <input class="input" id="s-phone" name="phone" value="${settings.phone}" maxlength="40" placeholder="+383 44 123 456">
                </div>
                <div class="field">
                  <label for="s-wa">WhatsApp</label>
                  <input class="input" id="s-wa" name="whatsapp" value="${settings.whatsapp}" maxlength="30" placeholder="38344123456">
                  <span class="hint">Vetëm numra, me kod vendi.</span>
                </div>
              </div>
              <div class="field">
                <label for="s-email">Email</label>
                <input class="input" id="s-email" name="email" type="email" value="${settings.email}" maxlength="120">
              </div>
              <div class="field-row">
                <div class="field">
                  <label for="s-address">Adresa</label>
                  <input class="input" id="s-address" name="address" value="${settings.address}" maxlength="200">
                </div>
                <div class="field">
                  <label for="s-hours">Orari</label>
                  <input class="input" id="s-hours" name="hours" value="${settings.hours}" maxlength="120">
                </div>
              </div>
              <div class="field-row">
                <div class="field">
                  <label for="s-ig">Instagram (URL)</label>
                  <input class="input" id="s-ig" name="instagram" value="${settings.instagram}" maxlength="200" placeholder="https://instagram.com/…">
                </div>
                <div class="field">
                  <label for="s-fb">Facebook (URL)</label>
                  <input class="input" id="s-fb" name="facebook" value="${settings.facebook}" maxlength="200" placeholder="https://facebook.com/…">
                </div>
              </div>
              <div class="field w-max-220">
                <label for="s-years">Vite përvojë</label>
                <input class="input" id="s-years" name="statsYears" type="number" min="0" max="99" value="${settings.statsYears}">
              </div>
            </div>
          </div>

          <div class="card-box">
            <div class="card-box-head">
              <h2>Lokacionet</h2>
              <span class="tiny muted">Deri në 6 dyqane</span>
            </div>
            <div class="card-box-body">
              <p class="tiny muted mb-16">
                Çdo lokacion shfaqet veçmas në faqen e kontaktit, me adresën, telefonin
                dhe orarin e vet. Lërini bosh fushat që nuk vlejnë.
              </p>
              ${locations.map(
                (loc, i) => html`
                  <fieldset class="location-edit">
                    <legend>Lokacioni ${i + 1}</legend>
                    <div class="field-row">
                      <div class="field">
                        <label for="loc-${i}-name">Emri</label>
                        <input class="input" id="loc-${i}-name" name="locations[${i}][name]"
                               value="${loc.name}" maxlength="80" placeholder="Nazmi Gashi">
                      </div>
                      <div class="field">
                        <label for="loc-${i}-phone">Telefoni</label>
                        <input class="input" id="loc-${i}-phone" name="locations[${i}][phone]"
                               value="${loc.phone}" maxlength="40" placeholder="+383 45 589 330">
                      </div>
                    </div>
                    <div class="field">
                      <label for="loc-${i}-address">Adresa</label>
                      <input class="input" id="loc-${i}-address" name="locations[${i}][address]"
                             value="${loc.address}" maxlength="200">
                    </div>
                    <div class="field">
                      <label for="loc-${i}-hours">Orari</label>
                      <input class="input" id="loc-${i}-hours" name="locations[${i}][hours]"
                             value="${loc.hours}" maxlength="120" placeholder="06:00–23:00, çdo ditë">
                    </div>
                    <div class="field-row">
                      <div class="field">
                        <label for="loc-${i}-lat">Gjerësia (opsionale)</label>
                        <input class="input" id="loc-${i}-lat" name="locations[${i}][lat]"
                               value="${loc.lat === null || loc.lat === undefined ? '' : loc.lat}"
                               inputmode="decimal" placeholder="42.6305">
                      </div>
                      <div class="field">
                        <label for="loc-${i}-lng">Gjatësia (opsionale)</label>
                        <input class="input" id="loc-${i}-lng" name="locations[${i}][lng]"
                               value="${loc.lng === null || loc.lng === undefined ? '' : loc.lng}"
                               inputmode="decimal" placeholder="20.8939">
                        <span class="hint">Nevojiten vetëm për ndihmësin e degës më të afërt.</span>
                      </div>
                    </div>
                  </fieldset>
                `
              )}
              ${locations.length < 6
                ? html`
                  <fieldset class="location-edit">
                    <legend>Lokacion i re</legend>
                    <div class="field-row">
                      <div class="field">
                        <label for="loc-new-name">Emri</label>
                        <input class="input" id="loc-new-name" name="locations[${locations.length}][name]"
                               maxlength="80" placeholder="Lëre bosh për të mos shtuar">
                      </div>
                      <div class="field">
                        <label for="loc-new-phone">Telefoni</label>
                        <input class="input" id="loc-new-phone" name="locations[${locations.length}][phone]"
                               maxlength="40">
                      </div>
                    </div>
                    <div class="field">
                      <label for="loc-new-address">Adresa</label>
                      <input class="input" id="loc-new-address" name="locations[${locations.length}][address]"
                             maxlength="200">
                    </div>
                    <div class="field">
                      <label for="loc-new-hours">Orari</label>
                      <input class="input" id="loc-new-hours" name="locations[${locations.length}][hours]"
                             maxlength="120" placeholder="06:00–23:00, çdo ditë">
                    </div>
                    <div class="field-row">
                      <div class="field">
                        <label for="loc-new-lat">Gjerësia (opsionale)</label>
                        <input class="input" id="loc-new-lat" name="locations[${locations.length}][lat]"
                               inputmode="decimal" placeholder="42.6305">
                      </div>
                      <div class="field">
                        <label for="loc-new-lng">Gjatësia (opsionale)</label>
                        <input class="input" id="loc-new-lng" name="locations[${locations.length}][lng]"
                               inputmode="decimal" placeholder="20.8939">
                      </div>
                    </div>
                  </fieldset>
                `
                : ''}
            </div>
          </div>

          <div class="form-sticky">
            <div class="card-box">
              <div class="card-box-head"><h2>Vizitorët</h2></div>
              <div class="card-box-body">
                <label class="checkbox mb-10">
                  <input type="checkbox" name="cookieNotice" value="1"
                         ${raw(settings.cookieNotice !== false ? 'checked' : '')}>
                  <span>
                    <b>Shfaq njoftimin për cookies</b><br>
                    <span class="hint">Një shirit i vogël që shpjegon se çfarë ruajmë dhe lejon
                    vetëm atë që është e nevojshme. Pa kuti të fshehta e pa kërkesa për leje.</span>
                  </span>
                </label>
                <label class="checkbox">
                  <input type="checkbox" name="branchHelper" value="1"
                         ${raw(settings.branchHelper ? 'checked' : '')}>
                  <span>
                    <b>Ndihmësi i degës më të afërt</b><br>
                    <span class="hint">Një buton në kontakt që tregon degën më të afërt.
                    Ai e kërkon lejen e vendndodhjes vetëm kur e shtypni, dhe nuk bllokon
                    asnjë porosi nëse nuk pranohet.</span>
                  </span>
                </label>
              </div>
            </div>
            <div class="card-box">
              <div class="card-box-head"><h2>Rreth nesh</h2></div>
              <div class="card-box-body">
                <div class="field">
                  <label for="s-about-sq">Shqip</label>
                  <textarea class="textarea" id="s-about-sq" name="aboutSq" rows="5">${settings.aboutSq}</textarea>
                </div>
                <div class="field">
                  <label for="s-about-en">English</label>
                  <textarea class="textarea" id="s-about-en" name="aboutEn" rows="4">${settings.aboutEn || ''}</textarea>
                </div>
                <div class="field">
                  <label for="s-about-de">Deutsch</label>
                  <textarea class="textarea" id="s-about-de" name="aboutDe" rows="4">${settings.aboutDe || ''}</textarea>
                </div>
              </div>
            </div>
            <button class="btn btn-block" type="submit">${raw(icon('check', { size: 16 }))} Ruaj cilësimet</button>
          </div>
        </div>
      </form>
    `,
  });
}

/* --------------------------------------------------------------- account */

function accountPage({ user, stats, flash }) {
  return adminLayout({
    title: 'Llogaria',
    active: 'account',
    user,
    stats,
    flash,
    body: html`
      <div class="form-grid">
        <div class="card-box">
          <div class="card-box-head"><h2>Ndrysho fjalëkalimin</h2></div>
          <div class="card-box-body">
            ${user.mustChangePassword
              ? html`<div class="alert alert-warn">${raw(icon('info', { size: 17 }))} Po përdorni fjalëkalimin e përkohshëm — ju lutemi ndryshojeni.</div>`
              : ''}
            <form method="post" action="/admin/llogaria/fjalekalimi">
              <input type="hidden" name="_csrf" value="${user.__csrf}">
              <div class="field">
                <label for="cur">Fjalëkalimi aktual</label>
                <input class="input" id="cur" name="currentPassword" type="password" required autocomplete="current-password">
              </div>
              <div class="field">
                <label for="new">Fjalëkalimi i re</label>
                <input class="input" id="new" name="newPassword" type="password" required minlength="10" autocomplete="new-password">
                <span class="hint">Së paku 10 karaktere, me shkronja dhe numra.</span>
              </div>
              <div class="field">
                <label for="new2">Përsërit fjalëkalimin</label>
                <input class="input" id="new2" name="confirmPassword" type="password" required minlength="10" autocomplete="new-password">
              </div>
              <button class="btn" type="submit">Ndrysho fjalëkalimin</button>
            </form>
          </div>
        </div>

        <div class="form-sticky">
          <div class="card-box">
            <div class="card-box-head"><h2>Informacioni i llogarisë</h2></div>
            <div class="card-box-body">
              <table class="spec-table">
                <tr><th>Përdoruesi</th><td>${user.username}</td></tr>
                <tr><th>Roli</th><td>${user.role}</td></tr>
                <tr><th>Hyrja e fundit</th><td>${user.lastLoginAt ? formatDateTime(user.lastLoginAt) : '—'}</td></tr>
                <tr><th>Krijuar</th><td>${formatDate(user.createdAt)}</td></tr>
              </table>
            </div>
          </div>
          ${!user.mustChangePassword
            ? html`<div class="card-box">
                <div class="card-box-head"><h2>Sesionet</h2></div>
                <div class="card-box-body">
                  <p class="small muted">Dilni nga të gjitha pajisjet ku jeni i kyçur.</p>
                  <form method="post" action="/admin/llogaria/dil-nga-te-gjitha" data-confirm="Të dilni nga të gjitha pajisjet?">
                    <input type="hidden" name="_csrf" value="${user.__csrf}">
                    <button class="btn btn-ghost btn-block mt-10" type="submit">Dil nga të gjitha pajisjet</button>
                  </form>
                </div>
              </div>`
            : ''}
        </div>
      </div>
    `,
  });
}

/* ----------------------------------------------------------------- error */

function errorPage({ user, stats, title, message }) {
  return adminLayout({
    title: title || 'Gabim',
    active: '',
    user,
    stats,
    body: html`
      <div class="card-box"><div class="card-box-body">
        <div class="empty-state">
          ${raw(icon('alert', { size: 38, stroke: 1.2 }))}
          <p>${message || 'Diçka shkoi keq.'}</p>
          <a class="btn btn-sm btn-ghost mt-14" href="/admin">Kthehu</a>
        </div>
      </div></div>
    `,
  });
}

module.exports = {
  adminLayout,
  loginPage,
  dashboard,
  productsList,
  productForm,
  categoriesPage,
  ordersPage,
  verifyPage,
  securityPage,
  messagesPage,
  outboxPage,
  shiftsPage,
  reviewsPage,
  settingsPage,
  accountPage,
  errorPage,
};
