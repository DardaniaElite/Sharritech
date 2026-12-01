'use strict';

/**
 * Create a timestamped backup of the catalogue and the uploads folder.
 *
 *   node scripts/backup.js              # writes to ./backups/
 *   node scripts/backup.js /mnt/backups
 *
 * The store is a single JSON document, so a backup is cheap: copy it plus the
 * images. Schedule it with cron (see docs/DEPLOY.md).
 */

const fs = require('fs');
const path = require('path');
const config = require('../src/config');
const db = require('../src/db');

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  let count = 0;
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'originals') continue; // raw sources, not needed for restore
      count += copyDir(source, target);
    } else {
      fs.copyFileSync(source, target);
      count += 1;
    }
  }
  return count;
}

function main() {
  const target = process.argv[2] ? path.resolve(process.argv[2]) : path.join(config.root, 'backups');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const folder = path.join(target, `sharritech-${stamp}`);

  if (!fs.existsSync(db.STORE_FILE)) {
    console.error('No store found at', db.STORE_FILE);
    process.exit(1);
  }

  fs.mkdirSync(folder, { recursive: true });
  fs.copyFileSync(db.STORE_FILE, path.join(folder, 'store.json'));

  const images = fs.existsSync(config.uploadDir) ? copyDir(config.uploadDir, path.join(folder, 'uploads')) : 0;

  const size = fs
    .readdirSync(folder, { recursive: true })
    .reduce((total, file) => {
      const full = path.join(folder, file);
      try {
        return total + fs.statSync(full).size;
      } catch {
        return total;
      }
    }, 0);

  console.log(`✓ Backup written to ${folder}`);
  console.log(`  store.json + ${images} image files (${(size / 1024 / 1024).toFixed(1)} MB)`);
}

main();
