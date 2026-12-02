'use strict';

/**
 * Domain layer — public entry point.
 *
 * The implementation lives in ./store/, split by subject: users and sessions,
 * products, categories, settings and messages, and the catalogue health report.
 * Re-exporting here keeps `require('../store')` working everywhere, which is why
 * no route, view or test had to change when the 755-line module was divided.
 *
 * See ./store/index.js for the map of what lives where.
 */

module.exports = require('./store/index');
