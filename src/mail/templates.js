'use strict';

/**
 * Order emails.
 *
 * Three messages, in the order a real order actually moves:
 *
 *   1. placed     — "we have it, we are checking"        (on checkout)
 *   2. confirmed  — "we have checked it"                 (on status → confirmed)
 *   3. delivered  — "it is with you" + the receipt       (on status → delivered)
 *
 * and a fourth the shop needs but the customer does not ask for:
 *
 *   4. shopOrder  — the same order, to the shop, so a sale is never only in one
 *                   inbox that might have a typo in it.
 *
 * Every message is written in the language the order was placed in. That is the
 * whole point of storing `locale` on the order: a German shopper who ordered in
 * German should not get an Albanian receipt because the shop owner's panel is
 * in Albanian.
 *
 * The markup is deliberately old-fashioned — tables, inline styles, no external
 * CSS, no SVG. Gmail, Outlook and every phone mail client strip or mangle
 * everything modern, and a receipt that renders badly is a receipt the customer
 * cannot read at the moment they need it.
 */

const { formatPrice } = require('../views/helpers');
const { escapeHtml } = require('../security');

/** Escape a value for safe interpolation into HTML email content. */
function esc(value) {
  return escapeHtml(value);
}

const BRAND = 'SharriTech';

/** Every string the four messages need, in each language. */
const COPY = {
  sq: {
    from: 'SharriTech',
    placedSubject: (n) => `Porosia ${n} u pranua — po e verifikojmë`,
    placedTitle: 'Faleminderit! Porosia juaj u pranua.',
    placedBody:
      'E kemi marrë porosinë tuaj dhe po e verifikojmë. Do t’ju telefonojmë së shpejti për ta konfirmuar para se ta përgatisim.',
    confirmedSubject: (n) => `Porosia ${n} u verifikua`,
    confirmedTitle: 'Porosia juaj u verifikua.',
    confirmedBody:
      'E kemi verifikuar porosinë dhe po e përgatisim. Do t’ju njoftojmë sapo të niset.',
    deliveredSubject: (n) => `Porosia ${n} u dorëzua — fatura juaj`,
    deliveredTitle: 'Porosia juaj u dorëzua.',
    deliveredBody: 'Shpresojmë që të jeni të kënaqur me blerjen tuaj! Faleminderit.',
    orderNumber: 'Numri i porosisë',
    date: 'Data',
    status: 'Statusi i porosisë',
    statusPlaced: 'E pranuar',
    statusConfirmed: 'E verifikuar',
    statusDelivered: 'E dorëzuar',
    product: 'Produkti',
    price: 'Çmimi',
    qty: 'Sasia',
    subtotal: 'Nëntotali',
    shipping: 'Transporti',
    total: 'Totali i porosisë',
    deliveryAddress: 'Adresa e transportit',
    pickup: 'Marrje në dyqan',
    pickupNote: 'Ju presim në dyqan. Nuk ka pagesë transporti.',
    payment: 'Mënyra e pagesës',
    cash: 'Paguaj me para në dorë',
    note: 'Shënim',
    questions: 'Për çdo pyetje, përgjigjuni këtij emaili ose telefononi',
    footer: 'Ky email është automatik. Nëse keni pyetje, na kontaktoni.',
    receiptTitle: 'Fatura e porosisë',
    thanks: 'Faleminderit që zgjodhët SharriTech.',
  },
  en: {
    from: 'SharriTech',
    placedSubject: (n) => `Order ${n} received — we are checking it`,
    placedTitle: 'Thank you. Your order is in.',
    placedBody:
      'We have your order and are checking it now. We will call you shortly to confirm before we prepare it.',
    confirmedSubject: (n) => `Order ${n} confirmed`,
    confirmedTitle: 'Your order is confirmed.',
    confirmedBody: 'We have checked it and are preparing it. We will let you know as soon as it ships.',
    deliveredSubject: (n) => `Order ${n} delivered — your receipt`,
    deliveredTitle: 'Your order has been delivered.',
    deliveredBody: 'We hope you are happy with your purchase. Thank you.',
    orderNumber: 'Order number',
    date: 'Date',
    status: 'Order status',
    statusPlaced: 'Received',
    statusConfirmed: 'Confirmed',
    statusDelivered: 'Delivered',
    product: 'Product',
    price: 'Price',
    qty: 'Quantity',
    subtotal: 'Subtotal',
    shipping: 'Shipping',
    total: 'Order total',
    deliveryAddress: 'Delivery address',
    pickup: 'Collect in shop',
    pickupNote: 'We will have it ready for you. No shipping charge.',
    payment: 'Payment',
    cash: 'Cash on delivery',
    note: 'Note',
    questions: 'Any questions, reply to this email or call us on',
    footer: 'This email is automatic. For anything else, contact us.',
    receiptTitle: 'Order receipt',
    thanks: 'Thank you for choosing SharriTech.',
  },
  de: {
    from: 'SharriTech',
    placedSubject: (n) => `Bestellung ${n} eingegangen — wir prüfen sie`,
    placedTitle: 'Vielen Dank. Ihre Bestellung ist eingegangen.',
    placedBody:
      'Wir haben Ihre Bestellung und prüfen sie gerade. Wir rufen Sie in Kürze an, bevor wir sie vorbereiten.',
    confirmedSubject: (n) => `Bestellung ${n} bestätigt`,
    confirmedTitle: 'Ihre Bestellung ist bestätigt.',
    confirmedBody:
      'Wir haben sie geprüft und bereiten sie vor. Sobald sie unterwegs ist, sagen wir Ihnen Bescheid.',
    deliveredSubject: (n) => `Bestellung ${n} zugestellt — Ihre Rechnung`,
    deliveredTitle: 'Ihre Bestellung wurde zugestellt.',
    deliveredBody: 'Wir hoffen, Sie sind mit Ihrem Kauf zufrieden. Vielen Dank.',
    orderNumber: 'Bestellnummer',
    date: 'Datum',
    status: 'Bestellstatus',
    statusPlaced: 'Eingegangen',
    statusConfirmed: 'Bestätigt',
    statusDelivered: 'Zugestellt',
    product: 'Produkt',
    price: 'Preis',
    qty: 'Menge',
    subtotal: 'Zwischensumme',
    shipping: 'Versand',
    total: 'Bestellsumme',
    deliveryAddress: 'Lieferadresse',
    pickup: 'Abholung im Geschäft',
    pickupNote: 'Wir halten es für Sie bereit. Keine Versandkosten.',
    payment: 'Zahlungsart',
    cash: 'Barzahlung bei Lieferung',
    note: 'Hinweis',
    questions: 'Bei Fragen antworten Sie auf diese E-Mail oder rufen Sie uns an:',
    footer: 'Diese E-Mail ist automatisch. Bei Fragen kontaktieren Sie uns.',
    receiptTitle: 'Bestellrechnung',
    thanks: 'Vielen Dank, dass Sie sich für SharriTech entschieden haben.',
  },
};

