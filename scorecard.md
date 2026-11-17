# Scorecard

States: `not started`, `in progress`, `blocked`, `pass`, `approved exception`. Tier: C = core, L = long tail. Evidence paths are relative to `e2e/out/` unless absolute. Common rows are tested on `/niivue-viewer` (D3 study); the S rows are per-route smoke checks.

## M0 baseline (2026-11-15, `e2e/baseline.sh` → `baseline.jsonl`, side-by-side `index.html`)

Offline, fresh browser context, all non-local requests blocked. "Problems" = console errors, page errors, HTTP ≥400 (except nv-ohif's by-design RetrieveInstance 403 probe), failed/external requests, visible error overlays.

| URL | Problems | Observation |
|---|---|---|
| cs-D1 `/viewer` | 0 | MPRAGE stack opens at slice 1 (noise outside head; valid). SEG listed, not hydrated |
| cs-D1-seg `/segmentation` | 0 | Labelmap tools panel; same slice-1 view |
| cs-D2 `/dynamic-volume` | 6 | OHIF's own React warning (`aria-describedby` on Fragment); reference-side baseline failure, not suppressed |
| cs-D3 `/viewer` | 0 | Scout (S:1) hung by default |
| cs-D4 `/viewer` | 0 | CT slice 1/262 (table only; valid), RTSTRUCT listed |
| cs-D5 MPR+3D | 0 | 2x2 axial / 3D bone / coronal / sagittal |
| cs-D6 `/tmtv` | 0 | 3x4 stage with MIP |
| cs-D7 `/microscopy` | 0 | Slide + overview map |
| nv-D1 `/niivue-viewer` | 0 | MPRAGE multiplanar renders; SEG not loadable (gap X4) |
| nv-D2 | 0 | CT shown, 4D PT not hung (no route; gap M7). 2026-11-17: M7 route hangs default4D, 0 problems |
| nv-D3 | 0 | Scout hung → black viewport (C01 gap); Body 3.0 CE renders MPR + 3D (`nv-D3-body.png`); window washed out (C05 gap) |
| nv-D4 | 0 | CT renders MPR + 3D; RTSTRUCT not loadable (gap X5) |
| nv-D5 | 1 | `No protocol niivueMprAnd3D found` (gap M1) |
| nv-D6 | 0 | CT scout shown; no TMTV route (gap M6) |
| nv-D7 | 0 | Slide renders via NVSlide; no overview map (D7-02 gap) |

Re-run after audit (integration 89c8b926): all 16 URLs incl. declared-gap stub routes `/niivue-segmentation` (M8), `/niivue-dynamic` (M7), `/niivue-tmtv` (M6), `/niivue-microscopy` (M3) load the generic NiiVue viewer; 15 ok + declared cs-D2; 0 server misses. Mirror verified: 85,644 entries, 0 checksum mismatches. Data limitation: D7 SOP …1640839140973.7.0 frame 7636 is a 403 upstream too (replayed as 403).

## OHIF spec oracle (2026-11-15, `e2e/specs.sh`, 40 mirrored specs / 98 tests)

cornerstone `/viewer`: 95 pass, 3 fail (DicomTagBrowser: `Layout`/`MoreTools` buttons not found; reference-side harness issue). NiiVue `/niivue-viewer`: 55 pass, 43 fail → **60 / 38** after `invertViewport` and adapting OHIF's cornerstone-only render wait (iter 15). The newly passing SEG/RT hydration specs run in OHIF's own SEG/RT viewports (the NiiVue mode leaves those SOP classes to cornerstone), so they are not NiiVue evidence. Screenshots are recorded, not compared: a pass proves the actions and assertions ran, not pixel parity.

| NiiVue failures | Root cause | Rows / milestone |
|---|---|---|
| 22 | Longitudinal tracking absent: `prompt-begin-tracking-yes-btn` (11), `trackedMeasurements-btn` (5), `viewport-notification` (6) | D3-01..10, C23–C33 (M2: mirror longitudinal + nv-ohif TRACK_SERIES bridge) |
| 5 | MPR specs `page.waitForFunction` on cornerstone internals (mpr2, *ThenMPR, SEGHydration*) | check whether harness-only; D5/D1/D4 |
| 6 | Livewire/Spline: cornerstone SVG annotation layer handles (4) and viewport context-menu Delete (2) | C30/C31 (context menu = gap; svg-layer = harness assumption) |
| 3 | `dataOverlayMenu` buttons missing on NiiVue panes | C20 |
| 1 | `viewport-overlay-bottom-right` instance number | C22 |
| 1 / 1 / 1 | Invert disabled / Probe disabled / `jumpToImage` "Unsupported viewport type" | C14 / C15 / C17 |
| 3 | DicomTagBrowser `Layout`/`MoreTools` (also fails on cs) | C18 (harness) |

Triage 2026-11-17 (code reading, last full run): DicomTagBrowser 3: studies ...095258.1 and ...5099.8010... not mirrored (fail on cs too; rig data). FreehandROI 2, Livewire/Spline in-progress 6, MeasurementPanel undo-after-delete-all 2: read cornerstone's SVG layer (tspan/circle/line attributes), which NiiVue panes lack (row counts and undo already pass). Spline area 38961 vs 38963: core sampling (C30). Livewire 28615 vs 30412: core edge snapping (C31). ZoomIn: Magnify absent and slice wait reads cornerstoneViewportService (C17). JumpToMeasurementMPR: switching to MPR unmounts the stack pane, and nv-ohif's unmount (`clearNiivueAnnotations`) removes its native rows from OHIF, so the panel is empty (real nv-ohif gap, not fixed: needs rows released on unmount plus Bidirectional re-import, see srImport ponytail).

## Common (`/viewer` vs `/niivue-viewer`, D3 study)

| ID | Tier | Action → expected | M | State | Evidence | Blocker/approval |
|---|---|---|---|---|---|---|
| C01 | C | Default HP hangs 1x1, series list shows all series, drag a thumbnail → viewport loads it | M1 | pass | `nv-D3.png` vs `cs-D3.png`: default scout (2 orthogonal CT localizers) shows the coronal localizer in its plane with its own DICOM window; series list + thumbnail hang as in cs | dcm2niix `ohif/ct-orient-stack` c6e1a13 (R4), nv-ohif `ohif/single-image` (R5) |
| C02 | C | Zoom tool drag zooms | M1 | not started | | |
| C03 | C | Pan tool drag pans | M1 | not started | | |
| C04 | C | TrackballRotate rotates 3D viewport | M1 | not started | | |
| C05 | C | WindowLevel drag changes VOI; W/L presets 1–5 hotkeys | M1 | in progress | Initial window = DICOM WC/WW (W400/L40 = cs). Drag direction now matches cs (down raises level); gain ~11 vs cs ~9 HU/px for 140 px (`nv-D5-wl.png` W1940/L1470 vs `cs-D5-wl.png` W1674/L1223): NiiVue uses the full range, cs the middle-slice range. Presets 1–5 hotkeys untested | mono `ohif/display-defaults`, `ohif/cornerstone-windowing` (R2), core `ohif/windowing-step` (R3) |
| C06 | C | Capture downloads image of viewport | M1 | not started | | |
| C07 | C | Layout selector changes grid (1x1, 1x2, 2x2, MPR) | M1 | not started | | |
| C08 | C | Crosshairs: click moves linked viewports, reference lines shown | M1 | not started | | |
| C09 | C | Reset restores view | M1 | not started | | |
| C10 | C | Rotate right / flip horizontal (r, l, h, v hotkeys) | M1 | in progress | OHIF RotateRight.spec completes on `/niivue-viewer`, but with screenshots recorded the spec asserts nothing about the image: rotation parity still needs image review / a state assertion. FlipHorizontal blocked by the MoreTools harness issue (also fails on cs) |  |
| C11 | C | ImageSliceSync syncs slices across viewports | M1 | not started | | |
| C12 | C | ReferenceLines toggle | M1 | not started | | |
| C13 | C | StackScroll drag + wheel + up/down/home/end scroll slices | M1 | in progress | Wheel scroll works (`nv-D5-scroll.png`); OHIF `jumpToImage` (home/end/first/last) implemented via the slice→frame map (unit test). Up/down/home/end hotkeys not yet checked in the browser |  |
| C14 | C | Invert (i) | M1 | pass | OHIF Invert.spec passes on `/niivue-viewer`; recorded `specs-results-niivue-viewer/Invert-*/invertDisplayedCorrectly.png` reviewed: grayscale inverted. Reset clears it (unit test) | nv-ohif `ohif/tool-commands` (R5 scope) |
| C15 | C | Probe shows value at point (HU) | M2 | pass | OHIF Probe.spec passes on `/niivue-viewer` (value, HU, index) via core `measurePoint` (R12). Crosshair value shown lower right (beyond cornerstone). | e2e/out/specs-niivue-viewer.log |
| C16 | C | Cine (c) plays slices | M1 | not started | | |
| C17 | C | Magnify | M1 | not started | OHIF ZoomIn.spec = Magnify glass: NiiVue has no magnify tool. `jumpToImage` now works on NiiVue (unit test; routes by `viewport.id`), but the spec's slice wait reads cornerstoneViewportService (harness) |  |
| C18 | C | TagBrowser shows DICOM tags of displayed series | M1 | not started | | |
| C19 | C | Orientation menu (axial/sagittal/coronal/acquisition) | M1 | pass | Pane menu upper left as cornerstone's action corner (Axial/Sagittal/Coronal/Multiplanar/3D/3D Cinematic), reconstructable sets only. | e2e/out/nv-D3-orientation-menu.png, nv-D3-orientation-sagittal.png |
| C20 | C | Data overlay menu (overlay a second series) | M1 | not started | | |
| C21 | C | Corner W/L menu, colorbar, opacity, threshold menus | M1 | not started | | |
| C22 | C | Viewport overlay text (patient/series/slice/W/L corners) | M1 | in progress | Matches cs on D3 scout (`nv-D3.png`: 22-May-2014 / 2.0 / W230 L100 / I:1 (1/2)) and D5 (`nv-D5.png` vs `cs-D5.png`: date + series, W/L, axial I:60 (61/120) in volume order; 3D pane bare via customViewportProps.hideOverlays). I: comes from the slice→frame map (true InstanceNumber despite RAS reorientation). Missing: reformat position on coronal/sagittal (cs "257/512"), OHIF's viewport-overlay test ids | nv-ohif `ohif/viewport-overlay` (R5) |
| C23 | C | Length measure → panel row with mm | M2 | pass | OHIF Length.spec passes on `/niivue-viewer`: value parity 278 mm via pane `data-*` (nv-ohif MeasurementData) + panel row; rig patch reads NiiVue values in `getAnnotationStats`, skips only the SVG label check (canvas has none). | e2e/out/specs-niivue-viewer.log |
| C24 | C | Bidirectional → long/short axis mm | M2 | pass | OHIF Bidirectional.spec passes on /niivue-viewer (195 × 130 mm): click-to-place long axis, automatic 2/3 short axis as cornerstone (core). The short axis is a placement default, not adjustable until handle editing lands. | e2e/out/specs-niivue-viewer.log |
| C25 | C | ArrowAnnotate with label | M2 | pass | OHIF ArrowAnnotate.spec passes: text via OHIF's arrowTextCallback dialog on draw and double-click; panel rename syncs. Viewport prompts wait while a modal is open. | e2e/out/specs-niivue-viewer.log |
| C26 | C | EllipticalROI → area + stats | M2 | pass | OHIF Ellipse.spec passes on `/niivue-viewer`: area, mean, min, max, SD match cornerstone (centre-drawn R7 + geometric area R9). | e2e/out/specs-niivue-viewer.log |
| C27 | C | RectangleROI → area + stats | M2 | pass | OHIF Rectangle.spec passes on `/niivue-viewer`: all stats match (R9 geometric area; the 0.4% gap was voxel-count area, not snapping). | e2e/out/specs-niivue-viewer.log |
| C28 | C | CircleROI → area + stats | M2 | pass | OHIF Circle.spec passes on `/niivue-viewer`: all stats and radius match (R7 + R9 incl. true-curve voxel mask). | e2e/out/specs-niivue-viewer.log |
| C29 | C | PlanarFreehandROI → area + stats | M2 | not started | | |
| C30 | C | SplineROI → area + stats | M2 | in progress | SplineROI: click near the first point closes (isClickToPlace), row area-only; area 38947 vs cornerstone 38963 mm² with 16 samples/segment, ~38961 with 20 (now core default). Spec's exact integer check still differs by ~2 mm². In-progress context menu and SVG handle counts not applicable/pending. In-progress Delete (right-click menu) and Backspace/Escape cancel work; those specs then fail only on cornerstone SVG element/handle checks. | e2e/out/specs-niivue-viewer.log |
| C31 | C | LivewireContour → area + stats | M2 | in progress | LivewireContour: closes near first point; area-only row 30271 vs cornerstone 30412 mm² (0.46%; different edge-snapping). In-progress context menu and SVG handle counts not applicable/pending. Same in-progress cancel behaviour as SplineROI. 2026-11-17 full run: 28615 vs 30412 (was 30271): unexplained drift in core edge snapping, gate to re-check. | e2e/out/specs-niivue-viewer.log |
| C32 | C | Angle | M2 | pass | OHIF Angle.spec passes (53.1°): core measureAngle, 3 clicks. | e2e/out/specs-niivue-viewer.log |
| C33 | C | Undo/redo (ctrl+z/y) and backspace delete annotation | M2 | pass | Undo/redo through OHIF's own history (cornerstone DefaultHistoryMemo, toolbar buttons and ctrl+z/y): NiiVue edits are memos there (core annotationHistoryPush). Delete/Backspace and panel/context-menu deletes are undoable. | scratchpad m2check; e2e/out/specs-niivue-viewer.log |
| C34 | L | CobbAngle | M2 | pass | OHIF CobbAngle.spec passes (1.66°): core measureCobbAngle, 4 clicks. | e2e/out/specs-niivue-viewer.log |
| C35 | L | CalibrationLine | M2 | not started | | |
| C36 | L | AdvancedMagnify | M1 | not started | | |
| C37 | L | WindowLevelRegion | M1 | not started | | |
| C38 | L | ImageOverlayViewer (DICOM overlay planes) | M1 | not started | | |
| C39 | L | SegmentLabelTool (hover shows segment label) | M8 | not started | | |
| C40 | C | Brush hotkeys `[` `]` size, e/b tool, a add segment | M8 | in progress | implemented, gate pending: `[`/`]` (increase/decreaseBrushSize) re-apply the NiiVue pen size; e/b (setToolActive) target the NiiVue pane's tool group; a (addNewSegment) uses OHIF's segmentation state. | mono-ohif `ohif/m8` 5c516c95..831ebc53 |
| C41 | C | 2D orientation convention matches OHIF (radiological: patient right on screen left; NiiVue draws neurological, "L" on left in `nv-D5.png`) | M1 | pass | `nv-D5.png` vs `cs-D5.png`: axial/coronal R on screen left, sagittal A on left | mono `ohif/display-defaults` ba7eb7c3 (R2) |

## Route smoke checks (toolbar loads, W/L, scroll, zoom, zero console errors)

| ID | Tier | Route | M | State | Evidence | Blocker/approval |
|---|---|---|---|---|---|---|
| S1 | C | `/niivue-viewer` D1 | M4 | in progress | D1 MR + SEG drawing load in /niivue-viewer; panel actions pending (M4). | e2e/out/nv-D1-seg-verify.png |
| S2 | C | `/niivue-segmentation` D1 | M8 | in progress | implemented, gate pending: rig mode now OHIF's segmentation mode on NiiVue panes (labelmap toolbox + panel, segmentation tool groups, mnGrid HP; contour panel omitted). Needs setup (new dep @ohif/mode-segmentation). | modes/niivue-segmentation |
| S3 | C | `/niivue-dynamic` D2 | M7 | not started | | |
| S4 | C | `/niivue-viewer` D4 | M5 | not started | | |
| S5 | C | `/niivue-viewer?hangingprotocolId=niivueMprAnd3D` D5 | M1 | not started | | |
| S6 | C | `/niivue-tmtv` D6 | M6 | not started | | |
| S7 | C | `/niivue-microscopy` D7 | M3 | not started | | |

## D1 Labelmap Segmentations

| ID | Tier | Action → expected | M | State | Evidence | Blocker/approval |
|---|---|---|---|---|---|---|
| D1-01 | C | Opening SEG prompts hydrate; accept → 43 segments overlaid on MR | M4 | pass | Hung SEG previews as a drawing with OHIF's hydrate prompt and LOAD badge; Yes runs hydrateSecondaryDisplaySet: pane hangs the MR, 43 segments in the panel, drawing kept and shown in MPR panes. Overlay menu adds it unhydrated. OHIF's 6 SEG hydration/overlay specs pass on niivue-viewer (nv-ohif +5fd48db0). Latest hydrated SEG/RT on a series replaces an earlier one in the pane (was first only; nv-ohif seg-latest, unit-tested, gate pending). | specs-results-niivue-viewer/SEG*/, MPRThenSEG*/ |
| D1-02 | C | Geometry: label voxels align to referenced MR SOP instances (numeric check) | M4 | pass | Lossless placement within 5.6e-4 of 1e-3 voxel tolerance; all 17 L/R pairs on the correct side; per-label voxel counts match seg.nii (905,976). | audit_response.md round 9 |
| D1-03 | C | Overlapping segments preserved (no silent exclusive merge) | M4 | pass | No silent merge: dcm2niix refuses an overlapping BINARY SEG with a message (D1 has 0 overlaps). Showing overlaps is not supported (label volume). | dcm2niix tools/test_seg.py |
| D1-04 | C | Panel: segment visibility toggle; segmentation visibility toggle | M4 | pass | OHIF's segmentation panel lists the 43 segments for the NiiVue pane; segment and segmentation visibility reach the drawing. | e2e/out/nv-D1-segpanel-*.png |
| D1-05 | C | Panel: lock segment | M4 | in progress | unit-tested, gate pending: a locked segment's voxels are restored after any stroke (segEdit constrainEdit; segEdit.test). | mono-ohif `ohif/m8` 5c516c95..831ebc53 |
| D1-06 | C | Panel: click segment jumps to it | M4 | in progress | Click segment centres NiiVue's crosshair on its centre of mass (implemented; browser click check pending). |  |
| D1-07 | C | Panel: Fill / Outline / Fill & Outline, fill alpha active/inactive, outline width | M4 | in progress | Fill / Outline / Fill & Outline and their opacities reach the drawing; outline width and inactive styling have no NiiVue equivalent yet. |  |
| D1-08 | C | Panel: segment colour shown and editable; rename; delete; collapsed/expanded table | M4 | in progress | Colour shown and editable (segment 2 recoloured in all planes), rename updates labels; delete segment clears its voxels and deleting the segmentation hides the drawing (implemented, gate pending, ohif/m8 5c516c95). | e2e/out/nv-D1-segpanel-after.png |
| D1-09 | C | Segment statistics shown | M4 | in progress | Voxel count and volume (mm³, panel shows no unit), refreshed after each edit (gate pending). |  |
| D1-10 | C | Save → CSV report (values match panel) | M8 | in progress | implemented, gate pending: NIIVUE shadow of downloadCSVSegmentationReport writes OHIF's CSV layout with the panel's own voxel count/volume (refreshed after each edit). | mono-ohif `ohif/m8` 5c516c95..831ebc53 |
| D1-11 | C | Save → DICOM SEG round-trip (exact NiiVue→NiiVue; Dice ≥ 0.99 in cornerstone) | M8 | in progress | unit-tested, gate pending: BINARY SEG on the source instances' grids (segExport.test: dcmjs read-back placed by its own IPP equals the drawing, flipped axes, gapped label values). Manual: exported SEGs through dcm2niix-ohif → identical voxels and labels (adjacent, single and gapped slices; SpacingBetweenSlices fix 831ebc53). Re-saved SEG keeps its segment codes. Save stores to the active data source (STOW, D1-28) or downloads; no OHIF save dialog (series = segmentation label, number 3000). Cornerstone Dice pending gate. | mono-ohif `ohif/m8` 5c516c95..831ebc53 |
| D1-12 | C | Save → DICOM RTSS round-trip | M8 | in progress | unit-tested, gate pending: pixel-edge contours (holes as own loops) re-rasterize exactly with rtDrawing (segExport.test incl. hole, lone voxel, diagonal touch). cornerstone fills holes per contour: cross-viewer Dice may drop for holed ROIs. | mono-ohif `ohif/m8` 5c516c95..831ebc53 |
| D1-13 | C | `/segmentation`: 2x2 mnGrid HP | M8 | in progress | implemented, gate pending: `/niivue-segmentation` uses the segmentation mode's hangingProtocol (`@ohif/mnGrid`). | modes/niivue-segmentation |
| D1-14 | C | Create new segmentation; add segment | M8 | in progress | implemented, gate pending: createLabelmapForViewport (NIIVUE shadow) opens an empty drawing listed with Segment 1; added segments get palette colours (LUT padded to 255). | mono-ohif `ohif/m8` 5c516c95..831ebc53 |
| D1-15 | C | Brush (circle/sphere), Eraser | M8 | in progress | implemented, gate pending: CircularBrush/Eraser = NiiVue round pen, size from OHIF's radius (mm → voxels, smallest spacing). Gap: Sphere variants paint the current slice only (core 2D pen). | mono-ohif `ohif/m8` 5c516c95..831ebc53 |
| D1-16 | C | Threshold brush (circle/sphere, dynamic/range) | M8 | in progress | unit-tested, gate pending: range from the tool group's threshold config (default [50,600]) enforced on each stroke's voxels (segEdit.test). Gaps: dynamic mode uses the range (no click sampling); sphere = slice. | mono-ohif `ohif/m8` 5c516c95..831ebc53 |
| D1-17 | C | Scissors: circle, sphere, rectangle | M8 | in progress | implemented, gate pending: all three map to NiiVue's closed freehand fill (lasso), not shape drags. Gap: circle/rectangle/sphere geometry. | mono-ohif `ohif/m8` 5c516c95..831ebc53 |
| D1-18 | C | InterpolateLabelmap | M8 | in progress | implemented, gate pending: nv-ext-drawing interpolateMaskSlices (bundled into nv-ohif) along the pane's 2D plane, one undo step. Gap: interpolates every segment, OHIF only the active. | mono-ohif `ohif/m8` 5c516c95..831ebc53 |
| D1-19 | C | SegmentBidirectional | M8 | not started | Gap: needs a largest-bidirectional search on the drawing + annotation; not attempted in this bundle. | |
| D1-20 | C | LabelMapEditWithContour | M8 | in progress | implemented, gate pending: closed freehand contour filled into the active segment. | mono-ohif `ohif/m8` 5c516c95..831ebc53 |
| D1-21 | C | Contour tools: freehand, spline, livewire (+ interpolate option) | M8 | not started | Gap: contour segmentations need a contour representation in NiiVue panes (contour panel omitted from /niivue-segmentation). | |
| D1-22 | L | SculptorTool | M8 | not started | | |
| D1-23 | L | LogicalContourOperations, SmoothContours, SimplifyContours | M8 | not started | | |
| D1-24 | C | Undo/redo of edits | M8 | in progress | implemented, gate pending: each finished stroke/extension edit is diffed and pushed to OHIF's DefaultHistoryMemo (undo and redo via OHIF's buttons/hotkeys, ordered with annotation steps). | mono-ohif `ohif/m8` 5c516c95..831ebc53 |
| D1-25 | L | ClickSegment | M8 | approved exception | | Pre-approved 2026-11-15 (AI-assisted) |
| D1-26 | L | MarkerLabelmap | M8 | approved exception | | Pre-approved 2026-11-15 (AI-assisted) |
| D1-27 | L | LabelmapSlicePropagation | M8 | approved exception | | Pre-approved 2026-11-15 (AI-assisted) |
| D1-28 | C | STOW: saved SEG/RTSS/SR persist across server restart, listed via QIDO | M8 | in progress | Rig `scripts/stow.mjs` (uncommitted): POST /studies stored under data/stow (mirror manifest/www untouched); series list, metadata, instance, frames and bulk pixel data merged at serve time. Checked by curl on a temp store: STOW SEG → restart → QIDO lists it, Part 10 byte-identical, frames correct. SR/RTSS and browser save pending gate. | scripts/stow.mjs |

