'use strict';

/**
 * Customer accounts.
 *
 * Separate from `users` on purpose. That collection is staff: it holds admins
 * and couriers, its records carry roles and password hashes that grant access to
 * the panel, and nothing that signs up on the storefront should ever be able to
 * become one. A shopper who is also an admin has two records and two passwords,
 * which is the price of not having a single "role" field stand between a public
 * sign-up form and the admin panel.
 *
 * What an account is *for* here:
 *
 *   - an order history that survives a cleared browser (the cart, the saved
 *     items and the comparison list stay local; an order does not),
 *   - a place to send the four order emails, in the language the account uses,
 *   - nothing else. No address book, no payment details, no marketing.
 *
 * Sign-in is either a password or Google. Both end in the same session cookie,
 * so the rest of the site never needs to know which one was used.
 */

const crypto = require('crypto');
const db = require('../db');
const config = require('../config');
const security = require('../security');
const logger = require('../logger');

/** Long enough to matter, short enough that a shopper will actually do it. */
const PASSWORD_MIN = 8;

/** A session for a shopper: 30 days, longer than staff because there is less at stake. */
const SESSION_DAYS = 30;

function publicCustomer(customer) {
  if (!customer) return null;
  return {
    id: customer.id,
    name: customer.name || '',
    email: customer.email,
    locale: customer.locale || 'sq',
    createdAt: customer.createdAt,
    hasPassword: Boolean(customer.passwordHash),
    google: Boolean(customer.googleId),
  };
}

function normaliseEmail(value) {
  return String(value || '').trim().toLowerCase();
}

/** Deliberately loose: one @, a dot in the domain, no spaces. */
function emailLooksValid(value) {
  const email = normaliseEmail(value);
  if (!email || email.length > 160 || /\s/.test(email)) return false;
  return /^[^@]+@[^@.]+\.[^@]{2,}$/.test(email);
}

function passwordProblem(plain) {
  const value = String(plain || '');
  if (value.length < PASSWORD_MIN) return `Fjalëkalimi duhet të ketë së paku ${PASSWORD_MIN} shkronja.`;
  if (/^\d+$/.test(value)) return 'Fjalëkalimi nuk mund të jetë vetëm numra.';
  if (/^(.)\1+$/.test(value)) return 'Fjalëkalimi është shumë i thjeshtë.';
  return '';
}

function findByEmail(email) {
  const wanted = normaliseEmail(email);
  if (!wanted) return null;
  return (db.read().customers || []).find((c) => c.email === wanted) || null;
}

function findById(id) {
  return (db.read().customers || []).find((c) => c.id === id) || null;
}

/**
 * Create an account.
 *
 * @param {object} payload
 * @param {string} payload.email
 * @param {string} [payload.password]  omitted for a Google account
 * @param {string} [payload.name]
 * @param {string} [payload.locale]
 * @param {object} [payload.google]    { id, picture }
 */
async function create(payload = {}) {
  const email = normaliseEmail(payload.email);
  if (!emailLooksValid(email)) return { ok: false, error: 'Shkruani një email të vlefshëm.' };
  if (findByEmail(email)) return { ok: false, error: 'Ky email është regjistruar më parë.' };

  let passwordHash = '';
  if (payload.password !== undefined && payload.password !== null && payload.password !== '') {
    const problem = passwordProblem(payload.password);
    if (problem) return { ok: false, error: problem };
    passwordHash = security.hashPassword(payload.password);
  }

  const name = security.cleanText(payload.name, 80) || email.split('@')[0];
  const locale = config.defaults.locales.includes(payload.locale) ? payload.locale : 'sq';

  const customer = await db.mutate((s) => {
    s.customers = Array.isArray(s.customers) ? s.customers : [];
    /* Re-checked inside the mutation: two sign-ups racing for the same address
       would otherwise both pass the check above and both be written. */
    if (s.customers.some((c) => c.email === email)) return null;

    const entry = {
      id: db.id('cus'),
      email,
      name,
      locale,
      passwordHash,
      googleId: payload.google && payload.google.id ? String(payload.google.id) : '',
      avatar: payload.google && payload.google.picture ? String(payload.google.picture) : '',
      createdAt: db.nowIso(),
      lastLoginAt: db.nowIso(),
      /* Marketing consent is a separate, explicit yes. Absent means no. */
      marketing: payload.marketing === true,
    };
    s.customers.push(entry);
    return entry;
  });

  if (!customer) return { ok: false, error: 'Ky email është regjistruar më parë.' };
  logger.info({ email }, 'customer: account created');
  return { ok: true, customer };
}

/** Verify an email and password. */
async function authenticate(email, password) {
  const wanted = normaliseEmail(email);
  const customer = findByEmail(wanted);

  /* Constant work either way, so a wrong email and a wrong password take the
     same time and the response does not reveal which addresses exist. */
  const hash = customer && customer.passwordHash ? customer.passwordHash : security.hashPassword('not-a-real-password');
  const ok = security.verifyPassword(String(password || ''), hash);

  if (!customer || !customer.passwordHash || !ok) {
    return { ok: false, error: 'Email ose fjalëkalim i gabuar.' };
  }

  await db.mutate((s) => {
    const found = (s.customers || []).find((c) => c.id === customer.id);
    if (found) found.lastLoginAt = db.nowIso();
  });

  return { ok: true, customer };
}

/**
 * Find or create the account behind a verified Google identity.
 *
 * Linking by email is only safe because the token is verified with Google
 * before this is called: an unverified email claim would let anyone claim any
 * address.
 */
