# Playwright specs depend on cornerstone internals
Repo: OHIF/Viewers · Rows: C10, C17, C29, C30, C31, and 5 MPR specs (scorecard "OHIF spec oracle")

**Problem**
Specs fail on non-cornerstone viewports for harness reasons, not behaviour: `page.waitForFunction` on cornerstone internals (mpr2, *ThenMPR, SEGHydration*), slice waits via cornerstoneViewportService (ZoomIn), SVG annotation-layer handle/text checks (Freehand/Spline/Livewire), and screenshot-recording runs assert nothing about the image (RotateRight).

**Proposal**
Wait on viewport-agnostic signals (e.g. a `data-loaded` attribute or a viewport service event) and read measurement values from the measurement service/panel rather than cornerstone SVG.

**Review (2026-11-17):** Accept renderer-independent waits/selectors; keep measurement and rendered-image assertions. Readiness alone is not a behavior check.

**Evidence**
e2e/out/specs-niivue-viewer.log; cs 95/98 vs NiiVue 55/98 before fixes (audit_response.md); rig patches in scripts/patch-viewers.
