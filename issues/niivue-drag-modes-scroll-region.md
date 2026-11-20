# Drag modes: slice scroll and region window
Repo: niivue/mono (core) · Rows: C13, C37

**Problem**
- OHIF StackScroll left-drag scrolls slices; in NiiVue panes left-drag stays crosshair (wheel and arrow keys already work).
- OHIF WindowLevelRegion sets W/L from a dragged rectangle; no NiiVue equivalent.

**Proposal** (revised 2026-11-17, Chris: add it to NiiVue's existing gestures)
- Core: one new gesture, `DRAG_MODE.slice` — vertical drag steps slices with the wheel's stepping — assignable to `primaryDragMode` / `secondaryDragMode` like the others and listed in `examples/vox.gestures` (optional OHIF-style interaction). nv-ohif maps OHIF StackScroll to it in `ohifToolToDragMode`. Small core API addition (codegen). **Approved by Chris 2026-11-17**; in progress with the 3D pen core PR (feat/drawing-3d-pen) + nv-ohif wiring (ohif/pen-wiring).
- WindowLevelRegion needs no core change: `DRAG_MODE.contrast` already sets the window from the min/max of the dragged box's voxels (base volume, shown frame, scaled); nv-ohif maps the tool to it (2026-11-17, replaces the roiSelection + dragRelease plan).

**Status** 2026-11-17: implemented, gate pending (core `feat/drawing-3d-pen` 95514e30; nv-ohif `ohif/pen-wiring` 236f9d0d).

**Review (2026-11-17):** Approved and implemented; fix the two wiring findings (drag scroll, negative-scale windowing) and gate.

**Evidence**
e2e/out/nv-D5-scroll.png; scorecard C13, C37; nv-ohif `ohif/m1m3` (keyboard scroll, #848).
