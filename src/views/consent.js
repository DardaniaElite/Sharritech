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
    title: 'Ne përdorim cookie-t',
    intro:
      'Përdorim cookie-t për të përmirësuar shërbimin, analizat dhe funksionet. Ju mund t\'i menaxhoni preferencat tuaja.',
    accept: 'Prano të gjitha',
    preferences: 'Preferenca',
    reject: 'Refuzo',
    saved: 'Zgjedhja u ruajt.',
    prefsTitle: 'Preferencat e cookie-ve',
    necessary: 'Cookie-t e nevojshme',
    necessaryText: 'Këto cookie-t janë të domosdoshme për funksionimin e faqes.',
    analytics: 'Cookie-t e analizave',
    analyticsText: 'Përdorim këto cookie-t për të përmirësuar shërbimin.',
    marketing: 'Cookie-t e marketingut',
    marketingText: 'Përdorim këto cookie-t për reklama të përshtatura.',
    functional: 'Cookie-t funksionale',
    functionalText: 'Përdorim këto cookie-t për funksione shtesë.',
    details: 'Çfarë ruajmë saktësisht',
    scope: 'Këto qëndrojnë në pajisjen tuaj. Nuk dërgohen askund tjetër.',
    later: 'Më vonë',
    laterNote: 'Pyetemi përsëri herën tjetër. Asgjë nuk ndryshon deri atëherë.',
  },
  en: {
    title: 'We use cookies',
    intro:
      'We use cookies to improve our service, analytics and functionality. You can manage your preferences.',
    accept: 'Accept all',
    preferences: 'Preferences',
    reject: 'Reject',
    saved: 'Your choice was saved.',
    prefsTitle: 'Cookie preferences',
    necessary: 'Necessary cookies',
    necessaryText: 'These cookies are required for the site to function.',
    analytics: 'Analytics cookies',
    analyticsText: 'We use these cookies to improve our service.',
    marketing: 'Marketing cookies',
    marketingText: 'We use these cookies for tailored advertising.',
    functional: 'Functional cookies',
    functionalText: 'We use these cookies for additional functionality.',
    details: 'What we store, exactly',
    scope: 'These stay on your device. They are not sent anywhere else.',
    later: 'Later',
    laterNote: 'We will ask again next time. Nothing changes until then.',
  },
  de: {
    title: 'Wir verwenden Cookies',
    intro:
      'Wir verwenden Cookies, um unseren Service, Analysen und Funktionen zu verbessern. Sie können Ihre Präferenzen verwalten.',
    accept: 'Alle akzeptieren',
    preferences: 'Präferenzen',
    reject: 'Ablehnen',
    saved: 'Ihre Wahl wurde gespeichert.',
    prefsTitle: 'Cookie-Präferenzen',
    necessary: 'Notwendige Cookies',
    necessaryText: 'Diese Cookies sind für die Funktion der Seite erforderlich.',
    analytics: 'Analyse-Cookies',
    analyticsText: 'Wir verwenden diese Cookies, um unseren Service zu verbessern.',
    marketing: 'Marketing-Cookies',
    marketingText: 'Wir verwenden diese Cookies für maßgeschneiderte Werbung.',
    functional: 'Funktionale Cookies',
    functionalText: 'Wir verwenden diese Cookies für zusätzliche Funktionen.',
    details: 'Was wir genau speichern',
    scope: 'Diese bleiben auf Ihrem Gerät. Sie werden nirgendwohin gesendet.',
    later: 'Später',
    laterNote: 'Wir fragen beim nächsten Besuch erneut. Bis dahin ändert sich nichts.',
  },
};

/** The consent popup. Rendered only when the admin has it switched on. */
function cookieNotice({ locale = 'sq' } = {}) {
  const copy = COPY[locale] || COPY.sq;
  const items = STORED_ITEMS[locale] || STORED_ITEMS.sq;
  return html`
    <div class="cookie-popup" data-cookie-notice hidden role="region"
         aria-label="${copy.title}">
      <div class="cookie-icon">
        ${raw('<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12h8M12 8v8"/></svg>')}
      </div>
      <h3>${copy.title}</h3>
      <p>${copy.intro}</p>
      <div class="cookie-actions-popup">
        <button class="btn btn-sm" type="button" data-cookie-accept>${copy.accept}</button>
        <button class="btn btn-sm btn-ghost" type="button" data-cookie-prefs>${copy.preferences}</button>
        <button class="btn btn-sm btn-quiet" type="button" data-cookie-reject>${copy.reject}</button>
      </div>
    </div>

    <div class="cookie-prefs" data-cookie-prefs hidden role="dialog"
         aria-modal="true" aria-label="${copy.prefsTitle}">
      <div class="cookie-prefs-card">
        <h3>${copy.prefsTitle}</h3>
        <div class="cookie-pref-item">
          <div class="pref-info">
            <b>${copy.necessary}</b>
            <span>${copy.necessaryText}</span>
          </div>
          <input type="checkbox" data-cookie-pref="necessary" checked disabled>
        </div>
        <div class="cookie-pref-item">
          <div class="pref-info">
            <b>${copy.analytics}</b>
            <span>${copy.analyticsText}</span>
          </div>
          <input type="checkbox" data-cookie-pref="analytics">
        </div>
        <div class="cookie-pref-item">
          <div class="pref-info">
            <b>${copy.marketing}</b>
            <span>${copy.marketingText}</span>
          </div>
          <input type="checkbox" data-cookie-pref="marketing">
        </div>
        <div class="cookie-pref-item">
          <div class="pref-info">
            <b>${copy.functional}</b>
            <span>${copy.functionalText}</span>
          </div>
          <input type="checkbox" data-cookie-pref="functional">
        </div>
        <details class="cookie-details" style="margin-top: 16px;">
          <summary>${copy.details}</summary>
          <ul class="cookie-list">
            ${items.map(
              ([name, what]) => html`<li><code>${name}</code> — ${what}</li>`
            )}
          </ul>
          <p class="tiny muted">${copy.scope}</p>
        </details>
        <div class="cookie-actions" style="margin-top: 16px;">
          <button class="btn btn-sm" type="button" data-cookie-save-prefs>${copy.accept}</button>
          <button class="btn btn-sm btn-ghost" type="button" data-cookie-close-prefs>${copy.reject}</button>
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
