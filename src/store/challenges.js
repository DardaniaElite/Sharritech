'use strict';

/**
 * Half-finished logins.
 *
 * Between "the password was right" and "you are signed in" there is a step that
 * has to survive a redirect: the visitor may need to type a code from their
 * authenticator, or the owner may need to approve a new device. That state must
 * not be a session, because a session would mean they are in.
 *
 * So: a short-lived record keyed by a random id held in its own cookie. It
 * carries no privileges. Ten minutes after it is created it is worthless, and it
 * is destroyed the moment it is used — a code cannot be replayed.
 */

const db = require('../db');

const TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;

async function createChallenge({ id, userId, needsCode, needsApproval, ip, userAgent }) {
  await db.mutate((s) => {
    s.challenges = Array.isArray(s.challenges) ? s.challenges : [];
    /* Expired records are worthless; drop them as we go rather than growing
       an array nothing ever reads. */
    const now = Date.now();
    s.challenges = s.challenges.filter((c) => now - new Date(c.createdAt).getTime() < TTL_MS);

    s.challenges.push({
      id,
      userId,
      needsCode: Boolean(needsCode),
      needsApproval: Boolean(needsApproval),
      attempts: 0,
      ip: String(ip || ''),
      userAgent: String(userAgent || '').slice(0, 300),
      createdAt: db.nowIso(),
    });
  });
  return { ok: true };
}

/** Read a live challenge, or null. Does not consume it. */
function getChallenge(id) {
  if (!id) return null;
  const list = Array.isArray(db.read().challenges) ? db.read().challenges : [];
  const challenge = list.find((c) => c.id === id);
  if (!challenge) return null;
  if (Date.now() - new Date(challenge.createdAt).getTime() > TTL_MS) return null;
  return challenge;
}

/** Count a wrong code against the challenge and report whether it is dead. */
async function recordFailure(id) {
  return db.mutate((s) => {
    const challenge = (Array.isArray(s.challenges) ? s.challenges : []).find((c) => c.id === id);
    if (!challenge) return true;
    challenge.attempts = (Number(challenge.attempts) || 0) + 1;
    if (challenge.attempts >= MAX_ATTEMPTS) {
      s.challenges = s.challenges.filter((c) => c.id !== id);
      return true;
    }
    return false;
  });
}

/**
 * Live logins waiting for the owner's approval, described for display.
 *
 * A device cannot approve itself, so the owner has to see the request from a
 * device they already trust. That means the request has to be listable — a
 * challenge nobody can see is a challenge nobody can approve.
 */
function listPendingApprovals() {
  const list = Array.isArray(db.read().challenges) ? db.read().challenges : [];
  const now = Date.now();
  return list
    .filter((c) => c.needsApproval && now - new Date(c.createdAt).getTime() <= TTL_MS)
    .map((c) => ({
      id: c.id,
      userId: c.userId,
      label: require('./devices').labelFor(c.userAgent),
      ip: c.ip || '',
      requestedAt: c.createdAt,
      expiresAt: new Date(new Date(c.createdAt).getTime() + TTL_MS).toISOString(),
    }))
    .sort((a, b) => String(b.requestedAt).localeCompare(String(a.requestedAt)));
}

async function destroyChallenge(id) {
  if (!id) return;
  await db.mutate((s) => {
    s.challenges = (Array.isArray(s.challenges) ? s.challenges : []).filter((c) => c.id !== id);
  });
}

module.exports = {
  TTL_MS,
  MAX_ATTEMPTS,
  createChallenge,
  getChallenge,
  recordFailure,
  listPendingApprovals,
  destroyChallenge,
};
