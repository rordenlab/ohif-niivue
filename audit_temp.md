# R14 audit — integration 1c7de451

## Findings

### P1 — Old history entries can delete annotations from a replacement series

**Location:** `packages/nv-ohif/src/history.ts:43–45`.

Each OHIF history entry calls the pane's current `annotationUndo`/`annotationRedo`, without identifying the operation it recorded. A series swap clears the local stack, but the host entries survive. Delete an annotation on series A, swap to B, delete an annotation on B, Undo twice, then Redo once: replaying A's deletion deletes B's restored annotation.

The same mismatch occurs after 33 edits: NiiVue retains 32 snapshots while Cornerstone retains 50 entries. Undoing an expired entry does nothing, but redoing it consumes another entry's redo state.

**Evidence:** reproduced with the reviewed NiiVue build, real history hook, and the rig's actual Cornerstone HistoryMemo. Two focused checks demonstrate wrong-operation replay after a series swap and local history eviction.

**Correction:** bind each host memo to its recorded operation/state; invalidate or detach expired series/history entries. An old memo must never pop an unrelated current stack entry. Cover both reset and eviction in the correction.

Reproducer: `bun test /tmp/mono-ohif-r14-history-repro/repro.test.ts`.

### P2 — Closing Livewire drops the snapped closing edge

**Location:** `packages/niivue/src/control/interactions.ts:1747–1756`.

Clicking near the first point enters the new close branch before the Livewire path from the last seed to the first point is appended. Committing the existing vertices closes them with a straight chord, changing the ROI boundary and area instead of preserving the snapped closing edge.

**Evidence:** real pointer handlers, projection, and Livewire pathfinding on a 21×21 disk commit 28 vertices with area 131. Appending the computed closing path adds nine vertices and gives area 142.

**Correction:** append the Livewire path to the first point before committing; leave spline closure unchanged.

### P2 — Close-on-first-point projects into the wrong multiplanar tile

**Location:** `packages/niivue/src/control/interactions.ts:90–96`.

`mmToCanvas` chooses the nearest tile, which need not be the tile receiving the click. Start a coronal spline at the crosshair in an axial/coronal layout, add two points, and click its start: that first point also lies on the axial plane, so projection chooses the axial tile and the close-distance test fails. The click adds another point instead of finishing the contour.

**Evidence:** identical real pointer sequences complete one annotation in a single coronal tile but leave four in-progress points and no annotation in the multiplanar layout.

**Correction:** project the first point on the contour's plane through the actual pointer tile's transform, rather than asking for the nearest tile.

Both contour reproductions:

```sh
cd /tmp
BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 bun test --preload /tmp/mono-ohif-r13-audit/packages/niivue/scripts/bunTestPreload.ts /tmp/r14-contour-close-repro.test.ts
```

### P2 — Spline resolution change leaves the core test target failing

**Location:** `packages/niivue/src/annotation/shapes.ts:175`; stale assertions at `packages/niivue/src/annotation/shapes.test.ts:34–41`.

The default now generates 20 samples per segment, but the existing regression still expects 64 vertices for four segments and control points at indices 0/16/32/48. The independent core suite fails with expected 64, received 80.

**Correction:** update the existing regression to 80 vertices and control-point indices 0/20/40/60. No additional test is needed.

## Previous findings resolved

- Hit testing uses visible projected shapes. The original off-slice and duplicate-mosaic reproducers now select the correct annotation.
- Empty Save removes a newly created arrow; existing-arrow editing remains distinct.
- The SR import suppression marker is scoped with `try/finally`. Successful and refused reflections leave no retained IDs.

## Scope

Reviewed `4dab47c9..1c7de451` in mono-ohif and the corresponding rig changes `12f261b..098957c`. Read audit response Round 16 and the R14 plan/scorecard. Scope includes core history APIs and generated Python bindings, host undo integration, prior hit/arrow/import corrections, contour closure/resolution/readouts, and rig test-cadence scripts.

Used detached checkout `/tmp/mono-ohif-r13-audit`, pinned to `1c7de451`; it remains clean. No implementation changes. Known localizer, in-progress contour-menu, and numerical parity gaps recorded in the scorecard were not reopened.

The rig manifest and tarball hashes identify both core and nv-ohif packages built at `1c7de451`. During review, parallel work appended a quick install of nv-ohif from `42ca210e`; its installed output then differed from the R14 archive. This audit stayed pinned to R14 and makes no new browser-runtime claim about that later install.

## Checks

- Core: 2,901 tests passed, one failed (spline expectation above), one skipped. nv-ohif: 366 passed. nv-mcp: 530 passed. All three lint/typecheck targets passed.
- Python codegen completed without tracked changes. Binding checks passed: three Bun tests, 14 pytest tests, lint and typecheck. The initial Python attempt lacked generated widget.js; generating the documented prerequisite resolved it.
- nv-ohif and dependency builds, module boundaries, diff whitespace, and rig shell syntax checks passed.
- Five focused checks verified the prior fixes. Four focused checks reproduced the new history/contour failures.
- Delete-all group replay was traced through the real host implementation; no additional reentry defect found. Core has no competing Ctrl+Z/Y handler.
- Logs: `/tmp/r14-batch-checks.log`, `/tmp/r14-batch-build.log`, `/tmp/r14-batch-codegen.log`, `/tmp/r14-batch-python.log`. Used `BUN_RUNTIME_TRANSPILER_CACHE_PATH=0` for the reported cache issue. Nx emitted its documented agent-configuration warning (root AGENTS.md, Gotchas); it did not cause the spline failure.

## Verification limits

The reported fresh-repack batch/browser evidence was reviewed, not independently rerun. No full OHIF/GPU suite or SR save/reload round-trip. Reproductions use real core/Cornerstone implementations with synthetic data and hook fixtures; they do not drive the full browser application. This audit does not certify deployment.
