# Order email — connecting the shop's mailbox

The shop sends three emails (order placed, order confirmed, order delivered with
the receipt). They are built in the language the order was placed in and are
always recorded in **Admin → Email**, whether or not they actually leave the
server. This page is about making them actually leave.

---

## 1. The one rule: never send a password through chat or a commit

Do not paste a mailbox password into this conversation, into a ticket, or into a
`.env` file that gets committed. There are three safe ways to do this, in order
of preference. **Option A is what this repository is set up for.**

### A. Set it yourself in the hosting panel (recommended)

Cloudflare Pages / your server host has an **Environment variables** screen.
Add the six values below there, once. Nothing is stored in Git, nothing is
stored in this conversation, and the value can be rotated without a code change.

| Variable | Value for `sharritech@outlook.com` |
| --- | --- |
| `SMTP_HOST` | `smtp.hostinger.com` (or whatever Plesk shows under *Mail → Mail Settings → Outgoing*) |
| `SMTP_PORT` | `465` |
| `SMTP_SECURE` | `true` |
| `SMTP_USER` | `sharritech@outlook.com` |
| `SMTP_PASS` | the mailbox password |
| `MAIL_FROM` | `SharriTech <sharritech@outlook.com>` |

Then redeploy. `GET /admin/email` will change from *"not configured"* to the
live outbox, and the first real order will arrive in the inbox.

### B. Hand it over once, out of band

If you would rather I write the values in for you, send them through a
**password-sharing link** (Bitwarden Send, 1Password, OneDrive link with an
expiry) rather than plain chat — or type them into your host's dashboard
yourself and tell me only *"done"*. I will then verify with the test below and
never write the password to a file.

### C. App password, if the mailbox is a Google or Microsoft account

Both providers refuse your normal password to a third-party app. Generate an
**app password** (Google: *myaccount.google.com/apppasswords*; Microsoft: it
requires 2-step verification and, for many tenants, SMTP AUTH enabled per
mailbox). Use that as `SMTP_PASS`; it can be revoked in one click.

---

## 2. Which host is it? (`sharri.tech` on Plesk)

`sharritech@outlook.com` is not necessarily the `@outlook.com` address, and the two
need different settings:

| What you have | `SMTP_HOST` | Notes |
| --- | --- | --- |
| Mailbox on the Plesk server (`sharritech@outlook.com`) | `smtp.hostinger.com` or your server's hostname — see *Plesk → Mail → Mail Settings → Outgoing mail server* | Use port 465 with `SMTP_SECURE=true` |
| `@outlook.com` address | `smtp.office365.com` | Port `587`, `SMTP_SECURE=false`; the account must have 2FA and an app password |
| No mailbox yet | leave `SMTP_HOST` empty | Emails are still written to **Admin → Email**, so nothing is lost |

The DNS record matters more than the port: `MAIL_FROM` must be on a domain whose
**SPF** record includes your sending host, and **DKIM** should be signed by it.
Otherwise Gmail will file the receipt as spam even though it sent fine. On
Plesk this is *Domains → sharri.tech → Mail → DKIM*, plus an SPF record of
`v=spf1 a mx include:hostinger.com ~all`.

---

## 3. Verifying it without sending a customer an email

Once the variables are set and the app restarted:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:5557/admin/email   # 200 = the page renders
```

Then, signed in as admin, **Admin → Email → “Send a test message”**. It sends
one message to `MAIL_ORDERS_TO` (never to a customer), and the result — accepted,
or the exact SMTP error — appears on the same page. The outbox row is marked
`sent` or `failed` with the server's own words, so a wrong password is
diagnosable without reading a log file.

Common failures and what they mean:

| Error on the page | Cause |
| --- | --- |
| `Invalid login: 535` | Wrong password, or a normal password where an app password is required |
| `Connection timeout` | Port blocked by the host — try `465`/`true` instead of `587`/`false` |
| `Mailbox not found` | `MAIL_FROM` is not an address the server is allowed to send as |
| `Message accepted`, but no email | SPF/DKIM — check the spam folder before changing anything |

---

## 4. What is already true in the code

- No credentials in the repository. `.env` is git-ignored; `.env.example` lists
  the names with empty values.
- An order never fails because mail failed: sending is fire-and-forget and the
  outcome is recorded (`src/mail/index.js`).
- Every message is stored in the outbox first, so **Admin → Email** shows what
  the customer was told, in full, even when SMTP is not configured.
- The test button can only address `MAIL_ORDERS_TO` (or the admin's own
  address), so it cannot be used to send mail from the shop to a stranger.
