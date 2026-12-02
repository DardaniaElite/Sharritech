#!/usr/bin/env bash
# Build the shop for Cloudflare (Pages or Workers) at a domain root.
#
#   ./deliver/cf/build.sh                        # defaults to https://sharri.tech
#   ./deliver/cf/build.sh https://sharri.tech
#   ./deliver/cf/build.sh https://shop.example.com --upload-dir
#
# Why a script: the export is not portable by accident. Every canonical URL,
# og:url, sitemap entry and internal link is rendered with the host it was built
# for, so a site built for github.io/<repo>/ is wrong everywhere once it moves to
# a domain root. This builds with SITE_BASE empty and the real origin, then
# copies the Cloudflare control files in and checks nothing was left behind.
#
# Result: ./cloudflare/ is a directory you can upload as-is.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

SITE="${1:-https://sharri.tech}"
SITE="${SITE%/}"                       # tolerate a trailing slash
# An apex-domain site lives at "/", not under a path.
OUT="${2:-cloudflare}"

case "$SITE" in
  *://*/*) ;;                          # fine, still has a host and a path
esac

HOST="${SITE#*://}"
if [ "$SITE" != "$HOST" ] && [ -n "${HOST%%/*}" ] && [ "${HOST#*/}" != "$HOST" ]; then
  echo "!! '$SITE' has a path in it. A custom domain serves the site at the root." >&2
  echo "   Pass the origin only, e.g. https://sharri.tech" >&2
  exit 1
fi

echo "Building for $SITE at the domain root"
rm -rf "$OUT"

# SITE_BASE is intentionally empty: links become "/produkt/x.html" rather than
# "/Sharritech/produkt/x.html". PUBLIC_* make canonical URLs absolute.
SITE_BASE= \
PUBLIC_ORIGIN="$SITE" \
PUBLIC_SITE="$SITE" \
node scripts/build-static.js --out "$OUT"

# Cloudflare control files. They must land in the upload directory root.
for f in _headers _redirects _routes.json; do
  cp "deliver/cf/$f" "$OUT/$f"
done
# Jekyll is irrelevant on Cloudflare, but keeping it means the same directory
# can also be pushed to a GitHub Pages branch without a surprise.
: > "$OUT/.nojekyll"

echo
echo "Checking the export is really root-based:"

# Done in node rather than grep: the export is ~45 MB of HTML and a recursive
# grep over it is both slow and easy to get wrong with quoting. || true keeps a
# non-zero count from tripping `set -e` before the report can print.
REPORT=$(SITE="$SITE" OUT="$OUT" node -e '
const fs = require("fs");
const path = require("path");
const site = process.env.SITE;
const out = process.env.OUT;
let prefix = 0, host = 0, canonical = 0, total = 0;
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) { walk(full); continue; }
    if (!e.name.endsWith(".html")) continue;
    const html = fs.readFileSync(full, "utf8");
    total += 1;
    if (html.includes("/Sharritech/")) prefix += 1;
    if (html.includes("dardaniaelite.github.io")) host += 1;
    const m = html.match(/rel="canonical" href="([^"]*)"/);
    if (m && !m[1].startsWith(site + "/") && m[1] !== site) canonical += 1;
  }
};
walk(out);
console.log([prefix, host, canonical, total].join(" "));
' ) || REPORT="error error error 0"

read -r leaked_prefix leaked_host bad_canonical total <<< "$REPORT"

printf '  pages checked                  : %s\n' "$total"
printf '  leftover /Sharritech/ prefixes : %s (want 0)\n' "$leaked_prefix"
printf '  leftover github.io references  : %s (want 0)\n' "$leaked_host"
printf '  canonicals not on %s: %s (want 0)\n' "$SITE" "$bad_canonical"

if [ "$leaked_prefix" != "0" ] || [ "$leaked_host" != "0" ] || [ "$bad_canonical" != "0" ]; then
  echo
  echo "!! The export still points at the old host. Do not upload it." >&2
  exit 1
fi

echo
echo "Ready: $OUT/"
echo "  Upload it to Cloudflare and point the domain at it."
echo "  Full walkthrough: docs/CLOUDFLARE.md"
