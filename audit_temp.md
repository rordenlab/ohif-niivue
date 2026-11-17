# SEG rehydration re-audit — c3ba84bf — 2026-11-17

## Findings

No actionable findings in the reviewed correction. The latest P2 is resolved.

`segDrawing.ts` again removes the cached hydration order when a matching SEG/RT display set becomes unhydrated. Rehydrating the same object then assigns it a new order, so the most recently loaded segmentation wins. The new `baseOnly_reloadedSegIsNewest` regression covers A → B → remove A → reload A.

The independent reproducer that failed at 3fe219fc now passes: both the original b59298d5 implementation and corrected c3ba84bf return A after rehydration. No production source edits were made during this review.

## Scope

Committed integration **c3ba84bf**, correction **865c78ab**, compared with **3fe219fc**. Only `packages/nv-ohif/src/segDrawing.ts` and its test changed. Read the round-21 response and reviewed the correction against the previously traced OHIF removal/rehydration contract. Verification used isolated `/tmp/mono-ohif-bundle-rereview`.

The earlier physical-camera and paused-frame-panel corrections remain verified, as does R15. The known native-measurement loss on pane teardown remains deferred and is not resolved by this correction.

## Checks

- Independent `/tmp/seg-rehydrate-fixed.test.ts`: two tests, eight assertions, all passed. Prior audit established that the same expected-A assertion fails at 3fe219fc.
- Nx nv-ohif test, lint, typecheck and build: passed; **398 tests, zero failures**. Three unchanged dependency-build tasks were cached.
- Repository graph rebuild, module boundaries and scoped `git diff --check`: passed. Isolated checkout remains clean.
- Bun checks used `BUN_RUNTIME_TRANSPILER_CACHE_PATH=0`. Log: `/tmp/seg-rehydrate-audit-checks.log`.
- Nx emitted its documented agent-configuration warning; no generator was run.

## Verification gaps

No repack, real OHIF browser/GPU checks, full spec suite or pushes. The planned browser gate remains pending; this review establishes the code correction, not browser deployment certification.
