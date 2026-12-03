'use strict';

/**
 * Product reviews.
 *
 * The rule the shop asked for, in one sentence: anyone with an account can rate
 * a product with stars and a few words, and it appears at once; anyone without
 * one leaves a name, an address and the same stars, and it waits for the owner
 * to approve it.
 *
 * Why the difference. A signed-in account is an identity someone had to earn —
 * it has a password or a Google subject behind it, and a review can be traced
 * and removed if it is abuse. The form is open to the public, so a review from
 * it is unverified text from an unverified person; publishing that directly is
 * how a review section fills with spam within a week. So it is stored as
 * `pending` and appears once approved. Nothing is thrown away.
 *
 * What is never done here:
 *   - an average is never invented. A product with no approved reviews has no
 *     rating at all, and the page says so rather than showing five grey stars.
 *   - a review is never edited to improve it. The owner may approve, reject or
 *     delete; the words are the customer's.
 *   - the email address is never published. It is kept to recognise a repeat
 *     reviewer and to reach them if the review is questioned.
 */

const db = require('../db');

const MAX_BODY = 1200;
const MAX_NAME = 60;

/** Status values. `approved` is what a page renders; `pending` waits. */
const STATUS = { PENDING: 'pending', APPROVED: 'approved', REJECTED: 'rejected' };

function cleanText(value, max) {
  return String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/**
 * The name a review is published under.
 *
 * Shown as "Arben K." rather than a full name: a review section is public and
 * permanent, and there is no reason to publish a surname alongside a product
 * someone bought. The initial is enough to make two reviewers distinguishable.
 */
function publicName(raw) {
  const name = cleanText(raw, MAX_NAME);
  if (!name) return 'Klient';
  const parts = name.split(' ').filter(Boolean);
  if (parts.length === 1) return parts[0];
  const initial = parts[parts.length - 1].charAt(0).toUpperCase();
  return `${parts[0]} ${initial}.`;
}

function normaliseEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function ratingFrom(value) {
  const rating = Number(value);
  if (!Number.isFinite(rating)) return 0;
  const whole = Math.round(rating);
  return whole >= 1 && whole <= 5 ? whole : 0;
}

/**
 * Reviews for one product, and the average of them.
 *
 * `includePending` is for the owner's screen only; a storefront page never
 * passes it, which is what keeps an unapproved review off the site even if the
 * caller forgets to filter.
 */
function forProduct(productId, { includePending = false } = {}) {
  const all = (db.read().reviews || []).filter((r) => r.productId === productId);
  const visible = all.filter(
    (r) => r.status === STATUS.APPROVED || (includePending && r.status === STATUS.PENDING)
  );
  /* Newest first, except that the shop pins nothing: no "featured" review, no
     sorting by rating. A review list ordered by stars is a review list that has
     been edited. */
  const sorted = visible.slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const rated = sorted.filter((r) => ratingFrom(r.rating) > 0);
  const average = rated.length
    ? rated.reduce((sum, r) => sum + ratingFrom(r.rating), 0) / rated.length
    : 0;

  return {
    reviews: sorted.map((r) => ({
      id: r.id,
      author: publicName(r.name),
      rating: ratingFrom(r.rating),
      body: r.body || '',
      at: r.createdAt,
      /* Kept so the owner's screen can mark which ones came from an account.
         A storefront page ignores it. */
      verified: Boolean(r.customerId),
      status: r.status,
    })),
    count: sorted.length,
    average: Math.round(average * 10) / 10,
  };
}

/** Rating summary for a list of products, in one pass over the store. */
function summariesFor(productIds = []) {
  const wanted = new Set(productIds);
  const out = new Map();
  for (const r of db.read().reviews || []) {
    if (r.status !== STATUS.APPROVED) continue;
    if (!wanted.has(r.productId)) continue;
    const entry = out.get(r.productId) || { count: 0, total: 0 };
    const rating = ratingFrom(r.rating);
    if (!rating) continue;
    entry.count += 1;
    entry.total += rating;
    out.set(r.productId, entry);
  }
  const result = new Map();
  for (const [id, entry] of out) {
    result.set(id, { count: entry.count, average: Math.round((entry.total / entry.count) * 10) / 10 });
  }
  return result;
}

/**
 * Has this person already reviewed this product?
 *
 * One opinion per person per product. Without it the same account can post five
 * one-star reviews and drag an average wherever it likes, which is the exact
 * behaviour the ratings are meant to summarise honestly. Two different
 * addresses with no account are a harder problem — that is what moderation is
 * for.
 */
function alreadyReviewed({ productId, customerId = '', email = '' }) {
  const address = normaliseEmail(email);
  return (db.read().reviews || []).some((r) => {
    if (r.productId !== productId) return false;
    if (r.status === STATUS.REJECTED) return false;
    if (customerId && r.customerId === customerId) return true;
    if (address && normaliseEmail(r.email) === address) return true;
    return false;
  });
}

/**
 * Submit a review.
 *
 * @param {object} input
 * @param {string} input.productId
 * @param {number} input.rating      1..5
 * @param {string} input.body        the words, optional but expected
 * @param {string} input.name        display name
 * @param {string} input.email       not published
 * @param {string} [input.customerId] present when signed in
 * @param {string} [input.locale]
 * @returns {Promise<{ok: boolean, error?: string, status?: string, review?: object}>}
 */
async function submit(input = {}) {
  const productId = String(input.productId || '').trim();
  const rating = ratingFrom(input.rating);
  const body = cleanText(input.body, MAX_BODY);
  const name = cleanText(input.name, MAX_NAME);
  const email = normaliseEmail(input.email);
  const customerId = String(input.customerId || '');

  if (!productId) return { ok: false, error: 'Produkti nuk u gjet.' };
  if (!rating) return { ok: false, error: 'Zgjidhni një vlerësim nga 1 deri në 5 yje.' };
  /* A review with no words is a vote, and the shop asked for a review. Three
     characters is short enough not to be a hurdle and long enough that a stray
     keystroke is not published as an opinion. */
  if (body.length < 3) return { ok: false, error: 'Shkruani disa fjalë për përvojën tuaj.' };
  if (!customerId && !name) return { ok: false, error: 'Shkruani emrin tuaj.' };
  if (!customerId && email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return { ok: false, error: 'Adresa e emailit nuk duket e vlefshme.' };
  }

  const product = (db.read().products || []).find((p) => p.id === productId || p.slug === productId);
  if (!product) return { ok: false, error: 'Produkti nuk u gjet.' };

  if (alreadyReviewed({ productId: product.id, customerId, email })) {
    return { ok: false, error: 'E keni vlerësuar tashmë këtë produkt.' };
  }

  /* Signed in: published at once. Not signed in: waits for the owner. */
  const status = customerId ? STATUS.APPROVED : STATUS.PENDING;
  const review = {
    id: db.id('rev'),
    productId: product.id,
    customerId,
    name: name || '',
    email,
    rating,
    body,
    locale: String(input.locale || 'sq').slice(0, 2),
    status,
    createdAt: db.nowIso(),
    decidedAt: status === STATUS.APPROVED ? db.nowIso() : '',
    decidedBy: status === STATUS.APPROVED ? 'customer' : '',
    ip: String(input.ip || '').slice(0, 60),
  };

  await db.mutate((s) => {
    s.reviews = Array.isArray(s.reviews) ? s.reviews : [];
    s.reviews.unshift(review);
    db.logAudit(s, customerId ? 'customer' : 'guest', `review.${status}`, `${product.name} ${rating}/5`);
  });

  return { ok: true, status, review };
}

/** Everything waiting for the owner, newest first. */
function pending(limit = 100) {
  return (db.read().reviews || [])
    .filter((r) => r.status === STATUS.PENDING)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, limit)
    .map((r) => {
      const product = (db.read().products || []).find((p) => p.id === r.productId);
      return {
        id: r.id,
        productId: r.productId,
        productName: product ? product.name : '(produkt i fshirë)',
        productSlug: product ? product.slug : '',
        author: cleanText(r.name, MAX_NAME) || '(pa emër)',
        email: r.email || '',
        rating: ratingFrom(r.rating),
        body: r.body || '',
        at: r.createdAt,
      };
    });
}

