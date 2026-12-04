'use strict';

/**
 * Customer-facing account pages: sign in, sign up, the order history, one order
 * in detail, and password recovery.
 *
 * Same rules as the rest of the storefront: server-rendered, works without
 * JavaScript, every form a real POST with a CSRF token. A shopper who has
 * disabled scripts must still be able to log in and read their order — the
 * account is not an enhancement, it is the only place an order history exists.
 */

const { html, raw, formatPrice } = require('./helpers');
const { icon } = require('./icons');
const { langSuffix } = require('./components');

/** Every status an order can hold, and how it reads to a customer. */
const STATUS_COPY = {
  sq: {
    new: 'E pranuar — po e verifikojmë',
    confirmed: 'E verifikuar — po e përgatisim',
    ready: 'Gati për t’u marrë',
    delivered: 'E dorëzuar',
    cancelled: 'Anuluar',
  },
  en: {
    new: 'Received — we are checking it',
    confirmed: 'Confirmed — being prepared',
    ready: 'Ready for collection',
    delivered: 'Delivered',
    cancelled: 'Cancelled',
  },
  de: {
    new: 'Eingegangen — wir prüfen sie',
    confirmed: 'Bestätigt — wird vorbereitet',
    ready: 'Abholbereit',
    delivered: 'Zugestellt',
    cancelled: 'Storniert',
  },
};

/** Four steps, in the order a real order moves. `cancelled` is not one of them. */
const STEPS = ['new', 'confirmed', 'ready', 'delivered'];

