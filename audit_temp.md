# M8 fixes, M9/M10 fixes and M1–M3 audit — 2026-11-17

## Scope

Pinned local branches (rechecked for this review):

- `ohif/m8-fixes`: `724979f9592e9ff3a14921865b8de894889f47b1`, corrections since `4bb10064` (`81612f19`, `724979f9`).

- `ohif/m9m10-fixes`: `2c05c64f48a0345df1780214b37908d954ba9e48`, corrections since `4bb10064` (`6b8b4c50`, `2c05c64f`).
- `ohif/suvpeak-int`: `48c3a5e1d38277612aef33df6324143fa8033471`, integer-stride optimization over its parent `a2c8bdfc`. This combined snapshot includes the M9/M10 corrections, M1–M3, and separate lint fix `bca3639f`.
- `ohif/m1m3`: `aeae89b6ba409eb67dd6a3a737cca1e95a690c3b`, eight commits since `4bb10064`. Unchanged from the preceding completed audit; its findings and checks below are retained, not described as a newly rerun broad audit.

New M8 review used `/tmp/mono-ohif-m8fix-review`. Read `audit_response.md`, including round 23. The other three requested branch heads are unchanged from the preceding audit: their findings and validation below are retained evidence, not newly rerun checks. Their prior isolated checkouts were `/tmp/mono-ohif-m9fix-audit` and `/tmp/mono-ohif-m1m3-audit`. Locations are under `packages/nv-ohif/src/` at the corresponding pinned head. The live integration head was `79abe417`; it was not used as a substitute for the requested branch heads.

## M8 finding

### 1. P1 — Delete Segment history can write old voxels into a replacement segmentation

**Location:** `segPanel.ts:467–471`, with the current-session lookup in `segEdit.ts:343–346` at `724979f9`.

The new Delete Segment undo memo captures the originating NiiVue controller, but `setSegmentVoxels` resolves whichever editing session that controller has when Undo runs. The viewport reuses the controller when another SEG is loaded, while OHIF retains its history. Undoing the old deletion therefore writes the old indices and labels into the replacement SEG. Redo likewise resolves the current session. Unlike stroke history, deletion history is not bound to the original session group.

**Reproduced through the actual delete command, real NiiVue and installed Cornerstone state:** delete label 1 in old SEG A, stop its panel, start SEG B with an empty drawing on the same controller, then undo the recorded deletion. B changes from `[0,0,0,0]` to `[1,0,0,0]`. The React segmentation hook at `segDrawing.ts:294–319` performs this stop/start lifecycle on the reused controller.

The same root cause loses restoration when the original pane closes while another pane still shows the original SEG: Undo restores the segment metadata but leaves the surviving pane's bitmap empty, because the captured controller no longer has an editing session.

**Smallest correction:** bind deletion metadata and voxel history to the original live session group, following the existing stroke-memo lifetime rule. Restore all surviving peers; make the memo inert once that group has ended. Do not resolve a historical operation through the controller's replacement session.

Evidence: `/tmp/m8fix-pane-lifecycle.test.ts`, independently rerun: two passing controls and two failing regression expectations, ten assertions. Controls verify shared-pane edit/undo/redo and the real Delete command. Log `/tmp/m8fix-pane-rerun.log`. No production code was modified.

## Previous M8 findings resolved

All five original corrections are verified at `724979f9`:

- A created segmentation and its panel stop when their originating base leaves or the viewer is destroyed; the old bitmap no longer exports under a replacement source.
- Same-segmentation panes share committed edits and undo/redo; a late pane adopts a peer's edited bitmap. The save target has the same voxel state.
- Delete Segment now uses the NiiVue command and no longer throws Cornerstone's invalid-representation error. Ordinary delete/undo/redo passes; the new lifecycle defect above remains.
- Actual pointer cancellation preserves locked labels and records the surviving edit with functioning undo/redo.
- Export of the second orthogonal localizer now uses its coronal orientation and source SOP. The painted pixel reconstructs at LPS `[1,0,1]`; RTSS contours/references also stay on that output. Export declines while the base is loading.

