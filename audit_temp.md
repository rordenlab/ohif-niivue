# Audit — rig 12f261b

## Findings

### P1 — Context-menu hit testing can delete an invisible measurement from another slice

**Location:** `mono-ohif/packages/nv-ohif/src/annotationHit.ts:47–52`, consumed by `contextMenu.ts:20–30` and `arrowText.ts:36–38`.

`annotationAt` projects every stored annotation through `mmToCanvas`, without the renderer's slice visibility filtering. Draw overlapping measurements on two slices, then view the second slice: the older, invisible annotation remains a hit candidate and wins the distance tie. Right-clicking the visible measurement therefore supplies the old measurement's UID to OHIF's menu. Delete removes the wrong measurement; Add Label and arrow double-click can likewise edit an invisible annotation.

**Evidence:** reproduced with real NiiVue projection functions. With annotations at z=0 and z=10 while viewing z=10, `annotationScreenShapes` contains only `visible-z10`, but `annotationAt(50, 50)` returns `old-z0`. Traced the menu UID into OHIF's `measurementService.remove(uid)`. A second reproduction shows that an annotation rendered in two mosaic tiles can only be hit in the first. Both arise from independently reprojecting annotations instead of using the drawn screen shapes.

**Smallest correction:** hit-test the existing visible projected polygons in the pointer's tile, including OHIF's visibility filter. The source's other-slices shortcut has a concrete wrong-deletion consequence and should not remain for these actions.

Reproduce from `/tmp`:

```sh
bun test --preload /tmp/mono-ohif-r13-audit/packages/niivue/scripts/bunTestPreload.ts /tmp/r14-hit-repro.test.ts
```

### P2 — Saving empty text retains a newly created arrow

**Location:** `mono-ohif/packages/nv-ohif/src/arrowText.ts:19–22`.

Draw an arrow and press Save with the text input empty. The host command returns an empty string, and this callback clears the label but leaves the new arrow and reflected measurement. Cornerstone's ArrowAnnotate creation callback removes the new annotation for a falsy label, before completing its measurement. This new integration does not preserve that behavior.

**Evidence:** the real hook retains the arrow after its callback receives `''`; inspected the installed `ArrowAnnotateTool.js:118–125` and OHIF's `arrowTextCallback`. This finding concerns empty Save, not Cancel/ESC: those close the host dialog without invoking its callback.

**Smallest correction:** distinguish creation from editing and remove a newly created arrow when Save returns empty text. Existing-arrow edits can retain their current semantics.

### P3 — SR imports permanently retain non-arrow IDs

**Location:** `mono-ohif/packages/nv-ohif/src/srImport.ts:236`, `arrowText.ts:32`.

Every imported annotation enters the module-global `programmaticAnnotations` set. For non-arrows, the first operand of the `||` returns before `Set.delete` runs. Neither annotation removal nor viewport cleanup clears those IDs, so every imported Length, ROI, and Angle adds another retained UUID for the app's lifetime.

**Evidence:** importing line, rectangle, angle, and arrow events leaves the three non-arrow IDs in the set after viewport cleanup. The arrow marker is consumed correctly.

**Smallest correction:** scope the marker to the synchronous `addAnnotation` call and remove it afterwards, or restrict insertion and consumption to arrows with reliable cleanup.

Arrow/marker reproductions:

```sh
bun test /var/folders/lf/xlh41b211bq2qw8m4l52l2qr0000gn/T/mono-ohif-arrow-audit-bv1n52_w/repro.test.ts
```

## Scope and prior finding

Target: `/Users/chris/src/ohif-niivue` at `12f261b`, including its helper changes since the preceding audit (`fb09a66..12f261b`) and the backing implementation changes in mono-ohif (`3922ba76..4dab47c9`). The rig manifest records installed nv-ohif `101ce40f`; the later integration commit adds only core test cleanup. Reviewed the rig scorecard, plan, and audit response. Known undo/delete-all and orthogonal-localizer jump gaps were not reopened.

The previous SR regression finding is resolved: the test now asserts `modalityUnit: 'HU'`. It passes with the current implementation and fails against the pre-fix bridge. The oblique-angle test's scoped stub restoration is also sound. No additional findings in the rig helper patches or overlay markers.

## Checks

- niivue: 2,901 tests passed, one skipped; nv-ohif: 365 passed. Lint and typecheck passed for both.
- nv-ohif and dependency builds passed; module boundaries and diff whitespace passed.
- Four focused reproductions confirmed the hit-testing, empty-arrow, and marker-lifetime behavior.
- Headless Chromium with the real notification component passed pointer-down/up/cancel timing, modal-close polling, and queued show/hide checks (`/tmp/r16-prompt-check/check.mjs`).
- Rig patch script syntax passed. Inspected generated host helpers and actual OHIF menu/dialog commands; did not rerun the patcher against the shared host checkout.
- Logs: `/tmp/r16-audit-checks.log`, `/tmp/r16-audit-build.log`. Nx emitted the documented agent-configuration warning (root `AGENTS.md`, Gotchas); it did not affect checks.

## Verification limits

No fresh full OHIF spec run, GPU suite, or SR save/reload round-trip. Hit testing uses real core projection with synthetic tiles; arrow checks use the real hook with event/service fixtures. Full UI deletion was traced through the host command rather than performed in the browser. No implementation changes.
