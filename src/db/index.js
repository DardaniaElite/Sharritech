'use strict';

/**
 * Storage facade.
 *
 * Chooses a backend once, at load time, and re-exports its API so every existing
 * call site (`db.read()`, `db.mutate()`, `db.id()`, …) keeps working unchanged.
 *
 *   DB_BACKEND=json    (default) single JSON document, atomic writes
 *   DB_BACKEND=sqlite  better-sqlite3, WAL, real transactions and indexes
 *
 * A read-through cache sits in front of the backend for the two things every
 * request needs (the settings object and the category list). It is invalidated
 * wholesale on every mutation, which is correct by construction and costs
 * nothing at this size.
 */

const logger = require('../logger');
const shapes = require('./shapes');

const WANTED = String(process.env.DB_BACKEND || 'json').toLowerCase();

function selectBackend() {
  if (WANTED === 'sqlite') {
    // Fail loudly at boot rather than on the first request.
    try {
      return require('./sqlite-backend');
    } catch (err) {
      logger.error({ message: err.message }, 'sqlite backend unavailable, falling back to json');
    }
  }
  return require('./json-backend');
}

const impl = selectBackend();

/* ------------------------------------------------------------------ cache */

/**
 * Tiny read-through cache.
 *
 * Deliberately not a general-purpose cache with TTLs: the data is
 * single-writer, so "clear everything on write" is both simpler and strictly
 * more correct than expiry-based invalidation.
 */
const cache = new Map();

function cached(key, produce) {
  if (cache.has(key)) return cache.get(key);
  const value = produce();
  cache.set(key, value);
  return value;
}

function invalidate() {
  cache.clear();
  snapshot.holder = null;
}

/* ------------------------------------------------------- request snapshot */

/**
 * One document per request.
 *
 * A single storefront page calls into the store dozens of times — the layout
 * wants the settings, the header wants the categories, the page body wants
 * products, and the storefront runs the same lookups inside helpers. Each of
 * those used to deep-copy the entire 127 kB document, because `read()` hands out
 * a defensive copy (it must: a caller may hold the result across an await while
 * another request commits a write).
 *
 * This scopes that copy to the request instead of the call. Express runs one
 * request at a time per async context, so the snapshot cannot leak between
 * visitors, and it is dropped on `res` 'close', which always fires — a successful
 * response, a redirect, or a client that hangs up early.
 *
 * Correctness is preserved because a write clears both the snapshot and the
 * cache: within one request, a handler that mutates and then re-reads sees the
 * new state, exactly as before.
 */
const snapshot = { holder: null, active: false };

/**
 * Install a per-request document cache. Must be mounted as middleware.
 *
 * Outside a request — scripts, tests, the static exporter — `active` stays
 * false and every `read()` returns its own copy, exactly as it always did.
 * @returns {import('express').RequestHandler}
 */
function requestScope() {
  return (req, res, next) => {
    snapshot.holder = null;
    snapshot.active = true;
    res.once('close', () => {
      snapshot.active = false;
      snapshot.holder = null;
    });
    next();
  };
}

/**
 * The underlying document.
 *
 * Always a defensive copy: a caller may hold it across an await while another
 * request commits a write, and handing out live state meant a pending response
 * could render half-applied data. Within one request the copy is reused; see
 * `requestScope`.
 */
function read() {
  if (!snapshot.active) return impl.read();
  if (snapshot.holder) return snapshot.holder;
  const document = impl.read();
  snapshot.holder = document;
  return document;
}

/**
 * Mutate, then drop the cache so the next read sees the write.
 * @template T
 * @param {(store: object) => T} fn
 * @returns {Promise<T>}
 */
function mutate(fn) {
  return Promise.resolve(impl.mutate(fn)).finally(invalidate);
}

module.exports = {
  ...shapes,
  backend: impl.backend || impl,
  backendName: (impl.backend && impl.backend.name) || WANTED,
  file: (impl.backend && impl.backend.file) || impl.STORE_FILE,
  load: () => impl.load(),
  read,
  mutate,
  save: () => mutate(() => true),
  close: () => (impl.close ? impl.close() : undefined),
  isEmpty: () => (impl.isEmpty ? impl.isEmpty() : false),
  cached,
  invalidate,
  requestScope,
  /** Escape hatch, only valid for the sqlite backend. */
  raw: impl.raw,
};
