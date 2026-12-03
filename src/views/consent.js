'use strict';

/**
 * Cookie consent, and the nearest-branch helper.
 *
 * The two are deliberately separate and both optional:
 *
 *   - The consent notice explains in plain words what this site stores. It is
 *     not a dark pattern: there is no pre-ticked box, no "reject" that is
 *     hidden behind three clicks, and nothing stops working if the visitor says
 *     no. A shop that blocks its own customers until they agree is not asking
 *     for consent, it is extracting it.
 *
 *   - The branch helper asks for a location only when the visitor presses the
 *     button. Nothing on the site — no product, no cart, no order — depends on
 *     the answer. Location is a convenience, never a condition.
 *
 * Both are rendered server-side and filled in by the small script in site.js.
 * With no JavaScript they simply do not appear, and the site works as before.
 */

const { html, raw } = require('./helpers');


/**
 * What the site actually stores, so the notice can be honest rather than
 * generic. If this list grows, the notice grows with it.
 */
const STORED_ITEMS = {
  sq: [
    ['sharritech_sid', 'Vetëm për hyrjen në admin. Vizitorët nuk e marrin.'],
    ['sharritech_dev', 'Kujton pajisjen tuaj të besuar, vetëm nëse hyni në admin.'],
    ['sharritech.cart.v1', 'Shporta juaj, që të mos humbasë kur rifreskoni faqen.'],
    ['sharritech.lang', 'Gjuha që zgjodhët, që të mos e zgjidhni përsëri.'],
  ],
  en: [
    ['sharritech_sid', 'Sign-in only. Shoppers never receive one.'],
    ['sharritech_dev', 'Remembers your trusted device, only if you sign in to the admin.'],
    ['sharritech.cart.v1', 'Your cart, so it survives a page reload.'],
    ['sharritech.lang', 'The language you picked, so you do not pick it again.'],
  ],
  de: [
    ['sharritech_sid', 'Nur für die Anmeldung. Kundinnen und Kunden erhalten keins.'],
    ['sharritech_dev', 'Merkt sich Ihr vertrauenswürdiges Gerät, nur bei der Admin-Anmeldung.'],
    ['sharritech.cart.v1', 'Ihr Warenkorb, damit er einen Neuladen übersteht.'],
    ['sharritech.lang', 'Die gewählte Sprache, damit Sie sie nicht erneut wählen.'],
  ],
};

const COPY = {
  sq: {
    title: 'Cookies në këtë faqe',
    intro:
      'Përdorim vetëm atë që është e nevojshme që faqja të punojë. Pa reklama, pa gjurmim, pa shitje të dhënash.',
    accept: 'Në rregull',
    essential: 'Vetëm të nevojshmet',
    details: 'Çfarë ruajmë saktësisht',
    scope: 'Këto qëndrojnë në pajisjen tuaj. Nuk dërgohen askund tjetër.',
    saved: 'Zgjedhja u ruajt.',
    later: 'Më vonë',
    laterNote: 'Pyetemi përsëri herën tjetër. Asgjë nuk ndryshon deri atëherë.',
  },
  en: {
    title: 'Cookies on this site',
    intro:
      'We use only what the site needs to work. No advertising, no tracking, no selling data.',
    accept: 'That is fine',
    essential: 'Only what is needed',
    details: 'What we store, exactly',
    scope: 'These stay on your device. They are not sent anywhere else.',
    saved: 'Your choice was saved.',
    later: 'Later',
    laterNote: 'We will ask again next time. Nothing changes until then.',
  },
  de: {
    title: 'Cookies auf dieser Seite',
    intro:
      'Wir nutzen nur, was die Seite zum Funktionieren braucht. Keine Werbung, kein Tracking, kein Datenverkauf.',
    accept: 'In Ordnung',
    essential: 'Nur das Nötigste',
    details: 'Was wir genau speichern',
    scope: 'Diese bleiben auf Ihrem Gerät. Sie werden nirgendwohin gesendet.',
    saved: 'Ihre Wahl wurde gespeichert.',
    later: 'Später',
    laterNote: 'Wir fragen beim nächsten Besuch erneut. Bis dahin ändert sich nichts.',
  },
};

