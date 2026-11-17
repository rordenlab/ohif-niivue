# Drag modes: slice scroll and region window
Repo: niivue/mono (core) · Rows: C13, C37

**Problem**
- OHIF StackScroll left-drag scrolls slices; in NiiVue panes left-drag stays crosshair (wheel and arrow keys already work).
- OHIF WindowLevelRegion sets W/L from a dragged rectangle; no NiiVue equivalent.

**Proposal**
Two drag modes: `slice` (vertical px -> slice steps, same stepping as the wheel) and `windowRegion` (rectangle -> min/max of the enclosed voxels -> window). nv-ohif maps StackScroll/WindowLevelRegion via `ohifToolToDragMode`. Core API change: needs sign-off.

**Evidence**
e2e/out/nv-D5-scroll.png; scorecard C13, C37; nv-ohif `ohif/m1m3` (keyboard scroll, #848).