## D2 4D dynamic

| ID | Tier | Action → expected | M | State | Evidence | Blocker/approval |
|---|---|---|---|---|---|---|
| D2-01 | C | 4D PT loads (all frames), cine auto-plays 24 fps | M7 | pass | PT 9400 instances -> one 4D NIfTI (40 frames x 235 slices); panes share one buffer via core frameSource. Auto-play on ptAxial: 24.0 fps measured (cs 24.3 in one run, 0 in another: its auto-play is flaky), all PT panes step together. Hardware GL; headless SwiftShader caps NiiVue at ~7 fps. Cine clock (rAF) now starts only once a pane shows a 4D series (was every NiiVue route; nv-ohif 4d-cine, unit-tested, gate pending). | `node e2e/dynamic.mjs` (out/dynamic.json); nv-D2-step1.png |
| D2-02 | C | Frame selector, fps 1–50, play/pause | M7 | pass | nv-ohif panel `dynamic-volume`: play/pause (0 fps paused), fps stepper 1-50 (set 10 -> 10.0 measured), frame stepper/slider (33 -> 34 on all 3 PT panes). Acts on every pane of the series. Gap: no per-pane cine bar; Computed/SUM controls are M10 (D2-10). | out/dynamic.json |
| D2-03 | C | Step dataPreparation: 1x3 PT axial/sagittal/coronal | M7 | pass | OHIF's default4D stage on NiiVue panes: same ids + cells as cs, each pane in its protocol view (data-view asserted). | out/dynamic.json; nv-D2-step1.png vs cs-D2-step1.png |
| D2-04 | C | Step registration: 3x3 fusion/CT/PT rows | M7 | pass | Same 9 ids + cells as cs, all loaded, views asserted; fusion PT overlay steps with the series. Steps switched via workflowStepsService (OHIF's dropdown drives the same call). | out/dynamic.json; nv-D2-step2.png vs cs-D2-step2.png |
| D2-05 | C | PT MIP `2hot` opacity ramp; fusion CT+PT 0.8 | M7 | in progress | The protocol's PT 'MIP' has no slab, so cornerstone shows slices; NiiVue does too (isMip needs fullVolume). 2hot added in nv-ohif (vtk preset in RGB, black at 0); fusion PT 2hot at 0.8 over CT. Ramp approximated by a knee (core overlay LUT alpha, as D6-03). 2hot hue checked (2026-11-17): vtk's preset sampled with its Lab interpolation differs from nv-ohif's RGB table by <=6/255 (black at 0 deliberate), so the definition matches. The 'more orange' look is OHIF's Window Level panel colorbar (WindowLevelHistogram reads RGBPoints as 0..1, 2hot's are -1..1, so it draws only the upper, orange-white half); cornerstone's viewport rescales the full table. Gate: compare cs/nv panes at the same paused frame. | nv-D2-step1.png, nv-D2-step2.png |
| D2-06 | C | Sync: camera per orientation; VOI groups ct/pt/fusion | M7 | in progress | VOI per the HP: ctWLSync (ct panes source+target, fusion target), ptWLSync (pt panes), fusionWLSync (fusion panes); ptFusionWLSync has no source in preclinical-4d, so a PT drag reaches the PT panes but not fusion's PT overlay (as cornerstone; TMTV differs). Camera: cameraPosition groups (axialSync/sagittalSync/coronalSync) now share 2D pan/zoom (pan2Dxyzmm) per orientation; slice via the shared crosshair (nv-ohif bf56a4cc). Unit-tested with the HP's literal groups, gate pending. Earlier browser run: ctAxial drag reached fusionAxial, ptAxial stayed 5/3; cs's headless drag left ctAxial unchanged. | out/dynamic.json |
| D2-07 | C | Primary toolbar (Length, Bidirectional, Arrow, Ellipse, Zoom, W/L, Crosshairs, Pan) | M7 | pass | preclinical-4d's buttons (they target the dynamic4D-* groups; cornerstone's defaults do not) per step; Length drawn in ptAxial (measurement span asserted). NiivueCrosshair stands in for Crosshairs (as /niivue-viewer). | out/dynamic.json |
| D2-08 | C | Step roiQuantification: 1x3 fusion + Brush/Eraser/Threshold + RectangleROIStartEndThreshold | M10 | in progress | implemented, untested, gate pending. modes/niivue-dynamic step 3 (stage roiQuantification, nv-ohif ROI panel right, NvSegmentationTools: RectangleROIStartEndThreshold -> NiiVue rectangle, Circular/Sphere Brush/Eraser/Threshold -> NiiVue pen on the PT-grid label; sphere paints per slice; threshold brush keeps new voxels in the panel range, default 2.5-50). nv-ohif fcd16a59 (ohif/m9m10). Gate: tool buttons enabled on NiiVue panes; label drawn on all 3 fusion panes. | |
| D2-09 | C | Step kineticAnalysis: 3 fusion + chart; TAC per segment within 1% of OHIF | M10 | in progress | TAC math unit-tested; chart display set/mode code untested; gate pending. Step 4 onEnter `niivueUpdateChartDisplaySet` builds OHIF's CHT display set from `niivueTimeActivity` (mean per segment = OHIF per segmentation, OHIF time axis) and re-applies the stage; nv TAC panel right (data-tac/data-mean). Gate: same ROI+threshold both routes; per-frame mean vs OHIF ROIStats Mean row <= 1%. | |
| D2-10 | C | Computed SUM/AVERAGE/SUBTRACT over frame range; voxel error < 1e-3 rel; 4D/Computed toggle | M10 | in progress | unit-tested, gate pending. 4D panel From/To + SUM/AVERAGE/SUBTRACT (cornerstone semantics: 1-based, SUBTRACT = start - end) and a 4D button; `niivueComputeVolume` returns the Float32 result (RAS order + RAS->mm affine). Display requantizes into the frame buffer with its own scl_slope (exact values only via the command). Zero rule: abs tolerance 1e-3 x max abs reference where the reference is below that. Gate: voxelwise vs cornerstone computed volume, matched by world position. Gap: window not re-fitted for SUM. Cine pauses while computed is shown. | |
| D2-11 | C | CSV export: Time Data, ROIStats | M10 | in progress | implemented, untested, gate pending. ROI panel Time Data / ROI Stats -> `niivueExportTimeReportCSV` in OHIF's layout. Pixel IJK are NiiVue RAS voxels (differ from cornerstone's DICOM IJK): compare Mean rows, not pixel rows. | |
| D2-12 | C | Peak memory + timings recorded for 9400-instance PT | M7 | pass | Load (cs: all PT frames fetched; nv: fetch + dcm2niix + 3 panes shown): cs 7.3 s, nv 15.7 s. Peak browser RSS (all Chromium processes, through step 2): cs 6524 MB, nv 6165 MB. Peak JS heap (excludes ArrayBuffers): cs 303 MB, nv 454 MB. Hardware GL. | out/dynamic.json |

