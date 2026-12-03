# SharriTech

Dyqan online për elektronikë dhe pajisje shtëpiake, me panel administrimi në shqip.

Online store for electronics and home appliances, with an Albanian admin panel.

---

## Çka ka brenda / What's inside

| | |
|---|---|
| **Storefront** | Homepage, catalogue with search/sort/filter, product pages, contact form, about page |
| **Languages** | Albanian (default), English, German — switchable per URL (`?lang=en`) |
| **Admin panel** | `/admin` — products, photos, categories, messages, settings, password |
| **Products** | 235 imported from the old site, with prices, warranties, barcodes and specs |
| **Backend** | Node.js + Express. JSON document store by default, optional SQLite (`DB_BACKEND=sqlite`) |
| **Photos** | Drag-and-drop upload → auto-rotated, cropped to a square white canvas with the product centred, converted to WebP + thumbnails |
| **Security** | bcrypt, session rotation, CSRF, lockout + rate limits, CSP, upload re-encoding, zod validation |
| **Ops** | Request IDs, rotating structured logs, gzip, central error handling, Docker |
| **Tests** | 500+ automated tests, run against both storage backends + 4 audit scripts |

---

## Nisja e shpejtë / Quick start

```bash
# 1. Install dependencies (Node 20 or newer)
npm install

# 2. Create your settings file, then edit it if you want a different port
#    Windows: copy .env.example .env
cp .env.example .env

# 3. Import the catalogue from the old site (safe to repeat)
npm run setup

# 4. Start
npm start
```

Open:
* Storefront — <http://localhost:3000>
* Admin — <http://localhost:3000/admin>

`.env` is read automatically on start (`src/config.js`). It ships set up for
`http://localhost:3000`; the four values marked PRODUCTION are the only ones to
change when the shop goes on a real domain. A variable set in the shell wins
over the file, so `PORT=4000 npm start` works for a one-off run.

### Windows (Command Prompt or PowerShell)

```bat
cd C:\Users\you\Sharritech
copy .env.example .env
npm install
npm run setup
npm start
```

Then open <http://localhost:3000>. Two things worth knowing on Windows:

* **PowerShell may refuse `npm`** with *"npm.ps1 cannot be loaded because
  running scripts is disabled"*. Either use Command Prompt, or run
  `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once, or call
  `npm.cmd install`.
* **`npm run setup` takes a few minutes the first time** — it imports 235
  products and re-encodes their photos to WebP. It prints a line per category
  so you can see it working.

`Ctrl+C` stops the server. To start it again later, only `npm start` is needed.

On the **first start** the server creates the first admin account and prints
the credentials in the terminal, once:

```
================================================================
  SharriTech — llogaria e parë e administratorit
================================================================
  Përdoruesi : admin
  Fjalëkalimi: <generated>
  Ndrysho fjalëkalimin pas hyrjes së parë!
================================================================
```

You are forced to change that password on first login. If you would rather
choose it yourself, put it in `.env` as `ADMIN_PASSWORD` **before the first
start** — it is only read when the first admin is created.

> Lost the password? Run `npm run admin:reset`. It prints a new one and
> invalidates every existing session.

---

## Struktura / Project layout

```
server.js              HTTP entry point (boots the store, seeds admin, listens)
src/
  app.js               Express app factory (middleware, routes, error handling)
  config.js            All configuration, driven by environment variables
  db/                  Storage facade + json-backend, sqlite-backend, shapes
  store.js             Domain layer entry point; re-exports the ./store package
  store/               users (auth + sessions), products, catalog, settings, quality
  security.js          Hashing, tokens, brute-force limiter, CSP headers, input cleaning
  validation.js        zod schemas for every form (products, categories, settings, contact)
  errors.js            AppError, asyncHandler, central error middleware
  ratelimit.js         Per-IP budgets for browsing, login, forms and search
  csrf.js              Stateless CSRF for public forms
  uploads.js           Multer setup, magic-byte sniffing, safe persistence
  image.js             sharp pipeline: re-encode, WebP, thumbnails
  imagemodel.js        Product framing: square canvas, centred, contact shadow
  i18n.js              SQ / EN / DE dictionaries
  logger.js            pino: request ids, rotating files, redaction
  routes/
    public.js          Storefront routes, sitemap, legacy redirects
    admin.js           Admin routes (all POSTs CSRF + session protected)
  views/               Server-rendered HTML (no client framework needed)
public/
  css/site.css         Single design system for storefront + admin
  js/site.js           Progressive enhancement (drawer, gallery) — optional
  js/admin.js          Admin enhancements (confirm, previews) — optional
