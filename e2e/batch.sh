#!/bin/sh
# Gate batch: baseline (parallel) + TMTV stages + petSUV reload + M9/M10 quant parity + M8 seg edit/export, concurrently.
# Run after repack.sh and a dev-server restart (wait for :3000). Exit 1 if any fails.
cd "$(dirname "$0")/.."
J=${J:-3} sh e2e/baseline.sh > e2e/out/batch-baseline.log 2>&1 & b=$!
node e2e/tmtv.mjs > e2e/out/batch-tmtv.log 2>&1 & t=$!
node e2e/petsuv.mjs > e2e/out/batch-petsuv.log 2>&1 & p=$!
node e2e/quant.mjs > e2e/out/batch-quant.log 2>&1 & q=$!
node e2e/seg.mjs > e2e/out/batch-seg.log 2>&1 & g=$!
s=0
wait $b || { s=1; echo "baseline FAIL"; }; grep -v " ok" e2e/out/batch-baseline.log | grep FAIL
wait $t || { s=1; echo "tmtv FAIL (e2e/out/batch-tmtv.log)"; }
wait $p || { s=1; echo "petsuv FAIL (e2e/out/batch-petsuv.log)"; }
wait $q || { s=1; echo "quant FAIL (e2e/out/batch-quant.log)"; }
wait $g || { s=1; echo "seg FAIL (e2e/out/batch-seg.log)"; }
[ $s = 0 ] && echo "batch ok"
exit $s