## D3 Measurement tracking

| ID | Tier | Action → expected | M | State | Evidence | Blocker/approval |
|---|---|---|---|---|---|---|
| D3-01 | C | First measurement prompts track (Yes / No / Don't ask) | M2 | in progress | Drag a Length on `/niivue-viewer` (now longitudinal panels) → OHIF prompt "Track measurements for this series?" with No / No, do not ask again / Yes (`nv-track-drag.png`; buttons carry OHIF's data-cy). OHIF specs still click-click (cornerstone gesture), which NiiVue line tools do not accept yet | nv-ohif `ohif/tracking-bridge` (R5); rig mode panels |
| D3-02 | C | Tracked series list marks tracked series | M2 | not started | | |
| D3-03 | C | Track new series / new study prompts | M2 | not started | | |
| D3-04 | C | Measurement label prompt and edit label | M2 | pass | Panel and viewport context-menu relabel (OHIF measurementsContextMenu on NiiVue panes) pass in MeasurementPanel.spec. | e2e/out/specs-niivue-viewer.log |
| D3-05 | C | Panel CSV export (values match) | M2 | not started | | |
| D3-06 | C | Save → SR download; re-import: lengths ±0.1 mm, areas ±1% | M2 | in progress | NiiVue rows mirrored into cornerstone's annotation state: OHIF writes an Enhanced SR whose Length NUM = the row (96.376 mm). Re-import path verified via hydration's addRawMeasurement (row becomes a NiiVue annotation, label kept). Areas and a stored-SR round trip pending. | e2e/out/nv-sr-export.dcm |
| D3-07 | C | SR hydrate prompt restores measurements in both routes | M2 | in progress | Hydrated rows on a NiiVue-shown series become NiiVue annotations (acquisition plane; Bidirectional and off-plane rows stay with cornerstone). | e2e/out/nv-sr-import.png |
| D3-08 | C | Delete / untrack study | M2 | pass | Delete via panel and viewport menu; delete-all removes NiiVue annotations and one undo restores rows as tracked (MeasurementPanel undo specs pass up to their SVG dash-style check, a cornerstone-rendering assertion with no NiiVue counterpart). | e2e/out/specs-niivue-viewer.log |
| D3-09 | C | Jump to measurement from panel | M2 | pass | MeasurementPanel jump spec passes: the wheel steps through D3's orthogonal localizer outputs (1/2 -> 2/2) and a panel jump switches back to the output holding the measurement. | e2e/out/specs-niivue-viewer.log |
| D3-10 | C | Dirty annotations prompt on leave | M2 | not started | | |