function copyFor(locale) {
  return COPY[locale] || COPY.sq;
}

/** Money for an email: no currency code soup, just the shop's own format. */
function price(value) {
  const formatted = formatPrice(value, 'EUR');
  return formatted || '—';
}

function dateFor(order, locale) {
  const tags = { sq: 'sq-AL', en: 'en-GB', de: 'de-DE' };
  try {
    return new Date(order.createdAt).toLocaleDateString(tags[locale] || 'sq-AL', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return String(order.createdAt || '').slice(0, 10);
  }
}

/**
 * The progress bar, as three labelled steps.
 *
 * Built from table cells rather than flexbox because Outlook. A step that is
 * reached is filled; the current one is heavier. This is the one visual idea
 * worth carrying over from the reference email, because it answers "where is my
 * order?" without the customer reading a word.
 */
function progress(order, t) {
  const current = order.status === 'delivered' ? 2 : order.status === 'confirmed' ? 1 : 0;
  const labels = [t.statusPlaced, t.statusConfirmed, t.statusDelivered];
  const cells = labels
    .map((label, i) => {
      const done = i <= current;
      const colour = done ? '#c2410c' : '#d4d4d8';
      const weight = i === current ? '600' : '400';
      const ink = i <= current ? '#1c1917' : '#78716c';
      return (
        `<td align="center" style="padding:0;width:33%">` +
        `<div style="height:6px;background:${colour};border-radius:3px"></div>` +
        `<div style="font:${weight} 12px/1.6 Arial,sans-serif;color:${ink};padding-top:8px">${label}</div>` +
        `</td>`
      );
    })
    .join('');
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">` +
    `<tr>${cells}</tr></table>`
  );
}

/** One order line. */
function lineRow(line, t) {
  return (
    `<tr>` +
    `<td style="padding:12px 0;border-bottom:1px solid #f0ece8;font:14px/1.5 Arial,sans-serif;color:#1c1917">` +
    `<b>${esc(line.name)}</b>` +
    `<div style="font:12px/1.6 Arial,sans-serif;color:#78716c">${t.qty}: ${line.qty}</div>` +
    `</td>` +
    `<td align="right" style="padding:12px 0;border-bottom:1px solid #f0ece8;font:14px/1.5 Arial,sans-serif;color:#1c1917;white-space:nowrap">` +
    `${price(line.total)}</td>` +
    `</tr>`
  );
}

