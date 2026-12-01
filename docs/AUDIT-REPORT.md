# SharriTech — Audit Report

**Date:** 2026-12-01
**Branch:** `arena/68b542db-sharritech` (from `e234cdb`)
**Scope:** full rebuild of the storefront, new admin backend, security hardening, data migration of the legacy site.

This document records what was found, what was changed, and what was verified. It is written so that a future maintainer can re-run the same checks and get the same answers.

---

## 1. Starting point

The original repository was a static site:

| Item | Before |
| --- | --- |
| Pages | 265 hand-written HTML files at the repository root |
| Images | 211 files, **70.88 MB** total, no compression |
| Product data | Duplicated by hand inside each HTML page |
| Way to add a product | Edit HTML by hand and copy a page |
| Security headers | None |
| Admin | None |
| Languages | Albanian only, `<html lang>` set wrongly on 242 pages |
| Mobile | No viewport tag on 16 pages |

This is why the work below was necessary: the site could not be maintained by the owner without editing HTML.

---

## 2. What was built

| Area | Delivered |
| --- | --- |
| Storefront | Node/Express app, 5 routes, trilingual SQ/EN/DE, server-rendered |
| Admin | Login, dashboard, products (create/edit/delete/photos), categories, messages, settings, audit log |
| Security | Session auth, bcrypt, CSRF on every mutation, CSP, rate limiting, upload validation |
| Data | Single JSON store with atomic writes, backup file, product/category CRUD |
| Images | Automatic WebP conversion, resize, thumbnail generation |
| Legacy | 265 old pages repaired, archived under `legacy/`, and 301-redirected |
| Tests | 57 automated tests |
| Tooling | 5 maintenance scripts (audit, catalogue, responsive, backup, reset) |

---

## 3. Security findings and fixes

### 3.1 Findings fixed

| # | Severity | Finding | Fix |
| --- | --- | --- | --- |
| 1 | **High** | `javascript:` URLs from the admin *settings* page were rendered into `<a href>` on every page — stored XSS with an admin-authored payload | `normalizeUrl()` in `src/store.js` accepts `http`/`https` only; `safeUrl()` in `src/views/helpers.js` re-checks at render time; footer links are dropped when invalid |
| 2 | **Medium** | Invalid login crashed with HTTP 500 instead of re-rendering the form | `viewUser()` null-guard in the login template |
| 3 | **Medium** | Response status was passed in the wrong argument position to the render helper, so error pages returned 200 | `sendView(res, view, status)` signature fixed |
| 4 | **Medium** | CSRF check on `multipart/form-data` routes ran before the body parser, so real file uploads failed with 403 | `assertCsrf()` called inside the route after parsing |
| 5 | **Medium** | A rejected promise in 12 async admin handlers was never forwarded to the error middleware — the request hung until the client timed out | `wrapAsync()` wrapper installed on the whole admin router; a failed write now returns a proper 500 page |

### 3.2 Controls in place

- **Passwords:** `bcryptjs`, cost factor configured; a temporary password is generated at first boot and `mustChangePassword` blocks all admin pages until it is changed.
- **Sessions:** signed, `HttpOnly`, `SameSite=Lax`, `Secure` in production, fixed expiry, and **all sessions are revoked** on password change.
- **CSRF:** token required on every state-changing request, including multipart uploads.
- **Brute force:** per-IP + per-username attempt counter with lockout.
- **Uploads:** MIME and magic-byte validation, SVG and polyglot files rejected, files renamed to a random hash, `nosniff` served, and `uploads/originals/` is not reachable over HTTP.
- **Path traversal:** product ids and upload names are validated; `..` cannot escape the upload directory.
- **Headers:** CSP (`default-src 'self'`, `script-src 'self'`, `object-src 'none'`, `frame-ancestors 'self'`), `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`.
- **No inline script:** `script-src 'self'` is real — all behaviour lives in external JS files.
- **Secrets:** nothing hardcoded; `.env` and `data/` are git-ignored; `npm audit` reports **0 vulnerabilities** with and without dev dependencies.

### 3.3 Verified by test

`tests/security.test.js` (15 tests) actively tries to break the app: XSS payloads in every text field, anonymous access to 7 GET and 5 POST admin routes, forged session cookies, path traversal on ids and upload names, SVG and polyglot uploads, and header presence. All pass.

---

## 4. Data findings and fixes

