'use strict';

/**
 * Remembered devices for the admin login.
 *
 * The idea, and why it is shaped this way:
 *
 *   A password alone means anyone who learns it can sign in from anywhere. A
 *   strict IP allowlist is the obvious answer and a bad one: mobile and home
 *   connections change address constantly, so it locks the owner out of their
 *   own shop. MAC addresses and hardware IDs are not available to a web page at
 *   all — no browser exposes them, at any privilege level.
 *
 *   So the shop remembers the *device* instead, with a token the browser keeps.
 *   The first sign-in from a new device is challenged; once it passes, that
 *   device is trusted and does not ask again. This survives a changing IP,
 *   because it keys on the token rather than the network.
 *
 * Nothing here is a credential by itself: a device token only decides whether a
 * challenge is needed. The password is still required every single time.
 */

const crypto = require('crypto');
const db = require('../db');
const security = require('../security');

/** How long an unused device stays trusted before it has to re-verify. */
const DEVICE_TTL_MS = 180 * 24 * 60 * 60 * 1000; // 180 days

/** Hash the token before storing it, so a stolen store file is not a key. */
function tokenHash(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

/**
 * A readable label, so the owner can tell devices apart in the admin list.
 *
 * Deliberately coarse. The full user agent is stored for the owner's benefit,
 * but the label is what they will scan: "Chrome · Windows" is enough to
 * recognise "that is my laptop" and spot "that is not mine".
 */
function labelFor(userAgent) {
  const ua = String(userAgent || '');
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/.test(ua)
    ? 'Opera'
    : /Firefox\//.test(ua)
    ? 'Firefox'
    : /Chrome\//.test(ua)
    ? 'Chrome'
    : /Safari\//.test(ua)
    ? 'Safari'
    : 'Browser';

  const platform = /iPhone|iPad|iPod/.test(ua)
    ? 'iOS'
    : /Android/.test(ua)
    ? 'Android'
    : /Windows/.test(ua)
    ? 'Windows'
    : /Mac OS X|Macintosh/.test(ua)
    ? 'macOS'
    : /Linux/.test(ua)
    ? 'Linux'
    : 'Unknown';

  return `${browser} · ${platform}`;
}

/**
 * Is this token a device we already trust?
 *
 * Returns the device record so the caller can refresh `lastSeenAt`, or null.
 */
function findTrustedDevice(token) {
  if (!token) return null;
  const hash = tokenHash(token);
  const devices = Array.isArray(db.read().devices) ? db.read().devices : [];
  const device = devices.find((d) => d.tokenHash === hash);
  if (!device) return null;

  /* A device the owner removed must stop working immediately. `revokedAt` is
     what deleting does, so the row survives in the list as history. */
  if (device.revokedAt) return null;
  if (Date.now() - new Date(device.lastSeenAt || device.createdAt).getTime() > DEVICE_TTL_MS) {
    return null;
  }
  return device;
}

function listDevices(userId) {
  const devices = Array.isArray(db.read().devices) ? db.read().devices : [];
  return devices
    .filter((d) => !userId || d.userId === userId)
    .sort((a, b) => String(b.lastSeenAt || '').localeCompare(String(a.lastSeenAt || '')));
}

/**
 * Does this account have any live trusted device at all?
 *
 * The first device has to be allowed in by definition. Without that, a fresh
 * installation would challenge its own owner on the very first sign-in and
 * there would be no trusted device anywhere to approve them — a permanent
 * lockout dressed up as security. Only devices that already exist can vouch for
 * a new one, so the exemption cannot be used twice: after the first sign-in
 * there is always one device, and every later device has to be approved.
 */
function hasTrustedDevice(userId) {
  return listDevices(userId).some((device) => !device.revokedAt);
}

/** Record a new trusted device and return its token (shown to the browser once). */
async function rememberDevice({ userId, userAgent, ip }) {
  const token = crypto.randomBytes(32).toString('base64url');

  await db.mutate((s) => {
    s.devices = Array.isArray(s.devices) ? s.devices : [];
    s.devices.unshift({
      id: db.id('dev'),
      userId,
      tokenHash: tokenHash(token),
      label: labelFor(userAgent),
      userAgent: security.cleanText(userAgent, 300),
      firstIp: security.cleanText(ip, 60),
      lastIp: security.cleanText(ip, 60),
      createdAt: db.nowIso(),
      lastSeenAt: db.nowIso(),
      revokedAt: null,
    });
    /* Keep the list bounded: a device the owner has not used in two years is
       not worth an unbounded array. */
    if (s.devices.length > 100) s.devices.length = 100;
    db.logAudit(s, 'admin', 'device.trusted', labelFor(userAgent));
  });

  return token;
}

/** Note that a trusted device was used, for the admin's "last seen" column. */
async function touchDevice(id, ip) {
  await db.mutate((s) => {
    const device = (Array.isArray(s.devices) ? s.devices : []).find((d) => d.id === id);
    if (!device) return;
    device.lastSeenAt = db.nowIso();
    if (ip) device.lastIp = security.cleanText(ip, 60);
  });
}

/** Remove a device. The token stops working on the next request. */
async function revokeDevice(id, userId) {
  const result = await db.mutate((s) => {
    const device = (Array.isArray(s.devices) ? s.devices : []).find((d) => d.id === id);
    if (!device) return null;
    /* Never let one account revoke another account's device: the id is a
       database key, not an authorisation. */
    if (userId && device.userId !== userId) return null;
    device.revokedAt = db.nowIso();
    db.logAudit(s, 'admin', 'device.revoked', device.label);
    return device;
  });
  if (!result) return { ok: false, error: 'Pajisja nuk u gjet.' };
  return { ok: true, device: result };
}

/**
 * Approve a device that is waiting.
 *
 * The waiting device is not in this list: it has a live challenge but no trust
 * record, because a challenge on its own proves nothing. Approval creates that
 * record, which is what lets the challenge complete on the other browser.
 *
 * `label` and `userAgent` come from the challenge, so the owner sees the same
 * description on both sides.
 */
async function approvePending({ userId, label, userAgent, ip }) {
  const token = crypto.randomBytes(32).toString('base64url');
  const device = await db.mutate((s) => {
    s.devices = Array.isArray(s.devices) ? s.devices : [];
    const entry = {
      id: db.id('dev'),
      userId,
      tokenHash: tokenHash(token),
      label: label || labelFor(userAgent),
      userAgent: security.cleanText(userAgent, 300),
      firstIp: security.cleanText(ip, 60),
      lastIp: security.cleanText(ip, 60),
      createdAt: db.nowIso(),
      lastSeenAt: db.nowIso(),
      revokedAt: null,
    };
    s.devices.unshift(entry);
    db.logAudit(s, 'admin', 'device.approved', entry.label);
    return entry;
  });
  return { ok: true, device, token };
}

/**
 * Create the trust record for a device that was waiting for approval.
 *
 * The record is stamped with the challenge id so the waiting browser can
 * collect it: that browser is the only one holding that id, in an HttpOnly
 * cookie. The token itself is never shown to the approver, so approving a
 * device cannot hand a token to the wrong browser.
 */
async function recordApprovedDevice({ userId, challengeId, userAgent, ip }) {
  const token = crypto.randomBytes(32).toString('base64url');
  await db.mutate((s) => {
    s.devices = Array.isArray(s.devices) ? s.devices : [];
    s.devices.unshift({
      id: db.id('dev'),
      userId,
      tokenHash: tokenHash(token),
      claimId: challengeId,
      label: labelFor(userAgent),
      userAgent: security.cleanText(userAgent, 300),
      firstIp: security.cleanText(ip, 60),
      lastIp: security.cleanText(ip, 60),
      createdAt: db.nowIso(),
      lastSeenAt: db.nowIso(),
      revokedAt: null,
    });
    db.logAudit(s, 'admin', 'device.approved', labelFor(userAgent));
  });
  return { ok: true };
}

/**
 * Collect an approved device: returns the raw token exactly once.
 *
 * The claim is cleared as it is read, so the same approval cannot be picked up
 * twice — not by a replay, and not by another tab.
 */
async function claimApprovedDevice(challengeId) {
  if (!challengeId) return null;
  const token = crypto.randomBytes(32).toString('base64url');
  const result = await db.mutate((s) => {
    const device = (Array.isArray(s.devices) ? s.devices : []).find(
      (d) => d.claimId === challengeId && !d.revokedAt
    );
    if (!device) return null;
    device.claimId = null;
    device.tokenHash = tokenHash(token);
    device.lastSeenAt = db.nowIso();
    return device;
  });
  if (!result) return null;
  return { device: result, token };
}

/** Mark an existing (already-recorded) device as no longer revoked. */
async function trustPendingDevice(id) {
  const result = await db.mutate((s) => {
    const device = (Array.isArray(s.devices) ? s.devices : []).find((d) => d.id === id);
    if (!device) return null;
    device.revokedAt = null;
    device.lastSeenAt = db.nowIso();
    return device;
  });
  if (!result) return { ok: false, error: 'Pajisja nuk u gjet.' };
  return { ok: true, device: result };
}

/** Revoke everything: the "sign out everywhere" button. */
async function revokeAllDevices(userId) {
  await db.mutate((s) => {
    for (const device of Array.isArray(s.devices) ? s.devices : []) {
      if (device.userId === userId && !device.revokedAt) device.revokedAt = db.nowIso();
    }
    db.logAudit(s, 'admin', 'device.revoked-all');
  });
  return { ok: true };
}

module.exports = {
  DEVICE_TTL_MS,
  labelFor,
  tokenHash,
  hasTrustedDevice,
  findTrustedDevice,
  rememberDevice,
  touchDevice,
  listDevices,
  revokeDevice,
  approvePending,
  trustPendingDevice,
  recordApprovedDevice,
  claimApprovedDevice,
  revokeAllDevices,
};
