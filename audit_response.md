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

# Round 8 — R10 dcm2niix DICOM SEG (2026-11-16)

All six findings are fixed in `~/src/dcm2niix-ohif` `ohif/seg` **afe5f1c**, now on local `ohif/integration` and packed as `+afe5f1c`. Nothing pushed; R10 waits for your sign-off.

| # | Finding | Decision | Resolution |
|---|---|---|---|
| 1 | P1 overlapping segments lose labels while reporting success | **Fixed** | Overlap is now an error: exit 1, no files written. The report still names the voxel count and pairs (e.g. `overlap segment 1 and 2: 1 voxels`). Per-segment/4D output remains future work. Two-segment overlap regression added. |
| 2 | P2 sparse frames on a regular grid rejected | **Fixed** | The declared spacing is kept when every frame fits it; otherwise the smallest gap over all sorted positions is used. Indices are validated once before the merge. Your fixture: 3×3×4 with slice 1 empty; a wrong declared spacing (2 mm) gives the same result. |
| 3 | P2 rounded oblique fails the in-plane check | **Fixed** | The slice normal is normalised once and the perpendicular residual is measured directly; tolerance unchanged. Your 201-slice `[1,0,0,0,0.866025,0.5]` fixture converts to 3×3×201. |
| 4 | P2 implicit-VR SEG sequences not descended | **Fixed** | SegmentSequence, SegmentIdentificationSequence and the category/type/modifier code sequences are descended only during the SEG re-read, so other parsing is unchanged. `dcmconv +ti` D1 gives a byte-identical NIfTI and the same JSON (except SeriesInstanceUID). |
| 5 | P2 shared segment identification counted as one frame | **Fixed** | Segment numbers and positions are stored per actual frame, with shared functional-group defaults resolved. The shared and per-frame fixtures give identical output (3,009 voxels). |
| 6 | P2 new path calls a function excluded from R builds | **Fixed** (not built) | The Segments table is written inside `nii_SaveBIDSX` (memory-backed under R); `nii_SaveBIDS` is no longer called from the SEG path. No R build was run. |

Also: a SEG whose orientation varies per frame is now rejected by the SEG path itself (your `rotated_frame` fixture converted under `-s y`, which bypasses the upstream filter).

Checks:
- New regression script `tools/test_seg.py` (run command in `AGENTS.md`: `uv run --no-project --with pydicom --with numpy python3 tools/test_seg.py console/dcm2niix`): passes on afe5f1c (rerun independently here: `test_seg: OK`), fails on a29c504.
- D1: 256×256×100, 905,976 voxels, labels 1–43, voxel data identical. The header slice spacing is now the declared 1.33 mm (was measured as 1.3299999).
- dcm_qa_ct, dcm_qa_decubitus, dcm_qa_xa30, dcm_qa_xa30i, dcm_qa_xa60 all exit 0; `pixi run wasm` exit 0.
- Not run: R build, sanitizers, the full `dcm_qa` corpus. The worktree's symlinked `dcm_qa` was deliberately not run, because an earlier run rewrote `~/src/dcm2niix/dcm_qa/Out`; that was a gitignored output, since regenerated by its own suite.

Internal review, this round (rig modes and nv-ohif cinematic):
- **Fixed:** the NiiVue TMTV preview now also excludes SM and OHIF's two excluded demo studies (MRN M1, one study UID), matching OHIF's TMTV. Unused mode parameters were dropped.
- **Queued** until the SEG-drawing work releases the mono worktree: the orientation menu should set COMPOSITE for every pick except '3D Cinematic', so other routes into 3D don't inherit the path tracer.
- **Checked, fine:** corner-text hiding in 3D (initial state and listener cleanup); `modalities` is always a backslash-separated string and `study` is always passed (OHIF WorkflowsProvider/LegacyWorkList).

# Round 9 — R10 re-review and SEG drawing (2026-11-16)

| # | Finding | Decision | Resolution |
|---|---|---|---|
| 1 | P1 source-segment references overwrite output labels | **Fixed** (dcm2niix b5036ad) | Segment identity is taken only from the functional group's direct SegmentIdentificationSequence item; ReferencedSegmentNumber under DerivationImageSequence > SourceImageSequence is ignored. Your fixture: exit 0, label 1 only (3 voxels), Segments [1]. `tools/test_seg.py` has per-frame and shared variants; the shared one fails on afe5f1c. |
| 2 | P2 overlap counter wraps at 256 | **Fixed** (b5036ad) | The count saturates branch-free at 2 (`cnt[i] += v & (cnt[i] < 2)`). Fixtures 255/256/257/258 all exit 1 with no output; a 256-segment case is in the regression script. D1 timing (best of 15, three rounds): 81.0–81.5 ms → 81.8–82.9 ms, about 1%. A bit-flag variant measured the same, so the simpler form stays. |
| 3 | P2 equal-sized SEG grids skip the affine | **Fixed** (core 6a9a690e on `ohif/drawing-resample`) | `loadDrawing` checks affines whenever both exist, regardless of dims. Identical affines (within 1e-3 voxel) take today's copy; a lossless axis swap, flip or integer shift takes an index remap; rotation, scale or a sub-voxel shift is refused with a warning naming which. A file with no spatial transform (qform and sform 0) keeps index placement. Equal-dims/changed-affine regression added; your reproducer gives `actual == expected`. |
| 4 | P2 cancelled SEG load reinstalls a stale drawing | **Fixed** (core + nv-ohif `ohif/seg-drawing` 698cbe13) | A later drawing call makes a pending `loadDrawing` give way before it commits state, and nv-ohif cleanup closes only a drawing it owns. Deferred-read regressions in both packages; your reproducer gives `{"shown":false,"staleDrawingInstalled":false,"penEnabled":false}`. |

