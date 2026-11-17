# Viewport UI parity: action corners, capture form, overlay test ids
Repo: niivue/mono (nv-ohif) · Rows: C21, C06, C22

**Problem**
- Corner W/L, colorbar, opacity, threshold menus are cornerstone components; absent on NiiVue panes (C21).
- Capture downloads a pane PNG without OHIF's size/filename form (C06).
- Overlay text matches cornerstone but lacks OHIF's `viewport-overlay-*` test ids, so the instance-number spec fails (C22).

**Proposal**
Register NiiVue implementations for the viewport action corner items (W/L presets, colormap, layer opacity, threshold); render the capture modal with NiiVue's bitmap; add the test ids to the overlay.

**Review (2026-11-17):** Accept host form/command wiring; separate missing behavior from test-selector differences.

**Evidence**
e2e/out/nv-D3.png, nv-D5.png; scorecard C06, C21, C22; PR #848 (R21).
