'use strict';

/**
 * "Continue with Microsoft", for the owner's @outlook.com account.
 *
 * This is the Google module with three differences, and only three:
 *
 *   - the endpoints (login.microsoftonline.com, one tenant at a time)
 *   - Microsoft returns no id_token unless the `openid` scope asks for one,
 *     so the code is exchanged for an id_token directly
 *   - `tid` is present and can tell a personal account from a work one; the
 *     shop does not care which, only that the address is the staff address
 *
 * Everything else — the state cookie, PKCE, reading the identity after a
 * server-to-server exchange rather than trusting the browser — is the same
 * reasoning as in `google.js`, and it is explained there once rather than
 * twice.
 *
 * The tenant is `common`: it accepts personal accounts (outlook.com, hotmail,
 * live) and work accounts alike. A single-tenant app would refuse the owner's
 * own address on the day the shop's Microsoft app was registered under a
 * different tenant, which is a self-inflicted outage.
 */

const crypto = require('crypto');
const config = require('./config');
const logger = require('./logger');

const AUTH_ENDPOINT = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize';
const TOKEN_ENDPOINT = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
/** The consumer tenant. A personal account's id_token carries this as `tid`. */
const CONSUMER_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';

/** Where Microsoft sends the staff member back. */
function redirectUri() {
  const base = config.publicUrl || `http://localhost:${config.port}`;
  return `${base.replace(/\/+$/, '')}/admin/microsoft/kthimi`;
}

function isEnabled() {
  return Boolean(config.microsoft.clientId && config.microsoft.clientSecret);
}

function newAttempt() {
  const state = crypto.randomBytes(24).toString('base64url');
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { state, verifier, challenge };
}

function authorizeUrl({ state, challenge }) {
  const params = new URLSearchParams({
    client_id: config.microsoft.clientId,
    redirect_uri: redirectUri(),
    response_type: 'code',
    /* `openid` is what makes Microsoft issue an id_token; `email` asks for the
       address in the claims. Without `openid` the exchange returns access and
       refresh tokens and no identity, which is useless here. */
    scope: 'openid profile email',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    response_mode: 'query',
    prompt: 'select_account',
  });
  return `${AUTH_ENDPOINT}?${params.toString()}`;
}

/**
 * Exchange the code for an id_token and read the identity from it.
 *
 * @returns {Promise<{ok: true, claims: object} | {ok: false, error: string}>}
 */
async function exchangeCode(code, verifier) {
  if (!isEnabled()) return { ok: false, error: 'Microsoft sign-in is not configured.' };

  let response;
  try {
    response = await fetch(TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: String(code),
        client_id: config.microsoft.clientId,
        client_secret: config.microsoft.clientSecret,
        redirect_uri: redirectUri(),
        grant_type: 'authorization_code',
        code_verifier: String(verifier || ''),
        scope: 'openid profile email',
      }),
    });
  } catch (error) {
    logger.error({ message: error.message }, 'microsoft: token request failed');
    return { ok: false, error: 'Nuk arritëm të kontaktojmë Microsoft. Provoni përsëri.' };
  }

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    logger.warn({ status: response.status, body: body.slice(0, 200) }, 'microsoft: token rejected');
    return { ok: false, error: 'Microsoft nuk e pranoi kërkesën. Provoni përsëri.' };
  }

  const data = await response.json().catch(() => null);
  const idToken = data && data.id_token;
  if (!idToken) return { ok: false, error: 'Microsoft nuk ktheu identitetin.' };

  const claims = decodeIdToken(idToken);
  if (!claims) return { ok: false, error: 'Microsoft nuk ktheu identitetin.' };
  if (claims.aud !== config.microsoft.clientId) {
    logger.warn({ aud: claims.aud }, 'microsoft: id_token audience does not match this client');
    return { ok: false, error: 'Identiteti nuk i përket kësaj faqe.' };
  }

  /* Microsoft puts the address in `email` for personal accounts and in
     `preferred_username` for work ones. Take whichever is present: refusing a
     work account because it used the other field is a bug, not a policy. */
  const address = claims.email || claims.preferred_username || '';
  if (!address) {
    return { ok: false, error: 'Llogaria Microsoft nuk kthen email.' };
  }
  claims.email = String(address);

  /* Personal accounts are verified by Microsoft's own sign-up. A work tenant
     can return an unverified address, and because the staff door trusts the
     address to mean a person, an unverified one is refused rather than
     guessing. The value is a string in some tenants and a boolean in others. */
  if (claims.email_verified === false || claims.email_verified === 'false') {
    return { ok: false, error: 'Llogaria Microsoft nuk ka email të verifikuar.' };
  }

  return { ok: true, claims };
}

/**
 * Read the claims out of a JWT.
 *
 * Not verifying the signature, for the same reason as `google.js`: this token
 * arrives in a response to a request this server made, authenticated with this
 * server's secret. It never passed through the browser's hands.
 */
function decodeIdToken(token) {
  const parts = String(token).split('.');
  if (parts.length !== 3) return null;
  try {
    const json = Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    return JSON.parse(json);
  } catch {
    return null;
  }
}

module.exports = {
  isEnabled,
  redirectUri,
  newAttempt,
  authorizeUrl,
  exchangeCode,
  decodeIdToken,
  CONSUMER_TENANT,
};
