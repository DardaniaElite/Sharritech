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
  const user = findUserById(session.userId);
  if (!user) return null;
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

module.exports = {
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
