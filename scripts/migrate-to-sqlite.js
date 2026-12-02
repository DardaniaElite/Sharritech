'use strict';

/**
 * Import an existing `data/store.json` into SQLite.
 *
 *   npm run db:sqlite            # import data/store.json
 *   node scripts/migrate-to-sqlite.js --from /path/store.json --dry-run
 *
 * Refuses to overwrite a database that already holds products unless `--force`
 * is given, so running it twice cannot silently replace newer data with an old
 * export.
 */

const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const FORCE = args.includes('--force');
const fromIndex = args.indexOf('--from');
const SOURCE =
  fromIndex > -1 && args[fromIndex + 1]
    ? path.resolve(args[fromIndex + 1])
    : path.resolve(__dirname, '..', 'data', 'store.json');

process.env.DB_BACKEND = 'sqlite';

const shapes = require('../src/db/shapes');
const config = require('../src/config');

async function main() {
  if (!fs.existsSync(SOURCE)) {
    console.error(`\n✖ No store to import at ${SOURCE}`);
    console.error('  Pass --from <file> or run the site once to create one.\n');
    process.exitCode = 1;
    return;
  }

  const raw = fs.readFileSync(SOURCE, 'utf8');
  let document;
  try {
    document = JSON.parse(raw);
  } catch (err) {
    console.error(`\n✖ ${SOURCE} is not valid JSON: ${err.message}\n`);
    process.exitCode = 1;
    return;
  }

  const counts = Object.fromEntries(
    ['products', 'categories', 'users', 'messages', 'sessions', 'audit'].map((key) => [
      key,
      Array.isArray(document[key]) ? document[key].length : 0,
    ])
  );

  console.log(`\nImport into SQLite`);
  console.log(`  source : ${SOURCE}`);
  console.log(`  target : ${path.join(config.dataDir, 'store.db')}`);
  for (const [key, value] of Object.entries(counts)) {
    console.log(`  ${key.padEnd(11)}: ${value}`);
  }

  if (DRY) {
    console.log('\nDry run — nothing written.\n');
    return;
  }

  const sqlite = require('../src/db/sqlite-backend');

  if (!sqlite.isEmpty() && !FORCE) {
    console.error(
      '\n✖ The SQLite database already has products. Re-run with --force to replace it,\n' +
        '  or delete the file first if it is stale.\n'
    );
    process.exitCode = 1;
    return;
  }

  // Sessions are deliberately not carried over: they belong to the old process
  // and carrying stale tokens across a storage migration is a security bug.
  await sqlite.mutate((store) => {
    store.settings = { ...shapes.emptyStore().settings, ...(document.settings || {}) };
    for (const key of ['products', 'categories', 'users', 'messages', 'audit']) {
      store[key] = Array.isArray(document[key]) ? document[key] : [];
    }
    store.sessions = [];
  });

  sqlite.close();

  const check = require('../src/db/sqlite-backend');
  const after = check.read();
  console.log(`\n✓ Imported ${after.products.length} product(s), ${after.categories.length} category(ies).`);
  console.log('  Set DB_BACKEND=sqlite and restart to use it.');
  console.log('  Old sessions were dropped on purpose; log in again.\n');
  check.close();
}

main().catch((err) => {
  console.error('\n✖ Import failed:', err.message);
  process.exitCode = 1;
});
