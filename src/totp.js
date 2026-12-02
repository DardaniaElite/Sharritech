'use strict';

/**
 * Time-based one-time passwords (RFC 6238), the codes an authenticator app
 * shows. Implemented with node:crypto rather than a dependency, because the
 * algorithm is small, stable and entirely defined by the RFC — and an admin
 * login should not depend on a package that could be abandoned.
 *
 * Six digits, SHA-1, thirty-second steps: the defaults every authenticator app
 * assumes. SHA-1 is not a weakness here — it is what the RFC specifies and what
 * the apps implement, and the secret is 160 bits.
 */

const crypto = require('crypto');

const DIGITS = 6;
const STEP_SECONDS = 30;
const SECRET_BYTES = 20; // 160 bits, the RFC 4226 recommendation

/** RFC 4648 base32, which is what authenticator apps accept. */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(input) {
  const clean = String(input).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out = [];
  for (const char of clean) {
    const index = ALPHABET.indexOf(char);
    if (index === -1) continue;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** A fresh secret, base32 encoded, ready to show as a QR/otpauth URL. */
function generateSecret() {
  return base32Encode(crypto.randomBytes(SECRET_BYTES));
}

/** The code for a given counter (step number). Exposed for tests. */
function codeForCounter(secretBuffer, counter) {
  const buffer = Buffer.alloc(8);
  buffer.writeUInt32BE(Math.floor(counter / 2 ** 32), 0);
  buffer.writeUInt32BE(counter >>> 0, 4);

  const digest = crypto.createHmac('sha1', secretBuffer).update(buffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);

  return String(binary % 10 ** DIGITS).padStart(DIGITS, '0');
}

/** The code that should be valid right now. */
function currentCode(secret) {
  const step = Math.floor(Date.now() / 1000 / STEP_SECONDS);
  return codeForCounter(base32Decode(secret), step);
}

/**
 * Check a code the admin typed.
 *
 * A one-step window either side is allowed: clocks drift, and a phone that is
 * four seconds fast should not look like an attack. Wider windows are not
 * allowed — each extra step is another guess an attacker gets.
 */
function verify(secret, token, { window = 1 } = {}) {
  const digits = String(token || '').replace(/\D/g, '');
  if (digits.length !== DIGITS) return false;

  const secretBuffer = base32Decode(secret);
  if (!secretBuffer.length) return false;

  const step = Math.floor(Date.now() / 1000 / STEP_SECONDS);
  for (let offset = -window; offset <= window; offset += 1) {
    const expected = codeForCounter(secretBuffer, step + offset);
    /* Constant-time compare: a plain === leaks how many leading digits matched,
       which is enough to grind a six-digit code down quickly. */
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(digits))) return true;
  }
  return false;
}

/**
 * The otpauth:// URI an authenticator app scans.
 *
 * `issuer` and `account` both appear in the app's list, so the shop name has to
 * be readable there and not just an internal id.
 */
function otpauthUrl({ secret, issuer = 'SharriTech', account = 'admin' }) {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: String(DIGITS),
    period: String(STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

/**
 * Recovery codes.
 *
 * An authenticator app can be lost with the phone. Without a way back in, a
 * dropped phone would lock the shop owner out of their own shop permanently, so
 * each enrolment issues single-use codes to keep somewhere safe.
 */
function generateRecoveryCodes(count = 8) {
  return Array.from({ length: count }, () =>
    crypto.randomBytes(5).toString('hex').toUpperCase().replace(/(.{5})(.{5})/, '$1-$2')
  );
}

function hashRecoveryCode(code) {
  return crypto.createHash('sha256').update(String(code).toUpperCase().replace(/\s/g, '')).digest('hex');
}

module.exports = {
  DIGITS,
  STEP_SECONDS,
  generateSecret,
  currentCode,
  verify,
  otpauthUrl,
  generateRecoveryCodes,
  hashRecoveryCode,
  base32Encode,
  base32Decode,
};