## New M8 checks

- Frozen dependency install, graph build/query, module boundaries and diff whitespace checks passed. The isolated source tree is clean.
- `BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 bunx nx run-many -t test,lint,typecheck,build --projects=nv-ohif`: **436 tests passed, 0 failed, 1,284 assertions across 42 files**; lint, typecheck and build passed. Log `/tmp/m8fix-checks.log`.
- Independent lifecycle/cancellation rerun: **5 tests, 13 assertions passed**; `/tmp/m8fix-created-lifecycle.test.ts`, `/tmp/m8fix-cancel-lock.test.ts`, log `/tmp/m8fix-lifecycle-rerun.log`.
- Independent actual export-path rerun: **1 test, 10 assertions passed**; `/tmp/mono-ohif-m8fix-export-repro/repro.test.ts`, log `/tmp/m8fix-export-rerun.log`.
- Independent pane/history rerun: **2 passing controls, 2 reproduced failures**, as described above. Synthetic fixtures use actual NiiVue and installed Cornerstone; the host history adapter records the memo and invokes its real restore function. React mounting was not exercised.
- Delete-loop microbenchmark `/tmp/m8fix-erase-bench.ts`: actual exported erase functions at `4bb10064` and `724979f9`, 5.4M voxels, 5% labeled, ten warmups and thirty interleaved samples. Median **1.29 ms before, 2.35 ms after**. The correction collects erased indices and writes through the shared session path; this is a one-off deletion operation. Refresh/statistics callbacks were stubbed and array resets excluded from timing, so this is not whole-command or browser latency. Log `/tmp/m8fix-erase-bench.log`.
- Core repros use the pinned preload `packages/niivue/scripts/bunTestPreload.ts`; Bun's runtime transpiler cache was disabled. Nx emitted the known outdated-agent-configuration warning; no configuration was regenerated.

## M9/M10 findings retained at unchanged branch heads

### 2. P2 — Returning from computed mode can leave same-series panes on different frames

**Location:** `frames4D.ts:144–147`, `frames4D.ts:199–201` (both requested M9 branches).

A frame step can finish in pane A while pane B still waits for its GPU. The new cancellation stops each pane at its own shown frame. Computed values are now correct, but the panel's **4D** button calls `niivueShowFrames`, which reloads each pane's local frame instead of the common group frame recorded by `showComputed`. The panes stay on different time points until another explicit frame step.

**Reproduced with real core controllers:** A reaches frame 1, B remains on frame 0, then both display computed `[9,12]`. Returning to 4D leaves A `[3,4]` and B `[1,2]`, with frame indices `[1,0]`. The same completion order at baseline `4bb10064` returns both to `[3,4]` and `[1,1]` (although baseline has the previously reported computed-scaling corruption).

**Smallest correction:** restore the buffers/scaling and synchronize all panes to the recorded group frame through the existing frame setter. An external control applying that synchronization passes. Cover partial completion across two panes, not only a pending step in one pane.

Evidence: `/tmp/m10-partial-step-fixed.test.ts` fails; `/tmp/m10-partial-step-baseline.test.ts` passes; `/tmp/m10-partial-step-resync-check.test.ts` passes. Independently reran the same failing case in `/tmp/m10-computed-lifecycle-fixed.test.ts`.

### 3. P2 — The brush registry retains destroyed panes and their volume buffers

**Location:** `petQuant.ts:75`, `petQuant.ts:249–254` (both requested M9 branches).

Selecting a PT paint/threshold brush adds the NiiVue controller to the module-level strong `armedPens` map. Closing the pane or leaving the layout unregisters and destroys the controller but never removes it from this map. Deletion occurs only on another `armBrush` call for the same viewport ID. A destroyed controller retains its volume arrays and frame source, so closed brush panes keep their image memory alive. Repeated layouts with new IDs accumulate retained panes.

