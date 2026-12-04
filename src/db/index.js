'use strict';

/**
 * Storage facade.
 *
 * Picks the backend named in `DB_BACKEND` (`json` by default, `sqlite` when
 * configured) and exposes one consistent API (`read`, `mutate`, `requestScope`,
 * plus the pure shape helpers) to `src/store/*`.
 *
 * `read()` returns a defensive copy. `requestScope` mounts per-request
 * snapshots via AsyncLocalStorage so one rendering pass reuses a single
 * snapshot without sharing mutable state across concurrent requests.
 */

const { AsyncLocalStorage } = require('node:async_hooks');
const logger = require('../logger');
const shapes = require('./shapes');
const config = require('../config');

const WANTED = config.dbBackend || String(process.env.DB_BACKEND || 'json').toLowerCase();

function selectBackend() {
  if (WANTED === 'sqlite') {
    try {
      return require('./sqlite-backend');
    } catch (err) {
      logger.error({ message: err.message }, 'sqlite backend unavailable, falling back to json');
    }
  }
  return require('./json-backend');
}

const impl = selectBackend();

const backend = impl.backend || impl;
const backendName = (backend && backend.name) || WANTED;
const storeFile = (backend && backend.file) || impl.file || impl.STORE_FILE;

logger.debug({ backend: backendName, file: storeFile }, 'storage backend ready');

const requestContext = new AsyncLocalStorage();

function invalidate() {
  const ctx = requestContext.getStore();
  if (ctx) ctx.holder = null;
}

function read() {
  const ctx = requestContext.getStore();
  if (ctx) {
    if (!ctx.holder) ctx.holder = impl.read();
    return ctx.holder;
  }
  return impl.read();
}

function mutate(fn) {
  return Promise.resolve(impl.mutate(fn)).finally(invalidate);
}

/**
 * Express middleware: scopes a per-request read snapshot via AsyncLocalStorage
 * so rendering one page parses/fetches the store once without racing concurrent
 * requests.
 */
function requestScope(_req, _res, next) {
  requestContext.run({ holder: null }, () => next());
}

module.exports = {
  ...shapes,
  backend,
  backendName,
  file: storeFile,
  STORE_FILE: storeFile,
  read,
  mutate,
  save: () => mutate(() => true),
  load: () => (impl.load ? impl.load() : read()),
  close: () => (backend.close ? backend.close() : undefined),
  isEmpty: () => (backend.isEmpty ? backend.isEmpty() : false),
  invalidate,
  requestScope,
  /** Escape hatch, only valid for the sqlite backend. */
  raw: backend.raw,
};
