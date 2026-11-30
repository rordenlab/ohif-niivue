#!/bin/sh
# Build the public site (landing page + OHIF, IDC only) from the installed
# packages into site/ohif-niivue/. --push replaces the gh-pages branch
# (https://rordenlab.github.io/ohif-niivue/). Stop the dev server first: both
# write platform/app/dist.
set -e
RIG=$(cd "$(dirname "$0")/.." && pwd)
SITE="$RIG/site/ohif-niivue"
if [ "$1" != --push ]; then
  if lsof -nP -iTCP:3000 -iTCP:3100 -sTCP:LISTEN >/dev/null; then echo "stop the dev server first"; exit 1; fi
  # build:legacy: the rspack config the dev server (and so every gate) uses.
  (cd "$RIG/viewers/platform/app" && NODE_ENV=production PUBLIC_URL=/ohif-niivue/ohif/ APP_CONFIG=config/niivue4ohif.js npx -y pnpm@12.8.1 run build:legacy)
  rm -rf "$SITE"; mkdir -p "$SITE"
  cp -R "$RIG/viewers/platform/app/dist" "$SITE/ohif"
  cp "$RIG/landing/index.html" "$SITE/"
  cp "$RIG/viewers/LICENSE" "$SITE/ohif/LICENSE"
  rm -f "$SITE/ohif/google.js" "$SITE/ohif/_headers" "$SITE/ohif/_redirects"
  find "$SITE" \( -name '*.map' -o -name .DS_Store \) -delete
  # The bundler inlines import.meta.url as this machine's path.
  grep -rl "file://$RIG/" "$SITE/ohif" --include='*.js' | while read -r f; do LC_ALL=C sed -i '' "s#file://$RIG/#file:///#g" "$f"; done
  # Pages has no rewrites: /niivue-viewer/idc is a real page (HTTP 200); any
  # other OHIF route gets the same app from 404.html (HTTP 404).
  mkdir -p "$SITE/ohif/niivue-viewer"
  cp "$SITE/ohif/index.html" "$SITE/ohif/niivue-viewer/idc.html"
  cp "$SITE/ohif/index.html" "$SITE/404.html"
  touch "$SITE/.nojekyll"
  sed 's#/.*/##' "$RIG/data/rig-versions.txt" > "$SITE/versions.txt"
  du -sh "$SITE"; find "$SITE" -size +50M
  exit
fi
[ -f "$SITE/ohif/index.html" ] || { echo "build first: sh scripts/pages.sh"; exit 1; }
# One orphan commit, so old builds do not pile up in the history.
T=$(mktemp -d)
cp -R "$SITE/." "$T"
cd "$T"
git init -qb gh-pages
git add -A && git commit -qm "Deploy $(sed -n 's/^mono-ohif source //p' versions.txt)"
git push -f "$(git -C "$RIG" remote get-url origin)" gh-pages
rm -rf "$T"
