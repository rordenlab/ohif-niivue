# M1–M3 audit — 2026-11-17

Reviewed all eight commits in `4bb10064..aeae89b6ba409eb67dd6a3a737cca1e95a690c3b` on `ohif/m1m3`, using the isolated checkout `/tmp/mono-ohif-m1m3-audit`. The merge base is exactly `4bb10064`. The live `ohif/integration` reference had advanced to `56c5fe38`; its subsequent M9/M10 fixes are outside this review. Source locations below are under `packages/nv-ohif/src/` at the pinned head.

## Findings

### 1. P2 — Restoring a native measurement can move it to another plane

**Location:** `srImport.ts:154–156`; native row metadata at `commands.ts:1119`.

A native Length, Arrow, or Probe can lie on more than one orthogonal plane. Its reflected row does not retain the annotation's original plane. On restoration, `annotationFromRow` chooses the acquisition plane first rather than the plane on which the user drew it. The re-imported annotation therefore disappears from the original reformat tile and can be assigned to a different MPR pane.

**Reproduction:** reflect a horizontal coronal Length at RAS y=30, z=20. Its row contains LPS points `[[-10,-30,20],[-20,-30,20]]`. Restoring it against the same axial-acquisition volume returns `sliceType=0`, z=20 instead of the original `sliceType=1`, y=30. Length remains 10 mm, so checking only the numerical measurement misses the defect.

**Smallest correction:** retain the native annotation's plane in supported row metadata and prefer it when restoring released native rows. Keep geometric inference for foreign rows without plane metadata. Cover an axis-aligned line drawn on a reformat.

### 2. P2 — An older released-row jump overrides a later live-row jump

**Location:** `commands.ts:2202–2209`, consumed by `srImport.ts:317–318`.

Jumping to a released measurement records `pendingJumpUid` while Cornerstone hangs its series. If the user then selects a measurement already owned by a live NiiVue pane, the command returns before clearing that pending UID. When the earlier series finishes loading and adopts its row, it still claims the pending jump, changes the active viewport, and selects the older target.

**Reproduced with real NiiVue and OHIF MeasurementService:** queue released B on series B, jump to live A on series A, then adopt B in its returning pane. Viewport activations are `['jump-live','jump-returned']`; the user's newer target does not remain active.

**Smallest correction:** update/clear pending jump state before the live-row early return, so every subsequent measurement jump supersedes the old request. Cover this order of completion.

### 3. P2 — Hidden measurements become visible again after restoration

**Location:** `srImport.ts:308–318`; row replacement in `commands.ts:1098–1120`.

Adoption reuses the row UID but generates a replacement row without preserving `isVisible`. It also registers a fresh annotation without restoring the old hidden state. Clearing the outgoing viewport drops its hidden-annotation map. The resulting measurement is visible after a layout change or return to the series even though the user hid it.

**Reproduced with the actual host visibility command:** `toggleVisibilityMeasurement(uid, false)` hides the original annotation. After release and adoption, the row's `isVisible` is undefined and the new annotation appears in the visible-shape list. The before-release control passes; the restoration expectation fails.

**Smallest correction:** preserve the row's visibility during adoption and apply it to the new annotation after ownership has been registered. A measurement-update echo alone is insufficient because reflection emits it before the new ownership mapping exists.

### 4. P2 — Next/Previous do not switch split localizer outputs

**Location:** `standardCommands.ts:229–250`.

`scrollImage` explicitly excludes entries with `switchToInstance` from the frame-order path. It then moves the crosshair along the current output's voxel normal. On a series split into single-slice orthogonal localizers, that move clamps to the same slice, so the newly supported Next/Previous commands do nothing instead of opening the adjacent instance.

**Reproduced with a real one-slice NiiVue volume:** Next leaves output A and its crosshair unchanged and never calls the output switch. Calling the existing `jumpToImage(entry, 1)` correctly requests output B.

**Smallest correction:** for split outputs, locate the current instance in the display-set order and send the neighboring index through `jumpToImage`, which already performs the output switch. Cover Next across two localizers.

## Checks performed

- Read the complete 11-file delta, related viewport loading/reflection/history and navigation code, package documentation/instructions, prior `audit_response.md`, and actual OHIF MeasurementService/CSV-export implementations.
- Frozen dependency install and graph build/query passed.
- **Unit tests: 427 passed, 0 failed; 1,287 assertions across 42 files.** Build, typecheck, module-boundary check, and diff whitespace check passed. The isolated checkout remains clean.
- **Lint fails:** `standardCommands.ts:243`, `lint/correctness/noVoidTypeReturn`, because the new explicitly `void` `scrollImage` returns the result of `jumpToImage`. Use a call followed by a bare return. This is a required-check failure, separate from the four behavioral findings. Existing `useIndexOf` info and approximate-PI warning are not new findings.
- Nx emitted the known agent-configuration warning documented in root `AGENTS.md`; configuration was not regenerated. No source-mutating format command was run.
- Independently reran `/tmp/m1m3-row-state-repro.test.ts`: two expected regression failures, using actual NiiVue and host MeasurementService. The harness executes the hook's adoption/claim steps directly rather than mounting React.
- Independently reran `/tmp/mono-ohif-m1m3-import-repro/repro.test.ts`: two tests, 27 assertions. It confirms plane loss and also verifies Bidirectional lengths and Spline/Livewire contour coordinates across all three orthogonal planes.
- Independently reran `/tmp/m1m3-navigation-repro.test.ts`: one test, three assertions confirming the localizer failure and working direct-jump control. Passing defect reproductions assert the observed incorrect behavior; they do not indicate a fix.
- Reproduction commands use `BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 bun test <file>`. The row-state and navigation tests additionally use `--preload /tmp/mono-ohif-m1m3-audit/packages/niivue/scripts/bunTestPreload.ts`. Logs: `/tmp/m1m3-{row-state,import,navigation}.log`; package log: `/tmp/m1m3-audit-checks.log`.

## Verification gaps and scope limits

No source fixes, repack, browser gate, real-study round-trip, or push were performed. Actual React mount/unmount timing, PNG downloads, CT preset rendering, overlay readouts, and repeated browser WebGL-context release remain unverified end to end. No new performance measurements were made.

Known scorecard gaps such as StackScroll drag, capture's missing size/filename dialog, reference lines, and off-axis row import were not presented as new findings. This change review does not re-audit M8/M9/M10 defects inherited from the base or certify completion of every milestone row.
