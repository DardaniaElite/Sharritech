'use strict';

/**
 * Users, sessions and authentication: seeding the first admin, signing in,
 * rotating sessions and changing a password.
 *
 * Split out of the single store.js. Reached only through src/store/index.js,
 * which re-exports everything, so call sites are unchanged.
 */

const db = require('../db');
const config = require('../config');
const logger = require('../logger');
const security = require('../security');

function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName || user.username,
    role: user.role,
    email: user.email || '',
    mustChangePassword: Boolean(user.mustChangePassword),
    lastLoginAt: user.lastLoginAt || null,
    createdAt: user.createdAt,
  };
}

function findUser(username) {
  const wanted = String(username || '').trim().toLowerCase();
  return db.read().users.find((u) => u.username.toLowerCase() === wanted) || null;
}

function findUserById(userId) {
  return db.read().users.find((u) => u.id === userId) || null;
}

/** Called once at boot: creates the first admin if the store has no users. */
async function ensureSeedAdmin() {
  const store = db.read();
  if (store.users.length > 0) {
    // Setting ADMIN_PASSWORD on an existing installation does nothing — say so,
    // otherwise the owner resets the env var, restarts, and cannot log in.
    if (config.admin.password) {
      logger.warn(
        'ADMIN_PASSWORD is ignored because an admin account already exists. ' +
          'Use `npm run admin:reset` to set a new password.'
      );
    }
    return null;
  }

  const password = config.admin.password || security.generatePassword(14);
  const mustChange = true;

  const user = {
    id: db.id('usr'),
    username: (config.admin.username || 'admin').toLowerCase(),
    displayName: 'Administrator',
    email: config.admin.email || '',
    role: 'admin',
    passwordHash: security.hashPassword(password),
    mustChangePassword: mustChange,
    createdAt: db.nowIso(),
    lastLoginAt: null,
    passwordChangedAt: null,
  };

  await db.mutate((s) => {
    s.users.push(user);
    db.logAudit(s, 'system', 'admin.seeded', `created initial admin "${user.username}"`);
  });

  // Print once so the owner can log in; never logged again afterwards.
  console.log('\n' + '='.repeat(64));
  console.log('  SharriTech — llogaria e parë e administratorit');
  console.log('='.repeat(64));
  console.log(`  Përdoruesi : ${user.username}`);
  console.log(`  Fjalëkalimi: ${password}`);
  console.log('  Ndrysho fjalëkalimin pas hyrjes së parë!');
  console.log('='.repeat(64) + '\n');

  return { username: user.username, password };
}

/* --------------------------------------------------------------- sessions */

function createSession(userId, meta = {}) {
  const token = security.newSessionToken();
  const expiresAt = new Date(Date.now() + config.session.ttlMs).toISOString();
  const session = {
    id: db.id('ses'),
    userId,
    tokenHash: security.hashToken(token),
    csrf: security.newSessionToken().slice(0, 32),
    createdAt: db.nowIso(),
    expiresAt,
    ip: meta.ip || '',
    userAgent: String(meta.userAgent || '').slice(0, 200),
  };
  return db.mutate((s) => {
    // Opportunistic cleanup of expired sessions on every login.
    const now = Date.now();
    s.sessions = s.sessions.filter((sess) => new Date(sess.expiresAt).getTime() > now);
    s.sessions.push(session);
    const user = s.users.find((u) => u.id === userId);
    if (user) user.lastLoginAt = db.nowIso();
    return { token, session };
  });
}

function getSessionByToken(token) {
  if (!token) return null;
  const hash = security.hashToken(token);
  const session = db.read().sessions.find((s) => s.tokenHash === hash);
  if (!session) return null;
  if (new Date(session.expiresAt).getTime() <= Date.now()) return null;
  /* A staff session never accepts a customer session token: the two live in the
     same collection so one expiry sweep serves both, but the admin guard must
     not be satisfiable with a shopper cookie. */
  if (session.kind === 'customer') return null;
  const user = findUserById(session.userId);
  if (!user || user.disabledAt) return null;
  return { session, user };
}