## D4 RTSTRUCT

| ID | Tier | Action → expected | M | State | Evidence | Blocker/approval |
|---|---|---|---|---|---|---|
| D4-01 | C | RT hydrate prompt; accept → ROIs overlaid on CT | M5 | pass | As D1-01 for RTSTRUCT (31 ROIs over the CT). OHIF's 5 RT hydration/overlay specs pass on niivue-viewer (nv-ohif +5fd48db0); RTHydration2's zoom step targets cornerstone, so zoom preservation is not exercised. | specs-results-niivue-viewer/RT*/, MPRThenRT*/ |
| D4-02 | C | Rasterization: contour alignment, holes, slice placement numerically verified; loss recorded | M5 | pass | Rasterized even-odd on the CT grid: contours on CT slices (residual 0 voxels); area error vs hole-aware polygon area <=1.37% (lenses, chiasm), <0.4% elsewhere; L/R correct. Loss recorded: one label per voxel, so covered ROIs (Brain under optBRAIN, GTV/PTV totals) show when the covering ROI is hidden. Fill 34 ms, refill 4 ms. | e2e/out/nv-D4-rt-raster-check.txt |
| D4-03 | C | ROI list with colours; visibility; jump | M5 | pass | OHIF's segmentation panel lists the ROIs with colours; visibility and jump (Lens - Lt) reach the drawing. | e2e/out/nv-D4-rt*.png |
| D4-04 | C | Fill / outline display (outline ≈ contour look) | M5 | pass | Fill / Outline display via the panel (outline width not mapped). | e2e/out/nv-D4-rt*.png |
| D4-05 | C | Save → RTSS round-trip in both viewers | M5 | in progress | unit-tested, gate pending: a hydrated RTSTRUCT exports each ROI filled alone (overlaps kept), pixel-edge contours (D1-12). RT drawings stay read-only. | mono-ohif `ohif/m8` 5c516c95..831ebc53 |