data/store.json        The catalogue + users (git-ignored, back this up)
uploads/               Product photos (git-ignored, back this up)
legacy/                The original site, repaired and archived
scripts/               Migration, optimisation, audit, repair and backup tools
tests/                 Automated test suite
```

---

## Komandat / Commands

| Command | What it does |
|---|---|
| `npm start` | Production start |
| `npm run dev` | Start with auto-reload |
| `npm run setup` | Import legacy catalogue + optimise all images |
| `npm run migrate` | Import products from `legacy/*.html` (idempotent) |
| `npm run optimize` | Re-generate WebP images + thumbnails |
| `npm run admin:reset` | Reset the admin password, print a new one |
| `npm run backup` | Copy `store.json` + `uploads/` into `backups/` |
| `npm test` | Run the suite (500+ tests, JSON backend) |
| `npm run test:sqlite` | Run the same suite on SQLite |
| `npm run test:coverage` | Suite plus a per-file coverage table |
| `npm run test:audit` | Crawl every page, check links/images/headings |
| `npm run test:html` | Validate rendered HTML |
| `npm run test:all` | Lint + both backends + audit + HTML validation |
| `npm run lint` | ESLint + Stylelint |
| `npm run db:sqlite` | Import `data/store.json` into SQLite |
| `npm run clean:uploads` | Report (or `--apply` delete) photos no product uses |

Other audit tools:

```bash
node scripts/check-catalogue.js    # data integrity: prices, images, categories
node scripts/check-responsive.js   # 320→1920px layout analysis
node scripts/repair-brand-names.js # report misspelled brands; --apply to fix
node scripts/clean-uploads.js      # report orphaned photos; --apply to delete
```

---

## Administrimi / Admin panel

| Page | What you can do |
|---|---|
| **Përmbledhje** | Counts, newest products, latest messages |
| **Produktet** | Search/filter, add, edit, delete, hide, feature, change price, stock |
| **Produktet → Fotot** | Upload several photos by drag-and-drop, choose the cover, delete |
| **Kategoritë** | Add, rename (SQ/EN/DE), reorder, delete (products are kept) |
| **Porositë** | Read incoming orders/messages, see which language each arrived in, filter by language, reply by email or phone, mark read, delete |
| **Cilësimet** | Phone, WhatsApp, email, address, hours, social links, about text |
| **Llogaria** | Change password, log out of all devices |

Every screen works as a plain HTML form — JavaScript only adds polish
(drag-and-drop previews, confirm dialogs, unsaved-changes warning).

---

## Konfigurimi / Configuration

Copy `.env.example` → `.env` (or set the same variables in your host's dashboard).
The important ones:

```ini
PUBLIC_URL=https://your-domain.com   # for canonical URLs + sitemap
DATA_DIR=/var/data                   # PERSISTENT volume for the catalogue
UPLOAD_DIR=/var/data/uploads         # PERSISTENT volume for photos
ADMIN_PASSWORD=...                   # only read when the first admin is created
COOKIE_SECURE=true                   # requires HTTPS
TRUST_PROXY=true                     # behind Nginx/Render/Railway
DB_BACKEND=json                      # or sqlite
LOG_DIR=logs                         # empty = stdout only (for containers)
```

Every variable is documented in [`.env.example`](.env.example) — 33 of them, all
optional apart from `NODE_ENV`, `ADMIN_PASSWORD` and `PUBLIC_URL`.

**Docker**

```bash
cp .env.example .env      # set ADMIN_PASSWORD + PUBLIC_URL
docker compose up -d --build
```

The compose file mounts a named volume at `/data` so the catalogue, photos and
logs survive rebuilds. The image runs as non-root with `tini` as PID 1, so
`docker stop` is a clean shutdown.

Deployment walkthrough: **[docs/DEPLOY.md](docs/DEPLOY.md)**
How it fits together and why: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**
Full audit — what was found, fixed and verified: **[docs/AUDIT-REPORT.md](docs/AUDIT-REPORT.md)**

---

## Katalogu fillestar / Seeding the catalogue

`data/` is git-ignored, so a fresh clone starts with an empty shop. Rebuild the
catalogue from the archived legacy site at any time:

```bash
npm run migrate            # dry run: shows what would be imported
npm run migrate -- --apply # import into data/store.json
```

The importer reads `legacy/`, converts photos to WebP, parses specs and barcodes,
removes placeholder pages, and hides (rather than deletes) products that still need
a price. It is safe to re-run: pages already imported are skipped.

## Hapat e parë / First-run checklist

After the first `npm start` the console prints a one-time admin password. Then:

1. Log in at `/admin` with `admin` and that password — you are forced to pick a new one.
2. Open **Cilësimet** (Settings). The yellow banner lists every field still holding a
   placeholder value (phone, WhatsApp, address, socials). Fill in the real shop details
   and save; the banner disappears once nothing is left.
3. Review the 235 imported products and fix any price or photo that is wrong.
4. Send a test message through the contact form and confirm it appears in **Porositë**.

The dashboard shows the same banner until step 2 is done, so placeholder contact details
cannot be published by accident.

## Kufizimet e njohura / Known limitations

* **No shopping cart or online payment.** The old site had none either. Products
  are showcased and customers call, WhatsApp or use the contact form. Adding
  checkout requires a payment provider (Stripe/PayPal) and business decisions
  that cannot be made in code alone.
* **Single admin account by design.** The data model supports editor accounts
  (`role: 'editor'`), but the UI for inviting staff is not built.
* **JSON storage is the default.** Fine for thousands of products and a few
  writes per day. Switch with `DB_BACKEND=sqlite` when you need real
  transactions, indexes, or more than one process. See
  [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#storage-why-two-backends).
* **Placeholder business details** (phone, address, hours) must be replaced in
  *Admin → Cilësimet* before going live.
* **Single process.** Sessions and rate-limit counters are in memory, so running
  two instances needs Redis and a shared session store.
* **Contact form does not send email.** Messages land in the admin panel; adding
  SMTP is small but needs real credentials.
* **Browser-level visual QA** was not possible in the build environment (no
  browser available). Layout was verified by static CSS analysis across the
  320/375/430/768/1024/1440/1920 px breakpoints; see `docs/AUDIT-REPORT.md`.

---

## Licenca / License

Private project. All product names and brands belong to their respective owners.
