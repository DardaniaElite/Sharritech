'use strict';

/**
 * Upgrading a shop that is already running.
 *
 * `CREATE TABLE IF NOT EXISTS` does nothing to a table that already exists, so a
 * column added to the schema only reaches a fresh installation. Without an
 * explicit step, an existing shop would silently drop every write to that
 * column — which is exactly what happened to the 2FA secret: enrolment appeared
 * to work and the secret was gone on the next read, so the code was never
 * demanded again and the account was silently unprotected.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');

describe('upgrading an existing SQLite database', () => {
  function oldDatabase() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sharritech-migrate-'));
    const file = path.join(dir, 'store.db');
    const old = new Database(file);
    /* The schema as it was before devices and 2FA existed. */
    old.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, displayName TEXT,
        email TEXT, role TEXT, passwordHash TEXT NOT NULL,
        mustChangePassword INTEGER DEFAULT 1,
        lastLoginAt TEXT, passwordChangedAt TEXT, createdAt TEXT NOT NULL
      );
      CREATE TABLE devices (
        id TEXT PRIMARY KEY, userId TEXT NOT NULL, tokenHash TEXT NOT NULL,
        label TEXT, userAgent TEXT, firstIp TEXT, lastIp TEXT,
        createdAt TEXT NOT NULL, lastSeenAt TEXT, revokedAt TEXT
      );
    `);
    old.prepare('INSERT INTO users VALUES (?,?,?,?,?,?,?,?,?,?)').run(
      'usr_existing', 'admin', 'Admin', '', 'owner', 'hash', 1, null, null, new Date().toISOString()
    );
    old.close();
    return { dir, file };
  }

  test('the existing data survives and the new columns work', async () => {
    const { dir } = oldDatabase();
    process.env.DATA_DIR = dir;
    process.env.DB_BACKEND = 'sqlite';

    /* Fresh module state, so it boots against the database above. */
    for (const key of Object.keys(require.cache)) {
      if (key.includes('/src/db') || key.includes('/src/store')) delete require.cache[key];
    }
    const db = require('../src/db');
    const store = require('../src/store');

    const user = db.read().users[0];
    assert.equal(user && user.username, 'admin', 'the existing account was lost');

    await db.mutate((s) => {
      const target = s.users[0];
      target.totpSecret = 'PENDINGTEST';
      target.recoveryCodes = ['one'];
    });
    assert.equal(db.read().users[0].totpSecret, 'PENDINGTEST', 'the 2FA secret did not persist');
    assert.deepEqual(db.read().users[0].recoveryCodes, ['one']);

    const token = await store.rememberDevice({ userId: user.id, userAgent: 'Chrome', ip: '1.1.1.1' });
    assert.ok(store.findTrustedDevice(token), 'device was not recorded');

    await store.createChallenge({
      id: 'challenge-1',
      userId: user.id,
      needsCode: false,
      needsApproval: true,
      ip: '1.1.1.1',
      userAgent: 'Chrome',
    });
    assert.ok(store.getChallenge('challenge-1'), 'the challenges table was not created');

    fs.rmSync(dir, { recursive: true, force: true });
  });
});
