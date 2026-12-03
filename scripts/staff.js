'use strict';

/**
 * Create a staff account.
 *
 *   node scripts/staff.js --user arben --role courier
 *   node scripts/staff.js --user arben --role courier --password "..." --name "Arben K."
 *   node scripts/staff.js --user arben --role admin   # promote / create an admin
 *
 * There is no sign-up page for staff, and there should not be: an account that
 * can see every order and every customer's phone number is created from a
 * shell, by someone who already has the server. A courier account can open
 * /dorezimi and nothing else.
 *
 * The password is printed once. It is never written to a log or a file.
 */

const db = require('../src/db');
const security = require('../src/security');

const ROLES = ['admin', 'courier'];

function arg(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index > -1 ? process.argv[index + 1] : null;
}

async function main() {
  const username = String(arg('user') || '').trim().toLowerCase();
  const role = String(arg('role') || 'courier').trim().toLowerCase();
  const displayName = arg('name') || '';
  const chosen = arg('password');

  if (!username) {
    console.error('\n✖ --user is required.  e.g. --user arben --role courier\n');
    process.exitCode = 1;
    return;
  }
  if (!ROLES.includes(role)) {
    console.error(`\n✖ --role must be one of: ${ROLES.join(', ')}\n`);
    process.exitCode = 1;
    return;
  }
  if (chosen !== null && String(chosen).length < security.PASSWORD_MIN) {
    console.error(`\n✖ The password must be at least ${security.PASSWORD_MIN} characters.\n`);
    process.exitCode = 1;
    return;
  }

  const password = chosen || security.generatePassword(16);
  const hash = security.hashPassword(password);

  const existing = db.read().users.find((u) => u.username === username);

  if (existing) {
    /* Existing account: change the role and, if a password was given, the
       password. Nothing else is touched. */
    await db.mutate((s) => {
      const user = s.users.find((u) => u.username === username);
      if (!user) return;
      user.role = role;
      if (displayName) user.displayName = displayName;
      if (chosen) {
        user.passwordHash = hash;
        user.passwordChangedAt = db.nowIso();
      }
      db.logAudit(s, 'system', 'staff.updated', `${username} → ${role}`);
    });
    console.log(`\n✓ ${username} is now "${role}".`);
    if (chosen) console.log('  Password set to the one you passed.\n');
    else console.log('  Password unchanged.\n');
    return;
  }

  await db.mutate((s) => {
    s.users.push({
      id: db.id('usr'),
      username,
      displayName: displayName || username,
      email: '',
      role,
      passwordHash: hash,
      /* A courier is not forced through a password change: they are handed a
         temporary password by whoever hired them, and the screen they reach
         cannot do anything but mark a delivery done. An admin is. */
      mustChangePassword: role === 'admin',
      createdAt: db.nowIso(),
      lastLoginAt: null,
      passwordChangedAt: null,
    });
    db.logAudit(s, 'system', 'staff.created', `${username} (${role})`);
  });

  console.log('\n' + '='.repeat(52));
  console.log(`  Account created — role: ${role}`);
  console.log('='.repeat(52));
  console.log(`  Username : ${username}`);
  console.log(`  Password : ${password}`);
  console.log(`  Opens    : ${role === 'courier' ? '/dorezimi' : '/admin'}`);
  console.log('='.repeat(52) + '\n');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
