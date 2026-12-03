'use strict';

/**
 * "Continue with Google", without an OAuth library.
 *
 * The flow is the standard authorization-code one, and it is small enough to
 * write out in full rather than add a dependency for:
 *
 *   1. /llogaria/google    → redirect to Google with a random `state`
 *   2. /llogaria/google/kthimi → Google returns ?code & ?state
 *   3. exchange the code for an id_token, over TLS, server to server
 *   4. read the identity out of that token
 *
 * Two details that are easy to get wrong and matter here:
 *
 *   - `state` is compared against the value in a short-lived cookie. Without it
 *     an attacker can make a visitor log into the attacker's account, which on a
 *     shop means "your order history" belonging to someone else.
 *   - the id_token is read *after* a direct server-to-server exchange with
 *     Google, not from the browser. A token handed to us by the browser is a
 *     claim; a token we fetched ourselves with our own secret is a fact. The
 *     signature check is therefore unnecessary — but the audience claim is
 *     checked anyway, because that costs nothing and catches a client-id mix-up
 *     between two deployments sharing a secret.
 */

const crypto = require('crypto');
const config = require('./config');
const logger = require('./logger');

const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';

/** Where Google sends the visitor back. Derived from the public URL. */
function redirectUri() {
  const base = config.publicUrl || `http://localhost:${config.port}`;
  return `${base.replace(/\/+$/, '')}/llogaria/google/kthimi`;
}

function isEnabled() {
  return Boolean(config.google.clientId && config.google.clientSecret);
}

/** A fresh state value and PKCE verifier for one attempt. */
function newAttempt() {
  const state = crypto.randomBytes(24).toString('base64url');
  /* PKCE: even if the authorization code leaks (it is in the URL bar and in
     browser history), it cannot be exchanged without this verifier. */
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { state, verifier, challenge };
}

/** The URL to send the browser to. */
function authorizeUrl({ state, challenge }) {
  const params = new URLSearchParams({
    client_id: config.google.clientId,
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: 'openid email profile',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    /* No refresh token: the shop only reads the identity once, at sign-in. */
    access_type: 'online',
    prompt: 'select_account',
  });
  return `${AUTH_ENDPOINT}?${params.toString()}`;
}

/**
 * Exchange the code for tokens.
 *
 * @returns {Promise<{ok: true, claims: object} | {ok: false, error: string}>}
 */
async function exchangeCode(code, verifier) {
  if (!isEnabled()) return { ok: false, error: 'Google sign-in is not configured.' };

  let response;
  try {
    response = await fetch(TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: String(code),
        client_id: config.google.clientId,
        client_secret: config.google.clientSecret,
        redirect_uri: redirectUri(),
        grant_type: 'authorization_code',
        code_verifier: String(verifier || ''),
      }),
    });
  } catch (error) {
    logger.error({ message: error.message }, 'google: token request failed');
    return { ok: false, error: 'Nuk arritëm të kontaktojmë Google. Provoni përsëri.' };
  }

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    logger.warn({ status: response.status, body: body.slice(0, 200) }, 'google: token rejected');
    return { ok: false, error: 'Google nuk e pranoi kërkesën. Provoni përsëri.' };
  }

  const data = await response.json().catch(() => null);
  const idToken = data && data.id_token;
  if (!idToken) return { ok: false, error: 'Google nuk ktheu identitetin.' };

  const claims = decodeIdToken(idToken);
  if (!claims) return { ok: false, error: 'Google nuk ktheu identitetin.' };
  if (claims.aud !== config.google.clientId) {
    logger.warn({ aud: claims.aud }, 'google: id_token audience does not match this client');
    return { ok: false, error: 'Identiteti nuk i përket kësaj faqe.' };
  }
  if (!claims.email || claims.email_verified === false) {
    return { ok: false, error: 'Llogaria Google nuk ka email të verifikuar.' };
  }

  return { ok: true, claims };
}

/**
 * Read the claims out of a JWT.
 *
 * Explicitly *not* verifying the signature, because the token never travels
 * through the browser's hands here: it arrives in a response to a request this
 * server made, authenticated with this server's own client secret. If that
 * channel is compromised, a signature check helps nobody.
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
};