**Reproduced:** create a real PT pane, arm CircularBrush, unregister and destroy it, then collect after six event-loop turns. The ordinary unarmed control is collected; the armed controller and its volume array remain. The same armed-pane test passes at `4bb10064`. The source's persistent strong reference establishes the leak independently of GC timing.

**Smallest correction:** remove the registry entry on teardown, or retain brush membership weakly and retarget only controllers in the existing live-pane registry. This is distinct from the documented SEG-tool switching limitation.

Evidence: `/tmp/m9fix-armed-lifetime.test.ts` fails at the reviewed head; `/tmp/m9base-armed-lifetime.test.ts` passes at baseline. Both independently rerun.

## Previous M9/M10 findings resolved

All five original defects pass their focused corrected expectations:

- Pending frame requests no longer overwrite computed samples under computed scaling; returning restores the original scaling/data.
- A joining pane receives the computed volume and can return to the series frame.
- Selecting/adding another segment retargets an armed brush: the actual pointer repro paints label 2, not label 1. The existing eraser regression passes.
- CT overlap selects the expected native-index bounds after axis reversal, including a fixture ingested through real NIfTI loading and comparison with the installed Cornerstone helper.
- SUVpeak returns `26/3` for the previous tied-maxima fixture. Explicit coronal DICOM ordering, permuted/reversed axes, mixed ties, and both scaling signs also agree with Cornerstone's candidate calculator.

No new numeric defect was confirmed. The documented enhanced-frame native-order fallback and the CT rounding tolerance remain limitations rather than new findings.

## M1–M3 findings retained at unchanged aeae89b6

### 4. P2 — Restoring a native measurement can change its plane

**Location:** `srImport.ts:154–156`; native row metadata at `commands.ts:1119`.

Native row reflection does not retain the annotation's original plane. A line can lie on multiple orthogonal planes, so restoration's acquisition-plane preference can move it off the tile where it was drawn and change MPR ownership.

**Reproduced:** a horizontal coronal Length at RAS y=30, z=20 reflects LPS points `[[-10,-30,20],[-20,-30,20]]`. Restoration against the same axial-acquisition volume returns axial `sliceType=0`, depth 20 instead of coronal `sliceType=1`, depth 30, while preserving its 10 mm length.

**Smallest correction:** retain the native plane in supported row metadata and prefer it for native restoration; retain geometric inference for foreign rows.

### 5. P2 — An older released-row jump overrides a newer live-row jump

**Location:** `commands.ts:2202–2209`, consumed by `srImport.ts:317–318`.

A jump to released B records a pending UID while its series loads. A subsequent jump to live A returns before clearing that UID. When B loads and is adopted, it claims the stale jump and steals the active viewport.

**Reproduced with real NiiVue and OHIF MeasurementService:** queue B, jump to live A, adopt B; viewport activations are `['jump-live','jump-returned']`.

**Smallest correction:** clear/update pending jump state before the live-row early return so a newer request supersedes the older one.

### 6. P2 — Hidden measurements reappear after restoration

**Location:** `srImport.ts:308–318`; row replacement at `commands.ts:1098–1120`.

Adoption replaces the row without preserving `isVisible`; the old pane's hidden-annotation state was cleared. The new annotation is consequently visible after layout or series changes.

**Reproduced with the host visibility command:** hide a row with `toggleVisibilityMeasurement(uid, false)`, release and adopt it; the new row has undefined visibility and its annotation is included in the visible-shape list.

**Smallest correction:** preserve visibility and apply it after registering the new annotation ownership. The reflection update echo happens before ownership registration and cannot restore it by itself.

### 7. P2 — Next/Previous do not switch split localizer outputs

**Location:** `standardCommands.ts:229–250`.

`scrollImage` excludes entries with `switchToInstance` from frame-order navigation, then moves the crosshair within the current output. A single-slice localizer clamps that movement, so Next/Previous do nothing.

