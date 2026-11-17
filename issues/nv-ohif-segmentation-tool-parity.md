# Segmentation tools: brush radius, dynamic threshold, active-only interpolation, SegmentBidirectional, SegmentLabelTool
Repo: niivue/mono (nv-ohif) · Rows: D6-11, D1-16, D1-18, D1-19, C39

**Problem**
- OHIF setBrushSize not bridged on /niivue-tmtv and /niivue-dynamic: fixed 5-voxel pen (D6-11).
- Threshold dynamic mode (sample at click) not ported; uses the range (D1-16, D6-11).
- InterpolateLabelmap interpolates every segment; OHIF only the active (D1-18).
- SegmentBidirectional (largest bidirectional of a segment) not attempted (D1-19).
- SegmentLabelTool (hover shows label) not started (C39).

**Proposal**
Bridge setBrushSize as on /niivue-segmentation (mm -> voxels); sample the clicked neighbourhood for dynamic range; mask interpolation to the active label; compute the bidirectional on the drawing and create a NiiVue Bidirectional annotation; hover label from the drawing value under the pointer. No core API change expected.

**Evidence**
scorecard rows above; mono-ohif `ohif/m8` 5c516c95..831ebc53.
