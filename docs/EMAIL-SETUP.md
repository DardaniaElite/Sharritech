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

Both providers refuse your normal password to a third-party app. You need an
**app password**: 16 characters, shown once, revocable on its own without
changing the account password. Use it as `SMTP_PASS`.

---

## 1a. First: can this mailbox send at all?

Microsoft turned off **password sign-in** for personal `outlook.com`,
`hotmail.com`, `live.com` and `msn.com` mailboxes on **16 September 2024**. An
app password is a password, so it is refused too — the only route Microsoft
still supports for these mailboxes is OAuth, which this app does not use for
sending. Typing an app password into `SMTP_PASS` for a personal Outlook address
produces `535 Authentication unsuccessful` no matter how correct it is.

Gmail still accepts app passwords, so the shipped configuration sends from a
Gmail account and delivers the shop's copy to the Outlook address:

| Role | Address | Why |
| --- | --- | --- |
| Sends | a `@gmail.com` mailbox | the only one of the two that still allows a password to be used from an app |
| Receives the shop's copy | `sharritech@outlook.com` | receiving is unaffected — this is where orders land |

The admin panel now says this before anything is tried, rather than after a
failure that looks like a typo.

---

## 1b. Sending through Gmail

This is the shortest path for a shop that already has a Gmail account, and it
avoids a mailbox on the web host entirely.

**Before anything: 2-Step Verification.** App passwords do not exist without
it. Turn it on at <https://myaccount.google.com/security>.

**Then create the app password.** Open
<https://myaccount.google.com/apppasswords>, name it `SharriTech`, and copy the
16 characters Google shows. It is shown once; if it is lost, delete it and make
another. Spaces are not part of it.

**A Google Workspace account** (your own domain on Gmail) usually has this
option switched off by the administrator, and sometimes has SMTP blocked
altogether. If the page says app passwords are unavailable, Gmail cannot be used
here — use the web host's mailbox (section A) instead.

In `.env`:

```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-address@gmail.com
SMTP_PASS=xxxxxxxxxxxxxxxx
MAIL_FROM=SharriTech <your-address@gmail.com>
MAIL_ORDERS_TO=sharritech@outlook.com
```

`MAIL_FROM` **must** be the Gmail address itself. Gmail rewrites or rejects a
From it does not own for the account, so leaving the Outlook address there means
customers receive mail that looks like it came from somewhere else, or nothing
at all. The admin panel warns about exactly this case.

`MAIL_ORDERS_TO` can stay on a different provider — it is only where the shop's
copy goes, and the shop's inbox does not have to be the sending mailbox.

**Limits worth knowing.** A personal Gmail account sends roughly 500 messages a
day, and Google throttles bursts. Three emails per order means a few hundred
orders a day is the ceiling; past that, a transactional sender is needed and
only these values change.

**Restart the server** after editing `.env`, then use *Admin → Email → Check the
connection*. The panel shows the server's own error and, underneath it, a
sentence naming what to change.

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
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/admin/email   # 200 = the page renders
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
| `ECONNECTION` / *Connection closed unexpectedly* | The same thing on a network that closes the socket immediately. Many home and office connections block outbound 587. Try `465` with `SMTP_SECURE=true`, or test on mobile data to tell a blocked network from a wrong setting |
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
