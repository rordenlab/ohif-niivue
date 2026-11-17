# Magnify glass tool
Repo: niivue/mono (core) · Rows: C17, C36

**Problem**
OHIF Magnify (ZoomIn.spec) and AdvancedMagnify show a zoomed loupe under the cursor. NiiVue has no magnifier; both rows not started/blocked.

**Proposal**
Superseded (Chris 2026-11-17): uikit on main has `UIKitMagnifierOverlay` (db8d16ef, 14e56a6b): a pointer-following lens over the rendered frame, WebGL + WebGPU. nv-ohif already uses uikit (slide minimap), so OHIF's Magnify tool maps to that overlay in nv-ohif; no core change. Being implemented on `ohif/magnify`. AdvancedMagnify (persistent, resizable loupe) may reuse the same overlay with a fixed position.

**Review (2026-11-17):** Superseded by UIKit `UIKitMagnifierOverlay`; Magnify still needs its gate. Persistent/resizable AdvancedMagnify deferred.

**Evidence**
scorecard C17, C36; OHIF ZoomIn.spec (also blocked by a harness wait on cornerstoneViewportService, see ohif-specs-viewport-agnostic.md).
