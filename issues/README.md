# Issue drafts

Drafts only; nothing here has been filed.

| File | Repo | Rows | Summary | Disposition |
|---|---|---|---|---|
| dcm2niix-overlay-planes.md | rordenlab/dcm2niix | C38 | Carry DICOM overlay planes (60xx) through conversion | accept |
| niivue-3d-pen-shapes.md | niivue/mono (core) | D1-15, D1-16, D1-17, D2-08, D6-11 | Drawing: 3D sphere pen and shape scissors | accept |
| niivue-contour-segmentation.md | niivue/mono (core) | D1-21, D1-22, D1-23, C30, C31 | Contour segmentation representation and contour tool accuracy | split |
| niivue-drag-modes-scroll-region.md | niivue/mono (core) | C13, C37 | Drag modes: slice scroll and region window | done: core `DRAG_MODE.slice`; nv-ohif maps StackScroll and WindowLevelRegion |
| niivue-drawing-outline-style.md | niivue/mono (core) | D1-07 | Drawing: outline width and inactive-segment styling | accept |
| niivue-magnifier.md | niivue/mono (core) | C17, C36 | Magnify glass tool | superseded |
| niivue-overlay-opacity-ramp.md | niivue/mono (core) | D2-05, D6-03 | Overlay colormap: per-entry alpha / exact opacity ramp | done: core `isColormapAlphaKept`, used by nv-ohif hanging options |
| niivue-slide-edit-handles.md | niivue/mono (core) | D7-03 | NVSlide annotations: edit handles | accept |
| niivue-windowing-parity.md | niivue/mono (core) | D6-06, C05 | Windowing drag: PT upper-bound-only mode and cornerstone gain range | PT part done: core `isWindowingUpperBoundOnly`; CT gain deferred |
| niivue-linked-crosshair-sync.md | niivue/mono (core, nv-ohif) | D6, X2 | Linked crosshair: sync rounding tolerance; first-load position | draft |
| nv-ohif-pet-suv.md | niivue/mono (nv-ohif) | D6-05 | PET SUV: vendor quirks; reload keeps annotations | revise |
| nv-ohif-seg-rtss-save.md | niivue/mono (nv-ohif) | D6-12, D1-11, D1-12, D4-05 | SEG/RTSS save UI, TMTV panel save, editable RT | split |
| nv-ohif-segmentation-tool-parity.md | niivue/mono (nv-ohif) | D6-11, D1-16, D1-18, D1-19, C39 | Segmentation tools: dynamic threshold, active-only interpolation, SegmentBidirectional, SegmentLabelTool | revise |
| nv-ohif-slide-sr-export.md | niivue/mono (nv-ohif) | D7-04 | Slide measurements: SR export | revise |
| nv-ohif-viewport-sync-cine.md | niivue/mono (nv-ohif) | C11, C12, C16 | ImageSliceSync, ReferenceLines, slice cine on NiiVue panes | accept |
| nv-ohif-viewport-ui-parity.md | niivue/mono (nv-ohif) | C21, C06, C22 | Viewport UI parity: action corners, capture form, overlay test ids | accept |
| ohif-2hot-colorbar-and-react-warning.md | OHIF/Viewers | D2-05, cs-D2 baseline | WindowLevelHistogram colorbar range (2hot) and dynamic-volume React warning | split |
| ohif-specs-viewport-agnostic.md | OHIF/Viewers | C10, C17, C29, C30, C31, and 5 MPR specs (scorecard "OHIF spec oracle") | Playwright specs depend on cornerstone internals | accept |