/** A label/value row in the totals block. */
function totalRow(label, value, strong = false) {
  const font = strong ? '600 15px/1.6 Arial,sans-serif' : '14px/1.6 Arial,sans-serif';
  const ink = strong ? '#1c1917' : '#57534e';
  return (
    `<tr>` +
    `<td style="padding:4px 0;font:${font};color:${ink}">${label}</td>` +
    `<td align="right" style="padding:4px 0;font:${font};color:${ink};white-space:nowrap">${value}</td>` +
    `</tr>`
  );
}

/**
 * The shared body.
 *
 * @param {object} options
 * @param {object} options.order
 * @param {string} options.locale
 * @param {string} options.heading  already-localised title
 * @param {string} options.intro    already-localised paragraph
 * @param {object} options.shop     settings, for phone and email
 * @param {boolean} [options.receipt]  include the full line table and totals
 */
function body({ order, locale, heading, intro, shop, receipt = false }) {
  const t = copyFor(locale);
  const lines = Array.isArray(order.lines) ? order.lines : [];
  const address =
    order.fulfilment === 'delivery'
      ? `${order.address || ''}${order.city ? `, ${order.city}` : ''}`
      : '';

  const totals = [
    totalRow(t.subtotal, price(order.subtotal)),
    order.fulfilment === 'delivery' ? totalRow(t.shipping, '—') : '',
    totalRow(t.total, price(order.subtotal), true),
  ].join('');

  return `<!DOCTYPE html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${heading}</title>
</head>
<body style="margin:0;padding:0;background:#f5f2ee">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f2ee;border-collapse:collapse">
<tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;border-collapse:collapse;border:1px solid #ece7e1">

  <tr><td style="padding:28px 28px 0">
    <div style="font:700 20px/1.3 Arial,sans-serif;color:#c2410c;letter-spacing:-0.3px">${BRAND}</div>
  </td></tr>

  <tr><td style="padding:16px 28px 0">
    <h1 style="margin:0;font:600 20px/1.4 Arial,sans-serif;color:#1c1917">${heading}</h1>
    <p style="margin:10px 0 0;font:14px/1.7 Arial,sans-serif;color:#57534e">${intro}</p>
  </td></tr>

  <tr><td style="padding:20px 28px 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#faf7f4;border-radius:8px;border-collapse:collapse">
      <tr><td style="padding:14px 16px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">
          <tr>
            <td style="font:13px/1.6 Arial,sans-serif;color:#78716c">${t.orderNumber}</td>
            <td align="right" style="font:600 14px/1.6 Arial,sans-serif;color:#1c1917">${esc(order.number)}</td>
          </tr>
          <tr>
            <td style="font:13px/1.6 Arial,sans-serif;color:#78716c">${t.date}</td>
            <td align="right" style="font:13px/1.6 Arial,sans-serif;color:#57534e">${dateFor(order, locale)}</td>
          </tr>
        </table>
      </td></tr>
    </table>
  </td></tr>

  <tr><td style="padding:22px 28px 0">
    <div style="font:13px/1.6 Arial,sans-serif;color:#78716c;padding-bottom:10px">${t.status}</div>
    ${progress(order, t)}
  </td></tr>

  ${receipt
    ? `<tr><td style="padding:26px 28px 0">
    <div style="font:600 15px/1.6 Arial,sans-serif;color:#1c1917;padding-bottom:4px">${t.receiptTitle}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">
      <tr>
        <th align="left" style="padding:8px 0;border-bottom:1px solid #e7e1da;font:600 12px/1.5 Arial,sans-serif;color:#78716c;text-transform:uppercase">${t.product}</th>
        <th align="right" style="padding:8px 0;border-bottom:1px solid #e7e1da;font:600 12px/1.5 Arial,sans-serif;color:#78716c;text-transform:uppercase">${t.price}</th>
      </tr>
      ${lines.map((line) => lineRow(line, t)).join('')}
    </table>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;padding-top:6px">
      <tr><td style="height:10px"></td></tr>
      ${totals}
    </table>
  </td></tr>`
    : ''}

  <tr><td style="padding:24px 28px 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">
      <tr><td style="font:600 13px/1.6 Arial,sans-serif;color:#1c1917;padding-bottom:4px">
        ${order.fulfilment === 'delivery' ? t.deliveryAddress : t.pickup}
      </td></tr>
      <tr><td style="font:14px/1.8 Arial,sans-serif;color:#57534e">
        ${esc(order.name || '')}${address ? `<br>${esc(address)}` : ''}<br>
        ${order.phone ? `${esc(order.phone)}<br>` : ''}
        ${order.email ? esc(order.email) : ''}
      </td></tr>
    </table>
  </td></tr>

  <tr><td style="padding:18px 28px 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">
      <tr>
        <td width="50%" style="font:13px/1.7 Arial,sans-serif;color:#78716c;vertical-align:top">
          ${t.payment}<br><span style="color:#1c1917">${t.cash}</span>
        </td>
        <td width="50%" style="font:13px/1.7 Arial,sans-serif;color:#78716c;vertical-align:top">
          ${order.fulfilment === 'delivery' ? t.shipping : t.pickup}<br>
          <span style="color:#1c1917">${order.fulfilment === 'delivery' ? (shop.deliveryNote || '1–3 ditë pune') : t.pickupNote}</span>
        </td>
      </tr>
    </table>
  </td></tr>

  ${order.note
    ? `<tr><td style="padding:16px 28px 0">
    <div style="font:13px/1.7 Arial,sans-serif;color:#78716c">${t.note}</div>
    <div style="font:13px/1.8 Arial,sans-serif;color:#57534e">${esc(order.note)}</div>
  </td></tr>`
    : ''}

  <tr><td style="padding:24px 28px 28px">
    <p style="margin:0;font:13px/1.7 Arial,sans-serif;color:#78716c">
      ${t.questions}<br>
      ${shop.phone ? `<a href="tel:${String(shop.phone).replace(/\s/g, '')}" style="color:#c2410c;text-decoration:none;font-weight:600">${esc(shop.phone)}</a>` : ''}
      ${shop.email ? ` · <a href="mailto:${shop.email}" style="color:#c2410c;text-decoration:none">${esc(shop.email)}</a>` : ''}
    </p>
  </td></tr>

  <tr><td style="padding:16px 28px;border-top:1px solid #f0ece8;background:#faf7f4">
    <p style="margin:0;font:12px/1.7 Arial,sans-serif;color:#a8a29e">
      ${t.thanks}<br>${t.footer}
    </p>
  </td></tr>

</table>
</td></tr>
</table>
</body>
</html>`;
}

