'use strict';

/**
 * The courier's page.
 *
 * The person who actually hands over the fridge does not need — and must not
 * have — the admin panel. They need one screen: what is going out today, and a
 * button that says "delivered" when it has been.
 *
 * So this is a separate, deliberately small surface behind the same staff login:
 *
 *   - role `courier` or `admin` may open it; nobody else,
 *   - it shows open orders and nothing about prices, suppliers or other people's
 *     accounts,
 *   - the only write it can perform is "this order is now delivered", which is
 *     also the action that sends the customer their receipt.
 *
 * That last point is why marking delivered lives here rather than only in the
 * admin panel: the message is the point of the button, and the person with the
 * fridge is the only one who knows it arrived.
 */

const express = require('express');
const store = require('../store');
const { html, raw } = require('../views/helpers');
const { icon } = require('../views/icons');

const router = express.Router();

const STATUS_LABEL = {
  new: 'E re',
  confirmed: 'Konfirmuar',
  ready: 'Gati',
  delivered: 'Dorëzuar',
  cancelled: 'Anuluar',
};

function layoutFor({ title, user, body }) {
  return html`<!DOCTYPE html>
<html lang="sq">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>${title} — SharriTech</title>
  <link rel="stylesheet" href="/css/site.css">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <meta name="theme-color" content="#0b1120">
</head>
<body class="courier-body">
  <header class="courier-head">
    <div>
      <span class="brand-mark">ST</span>
      <b>Dorëzimi</b>
    </div>
    <div class="courier-user">
      <span class="muted small">${user.displayName || user.username}</span>
      <form method="post" action="/admin/dil">
        <button class="btn btn-sm btn-ghost" type="submit">Shkëputu</button>
      </form>
    </div>
  </header>

  <main class="courier-main">
    ${body}
  </main>
</body>
</html>`;
}

function money(value) {
  const n = Number(value) || 0;
  return `€${n % 1 === 0 ? n : n.toFixed(2)}`;
}

/** One order card. */
function orderCard(order, { canDeliver }) {
  const lines = Array.isArray(order.lines) ? order.lines : [];
  const isDelivery = order.fulfilment === 'delivery';

  return html`
    <article class="courier-card" data-order="${order.id}">
      <div class="courier-card-head">
        <div>
          <b>${order.number}</b>
          <span class="tag ${order.status === 'delivered' ? 'tag-ok' : 'tag-brand'}">
            ${STATUS_LABEL[order.status] || order.status}
          </span>
        </div>
        <b>${money(order.subtotal)}</b>
      </div>

      <div class="courier-card-body">
        <p class="courier-who">
          ${raw(icon('user', { size: 15 }))}
          <b>${order.name}</b>
        </p>
        <p class="courier-phone">
          ${raw(icon('phone', { size: 15 }))}
          <a href="tel:${String(order.phone || '').replace(/\s/g, '')}">${order.phone}</a>
        </p>
        <p class="courier-address">
          ${raw(icon('pin', { size: 15 }))}
          ${isDelivery
            ? html`${order.address}${order.city ? `, ${order.city}` : ''}`
            : html`Marrje në dyqan${order.branch ? ` — ${order.branch}` : ''}`}
        </p>

        <ul class="courier-items">
          ${lines.map((line) => html`<li>${line.name} <span class="muted">× ${line.qty}</span></li>`)}
        </ul>

        ${order.note ? html`<p class="courier-note">${order.note}</p>` : ''}

        ${canDeliver && order.status !== 'delivered'
          ? html`
            <form method="post" action="/dorezimi/${order.id}/dorezuar" class="courier-actions">
              <button class="btn btn-lg btn-block" type="submit">
                ${raw(icon('check', { size: 18 }))} Dorëzova porosinë
              </button>
              <p class="tiny muted">
                Klienti merr email me faturën sapo të shtypni këtë buton.
              </p>
            </form>`
          : ''}
      </div>
    </article>
  `;
}

router.get('/', (req, res) => {
  const user = req.user;
  const open = store.listOrders({ status: 'open' });
  const done = store
    .listOrders()
    .filter((o) => o.status === 'delivered')
    .slice(0, 10);

  const body = html`
    ${open.length === 0
      ? html`<div class="courier-empty">
          ${raw(icon('check', { size: 36, stroke: 1.3 }))}
          <p><b>Nuk ka porosi për dorëzim.</b></p>
          <p class="muted small">Kur të ketë, ato shfaqen këtu.</p>
        </div>`
      : html`
        <h1 class="courier-title">Për dorëzim (${open.length})</h1>
        <div class="courier-list">
          ${open.map((order) => orderCard(order, { canDeliver: true }))}
        </div>`}

    ${done.length
      ? html`
        <h2 class="courier-subtitle">Së fundmi të dorëzuara</h2>
        <div class="courier-list courier-list-done">
          ${done.map((order) => orderCard(order, { canDeliver: false }))}
        </div>`
      : ''}
  `;

  res.type('html').send(layoutFor({ title: 'Dorëzimi', user, body }).toString());
});

router.post('/:id/dorezuar', async (req, res, next) => {
  try {
    const order = store.getOrder(req.params.id);
    if (!order) return res.redirect(303, '/dorezimi');

    /* `setOrderStatus` is the one place that writes a status and fires the
       customer email, so the courier and the admin panel cannot drift apart. */
    const result = await store.setOrderStatus(order.id, 'delivered', {
      by: `courier:${req.user.username}`,
    });

    if (!result.ok) {
      return res.status(400).type('text').send(result.error);
    }

    return res.redirect(303, '/dorezimi');
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