const T = {
  sq: {
    signIn: 'Hyr në llogari',
    signUp: 'Krijo llogari',
    email: 'Email',
    password: 'Fjalëkalimi',
    password2: 'Përsërit fjalëkalimin',
    name: 'Emri dhe mbiemri',
    useSuggested: 'Përdor këtë',
    emailSuggested: 'Propozuar nga emri juaj:',
    noAccount: 'Nuk kesh llogari?',
    haveAccount: 'Ke llogari?',
    forgot: 'Harruat fjalëkalimin?',
    or: 'ose',
    google: 'Vazhdo me Google',
    signOut: 'Shkëputu',
    myOrders: 'Porositë e mia',
    myAccount: 'Llogaria ime',
    noOrders: 'Nuk keni porosi ende.',
    noOrdersHelp: 'Kur të porositni, porosia shfaqet këtu dhe mund ta ndiqni hap pas hapi.',
    startShopping: 'Shiko produktet',
    orderNumber: 'Numri i porosisë',
    date: 'Data',
    total: 'Totali',
    status: 'Statusi',
    products: 'Produktet',
    openOrder: 'Shiko porosinë',
    backToOrders: 'Kthehu te porositë',
    accountCreated: 'Llogaria u krijua. Mirë se vini!',
    signedIn: 'U regjistruat me sukses.',
    signedOut: 'U shkëputët nga llogaria.',
    resetSent: 'Nëse ky email ekziston, ju dërguam një link për të rivendosur fjalëkalimin.',
    resetTitle: 'Rivendos fjalëkalimin',
    resetIntro: 'Shkruani emailin tuaj dhe ju dërgojmë një link.',
    newPassword: 'Fjalëkalimi i ri',
    save: 'Ruaj',
    passwordChanged: 'Fjalëkalimi u ndryshua. Hyni përsëri.',
    yourDetails: 'Të dhënat tuaja',
    deliveryAddress: 'Adresa e transportit',
    pickup: 'Marrje në dyqan',
    payment: 'Pagesa',
    cash: 'Paguaj me para në dorë',
    timeline: 'Ecuria e porosisë',
    required: 'Ky email është i nevojshëm për porositë.',
    accountWhy: 'Llogaria mban historikun e porosive tuaja dhe ju njofton me email kur porosia niset dhe kur dorëzohet.',
    passwordHint: 'Së paku 8 shkronja.',
    emailOrderNote: 'Porosia ruhet edhe pa llogari, por atëherë historikun e shihni vetëm me linkun e porosisë.',
  },
  en: {
    signIn: 'Sign in',
    signUp: 'Create an account',
    email: 'Email',
    password: 'Password',
    password2: 'Repeat password',
    name: 'Full name',
    useSuggested: 'Use this',
    emailSuggested: 'Suggested from your name:',
    noAccount: 'No account yet?',
    haveAccount: 'Already have an account?',
    forgot: 'Forgot your password?',
    or: 'or',
    google: 'Continue with Google',
    signOut: 'Sign out',
    myOrders: 'My orders',
    myAccount: 'My account',
    noOrders: 'No orders yet.',
    noOrdersHelp: 'Once you order, it appears here and you can follow it step by step.',
    startShopping: 'Browse products',
    orderNumber: 'Order number',
    date: 'Date',
    total: 'Total',
    status: 'Status',
    products: 'Products',
    openOrder: 'View order',
    backToOrders: 'Back to orders',
    accountCreated: 'Account created. Welcome!',
    signedIn: 'You are signed in.',
    signedOut: 'You have been signed out.',
    resetSent: 'If that email exists, we sent a link to reset the password.',
    resetTitle: 'Reset your password',
    resetIntro: 'Enter your email and we will send you a link.',
    newPassword: 'New password',
    save: 'Save',
    passwordChanged: 'Password changed. Please sign in again.',
    yourDetails: 'Your details',
    deliveryAddress: 'Delivery address',
    pickup: 'Collect in shop',
    payment: 'Payment',
    cash: 'Cash on delivery',
    timeline: 'Order progress',
    required: 'This email is how we reach you about an order.',
    accountWhy: 'An account keeps your order history and emails you when an order ships and when it arrives.',
    passwordHint: 'At least 8 characters.',
    emailOrderNote: 'An order is saved without an account too, but then the history lives at the order link only.',
  },
  de: {
    signIn: 'Anmelden',
    signUp: 'Konto erstellen',
    email: 'E-Mail',
    password: 'Passwort',
    password2: 'Passwort wiederholen',
    name: 'Vor- und Nachname',
    useSuggested: 'Übernehmen',
    emailSuggested: 'Aus Ihrem Namen vorgeschlagen:',
    noAccount: 'Noch kein Konto?',
    haveAccount: 'Sie haben schon ein Konto?',
    forgot: 'Passwort vergessen?',
    or: 'oder',
    google: 'Mit Google fortfahren',
    signOut: 'Abmelden',
    myOrders: 'Meine Bestellungen',
    myAccount: 'Mein Konto',
    noOrders: 'Noch keine Bestellungen.',
    noOrdersHelp: 'Sobald Sie bestellen, erscheint sie hier und Sie können sie Schritt für Schritt verfolgen.',
    startShopping: 'Produkte ansehen',
    orderNumber: 'Bestellnummer',
    date: 'Datum',
    total: 'Summe',
    status: 'Status',
    products: 'Produkte',
    openOrder: 'Bestellung ansehen',
    backToOrders: 'Zurück zu den Bestellungen',
    accountCreated: 'Konto erstellt. Willkommen!',
    signedIn: 'Sie sind angemeldet.',
    signedOut: 'Sie wurden abgemeldet.',
    resetSent: 'Wenn diese E-Mail existiert, haben wir einen Link zum Zurücksetzen gesendet.',
    resetTitle: 'Passwort zurücksetzen',
    resetIntro: 'Geben Sie Ihre E-Mail ein und wir senden Ihnen einen Link.',
    newPassword: 'Neues Passwort',
    save: 'Speichern',
    passwordChanged: 'Passwort geändert. Bitte melden Sie sich erneut an.',
    yourDetails: 'Ihre Daten',
    deliveryAddress: 'Lieferadresse',
    pickup: 'Abholung im Geschäft',
    payment: 'Zahlung',
    cash: 'Barzahlung bei Lieferung',
    timeline: 'Bestellverlauf',
    required: 'Über diese E-Mail erreichen wir Sie zu einer Bestellung.',
    accountWhy: 'Ein Konto speichert Ihren Bestellverlauf und benachrichtigt Sie per E-Mail bei Versand und Zustellung.',
    passwordHint: 'Mindestens 8 Zeichen.',
    emailOrderNote: 'Eine Bestellung wird auch ohne Konto gespeichert, dann liegt der Verlauf aber nur am Bestelllink.',
  },
};

function copy(locale) {
  return T[locale] || T.sq;
}

