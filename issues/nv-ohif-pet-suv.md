# PET SUV: vendor quirks; reload keeps annotations
Repo: niivue/mono (nv-ohif) · Rows: D6-05

**Problem**
- `suv.ts` converts PT to SUVbw from standard tags only; vendor quirks (e.g. private dose/time tags OHIF's calculate-suv handles) are not, so such PET stays in original units.
- petSUV Reload Data re-scales every pane (weight x2 -> SUV x1.995 vs cornerstone x2.000, 3-decimal readout) but clears the pane's NiiVue annotations.

**Proposal**
Use `@cornerstonejs/calculate-suv` (already an OHIF dependency) for the scale factor; on reload, keep annotations (re-measure them on the rescaled volume) instead of rebuilding the pane.

**Evidence**
`node e2e/petsuv.mjs`; e2e/out/{cs,nv}-D6-petsuv-{before,after}.png; scorecard D6-05; R12 notes in audit_response.md.