SEG drawing (X6), now installed (integration 07b10cf2, dcm2niix +b5036ad):
- The NiiVue mode routes the SEG SOP class to the NiiVue viewport. `segDrawing.ts` shows the referenced MR, converts the SEG with dcm2niix and loads it as a drawing. The colormap comes from the sidecar (`addColormap` with labels); fill 0.5, rim 1, pen off.
- D1 places losslessly at 5.6e-4 of the 1e-3 tolerance. The MR header says 1.329994 mm against the SEG's declared 1.33 mm: dcm2niix measures MR spacing but uses SEG's declared spacing. Within tolerance; noted for a later dcm2niix consistency pass.
- Remap benchmark on a 128×256×256 target: 7.0–7.4 ms (naive per-voxel multiply 21–23 ms); the same-grid path is unchanged.
- Left/right: all 17 Left/Right pairs sit at negative x for Left. Per-label voxel counts match `seg.nii` (905,976).
- Tests: niivue 2900 pass; nv-ohif 363 pass; tsc/biome/codespell clean; ipyniivue codegen committed. Browser recheck here on the b5036ad build: 43 segments over the MR in three planes (`e2e/out/nv-D1-seg-verify.png`), no console errors.
- Not automated yet: the rig mode routing has no unit runner (covered by e2e), and `open.mjs` doesn't assert that the drawing appeared.

Also: the queued orientation-menu fix landed (nv-ohif 07b10cf2): every pick but '3D Cinematic' restores COMPOSITE.

# Round 10 — R12 Probe, crosshair value, PET SUV (2026-11-16)

Branches: `ohif/probe` → `ohif/pt-suv` (now one stack, tip 50db5e87), merged into integration 68f613f2 and installed.