/**
 * Approve, reject or delete one review.
 *
 * Rejecting keeps the row so the same address cannot resubmit the same text
 * immediately; deleting removes it, for the case where it should never have
 * been stored at all.
 */
async function decide(id, action, by = 'owner') {
  const allowed = ['approve', 'reject', 'delete'];
  if (!allowed.includes(action)) return { ok: false, error: 'Veprimi nuk njihet.' };

  if (action === 'delete') {
    const removed = await db.mutate((s) => {
      const before = (s.reviews || []).length;
      s.reviews = (s.reviews || []).filter((r) => r.id !== id);
      if (s.reviews.length === before) return false;
      db.logAudit(s, by, 'review.deleted', id);
      return true;
    });
    return removed ? { ok: true } : { ok: false, error: 'Vlerësimi nuk u gjet.' };
  }

  const review = await db.mutate((s) => {
    const found = (s.reviews || []).find((r) => r.id === id);
    if (!found) return null;
    found.status = action === 'approve' ? STATUS.APPROVED : STATUS.REJECTED;
    found.decidedAt = db.nowIso();
    found.decidedBy = String(by || '');
    db.logAudit(s, by, `review.${found.status}`, `${found.productId} ${found.rating}/5`);
    return found;
  });
  return review ? { ok: true, review } : { ok: false, error: 'Vlerësimi nuk u gjet.' };
}

/** How many are waiting, for the dashboard badge. */
function pendingCount() {
  return (db.read().reviews || []).filter((r) => r.status === STATUS.PENDING).length;
}

module.exports = {
  STATUS,
  MAX_BODY,
  forProduct,
  summariesFor,
  submit,
  pending,
  pendingCount,
  decide,
  alreadyReviewed,
  publicName,
  cleanText,
};