/** The consent banner. Rendered only when the admin has it switched on. */
function cookieNotice({ locale = 'sq' } = {}) {
  const copy = COPY[locale] || COPY.sq;
  const items = STORED_ITEMS[locale] || STORED_ITEMS.sq;
  return html`
    <div class="cookie-notice" data-cookie-notice hidden role="region"
         aria-label="${copy.title}">
      <div class="cookie-inner">
        <div class="cookie-text">
          <b>${copy.title}</b>
          <p class="small">${copy.intro}</p>
          <details class="cookie-details">
            <summary>${copy.details}</summary>
            <ul class="cookie-list">
              ${items.map(
                ([name, what]) => html`<li><code>${name}</code> — ${what}</li>`
              )}
            </ul>
            <p class="tiny muted">${copy.scope}</p>
          </details>
        </div>
        <div class="cookie-actions">
          <button class="btn btn-sm" type="button" data-cookie-accept>${copy.accept}</button>
          <button class="btn btn-sm btn-ghost" type="button" data-cookie-essential>
            ${copy.essential}
          </button>
          <button class="btn btn-sm btn-quiet" type="button" data-cookie-later
                  title="${copy.laterNote}">${copy.later}</button>
        </div>
      </div>
    </div>`;
}

/**
 * The nearest-branch helper.
 *
 * One button, and the location prompt appears only when it is pressed. The
 * result is a suggestion with a link — never a redirect, never a refusal, and
 * never a reason to ask again.
 */
function branchHelper({ locale = 'sq', locations = [] } = {}) {
  const list = (locations || []).filter((loc) => loc && (loc.name || loc.address));
  if (!list.length) return '';

  const copy = {
    sq: {
      button: 'Dega më e afërt',
      asking: 'Po kërkojmë degën më të afërt…',
      denied: 'Nuk e morëm vendndodhjen. Dega më e afërt:',
      note: 'Vendndodhja përdoret vetëm në këtë pajisje për të zgjedhur degën. Nuk ruhet.',
      nearest: 'Më e afërta:',
      all: 'Çdo degë:',
    },
    en: {
      button: 'Nearest branch',
      asking: 'Looking for the nearest branch…',
      denied: 'We did not get your location. Nearest branch:',
      note: 'Your location is used on this device only, to pick a branch. It is not stored.',
      nearest: 'Nearest:',
      all: 'Every branch:',
    },
    de: {
      button: 'Nächste Filiale',
      asking: 'Wir suchen die nächste Filiale…',
      denied: 'Wir haben Ihren Standort nicht erhalten. Nächste Filiale:',
      note: 'Ihr Standort wird nur auf diesem Gerät verwendet, um eine Filiale zu wählen. Er wird nicht gespeichert.',
      nearest: 'Am nächsten:',
      all: 'Alle Filialen:',
    },
  }[locale] || null;

  const text = copy || {
    button: 'Dega më e afërt',
    asking: '…',
    denied: '',
    note: '',
    nearest: '',
    all: '',
  };

  /* The coordinates travel in data attributes, so the script never has to fetch
     a second endpoint and no branch lookup leaves the page. */
  return html`
    <div class="branch-helper" data-branch-helper
         data-label-nearest="${text.nearest}"
         data-label-denied="${text.denied}"
         data-label-all="${text.all}"
         data-label-asking="${text.asking}">
      <button class="btn btn-ghost btn-sm" type="button" data-branch-find>
        ${raw('<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 21s7-6.4 7-11a7 7 0 1 0-14 0c0 4.6 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>')}
        ${text.button}
      </button>
      <div class="branch-result" data-branch-result hidden></div>
      <p class="tiny muted branch-note">${text.note}</p>
      <ul class="branch-points" hidden>
        ${(locations || [])
          .filter((loc) => loc && loc.lat !== undefined && loc.lat !== null)
          .map(
            (loc) => html`
              <li data-branch-point data-lat="${loc.lat}" data-lng="${loc.lng}"
                  data-name="${loc.name || ''}" data-address="${loc.address || ''}"></li>`
          )}
      </ul>
    </div>`;
}

module.exports = { cookieNotice, branchHelper, STORED_ITEMS, COPY };
