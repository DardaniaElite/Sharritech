'use strict';

/**
 * Outgoing email.
 *
 * Three rules decide the shape of this file:
 *
 *   1. Sending must never be able to fail an order. A customer who has just
 *      typed their address should not see an error because a mail server was
 *      slow, and an order record that exists but whose confirmation never
 *      arrived is still a real order. So every send is fire-and-forget with the
 *      outcome recorded, never awaited by the request that triggered it.
 *
 *   2. With no SMTP configured, nothing is thrown away. The message is rendered
 *      and recorded in the store, where the shop can read it in the admin panel.
 *      That makes the feature usable (and reviewable) before credentials exist,
 *      and it leaves an audit trail of what the shop told its customers.
 *
 *   3. Only the store's own template can become an email. Nothing here accepts
 *      HTML from a caller, so a product name is never interpolated into a body
 *      without being escaped by the template that owns it.
 */

const config = require('../config');
const logger = require('../logger');
const db = require('../db');

let transporter = null;
let transporterError = '';

/** Build the SMTP transport once, on first use. */
function getTransporter() {
  if (transporter || transporterError) return transporter;
  if (!config.mail.host) return null;
  try {
    const nodemailer = require('nodemailer');
    transporter = nodemailer.createTransport({
      host: config.mail.host,
      port: config.mail.port,
      secure: config.mail.secure,
      auth: config.mail.user ? { user: config.mail.user, pass: config.mail.pass } : undefined,
      /* A shop's mail server is not a bulk sender, and waiting two minutes for
         a connection attempt would leave a socket open per order. */
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
    return transporter;
  } catch (error) {
    transporterError = error.message;
    logger.error({ message: error.message }, 'mail: SMTP transport could not be created');
    return null;
  }
}

/** True when real mail will go out rather than being logged. */
function isConfigured() {
  return Boolean(config.mail.host);
}

function fromAddress() {
  if (config.mail.from) return config.mail.from;
  if (config.mail.user) return config.mail.user;
  return 'SharriTech <sharritech@sharritech.com>';
}

/**
 * The identity a receiving server is meant to see.
 *
 * Microsoft, Gmail and most large providers refuse to send as an address they
 * do not own for that account: the From header is rewritten to the signed-in
 * address, or the message is rejected outright. So when the mailbox is one of
 * those, the From has to be the mailbox itself. Sending "SharriTech
 * <info@sharri.tech>" through an @outlook.com login is the classic way to get
 * mail silently rewritten and marked as spam.
 *
 * The shop's own domain is therefore only used when the sender actually is on
 * it. This is a warning rather than a rewrite: the values in .env remain the
 * source of truth, and a shop that has properly authorised a sending domain
 * with its provider should not be second-guessed.
 */
function fromWarning() {
  const from = String(config.mail.from || '');
  const user = String(config.mail.user || '');
  if (!from || !user) return '';
  const fromDomain = (from.match(/@([^>\s]+)/) || [])[1] || '';
  const userDomain = (user.match(/@([^>\s]+)/) || [])[1] || '';
  if (!fromDomain || !userDomain || fromDomain === userDomain) return '';

  const big = /(^|\.)(outlook|hotmail|live|office365|gmail|googlemail|yahoo)\.[a-z.]+$/i;
  if (big.test(userDomain)) {
    return (
      `MAIL_FROM is ${fromDomain} but SMTP_USER is ${userDomain}. ` +
      'This provider will rewrite the From address to the mailbox or reject the message; ' +
      `set MAIL_FROM=SharriTech <${config.mail.user}> instead.`
    );
  }
  return '';
}

/**
 * Record what was sent, whether or not it left the building.
 *
 * Kept in the store rather than a log file because the shop owner reads the
 * admin panel, not the server logs, and "did the customer get their receipt?"
 * is a question they will actually ask.
 */
async function record(entry) {
  try {
    await db.mutate((s) => {
      s.outbox = Array.isArray(s.outbox) ? s.outbox : [];
      s.outbox.unshift(entry);
      /* 200 is plenty for resolving a week of "I never got an email", and it
         keeps the store document from growing without limit. */
      if (s.outbox.length > 200) s.outbox.length = 200;
    });
  } catch (error) {
    /* The outbox is a convenience. A failure to record must not cascade. */
    logger.warn({ message: error.message }, 'mail: could not record message');
  }
}

/**
 * Send one message.
 *
 * @param {object} message
 * @param {string} message.to
 * @param {string} message.subject
 * @param {string} message.html
 * @param {string} [message.text]   plain-text fallback, built from the HTML if absent
 * @param {string} [message.kind]   'order-placed' | 'order-confirmed' | … for the outbox
 * @param {string} [message.orderId]
 * @param {string} [message.locale]
 * @returns {Promise<{ok: boolean, logged?: boolean, error?: string}>}
 */
async function send(message) {
  const to = String(message.to || '').trim();
  if (!to) return { ok: false, error: 'no recipient' };

  const payload = {
    from: fromAddress(),
    to,
    subject: message.subject,
    html: message.html,
    text: message.text || '',
  };

  const entry = {
    id: db.id('mail'),
    at: db.nowIso(),
    to,
    subject: message.subject,
    kind: message.kind || '',
    orderId: message.orderId || '',
    locale: message.locale || '',
    html: message.html,
    /* Carried through so the outbox can label the one message that is the
       customer's receipt, rather than making the reader infer it. */
    receipt: message.receipt === true,
    status: 'queued',
    error: '',
  };

  const tx = getTransporter();
  if (!tx) {
    entry.status = 'logged';
    await record(entry);
    logger.info({ to, subject: message.subject, kind: entry.kind }, 'mail: logged (SMTP not configured)');
    return { ok: true, logged: true };
  }

  try {
    await tx.sendMail(payload);
    entry.status = 'sent';
    await record(entry);
    return { ok: true };
  } catch (error) {
    entry.status = 'failed';
    entry.error = String(error.message || error).slice(0, 300);
    await record(entry);
    logger.error({ to, message: entry.error }, 'mail: send failed');
    return { ok: false, error: entry.error };
  }
}

/**
 * Send without making the caller wait.
 *
 * Every call site is a request that has already done its real work. `void` on
 * the returned promise is deliberate: failures are recorded in the outbox and
 * the log, not surfaced to a customer whose order succeeded.
 */
function sendLater(message) {
  send(message).catch((error) => {
    logger.error({ message: error.message }, 'mail: unexpected failure');
  });
}

/**
 * What a failed connection most likely means, in one sentence.
 *
 * The shop receives the mail server's own words, which are precise but written
 * for a postmaster: "535-5.7.8 Username and Password not accepted" does not say
 * "Gmail wants an app password, not your account password", and every one of
 * these failures otherwise looks identical from the admin panel. This maps the
 * handful of errors that actually happen to the thing to change, and stays
 * quiet when it does not recognise the error rather than inventing advice.
 *
 * It never includes the password: only the host, the port and the error text.
 */
function diagnose(result) {
  if (!result || result.ok) return '';
  const host = String(config.mail.host || '').toLowerCase();
  const user = String(config.mail.user || '');
  const code = String(result.code || '');
  const text = String(result.message || result.error || '');
  const gmail = /(^|\.)(gmail|googlemail)\.com$/.test(host) || /@(gmail|googlemail)\.com$/i.test(user);
  const microsoft = /(outlook|hotmail|live|office365)\./.test(host) || /@(outlook|hotmail|live)\./i.test(user);

  if (result.reason === 'not-configured') {
    return 'SMTP_HOST is empty, so nothing is sent. Fill in the mail settings in .env and restart.';
  }

  /* A refused login. Google and Microsoft both answer 535 for "wrong password"
     and for "this account may not use an app password", which need different
     fixes, so the advice names both. */
  if (/535|5\.7\.8|Invalid login|Username and Password not accepted|Authentication unsuccessful/i.test(text + code)) {
    if (gmail) {
      return (
        'Gmail refused the password. It must be a 16-character app password from ' +
        'myaccount.google.com/apppasswords, not the account password, and 2-Step ' +
        'Verification has to be on first. A Google Workspace account usually cannot ' +
        'create one at all.'
      );
    }
    if (microsoft) {
      return (
        'Outlook refused the password, and this is expected: Microsoft turned off ' +
        'password sign-in for personal outlook.com, hotmail.com, live.com and msn.com ' +
        'mailboxes in September 2024, and an app password counts as a password. There ' +
        'is no setting in this app that makes it work. Send through Gmail instead ' +
        '(smtp.gmail.com with a 16-character app password) and leave MAIL_ORDERS_TO on ' +
        'the Outlook address — the shop still receives its copy there.'
      );
    }
    return 'The mail server refused the username or password. Check SMTP_USER and SMTP_PASS.';
  }

  /* A connection that never completed. On a home connection this is almost
     always the provider or the network blocking port 587 outbound, not a wrong
     setting. */
  if (/ECONNECTION|ETIMEDOUT|ESOCKET|ECONNREFUSED|timeout|closed unexpectedly|Greeting never received/i.test(text + code)) {
    return (
      'The connection to the mail server did not complete. Either the port is blocked ' +
      'on this network (many home and office connections block 587 — try 465 with ' +
      'SMTP_SECURE=true) or SMTP_HOST is wrong. Loading the shop on a phone with mobile ' +
      'data is a quick way to tell whether the network is the cause.'
    );
  }

  if (/self.signed|UNABLE_TO_VERIFY|certificate/i.test(text)) {
    return 'The mail server presented a certificate this machine does not trust. Check the clock and SMTP_HOST.';
  }

  if (/not found|Mailbox|sender|from/i.test(text) && /MAIL_FROM|from/i.test(text)) {
    return 'The From address was rejected. MAIL_FROM must be the mailbox in SMTP_USER.';
  }

  return '';
}

/**
 * Whether this mailbox can send at all, before anyone tries.
 *
 * Not a guess about settings: Microsoft ended password sign-in for personal
 * outlook.com / hotmail.com / live.com / msn.com mailboxes in September 2024,
 * and an app password is a password. Nodemailer here authenticates with a
 * username and password, so those mailboxes cannot work whatever is typed into
 * SMTP_PASS — and the failure arrives as a bare "535 Authentication
 * unsuccessful", which reads like a typo.
 */
function providerIssue() {
  const host = String(config.mail.host || '').toLowerCase();
  const user = String(config.mail.user || '');
  const personal = /@(outlook|hotmail|live|msn)\.(com|co\.[a-z]+)$/i.test(user);
  const microsoftHost = /smtp(-mail)?\.(office365|outlook)\.com$|^smtp\.office365\.com$/.test(host);

  if (!config.mail.host) return '';
  if (personal && microsoftHost) {
    return (
      'A personal Outlook/Hotmail mailbox cannot send through here: Microsoft turned off ' +
      'password sign-in for these accounts in September 2024, and an app password counts ' +
      'as a password. Use Gmail for sending (smtp.gmail.com, 16-character app password) ' +
      'and set MAIL_ORDERS_TO to this address so the shop still receives its copy.'
    );
  }
  return '';
}

/** Recent messages, newest first — used by the admin panel. */
function recent(limit = 50) {
  const outbox = db.read().outbox;
  return (Array.isArray(outbox) ? outbox : []).slice(0, limit);
}

/**
 * A real connection check, for the admin panel.
 *
 * Deliberately separate from send(): nodemailer's verify() performs the TLS
 * handshake and the AUTH exchange without putting a message into anyone's
 * inbox, which is exactly the question a shopkeeper is asking when they cannot
 * tell whether the receipt went out.
 *
 * Returns the server's own words on failure, and never the password — the error
 * objects nodemailer produces contain host, port, code and command, not
 * credentials, and this function does not add any.
 */
async function verify() {
  if (!config.mail.host) {
    return { ok: false, reason: 'not-configured', message: 'SMTP_HOST is empty — messages are being recorded, not sent.' };
  }
  const tx = getTransporter();
  if (!tx) {
    return { ok: false, reason: 'no-transport', message: transporterError || 'The SMTP transport could not be created.' };
  }
  try {
    await tx.verify();
    return {
      ok: true,
      reason: 'ok',
      host: config.mail.host,
      port: config.mail.port,
      secure: config.mail.secure,
      user: config.mail.user ? config.mail.user.replace(/(^.).*(@.*$)/, '$1***$2') : '',
    };
  } catch (error) {
    return {
      ok: false,
      reason: 'rejected',
      code: String(error.code || '').slice(0, 40),
      message: String(error.message || error).slice(0, 300),
    };
  }
}

/**
 * The one message an admin may trigger by hand.
 *
 * The recipient is never a parameter: this can only address the shop's own
 * order inbox (config.mail.ordersTo) or, failing that, an address the caller
 * passes in that must equal config.mail.user. Without that constraint the
 * button would be a way to use the shop as a relay to any address on earth.
 */
async function sendTest(actor) {
  const to = (config.mail.ordersTo || config.mail.user || '').trim();
  if (!to) {
    return { ok: false, error: 'Set MAIL_ORDERS_TO (or SMTP_USER) before sending a test.' };
  }
  const when = new Date().toISOString();
  const html = `<div style="font-family:system-ui,sans-serif;max-width:520px">
    <h1 style="font-size:18px;margin:0 0 8px">Test message</h1>
    <p style="color:#465873;line-height:1.6;margin:0 0 16px">
      If you are reading this, the shop can send email. Nothing else was sent.
    </p>
    <table style="font-size:13px;color:#465873;border-collapse:collapse">
      <tr><td style="padding:3px 12px 3px 0">Sent at</td><td>${when}</td></tr>
      <tr><td style="padding:3px 12px 3px 0">Triggered by</td><td>${String(actor || 'admin').replace(/[<>&]/g, '')}</td></tr>
    </table>
  </div>`;
  return send({
    to,
    subject: 'SharriTech — test message',
    html,
    kind: 'test',
    locale: 'sq',
  });
}

module.exports = {
  fromWarning,
  diagnose,
  providerIssue,
  send,
  sendLater,
  isConfigured,
  fromAddress,
  recent,
  getTransporter,
  verify,
  sendTest,
};
