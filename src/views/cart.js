'use strict';

/**
 * Cart and checkout.
 *
 * Both pages are rendered on the server from the same data the visitor sees in
 * the header. The cart itself lives in the browser's localStorage — there is no
 * anonymous session to hold it on the server, and a cart is not something worth
 * creating a session for.
 *
 * That means the browser can lie about what is in the cart. It does not matter:
 * `store.createOrder` re-reads every price from the catalogue and ignores
 * whatever the page claims. The cart is a convenience, the server is the record.
 */

const { html, raw, formatPrice } = require('./helpers');
const { icon } = require('./icons');

const t = (locale, key) => {
  // Lazily required to avoid a cycle: i18n pulls in the locale list only.
  const i18n = require('../i18n');
  return i18n.t(locale, key);
};

function langSuffix(locale) {
  return locale === 'sq' ? '' : `?lang=${locale}`;
}

/* ------------------------------------------------------------------- cart */

/**
 * The cart page.
 *
 * Rendered with no items at all: the browser fills the list from localStorage as
 * soon as the script runs. Shipping an empty shell keeps the page cacheable and
 * avoids the confusing moment where a cached cart shows someone else's items.
 * The empty state is in the markup, hidden, and toggled by the same script.
 */
function cart({ locale }) {
  const suffix = langSuffix(locale);
  return html`
    <section class="section">
      <div class="container">
        <nav class="crumbs" aria-label="breadcrumb">
          <a href="/${suffix}">${t(locale, 'nav.home')}</a>
          <span aria-hidden="true">/</span>
          <span>${t(locale, 'cart.title')}</span>
        </nav>

        <h1 class="page-title">${t(locale, 'cart.title')}</h1>

        <div class="cart-layout" data-cart-root>
          <div class="cart-main">
            <div class="cart-empty panel" data-cart-empty hidden>
              ${raw(icon('cart', { size: 30 }))}
              <p class="muted">${t(locale, 'cart.empty')}</p>
              <a class="btn" href="/produkte${suffix}">${t(locale, 'cart.keepShopping')}</a>
            </div>

            ${/* Shown only when a saved line could not be checked against the
                 live catalogue: the line is still there, but its price is the
                 last one the visitor saw, not a quote. */ ''}
            <p class="cart-stale-note tiny muted" data-cart-stale hidden>
              ${locale === 'de'
                ? 'Einige Preise konnten nicht bestätigt werden. Wir prüfen sie bei Ihrer Bestellung.'
                : locale === 'en'
                ? 'Some prices could not be confirmed. We will check them with your order.'
                : 'Disa çmime nuk u konfirmuan. I kontrollojmë me porosinë tuaj.'}
            </p>

            <ul class="cart-lines" data-cart-lines hidden></ul>
          </div>

          <aside class="cart-summary panel" data-cart-summary hidden>
            <div class="panel-title">${t(locale, 'cart.summary')}</div>
            <dl class="cart-totals">
              <div><dt>${t(locale, 'cart.items')}</dt><dd data-cart-count-label>0</dd></div>
              <div><dt>${t(locale, 'cart.subtotal')}</dt><dd data-cart-subtotal>€0</dd></div>
              <div class="cart-total-row"><dt>${t(locale, 'cart.total')}</dt><dd data-cart-total>€0</dd></div>
            </dl>
            <p class="tiny muted">${t(locale, 'cart.finalNote')}</p>
            <a class="btn btn-lg btn-block" href="/porosit${suffix}" data-cart-checkout>
              ${t(locale, 'cart.checkout')} ${raw(icon('arrowRight', { size: 17 }))}
            </a>
            <a class="btn btn-ghost btn-block" href="/produkte${suffix}">${t(locale, 'cart.keepShopping')}</a>
          </aside>
        </div>
      </div>
    </section>
  `;
}

/* --------------------------------------------------------------- checkout */

/**
 * The checkout page.
 *
 * A plain form: no payment fields, because this shop confirms orders by phone.
 * The lines are re-rendered from localStorage by the script so the visitor can
 * see what they are about to order, and the form posts only ids and quantities.
 * Names and prices travel back from the server.
 */
