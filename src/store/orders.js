'use strict';

/**
 * Orders placed by visitors.
 *
 * The shop has no payment gateway and no shipping carrier, so an order here is
 * a *reservation*: the visitor picks what they want and how they want to get it,
 * and the shop confirms by phone. That is how the physical shop already works,
 * and pretending otherwise would mean collecting card details this codebase is
 * not equipped to protect.
 *
 * Two rules shape everything below:
 *
 *   1. Prices are never trusted from the client. The cart arrives as product
 *      ids and quantities; every price is read back from the catalogue at the
 *      moment the order is created. A tampered form can change what is ordered
 *      but never what it costs.
 *   2. An order is a record, not a state machine. Status changes are explicit
 *      and audited, so a shop owner can see who marked a delivery as done.
 */

const db = require('../db');
const security = require('../security');
const products = require('./products');

/** Orders the shop still has to act on, in the order they came in. */
const OPEN_STATUSES = ['new', 'confirmed'];

const SHIPPING = { pickup: 'pickup', delivery: 'delivery' };

/**
 * Reasonable limits. These are not security boundaries — the rate limiter is —
 * but they stop a single order from locking the process while it writes.
 */
const MAX_LINES = 40;
const MAX_QTY_PER_LINE = 20;

/**
 * Work out what an order costs and whether it can be fulfilled.
 *
 * @param {Array<{id: string, qty: number|string}>} rawLines
 * @returns {{ok: true, lines: object[], subtotal: number, count: number} |
 *           {ok: false, error: string}}
 */
function priceLines(rawLines) {
  if (!Array.isArray(rawLines) || !rawLines.length) {
    return { ok: false, error: 'Shporta është bosh.' };
  }
  if (rawLines.length > MAX_LINES) {
    return { ok: false, error: 'Shporta ka shumë artikuj.' };
  }

  const lines = [];
  const seen = new Set();

  for (const raw of rawLines) {
    const id = security.cleanText(raw && raw.id, 60);
    if (!id || seen.has(id)) continue; // a repeated id is one line, not two
    seen.add(id);

    // Fractional or negative quantities are always a mistake or an attack.
    const qty = Math.trunc(Number(raw && raw.qty));
    if (!Number.isFinite(qty) || qty < 1) {
      return { ok: false, error: 'Sasia duhet të jetë numër pozitiv.' };
    }
    if (qty > MAX_QTY_PER_LINE) {
      return { ok: false, error: `Maksimumi ${MAX_QTY_PER_LINE} copë për artikull.` };
    }

    const product = db.read().products.find((p) => p.id === id);
    if (!product || product.hidden) {
      return { ok: false, error: 'Një produkt në shportë nuk ekziston më.' };
    }
    if (product.stock === 'out') {
      return { ok: false, error: `"${product.name}" nuk është në stok.` };
    }

    /* The price comes from the catalogue, never from the request body. */
    const unit = Number(product.price) || 0;
    lines.push({
      productId: product.id,
      slug: product.slug,
      name: product.name,
      brand: product.brand || '',
      image: (product.images || [])[0] || '',
      unit,
      qty,
      total: Math.round(unit * qty * 100) / 100,
    });
  }

  if (!lines.length) return { ok: false, error: 'Shporta është bosh.' };

  const subtotal = Math.round(lines.reduce((sum, l) => sum + l.total, 0) * 100) / 100;
  const count = lines.reduce((sum, l) => sum + l.qty, 0);
  return { ok: true, lines, subtotal, count };
}

/**
 * Record a new order.
 *
 * @param {object} payload  customer fields plus `lines`
 * @param {{ip?: string}} meta
 */
