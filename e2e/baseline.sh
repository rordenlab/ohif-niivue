#!/bin/sh
# M0 baseline: every reference URL and its NiiVue counterpart (16 URLs).
# Results -> e2e/out/baseline.jsonl. Exits 1 if any case has no result or a
# problem other than its declared KNOWN pattern. env J: parallel browsers (4);
# the 4D study (D2) runs alone afterwards, as it times out under load.
cd "$(dirname "$0")/.."
mkdir -p e2e/out
uid() { node -p "require('./scripts/studies.json').$1"; }
D1=$(uid D1) D2=$(uid D2) D3=$(uid D3) D4=$(uid D4) D6=$(uid D6) D7=$(uid D7)
: > e2e/out/baseline.jsonl
rm -rf e2e/out/baseline.d && mkdir -p e2e/out/baseline.d
NAMES=""
LATER=""
run() {
  NAMES="$NAMES $1"
  case $1 in *-D2) LATER="$LATER $1|$2"; return ;; esac
  while [ "$(jobs -p | wc -l)" -ge "${J:-4}" ]; do sleep 1; done
  WAIT=${WAIT:-12000} node e2e/open.mjs "$1" "$2" > "e2e/out/baseline.d/$1.json" &
}
run cs-D1 "/viewer?StudyInstanceUIDs=$D1"
run cs-D1-seg "/segmentation?StudyInstanceUIDs=$D1"
run cs-D2 "/dynamic-volume?StudyInstanceUIDs=$D2"
run cs-D3 "/viewer?StudyInstanceUIDs=$D3"
run cs-D4 "/viewer?StudyInstanceUIDs=$D4"
run cs-D5 "/viewer?StudyInstanceUIDs=$D3&hangingprotocolId=mprAnd3DVolumeViewport"
run cs-D6 "/tmtv?StudyInstanceUIDs=$D6"
run cs-D7 "/microscopy?StudyInstanceUIDs=$D7"
run nv-D1 "/niivue-viewer?StudyInstanceUIDs=$D1"
run nv-D1-seg "/niivue-segmentation?StudyInstanceUIDs=$D1"
run nv-D2 "/niivue-dynamic?StudyInstanceUIDs=$D2"
run nv-D3 "/niivue-viewer?StudyInstanceUIDs=$D3"
run nv-D4 "/niivue-viewer?StudyInstanceUIDs=$D4"
run nv-D5 "/niivue-viewer?StudyInstanceUIDs=$D3&hangingprotocolId=mprAnd3DVolumeViewport"
run nv-D6 "/niivue-tmtv?StudyInstanceUIDs=$D6"
run nv-D7 "/niivue-microscopy?StudyInstanceUIDs=$D7"
wait
for c in $LATER; do WAIT=${WAIT:-12000} node e2e/open.mjs "${c%%|*}" "${c#*|}" > "e2e/out/baseline.d/${c%%|*}.json"; done
cat e2e/out/baseline.d/*.json >> e2e/out/baseline.jsonl
echo "mono-ohif $(git -C ~/src/mono-ohif rev-parse --short HEAD 2>/dev/null), viewers $(git -C viewers rev-parse --short HEAD); installed: see data/rig-versions.txt"
NAMES="$NAMES" node -e "
// Declared reference-side problems (recorded in scorecard.md): only problems matching the pattern are exempt.
const KNOWN = { 'cs-D2': /^console: Invalid prop .* supplied to \`React.Fragment\`/ }
const got = new Map(require('fs').readFileSync('e2e/out/baseline.jsonl', 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).map(d => [d.name, d]))
let failed = 0
for (const name of process.env.NAMES.trim().split(/\s+/)) {
  const d = got.get(name)
  const left = d ? d.problems.filter(p => !KNOWN[name]?.test(p)) : ['no result']
  if (left.length) failed++
  console.log(name.padEnd(10), left.length ? 'FAIL ' + left.slice(0, 2).join(' | ') : d.problems.length ? 'ok (known: ' + d.problems.length + ')' : 'ok')
}
process.exit(failed ? 1 : 0)"
