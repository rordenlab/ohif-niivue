# Segmentation tools: dynamic threshold, active-only interpolation, SegmentBidirectional, SegmentLabelTool
Repo: niivue/mono (nv-ohif) · Rows: D6-11, D1-16, D1-18, D1-19, C39

**Problem**
- Threshold dynamic mode (sample at click) not ported; uses the range (D1-16, D6-11).
- InterpolateLabelmap interpolates every segment; OHIF only the active (D1-18).
- SegmentBidirectional (largest bidirectional of a segment) not attempted (D1-19).
- SegmentLabelTool (hover shows label) not started (C39).

**Proposal**
Separate items: sample the clicked neighbourhood for dynamic range; mask interpolation to the active label; compute the bidirectional on the drawing and create a NiiVue Bidirectional annotation; hover label from the drawing value under the pointer. No core API change expected.

**Review (2026-11-17):** Revise: fixed-brush-size claim removed; remaining four items accepted as separate work.

**Evidence**
scorecard rows above; mono-ohif `ohif/m8` 5c516c95..831ebc53.