async function createOrder(payload, meta = {}) {
  const priced = priceLines(payload && payload.lines);
  if (!priced.ok) return priced;

  const name = security.cleanText(payload.name, 80);
  if (name.length < 2) return { ok: false, error: 'Shkruani emrin tuaj.' };

  const phone = security.cleanText(payload.phone, 40);
  if (phone.replace(/\D/g, '').length < 6) {
    return { ok: false, error: 'Shkruani një numër telefoni të vlefshëm.' };
  }

  const shipping = String(payload.fulfilment || SHIPPING.pickup);
  if (shipping !== SHIPPING.pickup && shipping !== SHIPPING.delivery) {
    return { ok: false, error: 'Zgjidhni dorëzim ose marrje në dyqan.' };
  }

  /* A delivery needs an address. Picking it up does not: the visitor is coming
     to a branch whose address is already on the site. */
  const address = security.cleanText(payload.address, 200);
  if (shipping === SHIPPING.delivery && address.length < 5) {
    return { ok: false, error: 'Për dorëzim, shkruani adresën e plotë.' };
  }

  /* Required, because it is where the confirmation, the shipping notice and the
     receipt go. Validated with the same rule the account uses, so an order can
     never carry an address no account could be created with. */
  const email = security.cleanText(payload.email, 160).toLowerCase();
  const customers = require('./customers');
  if (!customers.emailLooksValid(email)) {
    return { ok: false, error: 'Shkruani një email të vlefshëm — këtu ju dërgojmë konfirmimin.' };
  }

  const city = security.cleanText(payload.city, 80);
  const note = security.cleanMultiline(payload.note, 1000);
  const locale = security.cleanText(payload.locale, 5);

  /* An order belongs to an account.
     The route already refuses an anonymous order, and so does this: a rule
     enforced only at the edge is a rule one new caller away from being broken,
     and this one carries money and a legally-kept receipt. */
  const customerId = payload.customerId ? String(payload.customerId) : '';
  if (!customerId) {
    return { ok: false, error: 'Duhet të hyni në llogari për të bërë porosi.' };
  }

  const saved = await db.mutate((s) => {
    const entry = {
      id: db.id('ord'),
      number: nextOrderNumber(s),
      status: 'new',
      customerId,
      name,
      phone,
      email,
      fulfilment: shipping,
      address: shipping === SHIPPING.delivery ? address : '',
      city: shipping === SHIPPING.delivery ? city : '',
      note,
      branch: security.cleanText(payload.branch, 80),
      locale,
      lines: priced.lines,
      subtotal: priced.subtotal,
      count: priced.count,
      /* Kept for the shop owner: which order came from where, so a suspicious
         run can be recognised. Not used to accept or refuse anything — see the
         note in routes/orders.js. */
      ip: meta.ip || '',
      location: payload.location && typeof payload.location === 'object'
        ? {
            latitude: Number(payload.location.latitude) || null,
            longitude: Number(payload.location.longitude) || null,
            accuracy: Number(payload.location.accuracy) || null,
          }
        : null,
      createdAt: db.nowIso(),
      updatedAt: db.nowIso(),
      history: [{ at: db.nowIso(), status: 'new', by: 'visitor' }],
    };
    s.orders = Array.isArray(s.orders) ? s.orders : [];
    s.orders.unshift(entry);
    db.logAudit(s, 'visitor', 'order.placed', `${entry.number} · ${name}`);
    return entry;
  });

  return { ok: true, order: saved };
}

/**
 * A short, human-readable order number.
 *
 * Sequential numbers are what a shop actually needs when a customer phones and
 * says "my order". They leak how many orders exist; for a shop that advertises
 * its catalogue publicly that is not a secret worth hiding.
 */
function nextOrderNumber(store) {
  const orders = Array.isArray(store.orders) ? store.orders : [];
  const year = new Date().getFullYear();
  const prefix = `ST-${year}-`;
  let highest = 0;
  for (const order of orders) {
    if (typeof order.number === 'string' && order.number.startsWith(prefix)) {
      const n = Number(order.number.slice(prefix.length));
      if (Number.isFinite(n) && n > highest) highest = n;
    }
  }
  return `${prefix}${String(highest + 1).padStart(4, '0')}`;
}

