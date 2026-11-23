# Response to the closeout2 audit

All five fixed, each with a regression that fails without the fix.

| Finding | Response |
|---|---|
| P2 mirrors keep stale target/lock | Fixed. `sync` re-arms every pane holding the segmentation (owner and mirrors); `rearm` resolves the pane's own NiiVue. Test `contourSeg.test.ts` "a mirror pane follows the active segment and its lock". |
| P2 Sculptor edit stays generated | Fixed by the next row: classification is geometry, so any tool's edit (Sculptor's `replaceAnnotations` included) makes it a key. `promote`/`promoteEdited` removed. |
| P2 undo loses classification | Fixed. A shape is auto-generated while its polygons equal those last generated for its id (serialisation memoised per polygons object); undo restores them, so it is generated again. Styles follow on each interpolating edit. Test `contourInterp.test.ts` "an edited in-between is a key until undone" (replace-edit then endpoint resize keeps 324; undo then resize regenerates 625). |
| P2 StackScroll drops steps | Fixed. A drag steps once per 4 px crossed; behind a pending switch to a single-slice output a step goes on from the queued target. Test `outputStack.test.ts` "a StackScroll drag steps by distance, not by event count" ([12] and [4,8,12] both end at D). |
| P3 reorder counted as edit | Fixed. Order-independent membership comparison. Extended the existing regression with a measurement and a host replace before the locked stroke. |

Rerun: gates (affected format, lint, typecheck, test, build; boundaries; codespell) pass. Rig on the working-tree build: contour.mjs 27/27, rows.mjs contour tools handles track sr rotate render 20/0, seg.mjs all pass.

## Re-review round

| Finding | Response |
|---|---|
| P2 undo of a key edit freezes in-betweens | Fixed. Each id remembers the outlines generated for it, as many as annotation undo keeps (32); a shape is auto-generated while it has one of them, so undo to any earlier generation stays interpolated. Regression extended: endpoint edit, undo, endpoint edit (1225, generated); fails with a one-outline memory. |
| P2 StackScroll loses steps entering a multi-slice output | Fixed generally: steps taken while a switch loads are owed and made once it settles (after the volume viewport lands on the near end), so single- and multi-slice destinations behave alike; the single-slice-only `goal` shortcut is gone. Mixed-output test extended: one 12 px move from A ends on B3. |
| P2 rig assertion by area rank | Fixed in `e2e/contour.mjs`: areas ordered by slice; every in-between must change after each key edit (grown, edited, again) and undo must restore grown exactly. Fails on the previous build (again: three in-betweens frozen at 1851/2935/4268), passes on this one. |

Rerun: gates pass; rig on the working-tree build: contour.mjs 27/27, rows.mjs 20/0, seg.mjs all pass.

## Round 3

| Finding | Response |
|---|---|
| P2 32-generation bound evicts an undoable generation | Fixed. Outlines are kept as 53-bit hashes (cyrb53 of the serialised polygons, memoised per polygons object), with no eviction. Regression now runs 32 key edits then restores the first snapshot. |
| P3 owed steps summed lose order at the stack end | Fixed. Owed steps are a list replayed in order; [20, 16] ends on C either way (added to the distance test; fails when summed). |

Internal audit (agents), all fixed:
- P3 StackScroll stepped twice once the drag reached a multi-slice output (core's slice drag also steps): our drag now steps only on single-slice outputs.
- P3 an inactive segmentation hidden by renderInactiveSegmentations off stayed grabbable: not editable while drawn with neither fill nor outline.
- Refactor: one owner+mirrors pane list and restyle in contourSeg; the copy-back after regeneration only inside a replicate; segCommands single-entry fromEntries and Sculptor ring helpers simplified. Kept the `regenerating` guard (stops the nested edit re-entering interpolation).
- Docs: nv-ohif README (interpolation, StackScroll drag), niivue FEATURES.md, docs/reference/migrating.md, notes/api.md (annotationIsLivewireScissors); rig scorecard D1-07 history note, D1-21 27/27.

Rerun: gates pass; rig on the working-tree build: contour.mjs 27/27, rows.mjs 20/0, seg.mjs all pass.

## Round 4 (rig)

No findings; nothing to change. R29 rig harness edits (contour.mjs overlap row, RTSS round trip as contours; seg.mjs/quant.mjs read contour voxels via niivueGetDrawing {segmentationId, segmentIndex}) are reviewed with the mono R29 audit.

## R29 round 3 (mono audit)

Narrow-ring fix (mono). rows.mjs full run: D3-03 and S3 fail, pre-existing (S3 fails on a be361b4c build; D3-03 fails on the cornerstone route too). Logs e2e/out/*-rt3-20261121.log, rows-base-20261121.log.

## R29 round 4 (mono audit)

Off-plane rule (mono). contour 27/27, seg 12/12, quant d6save, D4 probe pass. Logs e2e/out/*-rt4*-20261121.log.

## Response: R30 final-check rig record (2026-11-23)

- **P2 M8 spec passes attributed to NiiVue: agreed, fixed.** All nine call `visitStudy(page, uid, 'segmentation')`; the helper swaps only `viewer`, so the 48/48 are cornerstone results. `e2e/specs-skip.txt` is restored; the D1-21 scorecard row and the plan's gate record no longer cite them (contour.mjs 27/27 stays the D1-21..23 evidence). Checked the rest of the NiiVue-labelled run: only WindowLevelOverlayText's TMTV test bypasses the swap (already recorded as cornerstone), so 38/52 stands. Routing the M8 specs to NiiVue is separate work.
- **Gap: S3 probe not in the logs:** agreed; recorded as a session probe whose script was not kept.
- **Gap: cine rate run-dependent:** agreed; the plan now says 24 fps in the gate run, 8.7 fps alone.

## Response: R30 record corrections re-review (2026-11-23)

- No findings; acknowledged. Also updated CLAUDE.md and the plan: the ohif-m9 clones are deleted (owner request), `~/src/Viewers` stays the read-only reference. Committed and pushed with the gate record.
