#!/usr/bin/env bash
#
# Deliver SharriTech into your empty repository, then fix the one thing that
# would otherwise be wrong on the live site.
#
#   ./finish-delivery.sh <account> <repo>
#
#   ./finish-delivery.sh myaccount sharritech
#
# Uses your existing git credentials. If the target repo is private, either
# sign in first (`gh auth login`) or run:
#
#   GIT_TOKEN=<your token> ./finish-delivery.sh <account> <repo>
#
# Nothing here needs an admin/Pages permission: the site is already a committed
# static export, so it only needs Pages switched on in the browser afterwards.

set -euo pipefail

ACCOUNT="${1:-}"
REPO="${2:-}"

if [[ -z "$ACCOUNT" || -z "$REPO" ]]; then
  echo "usage: ./finish-delivery.sh <account> <repo>" >&2
  echo "       GIT_TOKEN=<token> ./finish-delivery.sh <account> <repo>" >&2
  exit 1
fi

SRC="https://github.com/DardaniaElite/Sharritech.git"
PAGES_BASE="/${REPO}"
PAGES_ORIGIN="https://${ACCOUNT}.github.io"
SITE="${PAGES_ORIGIN}${PAGES_BASE}"

if [[ -n "${GIT_TOKEN:-}" ]]; then
  DEST="https://${GIT_TOKEN}@github.com/${ACCOUNT}/${REPO}.git"
else
  DEST="https://github.com/${ACCOUNT}/${REPO}.git"
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

echo "→ source : $SRC"
echo "→ target : github.com/${ACCOUNT}/${REPO}"
echo

# ---------------------------------------------------------------------------
# 1. Every commit, branch and tag. Pushing refs/heads + tags rather than a bare
#    --mirror keeps junk refs/remotes/origin/* entries out of the target.
# ---------------------------------------------------------------------------
echo "→ mirroring history (no full checkout, so this is quick)…"
git clone --quiet --mirror "$SRC" "$WORK/repo.git"

echo "→ pushing…"
git -C "$WORK/repo.git" push --quiet "$DEST" 'refs/heads/*:refs/heads/*' --tags
echo "✓ $(git -C "$WORK/repo.git" for-each-ref --format='%(refname)' refs/heads | wc -l | tr -d ' ') branches pushed, main included."
echo

# ---------------------------------------------------------------------------
# 2. Rebuild the export for the new address.
#
#    This is the part that "fix everything" actually depends on. Every page has
#    an absolute <link rel="canonical">, plus og:url, the sitemap and robots.txt.
#    They currently name dardaniaelite.github.io. Left alone, the new site tells
#    search engines the real page lives on the old one, so it does not rank and
#    the old address keeps the credit.
# ---------------------------------------------------------------------------
if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  cat <<EOF

⚠ node/npm not found — the export was NOT rebuilt.

The site will load and look right, but its canonical URLs still name the old
address. To finish once node is available:

  git clone https://github.com/${ACCOUNT}/${REPO}.git site && cd site
  npm ci
  SITE_BASE='${PAGES_BASE}' \\
  PUBLIC_ORIGIN='${PAGES_ORIGIN}' \\
  PUBLIC_SITE='${SITE}' \\
  node scripts/build-static.js --publish-root
  git add -A && git commit -m "Point the export at ${SITE}" && git push

EOF
  exit 0
fi

echo "→ fetching the target back to rebuild its export…"
git clone --quiet --branch main "$DEST" "$WORK/site"
cd "$WORK/site"

echo "→ installing dependencies (a few minutes, ~200 MB)…"
npm ci --silent --no-audit --no-fund

echo "→ rebuilding for ${SITE} …"
SITE_BASE="$PAGES_BASE" \
PUBLIC_ORIGIN="$PAGES_ORIGIN" \
PUBLIC_SITE="$SITE" \
node scripts/build-static.js --publish-root

echo "→ checking the rebuild…"
grep -q "href=\"${SITE}/" index.html \
  || { echo "✖ the canonical did not change; refusing to push an export that points at the old site." >&2; exit 1; }
echo "✓ canonical now names ${SITE}"

git add -A
git -c user.name="SharriTech" -c user.email="noreply@github.com" \
  commit --quiet -m "Point the export at ${SITE}"
git push --quiet origin main 2>/dev/null || git push --quiet "$DEST" main

cat <<EOF

✓ Everything is in the repository and the export points at its new home.

LAST STEP (30 seconds, in the browser — it needs a permission I do not have and
cannot ask for once the token is revoked):

  https://github.com/${ACCOUNT}/${REPO}/settings/pages
  Source:  Deploy from a branch
  Branch:  main        Folder:  / (root)
  Save.

Then open  ${SITE}/  and check the contact page shows
+383 45 589 330 and both branches.

Two things that are NOT on GitHub Pages, by design: a static host has no Node
process, so there is no /admin and the enquiry form cannot be delivered. Those
need the server deployment in docs/DEPLOY.md.

Now revoke that token.

EOF