## D5 MPR + 3D

| ID | Tier | Action → expected | M | State | Evidence | Blocker/approval |
|---|---|---|---|---|---|---|
| D5-01 | C | 2x2: axial, 3D, coronal, sagittal (same positions as OHIF) | M1 | pass | `nv-D5.png` (OHIF HP `mprAnd3DVolumeViewport` itself on `/niivue-viewer`) | mono `ohif/viewport-options` bc9cede5 (sign-off R2) |
| D5-02 | C | One fetch + one conversion per series across 4 viewports | M1 | pass | open.mjs requests: 4 viewports → 120 frame GETs for the 120-instance series, 1 instance probe | mono `ohif/conversion-cache` ea78388d (sign-off R2) |
| D5-03 | C | VOI sync across MPR viewports | M1 | pass | `nv-D5-wl.png`: W/L drag in axial → coronal + sagittal follow, 3D keeps its preset (same as `cs-D5-wl.png`) | mono `ohif/viewport-sync` (R2) |
| D5-04 | C | Crosshairs link MPR viewports | M1 | pass | `nv-D5-scroll.png`: wheel in axial moves the coronal/sagittal crosshair lines | mono `ohif/viewport-sync` (R2) |
| D5-05 | C | 3D preset CT-Bone default; preset menu (VIEWPORT_PRESETS) | M1 | in progress | HP displayPreset CT-Bone → NiiVue `ct_bones` on the 3D pane, camera anterior (`nv-D5.png`). Missing: preset menu; colour differs (no red soft tissue) | mono `ohif/vr-presets` a7b15c48, `ohif/viewport-options` (3D camera) (R2) |
| D5-06 | L | Rendering quality, VolumeShift, VolumeLighting, VolumeShade | M1 | not started | | |
| D5-07 | C | 3D TrackballRotate / Zoom / Pan | M1 | not started | | |
| D5-08 | C | Unmount/remount and layout change leak no contexts | M1 | not started | | |
| D5-09 | C | Sheared CT fixture (Philips S21570/S21610) geometry matches DICOM | M1 | in progress | S21610 imported (`scripts/import.mjs`, study `1.3.46.670589.33.1.15053592413351079234.27718218421047494460`); series 301 (tilt 16.5°) and 201 (-18.5°) open clean in both viewers; NiiVue MPR shows dcm2niix's tilt-corrected volume. Geometry check vs DICOM IPP not yet done. | e2e/out/cs-P301.png, nv-P301.png |

