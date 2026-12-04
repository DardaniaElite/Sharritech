'use strict';

/**
 * JSON document backend.
 *
 * This is the zero-dependency storage adapter: one JSON document, loaded into
 * memory once, written atomically. It stays the default because it makes the
 * project deployable anywhere with no build step, and because a single shop
 * genuinely does not need more (see docs/ARCHITECTURE.md for when to switch).
 *
 * What it guarantees:
 *   - **Atomic writes.** The document is written to a temp file in the same
 *     directory, fsync'd, then `rename()`d over the live file. A crash mid-write
 *     leaves the old file intact, never a truncated one.
 *   - **Serialised mutations.** Every `mutate()` is appended to a promise chain,
 *     so two concurrent requests cannot interleave read-modify-write.
 *   - **Rollback on failure.** If the callback throws, the in-memory document is
 *     restored from the last good snapshot so a failed request cannot leave the
 *     process serving half-applied data.
 *   - **Recovery.** A corrupt primary file falls back to `store.json.bak`, and
 *     that falls back to a fresh empty document, so a bad file never bricks the
 *     site.
 *
 * The shape of the document is the same one the SQLite adapter exposes, so
 * switching backends does not change a single call site in `store.js`.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../config');
const logger = require('../logger');
const { nowIso, id, slugify, uniqueSlug, emptyStore, STORE_VERSION } = require('./shapes');

const STORE_FILE = path.join(config.dataDir, 'store.json');
const BACKUP_FILE = path.join(config.dataDir, 'store.json.bak');

/** @type {object|null} */
let cache = null;
/** Promise chain that serialises writes. */
let writeQueue = Promise.resolve();

function ensureDir() {
  fs.mkdirSync(config.dataDir, { recursive: true });
}

/** Forward-compatible merge: add fields introduced by newer versions. */
function migrateShape(store) {
  const base = emptyStore();
  const merged = {
    ...base,
    ...store,
    settings: { ...base.settings, ...(store.settings || {}) },
  };
  for (const key of ['users', 'sessions', 'categories', 'products', 'messages', 'audit']) {
    if (!Array.isArray(merged[key])) merged[key] = [];
  }
  merged.version = STORE_VERSION;
  return merged;
}

/** Defensive read: a corrupt file must never take the site down. */
function readFromDisk() {
  ensureDir();
  for (const candidate of [STORE_FILE, BACKUP_FILE]) {
    if (!fs.existsSync(candidate)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        if (candidate === BACKUP_FILE) {
          logger.warn({ file: candidate }, 'primary store unreadable, recovered from backup');
        }
        return migrateShape(parsed);
      }
    } catch (err) {
      logger.error({ file: candidate, message: err.message }, 'store file is not valid JSON');
    }
  }
  return null;
}

function writeAtomicSync(store) {
  ensureDir();
  store.updatedAt = nowIso();
  const payload = JSON.stringify(store, null, 2);
  // The temp file must live in the same directory as the target: rename() is
  // only atomic within a filesystem, and /tmp is often a different one.
  const tmp = `${STORE_FILE}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;

  if (fs.existsSync(STORE_FILE)) {
    try {
      fs.copyFileSync(STORE_FILE, BACKUP_FILE);
    } catch (err) {
      logger.warn({ message: err.message }, 'store backup copy failed');
    }
  }

  const fd = fs.openSync(tmp, 'w', 0o600);
  try {
    fs.writeFileSync(fd, payload, 'utf8');
    // fsync before rename: without it a power cut can leave an empty file that
    // has the right name.
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, STORE_FILE);
}

/** Deep copy used for rollback. Cheap enough at this document size. */
function snapshot(store) {
  return JSON.parse(JSON.stringify(store));
}

const backend = {
  name: 'json',
  file: STORE_FILE,

  /** Load (or create) the document. Safe to call repeatedly. */
  load() {
    if (cache) return cache;
    cache = readFromDisk() || emptyStore();
    return cache;
  },

  /**
   * Read-only accessor.
   *
   * Returns a defensive copy. Callers routinely hold the result across an
   * `await` (a route renders a page while another request commits a write), and
   * handing out the live object meant a pending response could render
   * half-applied data. At this document size the copy is microseconds.
   */
  read() {
    return snapshot(backend.load());
  },

  /**
   * Mutate the document.
   *
   * The callback receives the live object and may change it in place; whatever
   * it returns is passed back to the caller. All mutations are serialised.
   *
   * @template T
   * @param {(store: object) => T} fn
   * @returns {Promise<T>}
   */
  mutate(fn) {
    const run = () => {
      const store = backend.load();
      const before = snapshot(store);
      let result;
      try {
        result = fn(store);
      } catch (err) {
        // Restore in-memory state: a partially applied mutation must not leak
        // into the next request.
        Object.assign(store, before);
        throw err;
      }
      try {
        writeAtomicSync(store);
      } catch (err) {
        Object.assign(store, before);
        throw err;
      }
      return result;
    };
    const next = writeQueue.then(run, run);
    // Keep the chain alive even when a write fails, otherwise every later
    // mutation would inherit the rejection.
    writeQueue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  },

  /** Force a write (used by scripts that update the file directly). */
  save() {
    return backend.mutate(() => true);
  },

  /** Close any resources. The JSON backend keeps no handles. */
  close() {
    cache = null;
  },

  /** Whether the document has any content yet. */
  isEmpty() {
    const store = backend.read();
    return store.products.length === 0 && store.categories.length === 0;
  },
};

module.exports = {
  backend,
  // Re-exported so call sites can keep using `db.read()` / `db.mutate()`.
  load: backend.load,
  read: backend.read,
  mutate: backend.mutate,
  save: backend.save,
  close: backend.close,
  isEmpty: backend.isEmpty,
  STORE_FILE,
  STORE_VERSION,
  nowIso,
  id,
  slugify,
  uniqueSlug,
  emptyStore,
  migrateShape,
};
