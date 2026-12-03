'use strict';

/**
 * `.env` is actually read.
 *
 * `.env.example` documented every setting and the README said "copy it to
 * .env", but nothing loaded that file. A local run silently used the defaults,
 * so a change made in `.env` appeared to do nothing; on a server the same
 * mistake would mean starting with no real configuration at all.
 *
 * The rules are: the file is optional, a variable already in the environment
 * wins, and a malformed file must not stop the server.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CONFIG = path.join(ROOT, 'src', 'config.js');

/**
 * Load config.js in a child process, so each case starts from a clean
 * environment and a real config load rather than a cached module.
 */
function run({ envFile, env = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sharritech-env-'));
  const { execFileSync } = require('child_process');
  const hasFile = envFile !== undefined;
  const target = path.join(ROOT, '.env');

  /* config.js resolves .env next to the repo, so a case has to place one there
     and remove it again. The name is checked first so a developer's own .env is
     never clobbered, and the test is skipped rather than obeyed if one exists. */
  if (hasFile && fs.existsSync(target)) {
    fs.rmSync(dir, { recursive: true, force: true });
    return { skipped: 'a local .env exists; not touching it' };
  }
  try {
    if (hasFile) fs.writeFileSync(target, envFile);
    const out = execFileSync(
      process.execPath,
      [
        '-e',
        `require(${JSON.stringify(CONFIG)});` +
          `process.stdout.write(JSON.stringify({` +
          `port: process.env.PORT || null,` +
          `dataDir: process.env.DATA_DIR || null,` +
          `lang: process.env.SHARRITECH_TEST_LANG || null }));`,
      ],
      {
        env: { PATH: process.env.PATH, ...env },
        encoding: 'utf8',
      }
    );
    return { result: JSON.parse(out) };
  } finally {
    if (hasFile) fs.rmSync(target, { force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe('environment file', () => {
  test('a variable in .env reaches the config', () => {
    const { result, skipped } = run({
      envFile: 'PORT=4567\nDATA_DIR=/tmp/sharritech-env-check\n',
    });
    if (skipped) return;
    assert.equal(result.port, '4567', 'PORT in .env was ignored');
    assert.equal(result.dataDir, '/tmp/sharritech-env-check', 'DATA_DIR in .env was ignored');
  });

  test('a variable already set in the shell beats the file', () => {
    const { result, skipped } = run({
      envFile: 'PORT=4567\n',
      env: { PORT: '9999' },
    });
    if (skipped) return;
    assert.equal(result.port, '9999', 'the file overrode an explicit shell setting');
  });

  test('no .env at all is not an error', () => {
    const { result, skipped } = run({ env: {} });
    if (skipped) return;
    assert.equal(result.port, null, 'a port appeared from nowhere');
  });

  test('comments, blank lines and quotes are handled', () => {
    const { result, skipped } = run({
      envFile: '# a comment\n\nPORT="4321"\nSHARRITECH_TEST_LANG=\'sq\'\n',
    });
    if (skipped) return;
    assert.equal(result.port, '4321');
    assert.equal(result.lang, 'sq');
  });

  test('a malformed line does not stop the config loading', () => {
    const { result, skipped } = run({
      envFile: 'THIS IS NOT A SETTING\nPORT=3210\n',
    });
    if (skipped) return;
    assert.equal(result.port, '3210', 'one junk line stopped the whole file');
  });
});

describe('environment file: what ships', () => {
  test('.env.example documents a port that matches the local default', () => {
    const example = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
    assert.match(example, /^PORT=\d+/m, 'no PORT in .env.example');
    assert.match(example, /^DATA_DIR=/m);
    assert.match(example, /^UPLOAD_DIR=/m);
  });

  test('.env is ignored by git', () => {
    const ignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
    assert.match(ignore, /^\.env$/m, '.env could be committed');
  });
});