function destroySession(token) {
  if (!token) return Promise.resolve();
  const hash = security.hashToken(token);
  return db.mutate((s) => {
    s.sessions = s.sessions.filter((session) => session.tokenHash !== hash);
  });
}

function destroyUserSessions(userId) {
  return db.mutate((s) => {
    s.sessions = s.sessions.filter((session) => session.userId !== userId);
  });
}

/* ------------------------------------------------------------------- auth */

async function login(username, password, meta = {}) {
  const user = findUser(username);
  // Always run a hash comparison so response timing does not leak usernames.
  const hash = user ? user.passwordHash : '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvaliduO';
  const ok = security.verifyPassword(password, hash);
  if (!user || !ok) return null;
  // A disabled account must not sign in, even with the correct password.
  if (user.disabledAt) return null;

  await db.mutate((s) => {
    db.logAudit(s, user.username, 'auth.login', `ip=${meta.ip || '?'}`);
  });
  const { token } = await createSession(user.id, meta);
  return { user, token };
}

async function changePassword(userId, currentPassword, newPassword) {
  const user = findUserById(userId);
  if (!user) return { ok: false, error: 'Përdoruesi nuk u gjet.' };
  if (!security.verifyPassword(currentPassword, user.passwordHash)) {
    return { ok: false, error: 'Fjalëkalimi aktual nuk është i saktë.' };
  }
  const problem = security.passwordProblem(newPassword);
  if (problem) return { ok: false, error: problem };
  if (newPassword === currentPassword) {
    return { ok: false, error: 'Fjalëkalimi i ri duhet të ndryshojë nga ai aktual.' };
  }

  await db.mutate((s) => {
    const target = s.users.find((u) => u.id === userId);
    target.passwordHash = security.hashPassword(newPassword);
    target.mustChangePassword = false;
    target.passwordChangedAt = db.nowIso();
    db.logAudit(s, target.username, 'auth.password-changed');
  });
  return { ok: true };
}


/* ------------------------------------------------------- staff via a provider */

/**
 * Find the staff account a verified provider identity belongs to.
 *
 * ---------------------------------------------------------------------------
 * The rule, and why it is this strict
 * ---------------------------------------------------------------------------
 * A customer can create an account with any Google address in seconds. Staff
 * must not. So an OAuth identity signs a staff member in only when
 *
 *   - the provider says the address is verified (`email_verified`), and
 *   - that address is the one already recorded on a *staff* account, and
 *   - the account is not disabled.
 *
 * There is no "create an account on first sign-in" path here, and there is no
 * matching on domain, on display name, or on anything a caller could influence.
 * An address that is not already on a staff record is simply not staff. The
 * first way in remains the seeded admin, which is the only identity in the
 * system that exists before anyone signs in with it.
 *
 * @param {string} email    the provider's verified address
 * @param {string} [subject] the provider's stable subject id, when known
 * @returns {{ok: true, user: object} | {ok: false, error: string}}
 */
function findByVerifiedEmail(email, subject) {
  const address = String(email || '').trim().toLowerCase();
  if (!address) return { ok: false, error: 'Identiteti nuk përmban email.' };

  const store = db.read();
  const user = (store.users || []).find(
    (u) => String(u.email || '').trim().toLowerCase() === address
  );

  if (!user) {
    return {
      ok: false,
      error: 'Kjo adresë nuk është e regjistruar si personel. Hyni me fjalëkalim ose kërkojini pronarit t’ju shtojë.',
    };
  }
  if (user.role !== 'admin' && user.role !== 'courier') {
    return { ok: false, error: 'Kjo llogari nuk ka qasje në panel.' };
  }
  if (user.disabledAt) {
    return { ok: false, error: 'Kjo llogari është çaktivizuar.' };
  }
  /* One provider identity per account. If the account already has a different
     provider subject, this is a second address claiming the same record; make
     the owner sort it out rather than quietly re-binding the account. */
  if (user.providerSubject && subject && user.providerSubject !== String(subject)) {
    return { ok: false, error: 'Kjo llogari është e lidhur me një identitet tjetër.' };
  }

  return { ok: true, user };
}

