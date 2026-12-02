# Architecture

How SharriTech is put together, why it is put together that way, and where the
edges are.

---

## The shape of the thing

```
server.js                 boot: load data, seed admin, start HTTP
 └── src/app.js           Express factory (no port binding, so tests can mount it)
     ├── middleware        request id → logging → compression → headers → cookies
     │                     → body parsers → rate limit
     ├── routes/public.js  storefront: home, catalogue, product, contact, sitemap
     ├── routes/admin.js   /admin/*: auth, CRUD, settings, messages
     └── error middleware  one place decides status codes
```

Everything below the routes is plain modules with no Express in them, which is
why they can be unit tested without a server:

| Module | Responsibility |
|---|---|
| `src/store/index.js` | Domain layer entry point; re-exports the modules below |
| `src/store/users.js` | Users, sessions, login, password changes |
| `src/store/products.js` | Product fields, search/sort/pagination, writes |
| `src/store/catalog.js` | Categories and their product counts |
| `src/store/settings.js` | Shop settings, message inbox, dashboard counters |
| `src/store/quality.js` | Duplicate barcodes, missing photos |
| `src/db/` | Storage facade + JSON and SQLite backends |
| `src/security.js` | Hashing, session tokens, lockout, security headers |
| `src/validation.js` | zod schemas for every form |
| `src/errors.js` | `AppError`, `asyncHandler`, central error middleware |
| `src/ratelimit.js` | Per-IP budgets (express-rate-limit) |
| `src/image.js` | Upload pipeline: re-encode, thumbnail |
| `src/imagemodel.js` | Product framing: square canvas, centred, contact shadow |
| `src/i18n.js` | Three languages, Albanian default |
| `src/views/` | Server-rendered HTML (template literals, escaped by default) |

---

## Data flow of one request

```
GET /produkte?q=vivax
  → securityHeaders        CSP, HSTS (only over HTTPS), nosniff
  → requestLogger          assigns X-Request-Id, starts the timer
  → compression            gzip if the client asked and the body is >1kb
  → db.requestScope        one document snapshot for the whole request
  → cookieParser           st_lang decides the visitor's language
  → rateLimit              per-IP budget, static assets skipped
  → routes/public.js       store.listProducts()
      → db.read()          JSON: in-memory copy · SQLite: assembled document
                           (the same copy for every read in this request)
  → views/pages.js         escaped template literals
  ← 200 + X-Request-Id
```

`read()` returns a defensive copy — a caller may hold it across an `await` while
another request commits a write — and a page reads the store dozens of times
(layout, header, body, helpers). `db.requestScope` takes that copy once per
request and drops it when the response closes, so a catalogue page copies the
document once instead of 67 times. A mutation clears the snapshot immediately,
so a handler that writes and re-reads still sees its own write.

A write is the same until the route, where it becomes:

```
  → validation             zod schema; reject before touching disk
  → store.createProduct()  business rules, slug allocation
      → db.mutate()        serialised, atomic, rolled back on throw
  → res.redirect(303)      POST/redirect/GET, so a refresh cannot re-submit
```

---

## Storage: why two backends

`DB_BACKEND=json` (default) keeps one JSON document in memory and writes it
atomically. `DB_BACKEND=sqlite` uses better-sqlite3 with WAL, real transactions
and indexes.

**The JSON document is the default on purpose.** A single shop does a handful of
writes a day. A JSON file means no native build, no migration step, no server to
administer, and a backup is `cp`. It is the right engineering answer to *this*
problem even though it is the wrong answer to a bigger one.

Both backends expose the same three calls, so the `store/` modules never branch:

```js
db.read()            // → the whole document (a defensive copy)
db.mutate(store => …) // → serialised, atomic, rolled back on throw
db.id('prd')          // → prefixed, collision-resistant id
```

### Guarantees the JSON backend actually makes

- **Atomic writes.** Temp file in the same directory → `fsync` → `rename`.
  A crash leaves the old file intact, never a half-written one.
- **Serialised mutations.** Every `mutate()` is appended to a promise chain, so
  two requests cannot interleave read-modify-write.
- **Rollback.** If the callback throws, the in-memory document is restored from
  a snapshot, so a failed request cannot leave the process serving half-applied
  state.
- **Recovery.** A corrupt `store.json` falls back to `store.json.bak`, then to an
  empty document. A bad file never bricks the site.

### When to switch to SQLite

Switch when any of these becomes true:

- more than one process needs to serve the shop (the JSON cache is per-process)
- the catalogue passes roughly 10 000 products (every read rebuilds the document)
- you want ad-hoc SQL reporting

```bash
npm install better-sqlite3
npm run db:sqlite          # imports data/store.json
DB_BACKEND=sqlite npm start
```

The adapter reassembles the document from tables on every read. That is the
honest trade-off of keeping call sites unchanged: writes gain transactions and
indexes, reads pay a small assembly cost. At this catalogue size it is
microseconds; at a much larger size, replace `read()` with real queries.

---

## Security model

