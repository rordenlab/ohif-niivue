# Overlay colormap: per-entry alpha / exact opacity ramp
Repo: niivue/mono (core) · Rows: D2-05, D6-03

**Problem**
OHIF fusion uses an opacity transfer function on the PT overlay (2hot ramp in D2, hsv ramp in TMTV at 0.8). NiiVue overlays take one layer opacity plus a colormap; nv-ohif approximates the ramp with a knee, so low-uptake regions are more opaque and colours look more saturated than cornerstone.

**Proposal**
Honour a per-entry alpha (A channel) of the overlay LUT, or accept an opacity curve `[[value, alpha], ...]` per layer, applied in the overlay shader. Core API/render change: needs sign-off and a before/after render benchmark.

**Evidence**
e2e/out/nv-D6-stage1.png, nv-D2-step1.png, nv-D2-step2.png; scorecard D2-05, D6-03.
