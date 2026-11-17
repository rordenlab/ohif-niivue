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