/** Strip tags for the plain-text part, so a text-only client still reads it. */
function toText(markup) {
  return String(markup)
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<\/(tr|p|div|h1|h2)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Build the message for a given moment in an order's life.
 *
 * @param {'placed'|'confirmed'|'delivered'} kind
 * @param {object} order
 * @param {object} shop  store settings
 */
function build(kind, order, shop = {}) {
  const locale = ['sq', 'en', 'de'].includes(order.locale) ? order.locale : 'sq';
  const t = copyFor(locale);
  const number = order.number || '';

  const map = {
    placed: { subject: t.placedSubject, title: t.placedTitle, intro: t.placedBody, receipt: false },
    confirmed: { subject: t.confirmedSubject, title: t.confirmedTitle, intro: t.confirmedBody, receipt: false },
    delivered: {
      subject: t.deliveredSubject,
      title: t.deliveredTitle,
      intro: t.deliveredBody,
      /* The receipt arrives with the last message, exactly as the reference
         email does: the customer has the goods, so now they get the paper. */
      receipt: true,
    },
  };
  const chosen = map[kind] || map.placed;

  const markup = body({
    order,
    locale,
    heading: chosen.title,
    intro: chosen.intro,
    shop,
    receipt: chosen.receipt,
  });

  return {
    to: order.email || '',
    subject: `${chosen.subject(number)}`,
    html: markup,
    text: toText(markup),
    kind: `order-${kind}`,
    orderId: order.id || '',
    locale,
    /* Recorded on the message, not just used to build it: the outbox shows this
       as the receipt, and "which email was the receipt?" is a question that
       gets asked. */
    ...(chosen.receipt ? { receipt: true } : {}),
  };
}

/** The copy for one shop notification, in Albanian: the shop's own language. */
function shopMessage(order, shop = {}) {
  const t = copyFor('sq');
  const markup = body({
    order,
    locale: 'sq',
    heading: `Porosi e re: ${order.number}`,
    intro: `${esc(order.name || 'Klient')} ka bërë një porosi. ${t.questions} ${esc(shop.phone || '')}`,
    shop,
    receipt: true,
  });
  return {
    to: shop.orderInbox || '',
    subject: `Porosi e re ${esc(order.number)} — ${price(order.subtotal)}`,
    html: markup,
    text: toText(markup),
    kind: 'order-shop',
    orderId: order.id || '',
    locale: 'sq',
  };
}

module.exports = { build, shopMessage, COPY, copyFor, toText };