| Threat | Control |
|---|---|
| Password theft | bcrypt cost 12; login timing equalised with a dummy hash |
| Session theft | 32-byte token, stored only as SHA-256; `HttpOnly`, `SameSite=Lax`, `Secure` in production; rotated on password change |
| CSRF | Session-bound token on every admin POST; stateless HMAC token on the public form |
| Brute force | Per-account lockout (survives IP rotation) + per-IP rate limit |
| Upload attacks | Magic-byte sniffing, then full re-encode; SVG rejected (XSS); files renamed; `Content-Security-Policy: default-src 'none'; sandbox` on `/uploads` |
| XSS | Templates escape by default, `raw()` is explicit; CSP blocks inline script |
| Clickjacking | `frame-ancestors 'self'` |
| Enumeration | Constant-time CSRF compare; identical response for wrong user and wrong password |
| Log injection | Control characters stripped from every input; only well-formed request ids are trusted |

Two deliberate decisions worth knowing:

- **`style-src 'unsafe-inline'` is allowed.** The app renders a small amount of
  inline style from server data. `script-src` stays strict (`'self'` only), which
  is the half that matters for XSS.
- **HSTS is only sent over HTTPS.** Sending it over plain HTTP is ignored by
  browsers and would break every `http://localhost` session.

---

## Images

The pipeline exists because the source photos came from several photographers
with no shared rule, and half of them looked broken on a card.

```
upload → magic bytes → sharp re-encode → square canvas → WebP + thumbnail
```

Framing (`src/imagemodel.js`):

1. flatten onto white, blur out sensor noise, threshold near-white
2. take the bounding box of what is left — *not* `trim()`, which fails on
   JPEG-white backgrounds and keeps the empty frame
3. place the subject on a square canvas sized from the subject, centred, with a
   12% margin
4. draw a soft contact shadow that overlaps the product's base

Both bugs found during this work came from step 3: a canvas sized without
considering the upscale cap, and `withoutEnlargement: true` silently undoing the
scale. `tests/media.test.js` asserts the framing and the shadow attachment
directly.

Uploads are re-encoded rather than copied, which is also what neutralises
polyglot files and embedded payloads.

The pixel ceiling is checked from the file header *before* sharp decodes
anything. A 90-byte PNG can declare a 30000×30000 canvas, and decoding it needs
gigabytes of memory. The header is enough to know, so the upload is refused with
a 400 that names the real size instead of becoming a 500 from inside the decoder.
Dimensions that cannot be read are left to sharp, which fails cleanly on
genuinely broken files.

---

## Logging

pino, JSON by default. Each request gets an id (`X-Request-Id`, echoed to the
client), attached to every line it produces. In production lines also go to
`$LOG_DIR/app.log`, rotated by size on write — no cron, no extra dependency.
Passwords, cookies, tokens and CSRF values are redacted before a line is written.

---

## Error handling

`asyncHandler` wraps every async route, because Express 4 does not forward a
rejected promise to the error middleware — without it a failed write hangs until
the client times out. `statusFor()` is the single place that maps a thrown error
to an HTTP status. Clients see a short translated message; the log sees the stack
and the request id.

---

## Testing

```bash
npm test               # JSON backend       (181 tests)
npm run test:sqlite    # same suite, SQLite
npm run test:coverage  # with a per-file coverage table
npm run test:audit     # static security audit
npm run test:html      # renders pages and validates the HTML
npm run test:all       # everything
```

Test files map to modules rather than to pages, so a failure points at a cause:

| File | Covers |
|---|---|
| `unit.test.js` | validation, error mapping, slug/id rules |
| `storefront.test.js` | public pages, languages, search, pagination |
| `admin.test.js` | auth, CRUD, orders, CSV export |
| `security.test.js` | traversal, XSS, CSRF, forged sessions, uploads |
| `hardening.test.js` | compression, request ids, rate limits, error contract |
| `media.test.js` | image pipeline and framing regressions |
| `sqlite.test.js` | backend round-trips and transactions |
| `storefront-quality.test.js` | language switching, canonical URLs, catalogue search, contact form, image delivery, request snapshot |
| `store-integrity.test.js` | concurrency, durability, data shape |

---

## Known limits

- **Single process.** Sessions and rate-limit counters live in memory. Two
  instances would not share them; that needs Redis and a shared session store.
- **The admin panel needs Node.** The GitHub Pages build is a static snapshot of
  the storefront only — no admin, no contact delivery, no server-side language
  negotiation.
- **No cart or payments.** The shop is a catalogue with an enquiry form, which is
  what the business asked for.
- **Contact form does not send email.** Messages land in the admin panel. Wiring
  SMTP is a small addition (`nodemailer`) but needs real credentials.
- **The JSON backend rewrites the whole document on every write.** At 235 products
  that is ~130 kB and imperceptible; at tens of thousands it would not be. That
  is the point at which `DB_BACKEND=sqlite` stops being optional.
- **Flash-message cookies are signed with a key derived from the form secret per
  process.** A message is cosmetic — the worst a forged one can do is display
  text — so this is proportionate, but it is not a session.
- **Catalogue search is a substring match over five fields.** No stemming, no
  typo tolerance, no relevance ranking. Fine for 235 products; a real search
  index is a different project.
