#!/bin/sh
# Build + pack packages at their committed HEAD into tarballs/<pkg>-<version>+<sha>.tgz
# (a fresh name, so pnpm never reuses a stale tarball), then rerun setup.
# Restart the dev server afterwards. Packages: mono-ohif ones (default nv-ohif)
# and/or `dcm2niix` (WASM, built in its worktree with its pinned pixi toolchain).
set -e
RIG=$(cd "$(dirname "$0")/.." && pwd)
MONO=${MONO:-$HOME/src/mono-ohif}
DCM2NIIX=${DCM2NIIX:-$HOME/src/dcm2niix-ohif}
PKGS=${*:-nv-ohif}
mkdir -p "$RIG/tarballs"
case " $PKGS " in *" dcm2niix "*)
  [ -d "$DCM2NIIX" ] || { echo "no dcm2niix worktree at $DCM2NIIX (git -C ~/src/dcm2niix worktree add --detach $DCM2NIIX development)"; exit 1; }
  [ -z "$(git -C "$DCM2NIIX" status --porcelain --ignore-submodules=all | grep -v '^?? ')" ] || { echo "$DCM2NIIX is dirty; commit first"; exit 1; }
  (cd "$DCM2NIIX" && pixi run wasm >/dev/null && cd js && f=$(npm pack --silent | tail -1) && mv "$f" "$RIG/tarballs/${f%.tgz}+$(git rev-parse --short HEAD).tgz")
  echo "packed dcm2niix @ $(git -C "$DCM2NIIX" rev-parse --short HEAD)"
  PKGS=$(for p in $PKGS; do [ "$p" = dcm2niix ] || printf '%s ' "$p"; done) ;;
esac
if [ -n "$PKGS" ]; then
  [ -d "$MONO" ] || { echo "no mono worktree at $MONO (git -C ~/src/mono worktree add $MONO ohif/integration)"; exit 1; }
  [ -z "$(git -C "$MONO" status --porcelain)" ] || { echo "$MONO is dirty; commit first"; exit 1; }
  SHA=$(git -C "$MONO" rev-parse --short HEAD)
  TMP=$(mktemp -d)
  # `|| exit 1`: set -e is suspended on the left of `&&`, so a failed build would be skipped silently.
  for p in $PKGS; do
    (cd "$MONO" && bunx nx build "$p" --skip-nx-cache >/dev/null) || { echo "build $p failed"; rm -rf "$TMP"; exit 1; }
    (cd "$MONO/packages/$p" && bun pm pack --destination "$TMP" >/dev/null) || { echo "pack $p failed"; rm -rf "$TMP"; exit 1; }
  done
  # A version unique to this pack: rspack's cache and pnpm key node_modules by
  # version, so a changed package is rebuilt and installed (no cold compile, no
  # stale same-SHA copy after quick.sh).
  STAMP=$(date +%s)
  for f in "$TMP"/*.tgz; do
    X=$(mktemp -d); tar -xzf "$f" -C "$X"
    node -e "const f=process.argv[1],p=JSON.parse(require('fs').readFileSync(f));p.version+='-rig.$SHA.$STAMP';require('fs').writeFileSync(f,JSON.stringify(p,null,2))" "$X/package/package.json"
    tar -czf "$RIG/tarballs/$(basename "$f" .tgz)+$SHA-$STAMP.tgz" -C "$X" package; rm -rf "$X" "$f"
  done
  rmdir "$TMP"
  echo "packed $PKGS @ $SHA"
fi
# Keep only the newest tarball per package: setup installs the newest (patch-viewers).
node -e "
const fs=require('fs'),d=process.argv[1],seen=new Set()
for (const f of fs.readdirSync(d).filter(f=>f.endsWith('.tgz')).sort((a,b)=>fs.statSync(d+b).mtimeMs-fs.statSync(d+a).mtimeMs)) {
  const pkg=f.replace(/-\\d+\\.\\d+\\.\\d+.*/,'')
  if (seen.has(pkg)) fs.unlinkSync(d+f); else seen.add(pkg)
}" "$RIG/tarballs/"
# No rspack cache wipe: the packed version is unique (COLD=1 forces a cold compile).
[ -z "$COLD" ] || rm -rf "$RIG/viewers/platform/app/src/node_modules/.cache/rspack"
[ -n "$NO_SETUP" ] || sh "$RIG/scripts/setup.sh"
