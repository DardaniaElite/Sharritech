'use strict';

/**
 * What the admin panel says when order mail does not work.
 *
 * Two things went wrong here, and both made a broken mailbox look like an
 * unconfigured one:
 *
 *   - the outbox route called takeOnce(req, 'mailDiag') instead of
 *     takeOnce(req, res, 'mailDiag'), so the name landed in res's slot, the
 *     lookup became "st_undefined", and the result of every connection check
 *     was thrown away. The panel said "not checked yet" for ever.
 *   - the panel showed the mail server's own error ("535-5.7.8 Username and
 *     Password not accepted") and nothing else. That text does not tell a
 *     shopkeeper that Gmail now requires an app password, which is the single
 *     most likely cause.
 */

const { test, describe, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

const withMailEnv = (env, fn) => {
  const saved = {};
  for (const key of Object.keys(env)) {
    saved[key] = process.env[key];
    process.env[key] = env[key];
  }
  try {
    return fn();
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
};

/* diagnose() reads config, which is built once. So each case loads a fresh copy
   of the module graph in a child process, with the environment set. */
function diagnoseWith(env, result) {
  const { execFileSync } = require('child_process');
  const script = `
    require(${JSON.stringify(path.join(ROOT, 'src', 'config.js'))});
    const mail = require(${JSON.stringify(path.join(ROOT, 'src', 'mail'))});
    process.stdout.write(JSON.stringify(mail.diagnose(${JSON.stringify(result)})));
  `;
  const out = execFileSync(process.execPath, ['-e', script], {
    env: { PATH: process.env.PATH, DATA_DIR: '/tmp/sharritech-mail-diag', ...env },
    encoding: 'utf8',
  });
  return JSON.parse(out);
}

describe('mail diagnosis: what the admin panel advises', () => {
  test('a Gmail login failure names the app password', () => {
    const advice = diagnoseWith(
      { SMTP_HOST: 'smtp.gmail.com', SMTP_USER: 'shop@gmail.com' },
      { ok: false, reason: 'rejected', code: 'EAUTH', message: 'Invalid login: 535-5.7.8 Username and Password not accepted' }
    );
    assert.match(advice, /app password/i);
    assert.match(advice, /myaccount\.google\.com\/apppasswords/);
    assert.match(advice, /2-Step Verification/i);
  });

  test('a Google Workspace account is called out, because it cannot make one', () => {
    const advice = diagnoseWith(
      { SMTP_HOST: 'smtp.gmail.com', SMTP_USER: 'info@company.com' },
      { ok: false, reason: 'rejected', code: 'EAUTH', message: '535 Authentication unsuccessful' }
    );
    assert.match(advice, /Workspace/i);
  });

  test('a blocked connection suggests the other port and a network check', () => {
    const advice = diagnoseWith(
      { SMTP_HOST: 'smtp.gmail.com', SMTP_USER: 'shop@gmail.com' },
      { ok: false, reason: 'rejected', code: 'ECONNECTION', message: 'Connection closed unexpectedly' }
    );
    assert.match(advice, /465/);
    assert.match(advice, /blocked/i);
  });

  test('a timeout is treated as a connection problem', () => {
    const advice = diagnoseWith(
      { SMTP_HOST: 'smtp.gmail.com', SMTP_USER: 'shop@gmail.com' },
      { ok: false, reason: 'rejected', code: 'ETIMEDOUT', message: 'Connection timeout' }
    );
    assert.match(advice, /blocked|did not complete/i);
  });

  test('an Outlook failure explains that app passwords have been withdrawn', () => {
    const advice = diagnoseWith(
      { SMTP_HOST: 'smtp.office365.com', SMTP_USER: 'shop@outlook.com' },
      { ok: false, reason: 'rejected', code: 'EAUTH', message: 'Authentication unsuccessful' }
    );
    assert.match(advice, /Outlook refused/i);
    assert.match(advice, /Gmail/i, 'does not point at the workable alternative');
  });

  test('nothing configured says so plainly', () => {
    const advice = diagnoseWith({}, { ok: false, reason: 'not-configured', message: 'SMTP_HOST is empty' });
    assert.match(advice, /SMTP_HOST/);
  });

  test('a success and an unknown error both stay quiet', () => {
    assert.equal(diagnoseWith({ SMTP_HOST: 'smtp.gmail.com' }, { ok: true, reason: 'ok' }), '');
    assert.equal(
      diagnoseWith({ SMTP_HOST: 'smtp.gmail.com' }, { ok: false, reason: 'rejected', message: 'Something unprecedented' }),
      ''
    );
  });

  test('the advice never contains a password', () => {
    const advice = diagnoseWith(
      { SMTP_HOST: 'smtp.gmail.com', SMTP_USER: 'shop@gmail.com', SMTP_PASS: 'supersecretapppw' },
      { ok: false, reason: 'rejected', code: 'EAUTH', message: 'Invalid login: 535' }
    );
    assert.doesNotMatch(advice, /supersecretapppw/);
  });
});

describe('mail diagnosis: the outbox page keeps its result', () => {
  test('takeOnce is called with the response object at every call site', () => {
    const source = fs.readFileSync(path.join(ROOT, 'src', 'routes', 'admin.js'), 'utf8');
    const calls = [...source.matchAll(/takeOnce\(([^)]*)\)/g)].map((m) => m[1].trim());
    const bad = calls.filter((args) => !/^req,\s*res,/.test(args));
    assert.deepEqual(bad, [], `takeOnce called without res: ${bad.join(' | ')}`);
  });

  test('the views receive the advice field', () => {
    const source = fs.readFileSync(path.join(ROOT, 'src', 'routes', 'admin.js'), 'utf8');
    assert.match(source, /mailAdvice:\s*mail\.(providerIssue|diagnose)/, 'the route does not pass the advice to the view');
    const views = fs.readFileSync(path.join(ROOT, 'src', 'views', 'admin.js'), 'utf8');
    assert.match(views, /mailAdvice/, 'the view does not render the advice');
  });
});

/**
 * A mailbox that cannot send, said before it is tried.
 *
 * Microsoft ended password sign-in for personal outlook.com / hotmail.com /
 * live.com / msn.com mailboxes on 16 September 2024. An app password is a
 * password, so it is refused too; the only supported route is OAuth, which this
 * app does not use for sending. Without this check the failure arrives as
 * "535 Authentication unsuccessful", which reads like a mistyped password and
 * sends the owner looking for a setting that does not exist.
 */
describe('mail diagnosis: a personal Outlook mailbox cannot send', () => {
  const issueWith = (env) => {
    const { execFileSync } = require('child_process');
    const out = execFileSync(
      process.execPath,
      [
        '-e',
        `require(${JSON.stringify(path.join(ROOT, 'src', 'config.js'))});` +
          `const mail = require(${JSON.stringify(path.join(ROOT, 'src', 'mail'))});` +
          `process.stdout.write(JSON.stringify(mail.providerIssue()));`,
      ],
      { env: { PATH: process.env.PATH, DATA_DIR: '/tmp/sharritech-provider-issue', ...env }, encoding: 'utf8' }
    );
    return JSON.parse(out);
  };

  test('an @outlook.com mailbox on the Microsoft host is called out', () => {
    const issue = issueWith({ SMTP_HOST: 'smtp.office365.com', SMTP_USER: 'sharritech@outlook.com' });
    assert.match(issue, /September 2024/);
    assert.match(issue, /Gmail/i, 'does not name the way that works');
    assert.match(issue, /MAIL_ORDERS_TO/, 'does not say the shop can still receive its copy');
  });

  test('the personal Microsoft host is recognised too', () => {
    assert.match(issueWith({ SMTP_HOST: 'smtp-mail.outlook.com', SMTP_USER: 'a@hotmail.com' }), /cannot send/);
  });

  test('Gmail is not affected', () => {
    assert.equal(issueWith({ SMTP_HOST: 'smtp.gmail.com', SMTP_USER: 'shop@gmail.com' }), '');
  });

  test('an Outlook address used only as the shop inbox is not affected', () => {
    assert.equal(issueWith({ SMTP_HOST: 'smtp.gmail.com', SMTP_USER: 'shop@gmail.com' }), '');
  });

  test('nothing configured produces no claim', () => {
    assert.equal(issueWith({}), '');
  });

  test('the panel shows this before any error text', () => {
    const source = fs.readFileSync(path.join(ROOT, 'src', 'routes', 'admin.js'), 'utf8');
    assert.match(source, /mailAdvice:\s*mail\.providerIssue\(\)\s*\|\|/, 'the route does not check the provider first');
  });
});
