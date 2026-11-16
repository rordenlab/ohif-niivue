#!/bin/sh
# Inner loop: build mono packages from the WORKING TREE and copy their output
# over the installed copies (no pack, no install), then restart the dev server.
# Evidence for a sign-off still comes from repack.sh (committed HEAD, tarballs).
set -e
RIG=$(cd "$(dirname "$0")/.." && pwd)
MONO=${MONO:-$HOME/src/mono-ohif}
for p in ${*:-nv-ohif}; do
  (cd "$MONO" && bunx nx build "$p" >/dev/null) || { echo "build $p failed"; exit 1; }
  out=lib; [ "$p" = nv-ohif ] || out=dist
  rsync -a --delete "$MONO/packages/$p/$out/" "$RIG/viewers/node_modules/@niivue/$p/$out/"
done
rm -rf "$RIG/viewers/platform/app/src/node_modules/.cache/rspack"
# Runs are attributed to what is installed: record the working-tree copy.
echo "quick ${*:-nv-ohif} working tree $(git -C "$MONO" rev-parse --short HEAD)$(git -C "$MONO" diff --quiet || echo +dirty) $(date +%H:%M)" >> "$RIG/data/rig-versions.txt"
echo "copied ${*:-nv-ohif} from the working tree (not sign-off evidence); restart the dev server"