function listOrders({ status } = {}) {
  const orders = db.read().orders;
  const all = Array.isArray(orders) ? orders : [];
  if (!status || status === 'all') return all;
  if (status === 'open') return all.filter((o) => OPEN_STATUSES.includes(o.status));
  return all.filter((o) => o.status === status);
}

function getOrder(id) {
  const orders = db.read().orders;
  return (Array.isArray(orders) ? orders : []).find((o) => o.id === id) || null;
}

/** Statuses an order may move to next. Kept explicit so nothing invents one. */
const STATUSES = ['new', 'confirmed', 'ready', 'delivered', 'cancelled'];

async function setOrderStatus(id, status, meta = {}) {
  if (!STATUSES.includes(status)) return { ok: false, error: 'Statusi nuk njihet.' };

  const result = await db.mutate((s) => {
    const orders = Array.isArray(s.orders) ? s.orders : [];
    const order = orders.find((o) => o.id === id);
    if (!order) return null;
    if (order.status === status) return order;
    order.status = status;
    order.updatedAt = db.nowIso();
    order.history = Array.isArray(order.history) ? order.history : [];
    order.history.push({
      at: order.updatedAt,
      status,
      by: meta.by || 'admin',
    });
    db.logAudit(s, 'admin', 'order.status', `${order.number} → ${status}`);
    return order;
  });

  if (!result) return { ok: false, error: 'Porosia nuk u gjet.' };

  /* The write is done. Everything below is a courtesy on top of it. */
  notifyStatus(result, status);

  return { ok: true, order: result };
}

/**
 * Email the customer about a status change.
 *
 * Deliberately after the write, and never awaited by it: the status is the real
 * record, and an order that moved to "confirmed" must not roll back because a
 * mail server was unreachable. Failures land in the outbox and the log.
 *
 * Only three statuses are worth an email. "ready" and "cancelled" exist in the
 * panel, but a customer told "we are preparing it" and then "it is being
 * delivered" does not need a third message in between, and a cancellation is a
 * phone call, not a template.
 */
function notifyStatus(order, status) {
  const kind = { new: 'placed', confirmed: 'confirmed', delivered: 'delivered' }[status];
  if (!kind) return;

  /* Sending is a nice-to-have; a shop with no address configured should still
     record the order and change its status. */
  let mail;
  let templates;
  try {
    mail = require('../mail');
    templates = require('../mail/templates');
  } catch (error) {
    return;
  }

  if (!order.email) return;

  const shop = db.read().settings || {};
  const message = templates.build(kind, order, {
    phone: shop.phone,
    email: shop.email,
    deliveryNote: shop.deliveryNote,
  });
  mail.sendLater(message);
}

async function deleteOrder(id) {
  const removed = await db.mutate((s) => {
    const orders = Array.isArray(s.orders) ? s.orders : [];
    const index = orders.findIndex((o) => o.id === id);
    if (index === -1) return null;
    const [order] = orders.splice(index, 1);
    db.logAudit(s, 'admin', 'order.deleted', order.number);
    return order;
  });
  if (!removed) return { ok: false, error: 'Porosia nuk u gjet.' };
  return { ok: true, order: removed };
}

/** Counters for the dashboard and the admin nav badge. */
function orderStats() {
  const orders = listOrders();
  const open = orders.filter((o) => OPEN_STATUSES.includes(o.status));
  return {
    total: orders.length,
    open: open.length,
    new: orders.filter((o) => o.status === 'new').length,
    value: Math.round(open.reduce((sum, o) => sum + (Number(o.subtotal) || 0), 0) * 100) / 100,
  };
}

module.exports = {
  SHIPPING,
  STATUSES,
  priceLines,
  createOrder,
  listOrders,
  getOrder,
  setOrderStatus,
  notifyStatus,
  deleteOrder,
  orderStats,
  products,
};
