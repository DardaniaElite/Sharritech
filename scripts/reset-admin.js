'use strict';

/**
 * Recover from a lost admin password.
 *
 *   node scripts/reset-admin.js                 # reset the first admin, print a new password
 *   node scripts/reset-admin.js --user miradmin # reset / create a specific username
 *
 * Requires shell access to the server (or Render/Railway shell). That is
 * deliberate: there is no public "reset password" endpoint that could be abused.
 */

const config = require('../src/config');
const db = require('../src/db');
const security = require('../src/security');

async function main() {
  const args = process.argv.slice(2);
  const userIndex = args.indexOf('--user');
  const requested = userIndex > -1 ? args[userIndex + 1] : null;

  const store = db.read();
  const target = requested
    ? store.users.find((u) => u.username.toLowerCase() === requested.toLowerCase())
    : store.users.find((u) => u.role === 'admin') || store.users[0];

  const password = security.generatePassword(16);
  const hash = security.hashPassword(password);

  if (!target) {
    const user = {
      id: db.id('usr'),
      username: (requested || config.admin.username || 'admin').toLowerCase(),
      displayName: 'Administrator',
      email: '',
      role: 'admin',
      passwordHash: hash,
      mustChangePassword: true,
      createdAt: db.nowIso(),
      lastLoginAt: null,
      passwordChangedAt: null,
    };
    await db.mutate((s) => {
      s.users.push(user);
      db.logAudit(s, 'system', 'admin.created', user.username);
    });
    print(user.username, password, true);
    return;
  }

  await db.mutate((s) => {
    const user = s.users.find((u) => u.id === target.id);
    user.passwordHash = hash;
    user.mustChangePassword = true;
    user.passwordChangedAt = null;
    // Force every existing session out.
    s.sessions = s.sessions.filter((session) => session.userId !== target.id);
    db.logAudit(s, 'system', 'admin.password-reset', user.username);
  });

  print(target.username, password, false);
}

function print(username, password, created) {
  const line = '='.repeat(60);
  console.log(`\n${line}`);
  console.log(created ? '  SharriTech — llogari e re administrimi' : '  SharriTech — fjalëkalim i ri');
  console.log(line);
  console.log(`  Përdoruesi : ${username}`);
  console.log(`  Fjalëkalimi: ${password}`);
  console.log('  Të gjitha sesionet u shkëputën. Ndryshojeni pas hyrjes.');
  console.log(`${line}\n`);
}

main().catch((err) => {
  console.error('Reset failed:', err.message);
  process.exit(1);
});