/** Shared page frame for the account pages. */
function frame({ title, subtitle, body }) {
  return html`
    <section class="section account-section">
      <div class="container narrow">
        ${subtitle ? html`<p class="kicker">${subtitle}</p>` : ''}
        <h1 class="page-title">${title}</h1>
        ${body}
      </div>
    </section>
  `;
}

/** The Google button, rendered only when the flow can actually complete. */
function googleButton({ locale, next = '', enabled = false }) {
  if (!enabled) return '';
  const t = copy(locale);
  const query = next ? `?next=${encodeURIComponent(next)}` : '';
  return html`
    <a class="btn btn-block btn-google" href="/llogaria/google${raw(query)}">
      ${raw('<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>')}
      <span>${t.google}</span>
    </a>
  `;
}

/* ------------------------------------------------------------------ sign in */

function signIn({ locale, csrf = '', error = null, notice = null, email = '', next = '', googleReady = false }) {
  const t = copy(locale);
  const suffix = langSuffix(locale);
  return frame({
    title: t.signIn,
    body: html`
      ${error ? html`<div class="alert alert-err" role="alert">${error}</div>` : ''}
      ${notice ? html`<div class="alert alert-ok" role="status">${notice}</div>` : ''}

      <div class="account-card panel">
        <form method="post" action="/llogaria/hyr${suffix}" class="form-grid">
          <input type="hidden" name="_csrf" value="${csrf}">
          ${next ? html`<input type="hidden" name="next" value="${next}">` : ''}

          <label class="field">
            <span>${t.email}</span>
            <input type="email" name="email" required autocomplete="email" value="${email}" inputmode="email">
          </label>

          <label class="field">
            <span>${t.password}</span>
            <input type="password" name="password" required autocomplete="current-password">
          </label>

          <button class="btn btn-lg btn-block" type="submit">${t.signIn}</button>
        </form>

        ${raw('<div class="account-or">')}<span>${t.or}</span>${raw('</div>')}
        ${googleButton({ locale, next, enabled: googleReady })}

        <div class="account-links">
          <a href="/llogaria/harruar${suffix}">${t.forgot}</a>
          <span>${t.noAccount} <a href="/llogaria/regjistrohu${suffix}">${t.signUp}</a></span>
        </div>
      </div>
    `,
  });
}

/* ----------------------------------------------------------------- sign up */

function signUp({ locale, csrf = '', error = null, values = {}, next = '', googleReady = false }) {
  const t = copy(locale);
  const suffix = langSuffix(locale);
  /* The domain offered in the suggestion. gmail.com is what most people here
     actually use; the visitor can type any address instead. */
  const suggestDomain = 'gmail.com';
  /* `suffix` is used by the links in this form. */
  return frame({
    title: t.signUp,
    subtitle: t.accountWhy,
    body: html`
      ${error ? html`<div class="alert alert-err" role="alert">${error}</div>` : ''}

      <div class="account-card panel">
        <form method="post" action="/llogaria/regjistrohu${suffix}" class="form-grid">
          <input type="hidden" name="_csrf" value="${csrf}">
          ${next ? html`<input type="hidden" name="next" value="${next}">` : ''}

          <label class="field">
            <span>${t.name}</span>
            <input type="text" name="name" autocomplete="name" value="${values.name || ''}" maxlength="80"
                   data-email-from-name>
          </label>

          ${/* Gmail-style convenience: as the name is typed, an address is
               proposed from it. It is only ever a suggestion — the field stays
               editable, and nothing is submitted that the visitor did not see
               and could not change. */ ''}
          <label class="field">
            <span>${t.email}</span>
            <span class="email-suggest">
              <input type="email" name="email" required autocomplete="email" value="${values.email || ''}"
                     inputmode="email" data-email-input data-email-suggest="${suggestDomain}">
              <button class="btn btn-sm btn-ghost" type="button" data-email-use hidden>
                ${t.useSuggested}
              </button>
            </span>
            <small class="hint" data-email-hint data-email-hint-label="${t.emailSuggested}" hidden></small>
          </label>

          <label class="field">
            <span>${t.password}</span>
            <input type="password" name="password" required autocomplete="new-password" minlength="8">
            <small class="hint">${t.passwordHint}</small>
          </label>

          <label class="field">
            <span>${t.password2}</span>
            <input type="password" name="password2" required autocomplete="new-password" minlength="8">
          </label>

          <button class="btn btn-lg btn-block" type="submit">${t.signUp}</button>
        </form>

        ${raw('<div class="account-or">')}<span>${t.or}</span>${raw('</div>')}
        ${googleButton({ locale, next, enabled: googleReady })}

        <div class="account-links">
          <span>${t.haveAccount} <a href="/llogaria/hyr${suffix}">${t.signIn}</a></span>
        </div>
        <p class="tiny muted mt-10">${t.emailOrderNote}</p>
      </div>
    `,
  });
}

