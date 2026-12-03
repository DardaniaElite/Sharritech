'use strict';

/**
 * Add or update a staff account.
 *
 *   node scripts/add-staff.js --username arben --name "Arben" --email arben@sharritech.com
 *   node scripts/add-staff.js --username arben --role courier --password '…'
 *   node scripts/add-staff.js --username arben --disable
 *
 * Why a script and not a form only: the very first worker has to exist before
 * anyone can sign in to add them, and a shell prompt is the one channel that
 * cannot be reached from the internet. Once there is an owner, the admin panel
 * is the better place for this; the script remains for recovery and for a
 * hosting panel with no browser.
 *
 * Two rules it enforces rather than warns about:
 *   - the email, if given, is unique across staff, because it is the key the
 *     Google sign-in matches on;
 *   - a role must be `admin` or `courier`. Anything else would be a role that
 *     no guard in the application knows how to treat.
 */

const db = require('../src/db');
const security = require('../src/security');

const ROLES = ['admin', 'courier'];

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

function has(name) {
  return process.argv.includes(`--${name}`);
}

async function main() {
  const username = String(arg('username', '')).trim().toLowerCase();
  if (!username) {
    console.error('\n✖ --username is required.\n');
    process.exitCode = 1;
    return;
  }

  const role = String(arg('role', 'courier')).trim().toLowerCase();
  if (!ROLES.includes(role)) {
    console.error(`\n✖ --role must be one of: ${ROLES.join(', ')}\n`);
    process.exitCode = 1;
    return;
  }

  const email = String(arg('email', '')).trim().toLowerCase();
  const name = String(arg('name', username)).trim();
  const disable = has('disable');
  const chosen = arg('password');

  if (chosen && chosen.length < 10) {
    console.error('\n✖ The password must be at least 10 characters.\n');
    process.exitCode = 1;
    return;
  }

  const store = db.read();
  const existing = (store.users || []).find((u) => u.username === username);

  /* The email is the key the OAuth door matches on, so two staff records with
     one address would make "who is this?" ambiguous. */
  if (email) {
    const clash = (store.users || []).find(
      (u) => u.username !== username && String(u.email || '').toLowerCase() === email
    );
    if (clash) {
      console.error(`\n✖ ${email} is already the email on "${clash.username}".\n`);
      process.exitCode = 1;
      return;
    }
  }

  const password = chosen || (existing ? null : security.generatePassword(14));
  const hash = password ? security.hashPassword(password) : null;

  await db.mutate((s) => {
    s.users = Array.isArray(s.users) ? s.users : [];
    const found = s.users.find((u) => u.username === username);

    if (found) {
      found.role = role;
      if (name) found.displayName = name;
      if (email) found.email = email;
      if (hash) {
        found.passwordHash = hash;
        found.passwordChangedAt = db.nowIso();
      }
      if (disable) {
        found.disabledAt = db.nowIso();
      } else {
        delete found.disabledAt;
      }
      db.logAudit(s, 'admin', 'staff.update', `${username} (${role})`);
      return;
    }

    s.users.push({
      id: db.id('usr'),
      username,
      displayName: name,
      email,
      role,
      passwordHash: hash,
      mustChangePassword: Boolean(hash),
      createdAt: db.nowIso(),
      disabledAt: disable ? db.nowIso() : '',
      lastLoginAt: '',
    });
    db.logAudit(s, 'admin', 'staff.create', `${username} (${role})`);
  });

  console.log(`\n${existing ? 'Updated' : 'Created'} ${role} "${username}"${email ? ` <${email}>` : ''}.`);
  if (password) {
    console.log(`Password: ${password}`);
    console.log('It must be changed at first sign-in.');
  }
  if (disable) console.log('This account is disabled and cannot sign in.');
  if (email) {
    console.log(
      `\nGoogle sign-in: add https://<your-domain>/admin/google/kthimi to the OAuth client,\n` +
        `then this address can use the Google button. Without GOOGLE_CLIENT_ID the\n` +
        `password above is the only way in.`
    );
  } else {
    console.log('\nNo email set, so the Google button will not work for this account.');
  }
  console.log('');
}

main().catch((error) => {
  console.error(`\n✖ ${error.message}\n`);
  process.exitCode = 1;
});
