#!/usr/bin/env bash
#
# Deliver SharriTech into an empty GitHub repository, then point it at its new
# home. Run this in your own terminal, signed in as the account that will own
# the site.
#
#   ./deliver.sh <github-account> <repo-name>
#
#   ./deliver.sh sharritech-shop sharritech
#
# Requires: git, and node + npm for the second half (the rebuild step). If node
# is missing the push still happens; you just get told what to run later.

set -euo pipefail

ACCOUNT="${1:-}"
REPO="${2:-}"

if [[ -z "$ACCOUNT" || -z "$REPO" ]]; then
  echo "usage: ./deliver.sh <github-account> <repo-name>" >&2
  exit 1
fi

SRC="https://github.com/DardaniaElite/Sharritech.git"
DEST="https://github.com/${ACCOUNT}/${REPO}.git"
PAGES_BASE="/${REPO}"
PAGES_ORIGIN="https://${ACCOUNT}.github.io"

echo "→ source : $SRC"
echo "→ target : $DEST"
echo

# ---------------------------------------------------------------------------
# 1. Copy every commit, branch and tag. Nothing is downloaded to disk beyond
#    the mirror, which is removed afterwards.
# ---------------------------------------------------------------------------
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

echo "→ mirroring history…"
git clone --mirror "$SRC" "$WORK/repo.git"

cd "$WORK/repo.git"

# A mirror clone carries the old remotes/* refs. Push only real branches and
# tags: pushing refs/remotes would litter the target with origin/* entries.
echo "→ pushing branches and tags…"
git push "$DEST" 'refs/heads/*:refs/heads/*' --tags

echo
echo "✓ Code delivered. main and every tag are on ${ACCOUNT}/${REPO}."
echo

# ---------------------------------------------------------------------------
# 2. Rebuild the static export for the new address.
#
#    This step is not optional. Every page carries an absolute canonical URL and
#    the sitemap repeats it. Left pointing at dardaniaelite.github.io, search
#    engines are told the real page lives somewhere else, and the new site gets
#    credited to the old one.
# ---------------------------------------------------------------------------
if ! command -v node >/dev/null 2>&1; then
  cat <<EOF

⚠ node is not installed, so the export was NOT rebuilt.

The site will load, but its canonical URLs still name the old address. Once
node is available:

  git clone $DEST sharritech && cd sharritech
  npm ci
  SITE_BASE='${PAGES_BASE}' \\
  PUBLIC_ORIGIN='${PAGES_ORIGIN}' \\
  PUBLIC_SITE='${PAGES_ORIGIN}${PAGES_BASE}' \\
  node scripts/build-static.js --publish-root
  git add -A && git commit -m 'Point the export at the new home' && git push

EOF
  exit 0
fi

echo "→ cloning the target to rebuild its export…"
git clone "$DEST" "$WORK/site" 2>/dev/null || {
  echo "⚠ could not clone the target back; skipping the rebuild." >&2
  exit 0
}
cd "$WORK/site"

# The repo may be brand new and have no default branch yet; make sure we are on
# whatever the push above created.
git checkout main 2>/dev/null || git checkout -b main

echo "→ installing dependencies (this pulls ~200 MB)…"
npm ci --silent

echo "→ rebuilding the export for ${PAGES_ORIGIN}${PAGES_BASE} …"
SITE_BASE="$PAGES_BASE" \
PUBLIC_ORIGIN="$PAGES_ORIGIN" \
PUBLIC_SITE="${PAGES_ORIGIN}${PAGES_BASE}" \
node scripts/build-static.js --publish-root

echo "→ committing and pushing…"
git add -A
git -c user.name="SharriTech" -c user.email="noreply@github.com" \
  commit -m "Point the export at ${PAGES_ORIGIN}${PAGES_BASE}"

git push origin main

cat <<EOF

✓ Done. Two things left, both in the browser:

1. Settings → Pages → Source: "Deploy from a branch"
                    Branch: main      Folder: / (root)

   Leave it on "Deploy from a branch", NOT "GitHub Actions". There is no build
   step on the host: the generated HTML is committed at the repository root, so
   Pages serves it directly. The workflow in .github/workflows/ is not used by
   this setup and cannot publish without a Pages configuration change.

2. Open https://${ACCOUNT}.github.io/${PAGES_BASE}/ and check the phone number
   and both branches on the contact page.

The admin panel is NOT on GitHub Pages — a static host has no Node process, so
there is no /admin and no contact-form delivery there. Those need the server
deployment in docs/DEPLOY.md. The branches you enter in the admin panel are
stored in data/store.json, which is deliberately not in git; the values baked
into the export are the ones to check on the live site.

EOF