| # | Finding | Decision | Resolution |
|---|---|---|---|
| 1 | P2 probe reads frame 0, not the displayed 4D frame | **Fixed** (core 556bcec3) | Samples `volume.frame4D`, as the crosshair readout does. ROI stats read the displayed frame too (frame chosen outside the loop; 495² rect 5.5 ms vs 6.5 ms before). Your 7/101 case returns 101; regression in `stats.test.ts`. |
| 2 | P2 moved probe on an oblique slice samples off-plane | **Fixed** (556bcec3) | The point maps its slice-2D position onto the voxel plane through its anchor, as ROI stats do, so an API move (anchor unchanged) is right too. The anchor is the release point and is refreshed on drag. Your script: before 50404, after 51204 (expected both); ported as a regression. |
| 3 | P2 PET labelled SUV when no factor was applied | **Fixed** (nv-ohif on `ohif/pt-suv`) | One `petSuvFactor(ds)` drives conversion, the unit (`unitForDisplaySet`: SUV only when applied, else Bq/ml or the series' Units) and the DICOM window. Tests for NONE/CNTS. |
| 4 | P2 midnight time-only injection gives a wrong positive factor | **Fixed** | A scan time before the injection declines conversion (as calculate-suv); an explicit RadiopharmaceuticalStartDateTime resolves it. Regression added. |
| 5 | P2 classic-stack probe index k always 0 | **Fixed** (46ff7abc) | k = displayed stack position (`stackPosition`, as cornerstone's getCurrentImageIdIndex; volume viewports the volume position, via a registry `volumeOrder` flag). Second-slice regression gives [2,3,1]. |

Internal review:
- **Fixed** (core 2f1ff1b0): with the Probe active, a press inside an ROI places a probe (only another probe's dot selects); `storeAnnotation` never unions or cuts a probe; the dot stores `shape.width` (a later stroke-width change no longer resizes it or marks it erased); the canvas label keeps 4 significant digits (SUV 0.04 no longer reads 0.0).
- **Fixed** (nv-ohif): the DICOM WindowCenter/Width (Bq/ml) is scaled to SUV with the volume; the crosshair readout clears on a series swap.
- **Adopted refactor**: one `ellipseRing` builds ellipse, circle and point outlines. **Declined**: inlining `first()` (dcmjs may collapse one-item sequences); dropping duplicate min/mean/max (AnnotationStats fields are required).
- **Known limits**: probes off an acquired plane (e.g. a coronal tile of an axial series) carry no `index`; enhanced multi-frame index unsupported; SUV vendor quirks (Philips CNTS, GE timing) stay in original units, now labelled honestly.

Checks: niivue 2905 pass; nv-ohif 371 pass; tsc/biome clean; codegen unchanged. Browser: CT probe 47 HU, crosshair -992 HU; D6 PET probe 1.3464 SUV (= hand calc), crosshair 0.213 SUV. OHIF Probe.spec passes on /niivue-viewer; baseline 16/16 + known, exit 0.

# Round 11 — R12 re-review (2026-11-16)

External re-review: no actionable findings; all five R12 findings verified resolved (reproducers 101; 50404/51204; Bq/ml/CNTS/SUV labels; midnight declines; index [2,3,1]). Internal fixes, the `ellipseRing` refactor and the slide right-drag zoom (6da5edad) reviewed with no findings. Open limits unchanged: no index off an acquired plane or for enhanced multi-frame; PET vendor quirks stay in original units. **R12 signed off by the external auditor.**

# Round 12 — test prune (`ohif/test-prune`, uncommitted) (2026-11-16)

| # | Finding | Decision | Resolution |
|---|---|---|---|
| 1 | P2 unequal PixelSpacing coverage lost (deleted `framePixelIndex` test) | **Fixed** | The surviving `probeIndex` fixture now uses PixelSpacing [0.5, 0.25] (expects [4, 3, 1]); swapping the divisors fails it. No test added. |
| 2 | P2 refused-SEG-load cleanup coverage lost | **Fixed** | `refusedLoad_notes_andCleanupLeavesOtherDrawingsAlone` restored; removing the refusal branch's `isOwned = false` fails it. |

Prune now removes 19 tests (one restored). niivue 2897 pass; nv-ohif 360 pass; tsc clean. Internal agents not run: the diff is test-only and the external review mutation-checked it. Pushed as one prune commit each on #824, #819 and #825 (Chris approved).

# Round 13 — R13 (angle tools, SR bridge, prompt timing) (2026-11-16)

| # | Finding | Decision | Resolution |
|---|---|---|---|
| 1 | P1 angle on an oblique slice reads the axis projection (90° → 53.13°) | **Fixed** (core 7828e80f) | `shapeAngle` takes the plane's slice-2D → mm map; the click handler passes the renderer's plane through the anchor (`slicePlaneEquation` on `tex2mm`/`mm2tex`). Your three-click oblique case, ported against our sources with `tex2mm` set, gives 90.000002°. The test restores its process-wide spy and `window`. |
| 2 | P2 Angle/CobbAngle omitted from SR export/import | **Fixed** (nv-ohif `ohif/sr-fixes`) | Both mirrored for export; import builds NiiVue angles with the angle from the world points. Browser SR export: Angle NUM 53.13°. |
| 3 | P1 (carried) import consumes rows into an outgoing volume | **Fixed** | Import keys on the series whose volume finished loading (`loadedSeries`, reset on swap), not the hung display set; the source row is removed only after its NiiVue row exists, else the NiiVue annotation is withdrawn. |
| 4 | P1 (carried) Rectangle handle order, Circle radius | **Fixed** | Export reorders RectangleROI handles to TL/TR/BL/BR and gives CircleROI radius/perimeter. Browser SR export: rectangle perimeter 341.5 mm (area 8271.7 mm²), circle radius 54.35 mm, no NaN. |
| 5 | P2 (carried) rotated rectangle/ellipse imported as axis-aligned bounds | **Fixed** | Rotated shapes are declined and stay cornerstone rows. |
| — | Auto short axis is a construction default | **Agreed, documented** | The 2/3 short axis is cornerstone's placement default, not a measured diameter; it is fixed until handle editing lands. Scorecard C24 notes this. |

Tests: niivue 2901 pass; nv-ohif 365 pass (two focused tests: export layout; angle import + rotated decline). Note: the carried SR findings had not reached this repo before; addressed now.

# Round 14 — R13 re-review (2026-11-16)

| # | Finding | Decision | Resolution |
|---|---|---|---|
| 1 | P2 SR ROI intensity unit lost (30 HU → 30 "px") | **Fixed** (nv-ohif `ohif/sr-fixes`, integration 3922ba76) | The bridge maps an ROI row's `unit` to the adapters' `modalityUnit` (rows with `areaUnit`). The bridge regression now carries an HU ROI; your CircleROI/dcmjs repro gives Mean in UCUM `[hnsf'U]` (Hounsfield unit). |

All other R13 corrections verified by the reviewer. Accepted limits unchanged: angle handle editing, fixed Bidirectional short axis, cornerstone edits not synced back to NiiVue.

# Round 15 — SR unit regression (2026-11-16)

| # | Finding | Decision | Resolution |
|---|---|---|---|
| 1 | P3 the bridge regression never asserted `modalityUnit` | **Fixed** | The circle expectation now includes `modalityUnit: 'HU'`. Mutation check: removing the mapping fails the test; restoring it passes. No new test. |

R13 signed off by the external reviewer; pushed on Chris's go.

# Round 16 — rig 12f261b (arrow text, context menu, overlay markers) (2026-11-16)

| # | Finding | Decision | Resolution |
|---|---|---|---|
| 1 | P1 context-menu Delete can hit an invisible annotation on another slice | **Fixed** (nv-ohif `ohif/hit-fixes`) | `annotationAt` hit-tests the overlay's drawn shapes (`nv.annotationScreenShapes`: current slice, each tile) after OHIF's hidden filter, instead of reprojecting every stored annotation; the accept filter applies per shape, so the arrow double-click finds the nearest arrow. Regression: a stored-but-undrawn annotation cannot win. |
| 2 | P2 empty Save keeps a new arrow | **Fixed** | A new arrow saved with empty text is removed (as cornerstone's ArrowAnnotate); editing an existing arrow keeps its edit. Cancel/Esc unchanged (no callback). |
| 3 | P3 import marker retains non-arrow ids | **Fixed** | The no-prompt marker is set only around the synchronous `addAnnotation` (try/finally) and read with `has`, so no id outlives the add. |

Integration 6214c562 (nv-ohif 366 pass incl. the hit regression).

# Round 17 — R14 at 1c7de451 (2026-11-16)

| # | Finding | Decision | Resolution |
|---|---|---|---|
| 1 | P1 old-series / evicted history replays another step | **Fixed** (core + nv-ohif `ohif/r14-fixes`, integration 0acc8bda) | Core undo steps carry a sequence number (`annotationHistoryPush { seq }`, `annotationUndoTop` / `annotationRedoTop`; the number follows the step to the redo side). An OHIF memo replays only while its step is on top, so a step cleared by a series swap or evicted from the 32-step core stack is inert. Regression covers both (swap: the old memo's redo leaves the new annotation; eviction: a0's redo does not delete a1); removing the guard fails it. |
| 2 | P2 live-wire close drops the snapped closing edge | **Fixed** | The close branch appends the snapped path back to the first point (ends dropped as duplicates) before committing. Your 21×21 disk: 36 vertices, area 142 (was 28, 131). Spline closure unchanged. |
| 3 | P2 close test projects into the nearest tile | **Fixed** | The first point is reconstructed on the clicked tile's plane and projected through that tile's MVP. Your multiplanar sequence now commits one annotation. |
| 4 | P2 spline test still expects 16 samples | **Fixed** | `shapes.test.ts` expects 80 vertices with control points at 0/20/40/60. My miss: the resolution change was committed without the full core suite. |

Core 2902 pass, nv-ohif 367 pass. (`BUN_RUNTIME_TRANSPILER_CACHE_PATH=0` used throughout.)

# Round 18 — R14 re-review (clear) and R15 (2026-11-16)

R14: no findings; the round-17 corrections verified.

| # | Finding (R15) | Decision | Resolution |
|---|---|---|---|
| 1 | P1 a pending localizer load overwrites a replacement series | **Fixed** (nv-ohif `ohif/r15-fixes`) | Loads are cancelled on cleanup and never install volume or frame map afterwards. Regression (stale load after a series swap); removing the guard fails it. |
| 2 | P1 cross-output jump keeps the old selection; Delete removes it | **Fixed** | The target is selected at once and positioning finishes after the output loads. Your harness: target-b selected, Delete removes target-b. |
| 3 | P2 renaming an earlier output's measurement loses its image | **Fixed** | Reflection resolves the frame against every output's map (registry `outputFrames`), and an update keeps the row's own image when none holds it. Your repro keeps SOP A and its referencedImageId. |

Pushed on Chris's go: niivue/mono#834 (core, on #827), #835 (nv-ohif, on #828).

# Round 19 — R15 re-review (2026-11-17)

| # | Finding (R15) | Decision | Resolution |
|---|---|---|---|
| 1 | P1 #835 bundles a stale core: `isAnnotationInProgress` ignores drags, so Delete mid-resize removes the annotation | **Fixed** (merge) | `feat/annotation-history` merged into `feat/nv-ohif-undo`; nv-ohif untouched by the merge. Your delete-mid-resize repro and #834's cancel tests pass on #835. |
| 2 | P2 stale localizer-jump callback; a second cross-output jump during a load is dropped | **Fixed** (nv-ohif) | `switchToInstance` returns the load promise instead of taking a `then` callback; requests queue behind the load in flight and only the latest loads (a request for the shown output too). A jump positions only if it is still the latest request and its annotation still selected. Redundant `sliceFrames.some` pre-check dropped; one `updateNiivueViewport` in outputStack. Regressions: `a jump during a localizer load wins over the earlier jump`, `a jump to the shown output during a load keeps that output`. |
| 3 | P2 cancelling a Probe handle drag leaves `anchorMM` moved | **Fixed** (core) | The resize snapshot keeps `anchorMM`; `_revertResize` restores it. Regression `a cancelled probe drag restores its point`. |
| 4 | P3 pointercancel mid-resize leaves the shape moved, no undo step, no annotationChanged | **Fixed** (core) | `resetDragState` reverts a resize that pointerup did not finish, so pointercancel (and a pinch start, or annotation mode switched off mid-drag) reverts it as a cancel: no undo step, no event. Extends `a cancelled resize records no undo step`. |
| 5 | P3 rename on a coplanar output takes the shown output's image | **Fixed** (nv-ohif) | `outputFrameAt` prefers the map whose frame is the row's own SOP whenever that output still holds the shape; else the shown map first. A probe row's image index uses the same frame. Regression `rename keeps the image of a measurement on a coplanar output`. |
| 6 | P3 multi-click tools (angle, spline, live wire) keep an older selection; Delete removes it | **Fixed** (core) | Starting a fresh multi-click shape clears the selection, as a drag shape does. Regression `starting an angle clears the selection`. |
| C1 | (Chris, at integration 5fd48db0) P2 a pending jump overrides a later selection; Delete then removes the wrong annotation | **Fixed** (= #2) | The completion yields to any later jump or direct selection (click). Regression `a selection made during a jump load survives it`. |
| C2 | (Chris, at integration 5fd48db0) P2 renaming a measurement where localizer planes intersect changes its source image | **Fixed** (= #5) | Same rule: the row's own frame wins over the shown output while its output still contains the shape (coplanar or on the intersection line). |

No core public API change (no codegen). Pushed: #834 `feat/annotation-history` b40b5901, #836 `feat/slide-annotations` ed6295be, #835 `feat/nv-ohif-undo` 05d1bd1b, #837 423cca56, #838 8707e68b, #839 abac84bc, #842 dc76ba19, #844 88c0e475 (merges, no rebase). Integration: local `ohif/r15-round19` 43a4c2fc = `ohif/integration` 5fd48db0 + d0317871 (close-click uses the clicked tile; was missing) + the core and nv-ohif fixes; not merged. Core 2924 pass, nv-ohif 392 pass there; tsc passes and biome reports no errors on every branch. Known limit: a `jumpToImage` queued behind a load shows its output centred, not on slice k (matters only when the main output is multi-slice). Not in the stack: `feat/angle-tools` 320f51bf (#827) is not yet merged into #834.

# Round 20 — bundle b59298d5 (2026-11-17)

R15: signed off (round-19 corrections verified). Review: external audit_temp.md (bundle b59298d5) + Chris's two P2s (same findings).

| # | Finding | Decision | Resolution |
|---|---|---|---|
| 1 | P2 camera sync copies relative zoom/pan, not physical scale (D2 CT 30.30 mm vs PET 22.4 mm at zoom 2, centres differ) | **Fixed** (nv-ohif `ohif/bundle-fixes` be68ccbd, integration 3fe219fc) | `copyCamera` carries the world centre and mm per screen px through each pane's laid-out 2D tile. Regression `preclinical-4d groups…` asserts equal world windows (width + centre) for D2-like CT/PET tiles on unequal panes (core `tileVisibleWindowMM`); went red with the fix removed. Limits: a pane not yet laid out gets a verbatim copy (the repro's stubbed-layout path); only axial tested. Browser gate to confirm. |
| 2 | P2 paused late-pane catch-up leaves the 4D panel stale; Next moves backward | **Fixed** (same commit) | Core `frameChange` notifies the panel's frame subscribers, so catch-up updates the readout. Regression `late-pane catch-up updates the frame readout` (real NiiVue, paused 2/3, fusion joins, Next -> 3); went red with the fix removed. |
| 3 | Pane teardown removes native OHIF measurement rows (JumpToMeasurementMPR) | **Deferred** (as before) | Predates the bundle; needs keeping rows on unmount + Bidirectional re-import, with a browser check. |
| 4 | PT windowing excludes fusion's PT layer; CT reaches fusion's CT | **Keep** | Matches OHIF's default4D protocol (parity). |

Refactor review applied in the same commit: frames4D reads the image once (frames are views into one buffer), Cine types shared, `paneFrames` returns its source, exact `slabThickness === 'fullVolume'`, no defensive `hydratedOrder.delete`; pruned the rAF-scheduling `joinFrames` test, `isMip` test moved to hangingOptions. Not applied: outputStack queue simplification (R15 code, signed off), dynamicPanel Stepper (cornerstone UI parity). nv-ohif 397 pass, tsc/biome clean. No repack/browser run (break-fast); the gate is pending Chris's sign-off.

# Round 21 — bundle re-audit 3fe219fc (2026-11-17)

Round-20 corrections verified by the reviewer (physical camera sync in all three orientations; paused late-pane frame controls).

| # | Finding | Decision | Resolution |
|---|---|---|---|
| 1 | P2 removing and reloading SEG A leaves B shown: A keeps its old hydration order (same for RTSTRUCT) | **Fixed** (nv-ohif `ohif/seg-rehydrate`, merged into integration) | My round-20 refactor cut wrongly called `hydratedOrder.delete` defensive; restored it with a why-comment (removal un-hydrates the same display-set object). Regression `baseOnly_reloadedSegIsNewest` (A, then B, remove A, reload A -> A); red with the delete removed. nv-ohif 398 pass, tsc/biome clean. |

Native-measurement loss on pane teardown stays deferred. Browser gate pending Chris's sign-off.

Gate at c3ba84bf (Chris sign-off, 2026-11-17): repack 14 s; dev server 3 s (no cold compile); `e2e/batch.sh` 132 s ok (baseline 16/16, tmtv, petsuv); `e2e/dynamic.mjs` 73 s, all NiiVue checks pass (exit 1 from the two recorded cornerstone-side W/L issues); NiiVue OHIF specs 33/50 in 250 s with 2 workers (was 60+ min), the 17 failures being the triaged list (DicomTagBrowser, FreehandROI, JumpToMeasurementMPR, Livewire, MeasurementPanel undo-after-delete-all, Spline, ZoomIn).

Round 21 re-audit (c3ba84bf): reviewer confirms the SEG rehydration fix (independent reproducer passes; 398 tests). No findings. Native-measurement loss on pane teardown is being fixed in the M1-M3 bundle (ohif/m1m3).

# Round 22 — M9/M10 audit (4b22f411)

Review of `ohif/m9m10` (fcd16a59, 4b22f411); fixes in nv-ohif `ohif/m9m10-fixes` 6b8b4c50 + 2c05c64f (test follow-up), merged into integration 56c5fe38 / c8b80b21. Each regression went red with its fix removed.

| # | Finding | Decision | Resolution |
|---|---|---|---|
| 1 | P1 a pending frame step overwrites computed data under the computed scale | **Fixed** | `showComputed` aborts each pane's pending frame request first (core path: `setFrame4D` to the shown frame) and resets the series frame to the shown one. Regression `a pending frame step does not overwrite a computed volume` (auditor's GPU-wait repro, real NiiVue). |
| 2 | P2 a pane joining a computed series shows the dynamic frame | **Fixed** | The group keeps its computed result; a joining volume catches up to the series frame, then gets the computed samples, its own scaling saved for 4D. Regression `a pane joining while computed shows the computed volume` (computed [9,12], back to 4D [3,4]). |
| 3 | P2 segment add/select leaves an armed brush painting the previous label | **Fixed** | Armed paint/threshold pens tracked per pane and retargeted on segment change; erasers stay 0. Regression `segment change retargets an armed brush pen, not an eraser` (asserts the pen, not pointer events). Limit: a pane switched to a SEG tool stays listed until its next PT tool (ponytail comment). |
| 4 | P2 CT overlap rounded in reoriented RAS indices | **Fixed** | Cornerstone's index axes are read off the series' ImageOrientationPatient (k = row x column; native order without it; dcm2niix's row flip makes native != DICOM). Half-voxel ends round down along a RAS axis run backwards (1e-6 voxel shift of the centre, no per-voxel cost). Regression `rounds CT overlap ends in the CT index order on a flipped axis` (cornerstone getVoxelOverlap 0..2 hardcoded; also asserts axial IOP -> RAS axes). Limit: classic instances only; enhanced multi-frame falls back to native order (ponytail comment). |
| 5 | P2 SUVpeak keeps the earliest of tied maxima | **Fixed** | Cornerstone's insertion rule (a tie with the hottest goes last) and traversal in its index order (i fastest, same axes as #4). Regression `SUVpeak keeps the later of more than ten tied maxima` (peak 26/3, cornerstone's; RAS x reversed, so red with either the tie rule or the traversal reverted). |

Bench (`bench/quant.bench.ts`, new lines, 5.4M voxels, before -> after): threshold 6.3 -> 6.4 ms; threshold + CT range 56-60 -> 55-60 ms (isolated 51 -> 51-54). segmentStats (SUVpeak scan): 5-run bench 15 -> 18 ms; 50 runs in the same context ~18-20 -> 18; isolated 15 -> 11. The 5-run gap looks like JSC tier-up (inference, unproven): **flag for sign-off**. nv-ohif 432 pass on integration c8b80b21 (incl. the concurrent ohif/m1m3 merge), tsc clean; biome clean on touched files, but `standardCommands.ts` (m1m3 aeae89b6) has a biome error (noVoidTypeReturn :243). No repack/browser run.

Not yet accepted: M9/M10 stay gate pending (workflow/chart rendering, real-data Dice/statistics parity, CSV, computed display). The reviewer notes D6-12 (SEG/RTSS save from panel) should read "not started": the scorecard row already does, unchanged. Known limits stand: slice-only sphere brushes, fixed brush radius, unported dynamic threshold mode, computed display requantization, no SUM window refit.

# Round 23 — M8 audit (831ebc53)

Review of `ohif/m8` (5c516c95..831ebc53) plus rig `scripts/stow.mjs`. Fixes in nv-ohif `ohif/m8-fixes` 81612f19 + 724979f9 (from integration 4bb10064; not merged). Each regression (all in `segPanel.test.ts`, fake cornerstone state + real NiiVue) went red with only its fix removed.

| # | Finding | Decision | Resolution |
|---|---|---|---|
| 1 | P1 new mask survives a series change and exports with the new source's metadata | **Fixed** | The created segmentation stops when its base volume leaves (`volumeRemoved` of that volume; overlays ignored) and closes its drawing if still its own; also on `viewDestroyed` when `nv.isDestroyed` (backend switch keeps it). Export refuses while `baseLoading`. An output switch (outputStack) also drops it: different grid and SOPs. Regression `createdSegmentation_leavesWithItsBase_andWithItsViewer`. Auditor's repro now has no pane to export (by design). |
| 2 | P1 Save omits edits made in another pane showing the same SEG | **Fixed** | Live edit sessions of one segmentation share a group token: each committed stroke, undo and redo writes the changed voxels into every pane of the group (shadows and stats too); a pane hung later adopts a peer's bitmap. A memo whose sessions all ended (remount, SEG reload) stays inert, as before. Regression `twoPanesOnOneSeg_shareAnEdit_itsUndo_andTheSavedCount` (incl. the late pane); auditor's real-cornerstone repro passes. |
| 3 | P2 Delete Segment throws "Invalid segmentation type" | **Fixed** | NIIVUE-context `deleteSegment`: removes the segment entry and its voxels (all panes) as one undo memo (undo restores both, the segment inactive; redo removes again). Checked with the real cornerstone state (delete, undo, redo). Limit: deleting the active segment activates none (the pen falls back to the first listed). Cornerstone's `removeSegment` stays unusable on this entry by design: re-adding Labelmap data would hide Save. Regression `deleteSegment_erasesItsVoxels_inOneUndoStep`. |
| 4 | P2 cancelled stroke bypasses locks, stats, undo | **Fixed** | Core keeps a cancelled pen stroke's voxels and emits neither `pointerUp` nor its `stroke` event; segEdit listens to the canvas `pointercancel` and, with the pen enabled, finalizes as on release (locks, threshold, stats, history). Regression `a cancelled stroke keeps the locked segment and records its edit`. The auditor's repro with an EventTarget-backed canvas (core's real handlers) passes: label 1 kept; red without the listener. |
| 5 | P2 orthogonal-localizer SEG export uses the wrong orientation | **Fixed** | Export samples only instances in the shown output's `sliceFrames` (all when absent, direct NIfTI); no change in the voxel loop. Regression `segExport_ofTheSecondOrthogonalLocalizer_takesItsOrientation` (coronal IOP, source SOP .2, pixel at LPS [1,0,1]). |
| 6 | STOW handler (SEG/RTSTRUCT upload, reload, QIDO, frames): no defect | **Noted** | Scorecard D1-28 updated with the audit's 30-assertion check; its "(uncommitted)" was stale (committed 7f60813). |
| 7 | No browser gate, real-study export/reload, Save UI, or interpolation worker packaging verified | **Defer** to the M8 gate (Chris sign-off) | Rows stay "gate pending". |
| 8 | Declared gaps (slice-only sphere brush, lasso scissors, no save dialog, read-only RTSTRUCT, RTSS hole loops, threshold dynamic mode, interpolation of all segments) | **Unchanged** | Already in the scorecard; not reopened. |

Bench (erase loop of Delete Segment, 5.4M voxels, 5% labelled, median of 20): 1.7-1.8 -> 1.8-2.0 ms (one index pass added; deletion only). constrainEdit unchanged; the stroke commit writes its kept voxels into each group pane (kept-sized, one drawing refresh per pane). nv-ohif 436 pass (431 + 5), tsc clean, biome clean (pre-existing warning/info only). No repack/browser run.

Round 22 follow-up (SUVpeak bench): the round-22 native-order SUVpeak scan was 27-40% slower than before (interleaved medians, 5.4M voxels: 12.6-14.1 -> 17.5-18.3 ms) because its strides came out of `.map()` as doubles, making typed-array indices doubles. `| 0` int strides (nv-ohif `ohif/suvpeak-int`): now 7.9-8.7 ms, results identical on flipped, tied and untied data. Threshold + CT range (55-60 ms) is unchanged by round 22; its per-voxel CT test is a known cost.

# Round 24 — M8 fixes, M9/M10 fixes, M1-M3 (2026-11-17)

Review: /tmp/round24-audit.md (M8 724979f9, M9/M10 2c05c64f + suvpeak-int 48c3a5e1, M1-M3 aeae89b6). All five round-23 M8 and five round-22 M9/M10 corrections verified by the reviewer.

| # | Finding | Decision | Resolution |
|---|---|---|---|
| 1 | P1 M8: undo/redo of Delete Segment resolves the controller's current session, writing old voxels into a replacement SEG; a closed origin pane leaves surviving peers empty | **Fixed** (`ohif/r24-m8m9` 1a1adf7f) | Deletion history is bound to the original live session group (as stroke memos): undo restores surviving peers, inert once the group ended. Regression `deleteSegment_undo_reachesSurvivingPanes_notAReplacement` (replaces the old delete test). Erase loop (5.4M voxels, median of 3): 4bb10064 1.26 ms, 724979f9 1.93 ms, now 1.48-1.77 ms; the old loop recorded no undo positions, so parity is not possible; the panel no longer re-scans on delete/redo. |
| 2 | P2 M10: returning from computed mode reloads each pane's own frame; mid-step panes stay apart | **Fixed** (72b4d0d4) | `showFrames` restores scaling then sets every pane to the recorded group frame. Extended `a pending frame step does not overwrite a computed volume` to two panes. |
| 3 | P2 M9: module-level `armedPens` keeps destroyed panes and volume buffers alive | **Fixed** (0b8abfa8) | `armedPens` is a WeakSet; segment changes retarget registered panes only. The GC-timing test the fix agent added was dropped (1c463480): it is timing-dependent (failed under one seed) and a WeakSet cannot hold a pane by construction. |
| 4 | P2 M1-M3: restoring a native measurement can change its plane | **Fixed** (`ohif/r24-m1m3` 85b7ed24) | Native rows store `sliceType`; restore tries that plane first, foreign rows keep geometric inference (depth from the points, not stored twice). Test "a released native row is restored on the plane it was drawn on". |
| 5 | P2: an older released-row jump overrides a newer live-row jump | **Fixed** (3ce5c8b0) | Pending jump uid updated before the live-row early return. Extended the jump test. |
| 6 | P2: hidden measurements reappear after restoration | **Fixed** (d0c6169b) | Any reflect over an existing row keeps `isVisible: false` and re-hides once registered (also covers editing a hidden row in place). Extended the re-import test. |
| 7 | P2: Next/Previous do not switch split localizer outputs | **Fixed** (862a36c2) | On a split series `scrollImage` steps the display set's instances via `jumpToImage`. Test "scrollImage steps a split series across its outputs". |

Correction (mine): the reviewer's benchmark (8 rotating blocks) measured segmentStats 15.27 ms at 4bb10064, 11.08 ms at 2c05c64f and 11.08 ms with int strides. So the round-22 scan was not slower on their fixture and the int-stride "2x" I recorded in the Round 22 follow-up is not reproduced; my interleaved bench used other data. The int strides stay (no regression, equal output).

Merged into integration 38ab2ed6 (after main-sync2 d38e10e9): nv-ohif 443 pass (also 3x --randomize), tsc and lint clean; core == origin/main; nv-ohif differs from #845 only by the M8/M9/M10/M1-M3 bundles (rtDrawing, suv, segDrawing identical). Browser gate pending Chris's sign-off.

Gate at 38ab2ed6 (M8 + M9/M10 cleared, 2026-11-17): setup ok; `batch.sh` 109 s — baseline, tmtv, petsuv ok; `quant.mjs` (first browser run) crashed on the cornerstone side (getVolume volumeId undefined in thresholdSegmentationByRectangleROITool: script setup bug). `dynamic.mjs` 70 s: NiiVue checks pass (2 recorded cs-side issues). NiiVue specs 33/50 in 255 s: JumpToMeasurementMPR now passes (M1-M3 teardown fix); new failure MeasurementPanel "image would jump when clicked on a measurement item" (overlay "I:2 (1/1)", expected "2/"): regression since c3ba84bf, being fixed (ohif/gate-fixes). Other 16 failures = the triaged list.

Round 24 re-audit (38ab2ed6): no actionable findings; the M8 P1 and both M9/M10 P2s are resolved. Noted, not actionable: cornerstone `cachedStats.count/volume` can stay zero after a deletion undo; host UI/CSV read `namedStats` and NiiVue paths use local stats, so no behavioural consequence.

Gate fixes (after 38ab2ed6; `ohif/gate-fixes` ad4a7faf + cbcba300, integration 8e7f7ede):
- MeasurementPanel jump regression: caused by 697879d6 (#814 review fix, arrived with the origin/main merge), which counts only the shown output; D3's 2-image scout is split into two single-slice outputs, so the overlay read "I:2 (1/1)". `stackPosition` now counts a split series over its display set (1/2, 2/2) as cornerstone and jumpToImage do, and recounts once the split registers. Note for Chris: this reverses 697879d6 for split series only; probeIndex still counts per output. Extended the 697879d6 test. Spec: the jump test passes (MeasurementPanel 7/9; the 2 undo-after-delete-all tests fail as before, SVG-only).
- quant.mjs: waits for the labelmap volumeId (OHIF converts after the create command returns); exact zero TAC frames count as 0 error. First full parity run, no misses: D6 roi_stat TMTV 0.86229/0.86220, TLG 30.788/30.785, 12/12 voxels (Dice 1); range TMTV 29.893/29.890, TLG 155.755/155.740, 416/416 (Dice 1); D2 SUM/AVERAGE 5.2e-7, SUBTRACT 4.4e-6, TAC 2.6e-8 max rel error (SUV both).

# Round 25 — M11 audit (6b83ae47)

Review: /tmp/m11-audit.md (`ohif/m11` 6b83ae47, the five NiiVue modes in nv-ohif). Fixes in `ohif/m11` d0ab408c; not merged into integration.

| # | Finding | Decision | Resolution |
|---|---|---|---|
| 1 | P2 segmentation mode inherits basic's `panelSegmentation.disableEditing=true`, hiding Add Segmentation / Add Segment | **Fixed** | Mode sets its own `modeCustomizations: { 'panelSegmentation.disableEditing': false }` (explicit; the host seg block is only registered when OHIF's segmentation mode is loaded). Regression in `src/modes.test.js` (outside the `src/modes/*.js` d.ts glob). Auditor's real-host probe (flipped to expect the fix, Mode.tsx resolution): passes. |
| 2 | P2 TMTV's inherited cornerstone buttons (Length, Zoom, Pan, WindowLevel, MoreTools) target the basic tool groups | **Fixed** | After the base enter, every registered `setToolActiveToolbar` button is re-registered (cloned) on CT/PT/fusion, as OHIF's TMTV buttons; `withToolGroups` also replaces dynamic's inline ROI retargeting. Regression in `modes.test.js`; auditor's real-host probe passes (Length -> ct/pt/fusion). |
| 3 | P2 packed `modes/viewer.d.ts` exports an undeclared `initToolGroups` (TS2304) | **Fixed** | Dropped the unused host re-export. `scripts/consumer-check.mjs` now runs strict `tsc` (no skipLibCheck) on every packed `./modes/*` export: red before (TS2304), green after. |
| 4 | Discarded async chart-stage race; harness `loadDynamicConfig` bootstrap error; Nx agent-config warning | **Noted** | Not defects: the in-memory 4D frame source returns resolved promises, so the interleaving was not demonstrated; the harness does not boot the app; config not regenerated. |
| 5 | No browser entry/navigation, real-study workflow, or other OHIF releases; deep-import fragility (preclinical-4d `src/`) | **Defer** to the M11 gate (Chris sign-off) | Deep imports already documented; not reopened. |

Each regression red with only its fix removed, then restored. nv-ohif 445 pass (443 + 2; also --randomize), tsc clean, biome clean (pre-existing warning/info only); consumer check ok (5 routes, mode d.ts clean). No repack/browser run.

Gate at b10bb54f (M11 + gate fixes; Chris cleared 2026-11-17), first rig setup from nv-ohif's README pluginConfig: consumer check ok (5 routes from the tarball, strict tsc on mode declarations); `batch.sh` 119 s all ok (baseline 16/16, tmtv, petsuv, quant parity); `dynamic.mjs` NiiVue checks pass (2 recorded cs-side issues); NiiVue OHIF specs 34/50 in 246 s (best so far; JumpToMeasurementMPR and the MeasurementPanel jump pass; 16 failures = triaged list). Rig `modes/` removed: patch-viewers now requires nv-ohif's pluginConfig (setup verified).

Round 25 re-audit (M11 corrections + gate fixes): one P2 — the committed M11 regression tests imported nonexistent sibling files — already fixed by b7e3f864 (imports from ./modes/, approved by Chris; 445 pass). M11 corrections and gate fixes verified (labelmap readiness wait matches cornerstone's async conversion; TAC zero handling exact, no tolerance loosened).

# Round 26 — Magnify (ba99c26d)

Review: /tmp/mag-audit.md (`ohif/magnify` ba99c26d, nv-ohif Magnify/AdvancedMagnify). Fixes in `ohif/magnify` 7c075425 (worktree `~/src/mono-ohif-mag`); not merged into integration.

| # | Finding | Decision | Resolution |
|---|---|---|---|
| 1 | P2 toolbar disables both magnifiers on NiiVue panes | **Fixed** | Magnify/AdvancedMagnify in `NIIVUE_SUPPORTED_TOOLS` (slides still excluded); `toggleActiveDisabledToolbar` is a tool command in the evaluator, and a NIIVUE shadow forwards it to CORNERSTONE with the pane's `toolGroupId` (host resolves the group from the Cornerstone element, which a NiiVue pane lacks). Regressions: host button shapes added to `toolbar.test.ts` evaluator cases (+ Magnify on the slide list); `standardCommands.test.ts` "toggleActiveDisabledToolbar targets a NiiVue pane's tool group". |
| 2 | P2 magnifier drags also rotate the camera | **Fixed** | Capture-phase canvas listeners `stopImmediatePropagation` the left-button down/move/up for both lenses (after `lens.attach`, so AdvancedMagnify still follows); other buttons pass. `DRAG_MODE.none` mapping removed: core reads `primaryDragMode` only for button 0 and the wheel's pan check. Regression `magnify.test.ts` "<tool> claims the left-button drag from core, not other buttons", with a bubble-phase stand-in for core's handlers (`initInteraction` is not exported). |
| 3 | P2 teardown leaks lens GPU resources | **Fixed** | `lens.destroy()` after unregister. Regression `magnify.test.ts` "switching tools destroys the lens" (spy). |

Each regression red with only its fix removed, then restored. nv-ohif 449 pass (445 + 4; also --randomize), tsc clean, biome clean (pre-existing warning/info only). No repack/browser run.
Round 26 check (main session): the auditor's real-handler probe /tmp/magnify-pointer-audit.test.ts (real initInteraction, 2D and 3D tiles) passes at 7c075425 (2/2; it failed at ba99c26d), covering the gap that the committed regression uses a stand-in for core's listener.

# Audit response — rig/idc working changes (2026-11-20)

| # | Finding | Decision | Resolution |
|---|---|---|---|
| 1 | P2 smoothing row passes when Smooth Edges does nothing | **Fixed** | `e2e/contour.mjs` D1-23 smooth row also asserts the point count rises after smoothing (a no-op keeps the decimated square's corners). Rerun: 21/21, points 131 -> 99 -> 807. |

# Audit response — plan DF-1 and status edits (2026-11-20)

| # | Finding | Decision | Resolution |
|---|---|---|---|
| 1 | P2 polar decomposition does not preserve the acquired plane under shear | **Fixed** | DF-1 option C now builds the frame from the acquisition row/column directions and their cross product (as cornerstone's acquisition orientation), sampling and measuring with the full affine; the polar factor is named as not a substitute, with the 14.0 degree counterexample. The rectangular-grid sentence is qualified. |