function checkout({ locale, branches, error = null, shopper = null, csrf = '' }) {
  const suffix = langSuffix(locale);

  return html`
    <section class="section">
      <div class="container">
        <nav class="crumbs" aria-label="breadcrumb">
          <a href="/shporta${suffix}">${t(locale, 'cart.title')}</a>
          <span aria-hidden="true">/</span>
          <span>${t(locale, 'checkout.title')}</span>
        </nav>

        <h1 class="page-title">${t(locale, 'checkout.title')}</h1>

        ${error ? html`<div class="alert alert-err" role="alert">${error}</div>` : ''}

        <form class="checkout-layout" method="post" action="/porosit${suffix}" data-checkout-form>
          <input type="hidden" name="_csrf" value="${csrf}">
          <div class="checkout-main">
            <div class="panel">
              <div class="panel-title">${t(locale, 'checkout.yourDetails')}</div>

              <label class="field">
                <span>${t(locale, 'checkout.name')} *</span>
                <input class="input" type="text" name="name" required maxlength="80" autocomplete="name"
                       value="${shopper ? shopper.name || '' : ''}">
              </label>

              <label class="field">
                <span>${t(locale, 'checkout.phone')} *</span>
                <input class="input" type="tel" name="phone" required maxlength="40"
                       autocomplete="tel" inputmode="tel" placeholder="+383 4X XXX XXX">
                <span class="field-hint">${t(locale, 'checkout.phoneHint')}</span>
              </label>

              ${/* Required because it is the address the four order emails go to.
                   A shop that takes an email address but never uses it is not
                   collecting it, it is collecting an excuse. */ ''}
              <label class="field">
                <span>${t(locale, 'checkout.email')} *</span>
                <input class="input" type="email" name="email" maxlength="120" autocomplete="email"
                       required value="${shopper ? shopper.email || '' : ''}">
                <span class="field-hint">${locale === 'de'
                  ? 'Hierhin senden wir Bestellbestätigung, Versand und Rechnung.'
                  : locale === 'en'
                  ? 'We send the order confirmation, shipping notice and receipt here.'
                  : 'Këtu dërgojmë konfirmimin, njoftimin e nisjes dhe faturën.'}</span>
              </label>
            </div>

            <div class="panel">
              <div class="panel-title">${t(locale, 'checkout.howToGet')}</div>

              <div class="fulfilment-choices">
                <label class="choice">
                  <input type="radio" name="fulfilment" value="pickup" checked data-fulfilment>
                  <span class="choice-body">
                    <b>${t(locale, 'checkout.pickup')}</b>
                    <span class="tiny muted">${t(locale, 'checkout.pickupNote')}</span>
                  </span>
                </label>
                <label class="choice">
                  <input type="radio" name="fulfilment" value="delivery" data-fulfilment>
                  <span class="choice-body">
                    <b>${t(locale, 'checkout.delivery')}</b>
                    <span class="tiny muted">${t(locale, 'checkout.deliveryNote')}</span>
                  </span>
                </label>
              </div>

              <div class="pickup-picker" data-pickup-only>
                ${branches && branches.length
                  ? html`
                    <label class="field">
                      <span>${t(locale, 'checkout.branch')}</span>
                      <select class="input" name="branch">
                        ${branches.map(
                          (b) => html`<option value="${b.name}">${b.name} — ${b.address || ''}</option>`
                        )}
                      </select>
                    </label>`
                  : ''}
              </div>

              <div class="delivery-fields" data-delivery-only hidden>
                <label class="field">
                  <span>${t(locale, 'checkout.address')} *</span>
                  <input class="input" type="text" name="address" maxlength="200" autocomplete="street-address">
                </label>
                <label class="field">
                  <span>${t(locale, 'checkout.city')}</span>
                  <input class="input" type="text" name="city" maxlength="80" autocomplete="address-level2">
                </label>
              </div>

              <label class="field">
                <span>${t(locale, 'checkout.note')}</span>
                <textarea class="input" name="note" rows="3" maxlength="1000"></textarea>
              </label>
            </div>
          </div>

          <aside class="checkout-summary panel">
            <div class="panel-title">${t(locale, 'cart.summary')}</div>
            <ul class="cart-lines cart-lines-compact" data-checkout-lines></ul>
            <dl class="cart-totals">
              <div class="cart-total-row"><dt>${t(locale, 'cart.total')}</dt><dd data-checkout-total>€0</dd></div>
            </dl>
            <p class="tiny muted">${t(locale, 'cart.finalNote')}</p>
            <button class="btn btn-lg btn-block" type="submit" data-checkout-submit>
              ${t(locale, 'checkout.place')}
            </button>
            <p class="tiny muted">${t(locale, 'checkout.confirmNote')}</p>
          </aside>

          <input type="hidden" name="lines" value="" data-checkout-lines-input>
        </form>
      </div>
    </section>
  `;
}

/* ------------------------------------------------------ order confirmation */

function orderPlaced({ locale, order }) {
  const suffix = langSuffix(locale);
  return html`
    <section class="section">
      <div class="container narrow">
        <div class="panel order-placed">
          <span class="order-check">${raw(icon('check', { size: 30 }))}</span>
          <h1 class="page-title">${t(locale, 'order.thanks')}</h1>
          <p class="muted">${t(locale, 'order.received')}</p>

          <div class="order-number">
            <span class="tiny muted">${t(locale, 'order.number')}</span>
            <b>${order.number}</b>
          </div>

          <table class="order-table">
            <tbody>
              ${order.lines.map(
                (line) => html`
                  <tr>
                    <td>${line.name} <span class="muted">× ${line.qty}</span></td>
                    <td class="ta-right">${formatPrice(line.total, 'EUR')}</td>
                  </tr>`
              )}
              <tr class="order-table-total">
                <td>${t(locale, 'cart.total')}</td>
                <td class="ta-right">${formatPrice(order.subtotal, 'EUR')}</td>
              </tr>
            </tbody>
          </table>

          <p class="muted">${t(locale, 'order.callYou')}</p>
          <div class="detail-actions">
            <a class="btn" href="/${suffix}">${t(locale, 'nav.home')}</a>
            <a class="btn btn-ghost" href="/produkte${suffix}">${t(locale, 'cart.keepShopping')}</a>
          </div>
        </div>
      </div>
    </section>
  `;
}

module.exports = { cart, checkout, orderPlaced };
