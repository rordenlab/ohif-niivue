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

# Round 4 — R4, R5 and the OHIF spec harness (2026-11-15)

| # | Finding | Decision | Resolution |
|---|---|---|---|
| 1 | P1 `specs.sh` exits 0 after failing runs | **Fixed** | Collects every Playwright exit status and each summary's status, deletes the mode's old JSON before running (so a stale report can't be summarized), and exits 1 on any failure or missing report. Fault injection (failing Playwright, no report) → exit 1. The edit waited until the running 40-spec job finished, because `sh` reads scripts incrementally. |
| 2 | P2 second mode deletes the first mode's screenshots | **Fixed** | `outputDir` is now `e2e/out/specs-results-<mode>`. |
| 3 | P2 dcm2niix-only repack skips the rspack cache clear | **Fixed** | `repack.sh` has one tail for every package mix: cache clear, then setup. There is no early exit. |
| 4 | P2 linked panes keep stale W/L readouts | **Fixed** (nv-ohif `ohif/viewport-overlay`) | The readout refreshes on `locationChange` (core sync) as well as `volumeUpdated`, setting state only when values change. Browser check: an axial drag on D5 updates all three MPR readouts (W1940/L1470, `e2e/out/nv-D5-linked.png`). Also found there: the 3D pane showed a readout over the orientation cube. It now honours HP `hideOverlays`, as cornerstone does. |
| — | Verification gap: screenshot-only specs prove nothing about the image | **Agreed** | scorecard C10 (RotateRight) reworded: the spec completing is not rotation parity. specs.sh documents this. |

R4 independently confirmed (synthetic parallel/orthogonal/`-m y` cases), thank you.

Internal agents, this round:
- **Bugs agent:** no new defects. Noted that the DICOM window now applies only after dcm2niix conversion. That's intended: the other load path is NIfTI URL display sets, which have no DICOM window.
- **Refactor agent, all declined:**
  - Drop the JSON summary: it is now what makes the exit code correct (finding 1).
  - Drop the contrast glyph: Chris asked for OHIF's look.
  - Prune old tarballs: they keep rollback possible.
  - Pass `trackNiivueWindowLevel`'s result: it returns undefined on the first observation, so the readout would miss its seed.
  - Drop the YAML guards: they prevent the round-1 hang.

Full spec-oracle result (both modes, before these fixes): cs 95/98, NiiVue 55/98, with root causes mapped in `scorecard.md` → "OHIF spec oracle".

# Round 5 — round-four corrections (2026-11-16)

| # | Finding | Decision | Resolution |
|---|---|---|---|
| 1 | P1 multi-package repack succeeds after an earlier build fails | **Fixed** | `repack.sh` builds then packs each package as separate statements with `|| { ...; exit 1; }` (set -e is suspended left of `&&`). Fault injection (stubbed `bunx` failing `niivue`, then `nv-ohif` OK): exit 1, `build niivue failed`, no tarball written, setup not run. Success path (stubbed): exit 0, `+sha` tarball written. |
| 2 | P2 hideOverlays read at the wrong level | **Already fixed** | `NiivueViewport.tsx:749` reads `viewportOptions.customViewportProps.hideOverlays`; `ohif-types.ts:63` types it. Installed in the rig since the iter-17 repack. |

Internal agents, round 5:
- **Bugs agent, fixed:**
  - Core click-to-place (mono `ohif/click-to-place` 996ed2f1):
    - Escape now drops a parked start.
    - A click is judged in screen space (≤3 CSS px between press and release), not in mm, so thick slices and zoom no longer change it.
    - A press on the slice of a parked start resumes it ahead of the selection hit-test, so a stale start can't survive a selection.
    - New e2e case; annotation e2e 30/0, core unit 2879/0.
  - nv-ohif (`ohif/nv-ohif-followups` fa7c0fd8):
    - `jumpToImage` with no instance SOP returns instead of matching an unmapped frame slot (test added).
    - `dicomWindow` looks up only the 3 instances it compares.
  - The rig's OHIF-spec render wait now requires every NiiVue pane to carry `data-loaded` (new nv-ohif attribute, 28a3d141), not just a canvas. `patchFile` now patches from the pinned HEAD, so edits re-apply.
  - `specs.sh` exits 1 when no spec matches, instead of running OHIF's whole suite.
- **Bugs agent, declined:** the dcm2niix dirty check that ignores untracked files and submodules. The QA submodules are deliberately symlinked in the worktree (they would always read dirty), and neither affects the WASM build. Tracked changes still refuse.
- **Bugs agent, done (R6):** the rubber-band preview while a start is parked (996ed2f1), plus ipyniivue codegen (4bda83e0).
- **Refactor agent:**
  - Done: the `specs.config.ts` `mode` const and the `repack.sh` PKGS filter.
  - Checked, no change: OHIF's `addRawMeasurement` fires only `RAW_MEASUREMENT_ADDED`, so subscribing to both events (as cornerstone does) never tracks twice.
  - Declined as churn: `setIfChanged`, the duplicate `InstanceNumber`, and the empty-branch reshapes.

# Round 6 — R7 and R8 (2026-11-16)

External audit: no code findings. Packaging advice followed:
- **R8:** `9915a673` cherry-picked onto `origin/main` as `feat/rgb-slide-window`. tsc 0, unit 2879/0, `slide-rgb-window.spec` 4/4, biome 0; codegen leaves the tree clean.
- **R7:** core commit on #815's head as `feat/annotation-drawn-from-center`, bindings regenerated on that base. Unit 2880/0, annotation e2e 31/0, biome 0. It retargets to main after #815 merges. The nv-ohif opt-in stays in the nv-ohif follow-up.
- The plane + ICC + window check (now covered by the auditor's reproducer) passed on both backends, thank you.

Internal agents, round 6:
- **Bugs, fixed:**
  - nv-ohif (7542dc0d): `data-loaded` was set before the volume loaded, so specs could pass on an empty pane, and it stayed set after a failed load. It is now set in `seedWindowLevel` (both volume routes) and after the WSI mount.
  - nv-ohif (7542dc0d): the orientation menu stayed hidden when it mounted under a resting pointer (`:hover` check).
  - nv-ohif (7542dc0d): ROI rows without a modality unit had a trailing space.
  - `import.mjs`:
    - UIDs must be digits and dots, so a crafted UID can't overwrite another study's keys.
    - A folder holding two studies is refused.
    - Non-DICOM files are skipped instead of aborting the import.
- **Bugs, declined:** "`checkForScreenshot` patch ignores clip". OHIF's helper already swaps the locator for the page when a clip is set (`checkForScreenshot.ts:111-114`), and `page.screenshot` honours `clip`/`fullPage`.
- **Refactor, done:**
  - `data-*` keys are kebab-case (`dataset` reads them back camelCase), so the rig's stats patch is one map with no per-stat special cases; the unused `data-tool` is dropped.
  - `roundNumber` uses log10.
  - `import.mjs`: `zlib.crc32`, frames decoded once, shared downsample, fixed multipart boundary.
- **Refactor, declined:**
  - A shared `/studies` index helper: two call sites, different merge rules.
  - CSS `:hover` for the menu: inline styles can't express it.
- **Checks:**
  - nv-ohif tests 353/0.
  - OHIF Length.spec passes on NiiVue after the repack (integration 7542dc0d).
  - Circle is within 0.1% (exact-text assert).
  - nv-D3 opens clean with the stricter load signal.
  - A cold-store import passes the PNG CRC check and skips a README.

# Round 7 — R9 ROI statistics (2026-11-16)

| # | Finding | Decision | Resolution |
|---|---|---|---|
| 1 | P2 ROI outside the image throws | **Fixed** (95f1666f) | Empty clipped bounds return null before the row buffer is allocated. Regression: rectangles at x=25..30 and x=-10..-5 return null. |
| 2 | P2 geometric area measures the projection on tilted slices | **Fixed** (95f1666f) | Area × \|n\|/\|n_depth\| of the voxel-axis plane, once per annotation (`tiltAreaScale`), for the exact shapes and the polygon area alike. Your reproducer: 64.0000 mm² (was 55.43). Regression: tilted 8×8 square. |
| 3 | P2 ellipse boundary voxels excluded asymmetrically | **Fixed** (95f1666f) | Ellipse rows are a closed curve with tolerance: `disc >= 0`, span `[ceil r1, floor r2]`. The polygon rule is unchanged. r=5 circle at (10,10): 81 voxels, mean 10, max 15, matching cornerstone's `createEllipseShape`. |

Internal agents, this round:
- **Bugs, fixed** (d3af6654): on tilted volumes the polygon path projected outline points along the voxel depth axis, while the ellipse path and the renderer project along the mm depth axis. An intact ellipse and the same freehand outline disagreed by about 25% at 30°, and ellipse rows were clipped to the polygon's bounds. Rings, bounds and ellipse rows now invert one affine map on the slice's voxel plane, and ellipse bounds are padded by a voxel for the 64-gon's shortfall. Regression: on a tilted 40³ volume, the ellipse equals a brute-force count and the freehand outline is within 4 voxels; the test fails on the old code. The polygon path no longer shrinks voxel-count area by cos(tilt) (your tilted square: 48 → 64).
- **Bugs, minor, not changed:**
  - `depthVox` comes from the first vertex. That is unchanged and is exact for non-tilted volumes.
  - nv-ohif `radius` is read from the raw shape, so it is not tilt-corrected and is still reported after an erase. This is test-only DOM; noted.
  - A non-square circle given to `addAnnotation` is measured as an ellipse. Interactive paths always store square circles.
- **Refactor, done:**
  - `projectedArea` reuses `intactEllipse`.
  - Rings are stored once per polygon (no per-row array spread).
  - Removed the no-op min/max in the bounds.
  - `fill` is inlined.
  - The affine map is computed once (no per-row mat4 transforms).
  - The `matRAS` guard is folded in.
  - The rig's stats patch destructures `dataset`.
- **Refactor, declined:**
  - Sampling the ellipse span directly without `inRow`: one shared sampling loop is simpler, and its cost is per row.
  - Exporting `isCircleTool` to nv-ohif for one check.
- **Checks:**
  - Core unit 2891/0, annotation e2e 31/0, nv-ohif 353/0.
  - Your two reproducers match.
  - OHIF Length/Rectangle/Ellipse/Circle specs 4/4 on NiiVue (integration d3af6654).
  - nv-D3 clean.
  - Timing (bun, 420×380-voxel ellipse, min of 25): 2.1 ms (originally 37 ms).
