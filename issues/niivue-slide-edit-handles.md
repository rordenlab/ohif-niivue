# NVSlide annotations: edit handles
Repo: niivue/mono (core) · Rows: D7-03

**Problem**
Slide tools (point, line, rectangle, ellipse, circle, polygon, freehand) draw and measure, but shapes cannot be edited after placement; cornerstone/dicom-microscopy-viewer allow handle drags.

**Proposal**
Reuse the volume annotation handle/resize logic (control points, cancel-revert, undo step) for slide annotations in slide (µm) coordinates.

**Review (2026-11-17):** Accept: reuse annotation editing concepts with slide geometry, cancellation and undo.

**Evidence**
e2e/out/nv-D7-tools.png; scorecard D7-03; core PR #836 (R16).
