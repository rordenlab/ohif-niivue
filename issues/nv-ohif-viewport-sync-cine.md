# ImageSliceSync, ReferenceLines, slice cine on NiiVue panes
Repo: niivue/mono (nv-ohif) · Rows: C11, C12, C16

**Problem**
- ImageSliceSync is a cornerstone SyncGroupService synchronizer; NiiVue panes sync crosshair within VOI groups only.
- ReferenceLines is a cornerstone tool; NiiVue shows the shared crosshair instead.
- Cine (c) on a slice stack not wired; needs the cine clock in frames4D.ts.

**Proposal**
NiiVue `toggleImageSliceSync` shadow (sync slice position by world coord across panes of a group); ReferenceLines as the other panes' plane intersection drawn on the 2D tile (or an explicit approved exception); reuse the 4D cine clock for slice stepping.

**Review (2026-11-17):** Accept bridge work on existing geometry and cine; crosshair sync is not parity. No core API shown necessary.

**Evidence**
scorecard C11, C12, C16; nv-ohif viewportSync.ts.