/**
 * Bind the provider subject to a staff account the first time it is used, so a
 * later address change at the provider cannot silently become a different
 * person holding the same seat.
 */
async function bindProviderSubject(userId, subject, provider = 'google') {
  if (!subject) return { ok: false };
  await db.mutate((s) => {
    const user = (s.users || []).find((u) => u.id === userId);
    if (!user) return;
    user.provider = provider;
    user.providerSubject = String(subject);
    user.providerBoundAt = db.nowIso();
    db.logAudit(s, 'staff', 'auth.provider-bind', `${userId} ${provider}`);
  });
  return { ok: true };
}

/** A staff session, created the same way the password route creates one. */
async function startStaffSession(userId, meta = {}) {
  const token = security.newSessionToken();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  await db.mutate((s) => {
    s.sessions = Array.isArray(s.sessions) ? s.sessions : [];
    const now = Date.now();
    s.sessions = s.sessions.filter((sess) => new Date(sess.expiresAt).getTime() > now);
    s.sessions.push({
      id: db.id('ses'),
      kind: 'staff',
      userId,
      tokenHash: security.hashToken(token),
      csrf: security.newSessionToken().slice(0, 32),
      createdAt: db.nowIso(),
      expiresAt,
      ip: String(meta.ip || ''),
      userAgent: String(meta.userAgent || '').slice(0, 300),
    });
    const user = (s.users || []).find((u) => u.id === userId);
    if (user) user.lastLoginAt = db.nowIso();
  });

  const user = db.read().users.find((u) => u.id === userId);
  return { ok: true, token, user };
}


/**
 * Create a staff account. The one web path to a new `users` row.
 *
 * Only the admin panel calls this, after the owner has accepted a request; the
 * script `npm run staff:add` writes the same shape. Rules it enforces:
 *   - the username and the email (when given) must both be unused, because the
 *     email is the key the Google door matches on;
 *   - the role must be one the guards know: `admin` or `courier`.
 *
 * The password is generated by the caller and returned to them once, to be read
 * aloud or shown on screen. It is never stored in the clear and never emailed:
 * mail is the least private channel the shop has, and a temporary password in an
 * inbox outlives the worker.
 */
async function createStaff({ username, displayName, email = '', role, password }) {
  const clean = String(username || '').trim().toLowerCase();
  const address = String(email || '').trim().toLowerCase();

  if (!/^[a-z0-9._-]{3,32}$/.test(clean)) {
    return { ok: false, error: 'Emri i përdoruesit duhet 3–32 shkronja, pa hapësira.' };
  }
  if (!['admin', 'courier'].includes(role)) {
    return { ok: false, error: 'Roli nuk njihet.' };
  }
  const problem = security.passwordProblem(password);
  if (problem) return { ok: false, error: problem };

  const store = db.read();
  if ((store.users || []).some((u) => u.username === clean)) {
    return { ok: false, error: `Përdoruesi "${clean}" ekziston tashmë.` };
  }
  if (address && (store.users || []).some((u) => String(u.email || '').toLowerCase() === address)) {
    return { ok: false, error: `Email-i ${address} është i lidhur me një llogari tjetër.` };
  }

  const user = {
    id: db.id('usr'),
    username: clean,
    displayName: String(displayName || clean).trim().slice(0, 80),
    email: address,
    role,
    passwordHash: security.hashPassword(password),
    mustChangePassword: true,
    createdAt: db.nowIso(),
    disabledAt: '',
    lastLoginAt: '',
  };

  await db.mutate((s) => {
    s.users = Array.isArray(s.users) ? s.users : [];
    s.users.push(user);
    db.logAudit(s, 'admin', 'staff.create', `${clean} (${role})`);
  });

  return { ok: true, user: publicUser(user) };
}

module.exports = {
  createStaff,
  findByVerifiedEmail,
  bindProviderSubject,
  startStaffSession,
  publicUser,
  findUser,
  findUserById,
  ensureSeedAdmin,
  createSession,
  getSessionByToken,
  destroySession,
  destroyUserSessions,
  login,
  changePassword,
};
