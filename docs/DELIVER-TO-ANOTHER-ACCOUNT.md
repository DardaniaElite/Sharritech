# Delivering SharriTech to another GitHub account

> **The fastest route is the script.** `deliver/finish-delivery.sh <account> <repo>`
> does everything below
> in one command:
>
> ```bash
> git clone https://github.com/DardaniaElite/Sharritech.git
> cd Sharritech && git checkout main
> ./deliver/deliver.sh <target-account> <repo-name>
> ```
>
> It mirrors the full history, pushes branches and tags only (a `--mirror` push
> would also create junk `refs/remotes/origin/*` entries), rebuilds the export
> for the new address, and prints the two remaining clicks. The manual steps
> below are what it automates.


Everything is ready on my side. There are two ways to move it, and you should
pick based on one question: **does the other account need to be the owner of the
live site, or just have a copy?**

I cannot do the transfer myself: pushing to another account needs a credential
for that account, and I am not able to accept a personal access token in chat
(tokens pasted into a conversation have to be treated as compromised). So this
guide is written to make it a two-minute job for you, with no download of the
repository.

---

## Option A — You already have access to the target account (recommended)

This uses `gh` on your own machine, which you may already be logged into. Nothing
is downloaded: the two repositories talk to GitHub directly.

```bash
# 1. Log in as the account that should own the new repo
gh auth login

# 2. Create the empty target repo (no README, no .gitignore — it must be empty)
gh repo create <TARGET_ACCOUNT>/<TARGET_REPO> --public \
  --description "SharriTech storefront"

# 3. Mirror this repository into it, including every branch and tag
git clone --mirror https://github.com/DardaniaElite/Sharritech.git sharritech.git
cd sharritech.git
git push --mirror https://github.com/<TARGET_ACCOUNT>/<TARGET_REPO>.git
cd .. && rm -rf sharritech.git

# 4. Turn on Pages, source = main, path = /
gh api --method POST repos/<TARGET_ACCOUNT>/<TARGET_REPO>/pages \
  -f 'source[branch]=main' -f 'source[path]=/'
```

That is it. The site comes up at
`https://<TARGET_ACCOUNT>.github.io/<TARGET_REPO>/`.

### One thing you must change afterwards

The static export has the old address baked into every page: canonical URLs,
`og:url`, the sitemap and `robots.txt`. If you leave it, search engines are told
the real page lives on `dardaniaelite.github.io`. Re-point it and re-publish:

```bash
cd <your clone>
SITE_BASE='/<TARGET_REPO>' \
PUBLIC_ORIGIN='https://<TARGET_ACCOUNT>.github.io' \
PUBLIC_SITE='https://<TARGET_ACCOUNT>.github.io/<TARGET_REPO>' \
node scripts/build-static.js --publish-root

git add -A && git commit -m "Point the export at the new home"
git push
```

If you would rather use a real domain (e.g. `sharritech.com`), set `SITE_BASE=''`
instead and add a `CNAME` file — then the site lives at the domain root and every
URL gets shorter.

---

## Option B — No access to the target account: hand it the bundle

A single file that contains the entire repository — every commit, every branch,
every photo. No `git clone` of the old repo needed.

**File:** `sharritech.bundle` (95 MB, in this workspace's `deliver/` folder)

Verified: cloned from scratch it reproduces 2,358 files and 94 commits, and its
`main` matches the live site's `main` exactly.

```bash
# On any machine with git:
git clone -b main sharritech.bundle sharritech
cd sharritech
git remote remove origin
git remote add origin https://github.com/<TARGET_ACCOUNT>/<TARGET_REPO>.git
git push -u origin main
```

Then set Pages as in Option A step 4, and re-point the export as described
above.

**If the bundle is inconvenient to move**, the same content is one command away
from anywhere with network access:

```bash
git clone https://github.com/DardaniaElite/Sharritech.git
```

---

## Option C — Are you sure you need a second account?

Worth checking before you move anything, because it decides how much work this
is:

| You want | Right move |
|---|---|
| A backup | `git clone --mirror` to any machine, or GitHub's own **Settings → Transfer ownership** |
| The client to own the repo | Transfer ownership (keeps stars, issues, Pages, and history) |
| A clean copy with no fork relationship | Option A — but note the fork link is harmless |
| A different public URL | A custom domain on the existing repo is far less work than a second account |

**Transfer ownership** keeps everything and needs no bundle at all:
`Settings → General → Danger Zone → Transfer`. You must be an admin of both
accounts, or the target must accept an invitation.

Note that `DardaniaElite/Sharritech` is a **fork** of `SharriTech/Sharritech`.
That does not block a transfer, but a fork cannot be made private while it stays
a fork, and its PR list belongs to the fork. If the goal is to break away from
the upstream entirely, GitHub's support can detach a fork; otherwise a fresh repo
(Option A) is the cleaner cut.

---

## What the other account gets

- **94 commits** of history, all branches, complete `.git`
- The **static export at the repository root** — that is the live site, and it
  is committed, so Pages serves it with no build step
- The **Node app** in `src/`, with the Albanian admin panel at `/admin`
- **469 photos** in `media/` (committed, what the export serves) and `uploads/`
- Tests: `npm ci && npm test` → 216 passing
- `docs/DEPLOY.md` for the server-side deployment (Render, VPS, Docker)

### Do not skip this bit

`data/store.json` is **not** in git, on purpose: it is runtime state, and the
shop owner's catalogue must not be overwritten by a deploy. So a fresh clone has
an **empty shop**. On a server, run:

```bash
npm ci && npm run migrate -- --apply && npm start
```

That imports the 235 products from `legacy/` and rebuilds the photos. On GitHub
Pages this does not apply — there is no Node process, so the *committed* export
is what visitors see.

And log in to `/admin` and change the password immediately; the seeded one is in
`README.md` and is not a secret.
