'use strict';

/**
 * Storage facade — public entry point.
 *
 * The implementation lives in ./db/index.js, beside the two backends. This file
 * exists so `require('../db')` resolves from src/ the way every call site
 * already expects.
 *
 * It is a plain re-export rather than a symlink. The symlink it replaces was
 * committed as git mode 120000, which GitHub renders as one deleted file plus
 * one added file, so the pull request showed src/db.js twice and the second copy
 * as a single line. A symlink also does not survive a Windows checkout or a
 * tooling tarball, and this file is on the hot path of every request.
 */

module.exports = require('./db/index');
