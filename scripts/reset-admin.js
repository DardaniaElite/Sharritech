'use strict';

/**
 * Recover from a lost admin password.
 *
 *   node scripts/reset-admin.js                      # reset the first admin, print a new password
 *   node scripts/reset-admin.js --user miradmin      # reset / create a specific username
 *   node scripts/reset-admin.js --user a --password b  # set both explicitly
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
  const passIndex = args.indexOf('--password');
  const chosenPassword = passIndex > -1 ? args[passIndex + 1] : null;

  if (chosenPassword !== null && chosenPassword.length < 10) {
    console.error('\n✖ The password must be at least 10 characters.\n');
    process.exitCode = 1;
    return;
  }

  const store = db.read();
  const target = requested
    ? store.users.find((u) => u.username.toLowerCase() === requested.toLowerCase())
    : store.users.find((u) => u.role === 'admin') || store.users[0];

  const password = chosenPassword || security.generatePassword(16);
  const hash = security.hashPassword(password);

  /**
   * A user was asked for by name but does not exist. Rename the existing admin
   * instead of adding a second account — two working logins where the owner
   * expects one is a security problem, and the leftover account keeps its old
   * password forever.
   */
  const renameExisting = Boolean(requested) && !target && store.users.length > 0;
  if (renameExisting) {
    const only = store.users.find((u) => u.role === 'admin') || store.users[0];
    await db.mutate((s) => {
      const user = s.users.find((u) => u.id === only.id);
      user.username = requested.toLowerCase();
      user.passwordHash = hash;
      user.mustChangePassword = true;
      user.passwordChangedAt = null;
      s.sessions = s.sessions.filter((session) => session.userId !== user.id);
      db.logAudit(s, 'system', 'admin.renamed', `${only.username} -> ${user.username}`);
    });
    print(requested, password, false);
    return;
  }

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
    if (requested && user.username !== requested.toLowerCase()) {
      user.username = requested.toLowerCase();
    }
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
