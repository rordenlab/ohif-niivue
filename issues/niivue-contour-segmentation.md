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
