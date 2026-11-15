#!/bin/sh
# Idempotent rig setup: Viewers worktree at the pinned commit, NiiVue tarballs
# (packed from the mono worktree if none yet), rig modes + config wired in,
# install. Never deletes data or hand edits. Records versions in data/rig-versions.txt.
set -e
RIG=$(cd "$(dirname "$0")/.." && pwd)
VIEWERS_REPO=${VIEWERS_REPO:-$HOME/src/Viewers}
MONO=${MONO:-$HOME/src/mono-ohif}
PIN=f4a15ef911  # OHIF 3.14.0-beta.70
PNPM="npx -y pnpm@12.8.1"  # repo requires pnpm>=12; avoids a global upgrade

mkdir -p "$RIG/tarballs" "$RIG/data" "$RIG/e2e/out"
[ -d "$RIG/viewers" ] || git -C "$VIEWERS_REPO" worktree add --detach "$RIG/viewers" $PIN
ls "$RIG"/tarballs/*.tgz >/dev/null 2>&1 || NO_SETUP=1 sh "$RIG/scripts/repack.sh" niivue uikit nv-ext-tile nv-ohif
node "$RIG/scripts/patch-viewers.mjs"
cd "$RIG/viewers" && $PNPM install --no-frozen-lockfile
ln -sf ../../../../../config/niivue4ohif.js platform/app/public/config/niivue4ohif.js
{ echo "viewers $(git -C "$RIG/viewers" rev-parse HEAD)"
  echo "mono-ohif source $(git -C "$MONO" rev-parse --short HEAD 2>/dev/null) $(git -C "$MONO" branch --show-current 2>/dev/null)"
  # What is installed: the tarballs patch-viewers selected (their +sha is the packed commit).
  sed -n "s#.*file:\(.*\.tgz\).*#\1#p" pnpm-workspace.yaml | sort -u | while read -r t; do echo "installed $(shasum "$t")"; done
  echo "node $(node --version) pnpm 12.8.1 bun $(bun --version 2>/dev/null)"
} > "$RIG/data/rig-versions.txt"
echo "setup ok. Run: node scripts/serve.mjs & (cd viewers/platform/app && APP_CONFIG=config/niivue4ohif.js $PNPM run dev)"
