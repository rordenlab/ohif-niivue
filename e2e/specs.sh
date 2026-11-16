#!/bin/sh
# Run OHIF's own Playwright specs (viewers/tests) whose studies are mirrored,
# in the cornerstone route and/or a NiiVue route, as a parity oracle.
# Usage: e2e/specs.sh [mode ...]   (default: viewer niivue-viewer)  env: SPECS="A.spec.ts B.spec.ts"
# Exits 1 if any mode has a failing spec or produced no report. Screenshots are
# recorded, not compared: a pass proves the actions and assertions ran, not
# pixel parity (review e2e/out/specs-results-<mode>/ for that).
cd "$(dirname "$0")/../viewers"
UIDS=$(node -p "Object.values(require('../scripts/studies.json')).join('|')")
LIST=${SPECS:-$(grep -l -E "$UIDS" tests/*.spec.ts | xargs grep -l "visitStudy" | sed 's#tests/##' | tr '\n' ' ')}
[ -n "$LIST" ] || { echo "no specs match the mirrored studies"; exit 1; }
status=0
for mode in ${*:-viewer niivue-viewer}; do
  RUN=$LIST
  # NiiVue routes skip specs whose milestone has not started (e2e/specs-skip.txt), unless SPECS names them.
  if [ -z "$SPECS" ] && [ "$mode" != viewer ]; then
    RUN=$(for f in $LIST; do grep -qx "$f" ../e2e/specs-skip.txt || printf '%s ' "$f"; done)
  fi
  echo "== $mode: $RUN"
  rm -f "../e2e/out/specs-$mode.json"
  OHIF_VIEWER_MODE=$mode OHIF_SCREENSHOTS=record npx playwright test -c playwright.niivue.config.ts $(printf 'tests/%s ' $RUN) > "../e2e/out/specs-$mode.log" 2>&1 || status=1
  node -e "
const fs = require('fs'), f = '../e2e/out/specs-$mode.json'
if (!fs.existsSync(f)) { console.log('$mode: no report (see e2e/out/specs-$mode.log)'); process.exit(1) }
const rows = []
const walk = s => { for (const c of s.suites ?? []) walk(c); for (const sp of s.specs ?? []) for (const t of sp.tests) rows.push([s.file ?? '', sp.title, t.results.at(-1)?.status ?? t.status]) }
for (const s of JSON.parse(fs.readFileSync(f)).suites) walk(s)
const n = st => rows.filter(x => x[2] === st).length
console.log('$mode', 'passed', n('passed'), 'failed', n('failed') + n('timedOut'), 'skipped', n('skipped'))
for (const x of rows.filter(x => x[2] !== 'passed')) console.log('  ', x[2].padEnd(9), x[0], '-', x[1])" || status=1
done
exit $status
