# Contour segmentation representation and contour tool accuracy
Repo: niivue/mono (core) · Rows: D1-21, D1-22, D1-23, C30, C31

**Problem**
- OHIF contour segmentations (freehand/spline/livewire + interpolate, Sculptor, logical/smooth/simplify ops) need a contour representation; NiiVue panes have labelmaps only, so the contour panel is omitted from /niivue-segmentation.
- Areas: SplineROI 38947 vs cornerstone 38963 mm2 (exact-integer spec still ~2 mm2 off); LivewireContour 28615 vs 30412 mm2 in the latest full run (was 30271): unexplained drift in core edge snapping.

**Proposal A: Livewire accuracy**
Find the drift (bisect core edge snapping between the two runs); regression on a fixed image.

**Proposal B: contour representation** (deferred)
A contour (polyline set) layer per segment, editable with the existing annotation tools, rasterizable to the drawing. Specify ownership and rasterization first. Core API change: needs sign-off.

**Review (2026-11-17):** Split: Livewire investigation (fixed-image repro) vs new editable representation (deferred until ownership and rasterization are specified).

**Evidence**
e2e/out/specs-niivue-viewer.log; scorecard C30, C31, D1-21..23.


**Design for D1-21 (2026-11-19, awaiting Chris):**
1. Ownership: a contour segment is the vector annotations with `group` = OHIF segmentationId and `label` = segment index (fields core already has; `activeGroup`/`activeLabel` set new shapes). Core already unions same label+group and cuts a different label, which matches labelmap semantics.
2. Core change (the one API decision): `mergesOverlaps` is global, and nv-ohif must keep it off for measurements. Proposal: merging and cutting act only within the new annotation's group, plus `annotationMergedGroups: string[] | null` (null = every group eligible). This intentionally changes the default: today a new shape can cut annotations of another group; afterwards union and difference stay inside one group. nv-ohif turns merging on for its contour segmentation groups only; measurements (group `default`) never merge.
2a. Locks must hold against indirect edits: drawing an unlocked segment over a locked one must not cut the locked geometry (mergeAnnotations cuts other labels with no lock filter today), not only block selecting or editing it. (External audit 2026-11-19.)
3. Tools: OHIF's PlanarFreehandContourSegmentation, SplineContourSegmentation and LivewireContourSegmentation map to NiiVue's freehand, spline and livewire with the active segment's group and label. Interpolation off.
4. Panel: nv-ohif registers a cornerstone segmentation with a Contour representation (as segPanel does for Labelmap) and mirrors segment add, rename, colour, visibility, lock and delete onto the annotations; contour panel restored in /niivue-viewer.
5. Rasterize only on demand: statistics and DICOM SEG export fill each slice by point-in-polygon on the base grid (as ROI stats already sample). RTSTRUCT export writes the contours as they are. Nothing rasterizes while drawing. Benchmark the SEG fill.
6. RTSTRUCT load stays a labelmap (dcm2niix's exact raster); loading as editable contours is a follow-up.
7. Out of scope: Sculptor (D1-22), logical/smooth/simplify ops (D1-23), contour interpolation.

**Implemented (2026-11-19, mono `feat/nv-ohif-contours`, uncommitted pending sign-off):** design items 1-6 as written, with these changes found on the way:
- Group string is `seg:<segmentationId>` (so measurements and other groups can never collide); nv-ohif sets `annotationMergesOverlaps: true` with `annotationMergedGroups: []` and each contour segmentation adds its group.
- Locks (2a): `storeAnnotation` takes `isEditable` (core passes `annotationIsGrabbable`): a locked shape is neither merged nor cut, and a new shape of another label is clipped around it. The eraser already honoured the predicate.
- Oblique slices: the store matched slices by mm depth, which varies across one slice of an oblique volume (D1 MPRAGE is 12.5 degrees off plumb), so nothing merged there. It now compares texture depth (`isSameSlice`), as the bidirectional tool does. Latent for any merging host.
- clipper2-ts never returned on a live-wire ring that retraces its pixels; `toPath64` drops zero-width spikes.
- uikit's overlay draws strokes only: core gained `isAnnotationFillDrawn` (core fills under the host overlay).
- Rasterization reuses stats' own mapping (`forEachAnnotationVoxel`, row visitor so stats keep their speed): panel voxel count = SEG voxels exactly; 4 M voxels in 70 ms.
- Out-of-scope items 7 were then requested (2026-11-19) and done in nv-ohif: Sculptor (fixed 5 mm cursor) and Combine / Duplicate / Smooth / Remove extra points / Fill holes / Remove small / Holes to segment, each one undo step (core `replaceAnnotations`, `polygonBoolean`). Interpolation and simplified spline remain no-ops; RTSTRUCT still loads as a labelmap.
Evidence: `e2e/contour.mjs` (17 rows), scorecard D1-21..23.
