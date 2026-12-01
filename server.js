'use strict';

/**
 * Entry point. Boots the store, seeds the first admin if needed, starts HTTP.
 */

const fs = require('fs');
const config = require('./src/config');
const db = require('./src/db');
const store = require('./src/store');
const uploads = require('./src/uploads');
const logger = require('./src/logger');
const { createApp } = require('./src/app');

async function main() {
  fs.mkdirSync(config.dataDir, { recursive: true });
  uploads.ensureUploadDir();

  // Load (or create) the data store before serving anything.
  const data = db.load();
  logger.info('store loaded', {
    products: data.products.length,
    categories: data.categories.length,
    users: data.users.length,
    file: db.STORE_FILE,
  });

  if (data.products.length === 0) {
    logger.warn('catalogue is empty — run: npm run migrate');
  }

  await store.ensureSeedAdmin();
  // Expired sessions should not accumulate forever.
  await db.mutate((s) => {
    const now = Date.now();
    s.sessions = s.sessions.filter((session) => new Date(session.expiresAt).getTime() > now);
  });

  const app = createApp();
  const server = app.listen(config.port, config.host, () => {
    logger.info('listening', { url: `http://${config.host}:${config.port}`, env: config.env });
  });

  const shutdown = (signal) => {
    logger.info('shutting down', { signal });
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 8000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  process.on('unhandledRejection', (reason) => {
    logger.error('unhandledRejection', { message: String(reason) });
  });
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