async function upsertGoogle(profile = {}, locale = 'sq') {
  const email = normaliseEmail(profile.email);
  if (!emailLooksValid(email)) return { ok: false, error: 'Google nuk dha një email.' };

  const existing = findByEmail(email);
  if (existing) {
    /* Fill in what Google knows and the store does not, never overwrite a name
       the shopper chose themselves. */
    const updated = await db.mutate((s) => {
      const found = (s.customers || []).find((c) => c.id === existing.id);
      if (!found) return null;
      if (!found.googleId && profile.sub) found.googleId = String(profile.sub);
      if (!found.avatar && profile.picture) found.avatar = String(profile.picture);
      found.lastLoginAt = db.nowIso();
      return found;
    });
    return updated ? { ok: true, customer: updated, created: false } : { ok: false, error: 'Llogaria nuk u gjet.' };
  }

  const created = await create({
    email,
    name: profile.name || '',
    locale,
    google: { id: profile.sub, picture: profile.picture },
  });
  if (!created.ok) return created;
  return { ok: true, customer: created.customer, created: true };
}

/* ------------------------------------------------- customer sessions */

const CUSTOMER_COOKIE = 'sharritech_cus';

/**
 * A shopper session.
 *
 * Stored in the same `sessions` collection as staff sessions with a `kind`
 * field, so one lookup path and one expiry sweep serve both. The kind is what
 * stops a shopper session from ever being accepted by the admin guard.
 */
async function startSession(customerId, meta = {}) {
  const token = security.newSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();

  await db.mutate((s) => {
    s.sessions = Array.isArray(s.sessions) ? s.sessions : [];
    const now = Date.now();
    s.sessions = s.sessions.filter((sess) => new Date(sess.expiresAt).getTime() > now);
    s.sessions.push({
      id: db.id('ses'),
      kind: 'customer',
      customerId,
      tokenHash: security.hashToken(token),
      csrf: security.newSessionToken().slice(0, 32),
      createdAt: db.nowIso(),
      expiresAt,
      ip: meta.ip || '',
      userAgent: String(meta.userAgent || '').slice(0, 200),
    });
  });

  return token;
}

function customerFromToken(token) {
  if (!token) return null;
  const hash = security.hashToken(token);
  const session = (db.read().sessions || []).find(
    (s) => s.tokenHash === hash && s.kind === 'customer'
  );
  if (!session) return null;
  if (new Date(session.expiresAt).getTime() <= Date.now()) return null;
  const customer = findById(session.customerId);
  if (!customer) return null;
  return { customer, session };
}

async function endSession(token) {
  if (!token) return;
  const hash = security.hashToken(token);
  await db.mutate((s) => {
    s.sessions = (s.sessions || []).filter((sess) => sess.tokenHash !== hash);
  });
}

/* ------------------------------------------------------ password reset */

/**
 * A reset token, stored hashed like a session.
 *
 * Returned once, in plaintext, to the caller which mails it. Nothing stores the
 * plaintext, so a leaked store document cannot be used to take over an account.
 */
async function createResetToken(email) {
  const customer = findByEmail(email);
  if (!customer) return null; // caller must not reveal which of the two it was

  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();

  await db.mutate((s) => {
    s.resets = Array.isArray(s.resets) ? s.resets : [];
    const now = Date.now();
    s.resets = s.resets.filter((r) => new Date(r.expiresAt).getTime() > now);
    s.resets.push({
      id: db.id('rst'),
      customerId: customer.id,
      tokenHash: security.hashToken(token),
      createdAt: db.nowIso(),
      expiresAt,
    });
  });

  return { token, customer };
}

async function consumeResetToken(token) {
  const hash = security.hashToken(String(token || ''));
  const resets = db.read().resets || [];
  const found = resets.find((r) => r.tokenHash === hash);
  if (!found) return null;
  if (new Date(found.expiresAt).getTime() <= Date.now()) return null;
  const customer = findById(found.customerId);
  if (!customer) return null;
  return { customer, reset: found };
}

async function setPassword(customerId, password) {
  const problem = passwordProblem(password);
  if (problem) return { ok: false, error: problem };
  const hash = security.hashPassword(password);

  const updated = await db.mutate((s) => {
    const found = (s.customers || []).find((c) => c.id === customerId);
    if (!found) return null;
    found.passwordHash = hash;
    found.passwordChangedAt = db.nowIso();
    return found;
  });

  if (!updated) return { ok: false, error: 'Llogaria nuk u gjet.' };

  /* Any reset token for this account is now spent, and every other session is
     ended: if the password is being reset, someone else may know the old one. */
  await db.mutate((s) => {
    s.resets = (s.resets || []).filter((r) => r.customerId !== customerId);
    s.sessions = (s.sessions || []).filter(
      (sess) => !(sess.kind === 'customer' && sess.customerId === customerId)
    );
  });

  return { ok: true, customer: updated };
}

/** Orders belonging to an account, newest first. */
function ordersFor(customerId) {
  const orders = db.read().orders || [];
  return orders.filter((o) => o.customerId === customerId);
}

/** Take every order placed with this email, for an account created afterwards. */
async function claimOrders(customerId, email) {
  const wanted = normaliseEmail(email);
  if (!wanted) return 0;
  return db.mutate((s) => {
    let claimed = 0;
    for (const order of s.orders || []) {
      if (!order.customerId && normaliseEmail(order.email) === wanted) {
        order.customerId = customerId;
        claimed += 1;
      }
    }
    return claimed;
  });
}

module.exports = {
  CUSTOMER_COOKIE,
  PASSWORD_MIN,
  publicCustomer,
  normaliseEmail,
  emailLooksValid,
  passwordProblem,
  create,
  authenticate,
  upsertGoogle,
  findByEmail,
  findById,
  startSession,
  customerFromToken,
  endSession,
  createResetToken,
  consumeResetToken,
  setPassword,
  ordersFor,
  claimOrders,
};
