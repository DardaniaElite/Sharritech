# Putting SharriTech on Cloudflare

Cloudflare can host this site two ways. Both work with the export this
repository already produces. **Pages is the easier one**; Workers is what
Cloudflare now recommends for new projects.

Before anything else, build for the domain:

```bash
./deliver/cf/build.sh https://sharri.tech
```

That writes `cloudflare/` — a complete site with the Cloudflare control files
already in place, and it refuses to finish if a single link still points at the
old `github.io/<repo>/` location. Nothing in that directory needs editing.

> If you buy a different domain, pass it: `./deliver/cf/build.sh https://example.com`.
> A domain change is **only** a rebuild. No source file contains the host name.

---

## Option A — Cloudflare Pages (recommended)

1. Cloudflare dashboard → **Workers & Pages** → **Create** → **Pages** →
   **Upload assets** (or *Direct Upload*).
2. Name the project, then drag in the **contents of `cloudflare/`** — not the
   folder itself. `index.html` must end up at the root of the upload.
3. Deploy. You get a `*.pages.dev` address; open it and click a few products.
4. **Custom domains** → *Set up a domain* → `sharri.tech` → follow the DNS
   prompt. If `sharri.tech` is registered with Cloudflare, the record is created
   for you. Add `www.sharri.tech` as well, and keep redirecting one to the other
   (see *Pick one address* below).
5. SSL/TLS → **Edge Certificates** → turn on **Always Use HTTPS** and
   **Automatic HTTPS Rewrites**.

Rediscoverable routes: Pages reads `_headers`, `_redirects` and the `404.html`
that are already in the upload, so security headers, caching, the old URL
redirects and the not-found page are all live without configuration.

### Updating the site later

Rebuild and upload again:

```bash
./deliver/cf/build.sh https://sharri.tech
# drag cloudflare/ into the Pages project, or:
npx wrangler pages deploy cloudflare --project-name sharritech
```

---

## Option B — Workers Static Assets

This is a static site, so a Worker with no code is all that is needed. The repo
ships `deliver/cf/wrangler.jsonc`.

```bash
cd cloudflare
cp ../deliver/cf/wrangler.jsonc .
npx wrangler deploy
```

Then attach the domain: **Workers & Pages → sharritech → Settings → Domains &
Routes → Add custom domain**.

`_headers` and `_redirects` are a Pages feature. On Workers, the equivalent
behaviour comes from the asset configuration in `wrangler.jsonc` plus Cloudflare
rules; if you need the same headers, add a `_headers`-equivalent via a Worker
`fetch` handler or a **Transform Rule** in the dashboard. The security headers
the Node app sets are listed in `src/security.js` if you need to copy them.

---

## Pick one address, and stick to it

A site reachable at both `sharri.tech` and `www.sharri.tech` splits its search
ranking. This build puts every canonical URL on the bare domain. So:

- **Cloudflare** → Rules → **Redirect Rules** → create one:
  `www.sharri.tech/*` → `https://sharri.tech/$1`, status **301**.
- If you ever change your mind and prefer `www`, rebuild with
  `./deliver/cf/build.sh https://www.sharri.tech` **and** flip the redirect.
  Do not do one without the other, or the canonicals and the live URL disagree.

---

## The admin panel does not exist here

`/admin` is a Node.js application. A static host cannot run it.

| You want | Where it runs |
|---|---|
| The shop the public sees | Cloudflare, static — this export |
| Adding or editing products | the Node app (Render/Railway/laptop), then rebuild |
| Contact form submissions | nowhere: the export says so in-page and shows the phone and email |

The export already handles this honestly: the form is replaced with a notice in
the visitor's language, and `_redirects` sends `/admin` to the shop front
instead of a broken page.

If you want the admin panel on a real domain, deploy the Node app itself — see
`docs/DEPLOY.md` — and point `admin.sharri.tech` at it. The storefront can stay
static.

---

## Before you announce it

Run through this once; every item is a real failure mode, not a formality.

- [ ] `sharri.tech` loads over **https** and the padlock is clean.
- [ ] `www.sharri.tech` redirects to `sharri.tech` (or the reverse, matching the build).
- [ ] A product page opens, the photo is sharp, and **clicking it zooms**.
      On a phone, **tap** it.
- [ ] A category page opens from the menu.
- [ ] The footer phone number dials on a phone.
- [ ] `https://sharri.tech/404-test` shows the styled not-found page, not a
      Cloudflare error.
- [ ] `https://sharri.tech/sitemap.xml` and `/robots.txt` load.
- [ ] Response headers present — check one product page:
      `curl -sI https://sharri.tech/ | grep -i "content-security-policy"`.
- [ ] **Search Console**: add `sharri.tech`, submit `/sitemap.xml`, and ask for
      indexing of the home page. Do this *after* DNS is live.

---

## Cloudflare settings that will bite you

| Setting | What to do | Why |
|---|---|---|
| **Managed robots.txt** (on by default) | leave on, it is fine | if you switch it off, the `robots.txt` in the upload is served instead |
| **Speed → Optimization → Rocket Loader** | **turn off** | it rewrites script tags and breaks `js/site.js`, including the zoom |
| **Speed → Optimization → Auto Minify** | optional, harmless | the CSS and JS are already small |
| **Caching → Tiered Cache** | fine to leave on | |
| **Browser Cache TTL** | leave at *Respect Existing Headers* | otherwise a long TTL pins old CSS after a deploy |
| **Development Mode** | off when you are done testing | it bypasses cache and hides real behaviour |

---

## Why the site had to be rebuilt, not just moved

Every canonical URL, `og:url`, sitemap entry and internal link is written at
build time with the host it is built for. A build made for
`github.io/Sharritech/` is wrong on `sharri.tech` in three separate ways: the
links carry a `/Sharritech/` prefix that will not exist, the canonicals name a
host you do not own, and the sitemap points search engines at the old address.

`deliver/cf/build.sh` exists so that mistake cannot be made quietly. It builds
for the root, then fails loudly if one page still points backwards.

## Note on the old URL

If the GitHub Pages site stays up, every page on it still claims a canonical of
`https://sharri.tech/...`, so search engines will consolidate on the new domain
by themselves. Once you are happy with Cloudflare, you can archive the
repository or point it at the new site.
