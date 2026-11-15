#!/bin/sh
# Build + pack mono-ohif packages (default: nv-ohif) at their committed HEAD into
# tarballs/<pkg>-<version>+<sha>.tgz (a fresh name, so pnpm never reuses a stale
# tarball), then rerun setup. Restart the dev server afterwards.
set -e
RIG=$(cd "$(dirname "$0")/.." && pwd)
MONO=${MONO:-$HOME/src/mono-ohif}
PKGS=${*:-nv-ohif}
[ -d "$MONO" ] || { echo "no mono worktree at $MONO (git -C ~/src/mono worktree add $MONO ohif/integration)"; exit 1; }
[ -z "$(git -C "$MONO" status --porcelain)" ] || { echo "$MONO is dirty; commit first"; exit 1; }
SHA=$(git -C "$MONO" rev-parse --short HEAD)
mkdir -p "$RIG/tarballs"
cd "$MONO"
for p in $PKGS; do bunx nx build "$p" --skip-nx-cache >/dev/null; done
TMP=$(mktemp -d)
for p in $PKGS; do (cd "packages/$p" && bun pm pack --destination "$TMP" >/dev/null); done
for f in "$TMP"/*.tgz; do mv "$f" "$RIG/tarballs/$(basename "$f" .tgz)+$SHA.tgz"; done
rmdir "$TMP"
# rspack's filesystem cache trusts node_modules by package version, which a repack keeps.
rm -rf "$RIG/viewers/platform/app/src/node_modules/.cache/rspack"
echo "packed $PKGS @ $SHA"
[ -n "$NO_SETUP" ] || sh "$RIG/scripts/setup.sh"