**Reproduced with a real one-slice volume:** Next remains on output A and never requests an output switch; direct `jumpToImage(entry, 1)` correctly requests B.

**Smallest correction:** find the current instance in display-set order and route the adjacent index through the existing `jumpToImage` path.

These four behavioral paths are unchanged in `48c3a5e1`. The separate merged lint correction only changes the void return described below.

## Prior checks retained for unchanged M9/M10 and M1–M3 heads

### M9/M10 and combined snapshot 48c3a5e1

- Frozen dependency install, graph build/query, module-boundary check and diff whitespace checks passed. Isolated source tree remains clean.
- `BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 bunx nx run-many -t test,lint,typecheck,build --projects=nv-ohif`: all passed, including **432 tests, 0 failures, 1,296 assertions across 43 files**. Log `/tmp/m9fix-audit-checks.log`.
- Independent corrected lifecycle/pointer rerun: **3 tests, 12 assertions passed**, `/tmp/m9fix-originals-rerun.log`.
- Independent numerical comparison rerun: **4 tests, 14 assertions passed**, `/tmp/m9fix-quant-rerun.log`.
- New regression repros fail at the reviewed head and pass their baseline controls. Logs `/tmp/m9fix-lifecycle-rerun.log`, `/tmp/m9fix-lifetime-rerun.log`, `/tmp/m9fix-baseline-rerun.log`. These use real core controllers without mounting the React viewport.
- All Bun repro/check commands disable the runtime transpiler cache. Core tests use the pinned checkout's `packages/niivue/scripts/bunTestPreload.ts`.
- Reproducible benchmark `/tmp/m9fix-bench.ts`: 5.4M Int16 voxels, flipped x, full label mask; ten warmups, eight rotating-order blocks of ten calls per revision. Median `segmentStats` time: baseline `4bb10064` **15.27 ms**, corrected `2c05c64f` **11.08 ms**, integer-stride `48c3a5e1` **11.08 ms**. Corrected/int outputs agree exactly for this fixture. This run shows no common-path regression, but does not reproduce the claimed additional integer-stride speedup. Log `/tmp/m9fix-bench.log`.
- Nx emitted the known outdated-agent-configuration warning; configuration was not regenerated.

### M1–M3, evidence from the preceding audit at the identical head

- Complete 11-file delta and connected ingestion, reflection, navigation, host MeasurementService/CSV, and viewport teardown were reviewed.
- **427 tests, 0 failures, 1,287 assertions across 42 files**; build, typecheck, module boundaries and whitespace checks passed. Log `/tmp/m1m3-audit-checks.log`.
- **Lint fails on the named `ohif/m1m3` branch:** `standardCommands.ts:243`, `noVoidTypeReturn`. Separate commit `bca3639f` fixes this in the combined SUVpeak snapshot, not on `aeae89b6` itself.
- Prior independent reproductions: `/tmp/m1m3-row-state-repro.test.ts` (two expected regression failures); `/tmp/mono-ohif-m1m3-import-repro/repro.test.ts` (two tests, 27 assertions, including geometry controls); `/tmp/m1m3-navigation-repro.test.ts` (one test, three assertions demonstrating the failure and direct-jump control).

## Verification gaps

No production source changes, repack, browser gate, real-study round-trip or push. Browser React timing, cine interaction, PNG downloads, presets/readouts and WebGL-context release were not verified end to end. Numerical and lifecycle repros are focused synthetic fixtures. No claim of browser performance or deployment certification.

Known declared milestone gaps were not raised again: slice-only sphere brushes, freehand scissors, no save dialog, read-only RTSTRUCT, hidden-ROI behavior after RTSS export, interpolation of all segments, and the documented threshold limitations remain. Enhanced-frame export is an existing limitation, not introduced by the current-output filter. STOW code was unchanged; its previous 30-assertion check was not rerun. No real-study export/reload or interpolation-worker packaging check was performed. This review does not certify every milestone row or re-audit unrelated inherited work.
