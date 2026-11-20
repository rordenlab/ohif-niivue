# Overlay colormap: per-entry alpha / exact opacity ramp
Repo: niivue/mono (core) · Rows: D2-05, D6-03

**Problem**
OHIF fusion uses an opacity transfer function on the PT overlay (2hot ramp in D2, hsv ramp in TMTV at 0.8). NiiVue overlays take one layer opacity plus a colormap; nv-ohif approximates the ramp with a knee, so low-uptake regions are more opaque and colours look more saturated than cornerstone.

**Proposal**
Normal overlays binarize LUT alpha in both backends. Honour per-entry alpha (A channel) by reusing the internal `keepColormapAlpha` path; an opacity-curve API only if that falls short. Verify WebGL and WebGPU; before/after render benchmark.

**Review (2026-11-17):** Revise: accept exact per-entry alpha via the existing internal `keepColormapAlpha` before any opacity-curve API. Verify both renderers, benchmark.

**Evidence**
e2e/out/nv-D6-stage1.png, nv-D2-step1.png, nv-D2-step2.png; scorecard D2-05, D6-03.