## D6 TMTV

| ID | Tier | Action → expected | M | State | Evidence | Blocker/approval |
|---|---|---|---|---|---|---|
| D6-01 | C | Stage 1 3x4 (CT/PT/fusion × 3 + full-height MIP) | M6 | pass | OHIF's ptCT protocol hangs the 3x4 grid of 10 NiiVue panes + full-height MIP; series list closed as OHIF. | e2e/out/nv-D6-stage1.png vs cs-D6.png |
| D6-02 | C | Stages Fusion-2x2, 2x3, 2x4 and stage switching | M6 | pass | All 4 stages hang the same panes, cells and series as cornerstone /tmtv; NiiVue panes loaded; 22 contexts, 0 lost. Finished conversions kept (last 4) so stage 4 does not refetch the CT. | `node e2e/tmtv.mjs` exit 0; e2e/out/nv-D6-stage1..4.png |
| D6-03 | C | PT inverted; fusion `hsv` opacity ramp; PT VOI WW 5 / WC 2.5 SUV | M6 | in progress | PT inverted grey at WW 5 / WC 2.5 SUV (OHIF getPTVOIRange); MIP inverted by canvas flip; fusion hsv over CT with clear low end, opacity ramp approximated (exact ramp needs core), colours more saturated than cornerstone. | e2e/out/nv-D6-stage1.png |
| D6-04 | C | MIP: wheel rotates 5°, click jumps PT viewports | M6 | pass | Wheel rotates the MIP 5° per step; click jumps every pane to the brightest voxel on the clicked ray. | e2e/out/nv-D6-mipwheel.png, nv-D6-mipclick.png |
| D6-05 | C | SUV scaling; petSUV panel fields + Reload Data | M6 | pass | NiiVue PT SUVbw (D6 probe 1.3464 = hand calc). OHIF's petSUV panel on /niivue-tmtv: Reload Data re-scales PT in every pane (PT, fusion overlay, MIP); weight x2 -> SUV x1.995 (3-decimal readout) vs cornerstone x2.000. Gap: a reload clears the pane's NiiVue annotations. | `node e2e/petsuv.mjs` exit 0; e2e/out/{cs,nv}-D6-petsuv-{before,after}.png |
| D6-06 | C | Crosshairs + sync across 10 viewports, no context loss | M6 | in progress | Crosshairs link all 10 panes; 14 WebGL contexts, 0 lost (cornerstone's pool capped to 1 on NiiVue routes). VOI sync source->target on the matching volume. SUV window floored at 0 as cornerstone (fusion background stays clear). Gap: NiiVue drag changes width/level; cornerstone's PT drag moves only the upper bound (core windowing mode). | e2e/out/nv-D6-ptwl-wlup.png vs cs-D6-wl-cs-D6-wldown.png |
| D6-07 | C | RectangleROIStartEndThreshold start/end slice | M9 | in progress | unit-tested, gate pending. Tool maps to a NiiVue rectangle; TMTV panel Start/End slice take the active pane's crosshair; default slab 10 slices along cornerstone's view-plane normal (RAS -z axial, -x sagittal, +y coronal; numSlicesToPropagate); start/end reset after Run; slab = slices from start while short of end (cornerstone projection points). Gate: script the ROI as LPS corners + start/end coordinates via `niivueROIThreshold({roi})` and the same annotation on /tmtv. | |
| D6-08 | C | Threshold Max% and Range strategies → labelmap Dice ≥ 0.98 | M9 | in progress | unit-tested, gate pending. Max: weight x box max; Range: strict PT bounds + CT overlap test (overlapType 0); label on the PT grid. `niivueGetLabelmap` returns label + RAS->mm affine for world-matched Dice vs cornerstone's labelmap. | |
| D6-09 | C | TMTV, lesion glycolysis, peak within 2% | M9 | in progress | unit-tested, gate pending. `niivueTMTVStats`: tmtv (mL) and tlg (mL x mean) as computeMetabolicStats (every segment merged, each = one OHIF segmentation); per segment volume, mean, max, SUVpeak (1 mL ellipsoid around the 10 hottest), lesionGlycolysis (mm³ x mean, the CSV's unit). TMTV panel data-tmtv/data-tlg. Gate compares tmtv and tlg against calculateTMTV. | |
| D6-10 | C | TMTV CSV export | M9 | in progress | implemented, untested, gate pending. TMTV panel CSV -> `niivueExportTMTVCSV`, OHIF's createAndDownloadTMTVReport layout (Total Lesion Glycolysis sums per-segment mm³ x SUV as OHIF). | |
| D6-11 | C | Brush/Eraser/Threshold (2.5–50) on PT | M9 | in progress | implemented, untested, gate pending. As D2-08 on /niivue-tmtv (NvSegmentationTools in primary). Gaps: OHIF's brush radius (setBrushSize) not bridged (fixed 5-voxel pen); sphere brushes paint one slice; dynamic threshold mode not ported. | |
| D6-12 | C | SEG/RTSS save from panel | M9 | not started | | |

## D7 Microscopy

| ID | Tier | Action → expected | M | State | Evidence | Blocker/approval |
|---|---|---|---|---|---|---|
| D7-01 | C | All 3 SM series load (JPEG baseline), pan/zoom | M3 | pass | All three SM series (HE tumor x2, HE normal) load in /niivue-microscopy; wheel zoom and drag pan work (minimap tracks the view). | e2e/out/nv-D7-series0..2.png |
| D7-02 | C | Overview map | M3 | pass | `nv-D7.png`: uikit minimap (visible region boxed, pressing pans) bottom-right; cornerstone basic `/viewer` (`cs-D7-basic.png`) puts its larger overview bottom-left (layout difference, not a gap). Chris request 2026-11-15 | nv-ohif `ohif/wsi-hud` |
| D7-03 | C | Tools: line, point, polygon, circle, box, freehand polygon, freehand line | M3 | in progress | Core slide tools: point, line, rectangle, ellipse, circle, polygon, freehand (closed/open). OHIF Length/Probe/RectangleROI/EllipticalROI/CircleROI/PlanarFreehandROI/SplineROI/LivewireContour map onto them; verified line, rectangle, point on D7. No edit handles yet. | e2e/out/nv-D7-tools.png |
| D7-04 | C | Panel: area/length in µm, select focuses ROI, edit label, delete | M3 | in progress | Rows in OHIF's measurement panel in µm (line 3897 µm = 3.90 mm on canvas; rectangle µm²); panel delete/label/jump act on the slide. No SR export for slide rows yet. | e2e/out/nv-D7-tools.png |
| D7-05 | C | Interaction: draw left, pan middle, zoom right | M3 | pass | Draw with the left button; middle pans, right drags a zoom box, wheel zooms (mid-shape too). | e2e/out/nv-D7-tools.png, nv-D7-rzoom-after.png |
| D7-06 | C | `/viewer` (basic) WSI viewport: WindowLevel left-drag adjusts brightness/contrast on the **RGB** slide, fluently (cornerstone: CSS/SVG `feComponentTransfer` filter on the canvas, no tile re-render). NiiVue: NVSlide windows only monochrome channels today; add an RGB window as a tile-shader uniform (no re-decode) + map WindowLevel to slide left-drag in nv-ohif. Measure frame time while dragging vs cornerstone. | M3 | pass | WindowLevel left-drag on the RGB slide changes brightness/contrast at cornerstone gain (all three channels); middle pans, right zooms; minimap follows. Core windows bitmap tiles in the shader (X12a, R8). | e2e/out/nv-D7-before-wl.png, nv-D7-after-wl.png |
| D7-07 | C | Scale bar on the slide (cs basic: bottom-right "1000 µm") | M3 | pass | `nv-D7.png`: core slide scale bar bottom-left "2 mm" (core fixes it bottom-left; a position option would let it mirror cs) | nv-ohif `ohif/wsi-hud`; Chris request 2026-11-15 |