/* -------------------------------------------------------------- order history */

/** The four-step bar, from the same idea as the email. */
function timeline(order, locale) {
  const statusCopy = STATUS_COPY[locale] || STATUS_COPY.sq;
  const reached = order.status === 'cancelled' ? -1 : STEPS.indexOf(order.status);
  const cancelled = order.status === 'cancelled';

  return html`
    <div class="order-timeline ${cancelled ? 'is-cancelled' : ''}">
      <ol>
        ${STEPS.map((step, i) => {
          /* The last step is not "in progress" — once it is reached the order is
             finished, and a pulsing dot on a delivered parcel reads as if
             something is still pending. */
          const finished = reached === STEPS.length - 1;
          const state = cancelled
            ? 'off'
            : i < reached || (finished && i === reached)
            ? 'done'
            : i === reached
            ? 'current'
            : 'todo';
          return html`<li class="step-${state}">
            <span class="dot" aria-hidden="true"></span>
            <span class="label">${statusCopy[step] || step}</span>
          </li>`;
        })}
      </ol>
      ${cancelled
        ? html`<p class="alert alert-err mt-10">${statusCopy.cancelled}</p>`
        : ''}
    </div>
  `;
}

function account({ locale, csrf = '', customer, orders, notice = null }) {
  const t = copy(locale);
  const suffix = langSuffix(locale);
  const statusCopy = STATUS_COPY[locale] || STATUS_COPY.sq;

  return frame({
    title: t.myAccount,
    subtitle: customer.email,
    body: html`
      ${notice ? html`<div class="alert alert-ok" role="status">${notice}</div>` : ''}

      <div class="account-head">
        <div>
          <b>${customer.name || customer.email}</b>
          <span class="muted small">${customer.email}</span>
        </div>
        <form method="post" action="/llogaria/dil${suffix}">
          <input type="hidden" name="_csrf" value="${csrf}">
          <button class="btn btn-sm btn-ghost" type="submit">${t.signOut}</button>
        </form>
      </div>

      <h2 class="section-subtitle">${t.myOrders}</h2>

      ${orders.length
        ? html`
          <div class="order-list">
            ${orders.map(
              (order) => html`
                <a class="order-row" href="/llogaria/porosia/${order.id}${suffix}">
                  <div class="order-row-main">
                    <b>${order.number}</b>
                    <span class="muted small">${new Date(order.createdAt).toLocaleDateString(locale === 'de' ? 'de-DE' : locale === 'en' ? 'en-GB' : 'sq-AL')}</span>
                    <span class="tag ${order.status === 'delivered' ? 'tag-ok' : order.status === 'cancelled' ? 'tag-err' : 'tag-brand'}">
                      ${statusCopy[order.status] || order.status}
                    </span>
                  </div>
                  <div class="order-row-side">
                    <span>${(order.lines || []).length === 1 ? (order.lines[0] || {}).name : `${(order.lines || []).length} ${t.products.toLowerCase()}`}</span>
                    <b>${formatPrice(order.subtotal, 'EUR')}</b>
                    ${raw(icon('arrowRight', { size: 16 }))}
                  </div>
                </a>`
            )}
          </div>`
        : html`
          <div class="empty-state">
            <div class="empty-mark">${raw(icon('box', { size: 34, stroke: 1.3 }))}</div>
            <p><b>${t.noOrders}</b></p>
            <p class="muted small">${t.noOrdersHelp}</p>
            <a class="btn" href="/produkte${suffix}">${t.startShopping}</a>
          </div>`}
    `,
  });
}

