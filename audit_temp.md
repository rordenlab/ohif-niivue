# R15 re-audit — 2026-11-17

## Findings

### P2 — A completed jump overrides a newer measurement selection

`packages/nv-ohif/src/commands.ts:1195–1196`, with `outputStack.ts:48–57`.

While output A is shown, click measurement B on another output, then click A's measurement before B finishes preparing. A becomes selected immediately, but B's completion callback unconditionally calls `jumpToNiivueMeasurement(B)` again. It replaces the latest selection with B. Pressing Delete then removes B despite A being the last row clicked.

Reproduced with actual rebuilt NiiVue and tiny NIfTI files, delaying only preparation to expose the asynchronous interval. The OHIF jump subscription forwards each event directly; nothing invalidates the earlier completion. The ordinary one-jump scenario is fixed.

Smallest correction: supersede pending navigation on a later jump and allow only the current request to install/finish its target. Cover B-then-A while B is pending, including selection and Delete.

### P2 — Renaming at intersecting localizer planes changes the source image

`packages/nv-ohif/src/commands.ts:1049–1058`; `outputFrameAt` at line 577 searches the displayed output first.

Create an axial Length on SOP A from `(0,0,0)` to `(3,0,0)`. Switch to coronal localizer B at `y=0`, then rename A's measurement. Both endpoints also lie on B's plane, so the new frame lookup wins before the existing-row fallback: `SOPInstanceUID` and `referencedImageId` change from A to B. The annotation remains axial, and subsequent row jumps no longer switch to A. Its stored DICOM reference is wrong after a label-only edit.

Reproduced through `applyOhifLabelToAnnotation` → real `setAnnotationText` → `annotationChanged` → reflection, with both output maps registered. The earlier nonintersecting-plane rename reproducer now preserves A correctly.

Smallest correction: preserve the established source when geometry has not changed; resolve ambiguous matches using that source before the current output. Geometry edits must still be able to update identity. Add the intersecting-plane rename regression.

## Scope

- Committed snapshot `5fd48db069327eb0b7001e67518fdd10d124c6fa` of local `ohif/integration`, reviewed in isolated `/tmp/mono-ohif-r15-review`.
- R15 localizer stepping and in-progress cancellation; corrections in `8fcc5111`, plus related core cancellation/resize changes `d4a7dd0b` and `3892d25d` and generated Python event-state synchronization.
- Read the round-18 response and reran all three prior scenarios. Their original triggers pass; the two findings above are remaining cases in the corrected navigation and source-identity paths.
- Checked connected registry, jump subscription, label reflection, core volume loading and interaction cleanup. No further finding in cancellation, resize history, or generated binding synchronization.
- R14's previous sign-off is unchanged. Other milestone features and parallel uncommitted 4D work are outside this review. No source changes or pushes.

## Checks performed

All commands used the isolated checkout, with `BUN_RUNTIME_TRANSPILER_CACHE_PATH=0` for Bun checks.

- Frozen dependency install and repository graph build/query.
- `bunx nx run-many -t test,lint,typecheck,build --projects=niivue,nv-ohif,nv-mcp`: passed. Tests: niivue 2,921; nv-ohif 388; nv-mcp 530; zero failures.
- `bunx nx codegen ipyniivue`, then test/lint/typecheck: passed. Five Bun tests and 14 Python tests. No tracked generated-file drift.
- Module boundaries and scoped `git diff --check`: passed. Isolated checkout remains clean.
- `/tmp/mono-ohif-r15-rereview/repro.test.ts`: three checks / 15 assertions. Confirms stale-series cancellation and ordinary cross-output selection fixes; reproduces the newer-selection override.
- `/tmp/r15-frame-identity-fixed.test.ts` and `/tmp/r15-frame-intersection-repro.test.ts`: two checks / 12 assertions. Confirms the original identity fix and reproduces the intersection defect.
- `/tmp/r15-reaudit-cancel.test.ts`: one check / 25 assertions. Real pointer handlers plus standard Delete cancel unfinished spline, Angle, CobbAngle, Length and Bidirectional without deleting the existing selection. Committed core tests also cover active drag and cancelled resize history.

The reproducer checks intentionally assert observed behavior; their passing status does not mean the two reported defects are fixed. Logs: `/tmp/r15-reaudit-{checks,codegen,python}.log`.

## Verification gaps

No fresh OHIF browser or GPU suite, nor full Jupyter notebook interaction. The installed rig contains subsequent parallel changes, so this review makes no runtime claim for that dirty installation. Tests exercise core/controller behavior and extension hooks/services in process.

Nx emitted its documented agent-configuration warning (root `AGENTS.md`, Gotchas); no configuration generator was run.
