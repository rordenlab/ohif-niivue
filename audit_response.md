# Audit response — R1, R2, R3 (2026-11-15)

| # | Finding | Decision | Resolution |
|---|---|---|---|
| 1 | P1 baseline exits 0 when checks fail | **Fixed** | `e2e/baseline.sh` collects each `open.mjs` exit code and exits 1 on any failure not declared in `KNOWN` (only `cs-D2`, OHIF's own React warning). Creates `e2e/out`. Summary in node (no python). |
| 2 | P1 missing routes pass the checker | **Fixed** | `e2e/open.mjs` now needs positive signs of a load: no OHIF `Error (404)` page, a canvas present, and >0 pixel frames fetched. It also scans every frame (dev-server overlay iframe) for error text and blocks `ws:`/`localhost.evil` external requests. Verified: `/niivue-bogus` → 3 problems, exit 1. |
| 3 | P2 stub routes and a baseline case missing | **Fixed** | Four declared-gap stub modes (`modes/niivue-{segmentation,dynamic,tmtv,microscopy}`): the generic NiiVue viewer under the demo's own route, replaced at each milestone. The baseline runs all 16 URLs; 15 pass, and cs-D2 is the declared reference failure. Serve log: 0 misses. |
| 4 | P2 fresh setup can't create prerequisites | **Fixed** | `setup.sh` creates `tarballs/ data/ e2e/out/`, packs niivue/uikit/nv-ext-tile/nv-ohif from `~/src/mono-ohif` when no tarball exists, then patches and installs. It records Viewers/mono SHAs, tarball sha1s and tool versions in `data/rig-versions.txt`. `repack.sh` packs and then reruns setup (one pnpm pin). It still needs the `~/src/mono-ohif` worktree and fails with the exact `git worktree add` line otherwise. |
| 5 | P1 finished overlay keeps its shared conversion | **Fixed** (mono `ohif/conversion-cache` f3a0b9f1) | `niivueAddOverlay` aborts its controller in `finally` once the overlay is installed or abandoned, releasing the sharedTask hold. Your reproduction became the regression test `overlayRelease.test.ts` (expects release, cache count 0). nv-ohif 343/0. |
| 6 | P2 windowingStep lacks ipyniivue bindings | **Fixed** (mono `ohif/windowing-step`) | Ran `bunx nx run ipyniivue:codegen` and committed exactly the three generated files. |

Material limits:
- **D7 frame 7636 stored 403:** upstream also returns 403. Kept as a faithful replay (the store now keeps 403/404 only for `/instances/` keys). Recorded as a data limitation in `scorecard.md`; NVSlide skips the tile like cornerstone does.
- **Stale `baseline.jsonl` vs screenshots:** regenerated in one run at integration `89c8b926` (`e2e/out/baseline.jsonl` + `index.html`). The run's SHAs are printed and recorded in `data/rig-versions.txt`.
- **W/L gain approximate:** agreed; C05 stays `in progress` until calibrated against cornerstone's middle-slice range.

Also fixed in the same pass (internal agents):
- **Security:** `store.mjs` refuses keys resolving outside `data/www` (the query `..` traversal and the BulkDataURI `..` both verified refused); `serve.mjs` binds 127.0.0.1 and survives a missing body.
- **Robustness:**
  - Only 200 responses, or 403/404 on instance keys, are stored, so throttling is retried rather than replayed forever.
  - Atomic body writes, and `Content-Length` taken from the body.
  - The study index lists only mirrored studies.
  - `patch-viewers.mjs` asserts its YAML markers and uses an exact node_modules/dist filter.
- **Simplification:** `mirror.mjs inventory`/`getJson` removed (the inventory is kept in `data/inventory.json`), study UIDs moved to the single source `scripts/studies.json`, a `settle()` helper, and a single loop in `verify`.
- **Found by Chris:** D1 opened washed out. Siemens MR stores per-slice windows, so `dicomWindow` now applies only when the first, middle and last instances agree (mono `ohif/display-defaults`).

# Round 2 — R1/R2/R3 corrections (2026-11-15)

| # | Finding | Decision | Resolution |
|---|---|---|---|
| 1 | P1 D2 exception hides unrelated failures and missing results | **Fixed** | `baseline.sh` judges all records in one node step: every expected case needs a record, and `KNOWN` holds a problem *pattern* (`cs-D2`: React `Fragment` warning), so only matching problems are exempt. Fault injection in a temp copy: known-only → exit 0; cs-D2 + `http 500` → exit 1; cs-D2 no result → exit 1. |
| 2 | P1 fresh mirror aborts on absent series thumbnails | **Fixed** | `store.mjs` also stores 403/404 for `/thumbnail` keys (RTSTRUCT/SR series have none upstream). Cold-cache check with the new `NIIVUE4OHIF_DATA` override: `mirror D4` → 796 entries, 0 bad, index of 1 study. |
| 3 | P2 installed nv-ohif predates the overlay fix; setup reports source HEAD | **Fixed** | Repacked nv-ohif from integration 89c8b926 (`+89c8b926` tarball). `rig-versions.txt` now lists the **installed** tarballs from the pnpm override block, with sha1, separately from source HEAD. The full 16-URL baseline was rerun on that install: 15 ok + cs-D2 known-only, exit 0, 0 server misses. |

Internal agents, this round:
- **Fixed:** concurrent record-mode misses of one key shared a temp file (rename ENOENT → spurious 404). Each write now gets a unique temp name.
- **Discussed, not changed:**
  - `sharedTask` holds taken without a signal are never released. All callers pass one today, so this is latent. Fix it if a signal-less caller appears, rather than reopening the approved R2 branch.
  - Generating the 4 stub modes from a table: declined. They become real modes at M3/M6/M7/M8.
  - Dropping the patch-viewers YAML guards: declined. They prevent the strip-loop hang found in round 1.
  - Collapsing `KNOWN` to a name check: declined. Finding 1 requires the pattern.

# Round 3 (2026-11-15)

No actionable findings; the reviewer confirmed all three round-2 fixes (5-case baseline fault injection, cold-store thumbnail 403 stored while 429/500 throw, installed `nv-ohif +89c8b926` bundle contains the overlay release). Nothing to change.