| # | Finding | Resolution |
| --- | --- | --- |
| 1 | **Three real products were silently dropped** by the legacy importer (`APARAT UJI BRUNO` €120, `ASPIRATOR ELEKTROLUX LFP32` €156, `FURRË MONTUESE ELEKTROLUX` €295) because the importer only read the repository root and crashed/mis-skipped on pages after archiving | Importer made archive-aware (`resolveLegacy()`); the three products imported with photos, prices, barcodes and specs |
| 2 | **European price format parsed wrong:** `1.299,50` was stored as `1.3` — a €1,300 product would be advertised at €1.30 | `normalizePrice()` rewritten to handle `1.299,50`, `1,299.50`, `1299,50`, `€399` and reject negatives/absurd values |
| 3 | Warranty field stored meaningless values like `Vite` (just "years") | `normalizeWarranty()` blanks placeholders and expands `2Vite` → `2 vite`, `24` → `24 muaj` |
| 4 | 5 legacy pages returned 404 with no redirect — dead URLs in search results | `LEGACY_ALIASES` map; **all 265 legacy pages now 301 to a page that resolves** |
| 5 | 2 placeholder products with no photo and price `0`, 1 empty category | Removed |
| 6 | 11 legacy pages could not be imported (no product data) | Redirected to their category instead of 404 |

Catalogue after cleanup: **235 products, 19 categories, 235 thumbnails, 0 blocking problems.**

---

## 5. UI and accessibility work

- Rebuilt the storefront with a consistent design system (cards, chips, spec tables, badges).
- **Trilingual:** SQ (default) / EN / DE, switching the whole UI and `<html lang>` correctly.
- Responsive at 320 / 375 / 430 / 768 / 1024 / 1440 / 1920 px, verified by `scripts/check-responsive.js` (grid uses `auto-fill minmax`, so no fixed breakpoints to break).
- Touch targets raised to ≥ 36 px; icon buttons ≥ 40 px.
- `overflow-wrap: anywhere` on headings, card titles and spec cells so long product names cannot overflow.
- Accessibility on legacy pages: 367 validation issues → **0** (empty headings, anchors with no text, broken nesting, missing `lang`, missing `title` on iframes, raw ampersands).
- Images optimised **70.88 MB → 5.58 MB (92.1 %)** with automatic thumbnails, so catalogue pages load in ~10 ms server-side.

---

## 6. Verification results

Reproduce all of these from the repository root:

```bash
npm test                     # 57 tests, 57 pass
npm run lint                 # eslint + stylelint, 0 warnings
npm audit                    # 0 vulnerabilities
node scripts/audit.js        # 264 pages, 998 links, 0 errors, 0 warnings
node scripts/check-catalogue.js   # 235 products, 0 blocking problems
node scripts/check-responsive.js  # no responsive problems found
```

| Check | Result |
| --- | --- |
| Unit/integration tests | **57 / 57 pass** |
| Lint | **0 errors, 0 warnings** |
| `npm audit` | **0 vulnerabilities** |
| Link/route audit | **264 pages, 998 internal links, 0 errors** |
| Legacy redirects | **265 / 265 resolve to a live page** |
| Legacy HTML validation | **0 issues** |
| Catalogue integrity | **235 products, 19 categories, 0 blocking problems** |
| Responsive static analysis | **clean at 7 widths** |

### Manual end-to-end check performed

1. First boot printed `admin` and a one-time temporary password.
2. Login with the temporary password redirected straight to `/admin/llogaria` (forced password change).
3. Password changed → all sessions revoked → re-login succeeded → dashboard reachable.
4. Created a product through the real admin form with a 1600×1200 PNG upload, price typed as `1.299,50`.
5. Stored as €1,299.50, image converted to 1400×1050 WebP plus a 520×390 thumbnail, spec table parsed from two lines of text.
6. Product page renders the `-13 %` discount badge against the €1,499 reference price.
7. All legacy `.html` URLs 301 to the right category or product.

---

## 7. Known limitations (unchanged from README)

1. **JSON file storage.** Fine for one shop with a few thousand products; it is not a multi-server database. Writes are serialised and atomic, with a `.bak` fallback, but concurrent editing by two admins is last-write-wins per whole file.
2. **Single admin account.** No roles or multiple users. `scripts/reset-admin.js` recovers a lost password.
3. **Images are stored on disk.** On Render/Railway/Fly the disk must be a persistent volume (already configured in `render.yaml`); on a serverless platform uploads would be lost.
4. **Email is not sent.** The contact form stores messages in the admin panel; no SMTP integration.
5. **Placeholder business details.** Phone, WhatsApp, email, address, opening hours and social links are clearly marked placeholders until the owner edits them in *Settings*.
6. **Translations cover the UI chrome, not product text.** Product names and specs are whatever the owner types, in whatever language they type it.
7. **No visual browser testing.** The sandbox had no browser, so responsive verification is static CSS analysis plus server-rendered markup inspection, not screenshots.

---

## 8. Residual risk

| Risk | Likelihood | Mitigation |
| --- | --- | --- |
| Owner forgets to change placeholder contact details | High | Yellow banner in admin settings lists every unset field |
| Owner never configures HTTPS | Medium | Deploy guide requires it; cookies set `Secure` in production |
| Disk fills with original uploads | Low | `uploads/originals/` is only written on upload; `scripts/backup.js` skips it; guide documents pruning |
| Whole-file write lost on power failure | Low | Atomic temp-file + rename, plus `.bak` recovery, covered by a test |
| Owner skips backups | Medium | `npm run backup` documented with a cron example |