function orderDetail({ locale, order }) {
  const t = copy(locale);
  const suffix = langSuffix(locale);
  const statusCopy = STATUS_COPY[locale] || STATUS_COPY.sq;
  const lines = order.lines || [];

  return frame({
    title: `${t.orderNumber} ${order.number}`,
    body: html`
      <p class="mt-10"><a href="/llogaria${suffix}">← ${t.backToOrders}</a></p>

      ${timeline(order, locale)}

      <div class="panel mt-16">
        <div class="panel-title">${t.timeline}</div>
        <ul class="order-history">
          ${(order.history || []).map(
            (entry) => html`
              <li>
                <span class="dot" aria-hidden="true"></span>
                <b>${statusCopy[entry.status] || entry.status}</b>
                <span class="muted small">
                  ${new Date(entry.at).toLocaleString(locale === 'de' ? 'de-DE' : locale === 'en' ? 'en-GB' : 'sq-AL')}
                </span>
              </li>`
          )}
        </ul>
      </div>

      <div class="panel mt-16">
        <div class="panel-title">${t.products}</div>
        <table class="order-table">
          <tbody>
            ${lines.map(
              (line) => html`
                <tr>
                  <td>${line.name} <span class="muted">× ${line.qty}</span></td>
                  <td class="ta-right">${formatPrice(line.total, 'EUR')}</td>
                </tr>`
            )}
            <tr class="order-table-total">
              <td>${t.total}</td>
              <td class="ta-right">${formatPrice(order.subtotal, 'EUR')}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="panel mt-16">
        <div class="panel-title">${t.yourDetails}</div>
        <p class="small">
          <b>${order.name || ''}</b><br>
          ${order.phone ? html`${order.phone}<br>` : ''}
          ${order.email ? html`${order.email}<br>` : ''}
        </p>
        <p class="small muted">
          ${order.fulfilment === 'delivery'
            ? html`<b>${t.deliveryAddress}:</b> ${order.address}${order.city ? `, ${order.city}` : ''}`
            : html`<b>${t.pickup}</b>`}
        </p>
        <p class="small muted"><b>${t.payment}:</b> ${t.cash}</p>
      </div>
    `,
  });
}

/* ------------------------------------------------------------- password reset */

function forgotPassword({ locale, csrf = '', error = null, notice = null }) {
  const t = copy(locale);
  const suffix = langSuffix(locale);
  return frame({
    title: t.resetTitle,
    subtitle: t.resetIntro,
    body: html`
      ${error ? html`<div class="alert alert-err" role="alert">${error}</div>` : ''}
      ${notice ? html`<div class="alert alert-ok" role="status">${notice}</div>` : ''}
      <div class="account-card panel">
        <form method="post" action="/llogaria/harruar${suffix}" class="form-grid">
          <input type="hidden" name="_csrf" value="${csrf}">
          <label class="field">
            <span>${t.email}</span>
            <input type="email" name="email" required autocomplete="email" inputmode="email">
          </label>
          <button class="btn btn-lg btn-block" type="submit">${t.resetTitle}</button>
        </form>
        <div class="account-links">
          <a href="/llogaria/hyr${suffix}">← ${t.signIn}</a>
        </div>
      </div>
    `,
  });
}

function resetPassword({ locale, csrf = '', token, error = null }) {
  const t = copy(locale);
  const suffix = langSuffix(locale);
  return frame({
    title: t.resetTitle,
    body: html`
      ${error ? html`<div class="alert alert-err" role="alert">${error}</div>` : ''}
      <div class="account-card panel">
        <form method="post" action="/llogaria/rikthe/${encodeURIComponent(token)}${suffix}" class="form-grid">
          <input type="hidden" name="_csrf" value="${csrf}">
          <label class="field">
            <span>${t.newPassword}</span>
            <input type="password" name="password" required autocomplete="new-password" minlength="8">
            <small class="hint">${t.passwordHint}</small>
          </label>
          <label class="field">
            <span>${t.password2}</span>
            <input type="password" name="password2" required autocomplete="new-password" minlength="8">
          </label>
          <button class="btn btn-lg btn-block" type="submit">${t.save}</button>
        </form>
      </div>
    `,
  });
}

module.exports = {
  STATUS_COPY,
  STEPS,
  copy,
  signIn,
  signUp,
  account,
  orderDetail,
  forgotPassword,
  resetPassword,
  googleButton,
  timeline,
};
