'use strict';

/**
 * Domain layer.
 *
 * Everything that knows about products, categories, users, sessions, settings
 * and messages lives here. Routes stay thin, and the API is easy to test
 * because nothing in this layer renders HTML.
 *
 * This file was once a single 755-line module. It is now a package of focused
 * modules with one direction of dependency — users and settings know nothing
 * about the catalogue, and nothing imports back into this index — while this
 * index re-exports the whole public surface so every existing call site
 * (`store.listProducts(...)`, `store.login(...)`) is unchanged:
 *
 *   users.js     users, sessions, login, password changes
 *   products.js  product fields, search, sort, pagination, writes
 *   catalog.js   categories and their counts
 *   settings.js  shop settings, the message inbox, dashboard counters
 *   quality.js   duplicate barcodes and missing photos, for the dashboard
 *   orders.js    carts, priced server-side, and their status history
 *   devices.js   remembered admin devices, so a known browser skips the challenge
 *   challenges.js half-finished logins: waiting on a code or on approval
 *   shifts.js    courier duty: the shift, its stops, its proof photos
 */

const users = require('./users');
const products = require('./products');
const catalog = require('./catalog');
const settings = require('./settings');
const quality = require('./quality');
const orders = require('./orders');
const devices = require('./devices');
const challenges = require('./challenges');
const shifts = require('./shifts');
const reviews = require('./reviews');

module.exports = {
  ...users,
  ...products,
  ...catalog,
  ...settings,
  ...quality,
  ...orders,
  ...devices,
  ...challenges,
  ...shifts,
  ...reviews,
};
