# SEG/RTSS save UI, TMTV panel save, editable RT
Repo: niivue/mono (nv-ohif) · Rows: D6-12, D1-11, D1-12, D4-05

**Problem**
- Export code exists and is unit-tested (SEG on source grids; RTSS pixel-edge contours, holes as own loops), but there is no OHIF save dialog flow verified in the browser, and real-study export/reload is gate pending (D1-11, D1-12).
- TMTV panel SEG/RTSS save not started (D6-12).
- Hydrated RTSTRUCT drawings are read-only (D4-05).
- cornerstone fills holes per contour: cross-viewer Dice drops for holed ROIs (D1-12).

**Proposal A: save wiring**
Wire OHIF's save dialog (series description, STOW to the data source) to the existing exporters on every route incl. TMTV. Document the hole semantics difference.

**Proposal B: editable RT** (deferred)
Overlapping ROI ownership must survive editing, visibility changes and export; enabling the bitmap brush alone loses edits when ROI runs regenerate it.

**Review (2026-11-17):** Split: accept save dialog and TMTV export wiring; unrestricted RT editing deferred.

**Evidence**
scorecard D1-11, D1-12, D4-05, D6-12, D1-28 (rig STOW); audit_response round 23 item 7.
