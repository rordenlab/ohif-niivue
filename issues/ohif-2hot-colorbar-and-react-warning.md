# WindowLevelHistogram colorbar range (2hot) and dynamic-volume React warning
Repo: OHIF/Viewers · Rows: D2-05, cs-D2 baseline

**Problem**
- WindowLevelHistogram reads RGBPoints as 0..1; 2hot's are -1..1, so the panel colorbar draws only the upper orange-white half while the viewport uses the full table.
- `/dynamic-volume` logs a React warning (`aria-describedby` on Fragment), 6 console problems in a clean offline load.

**Proposal A: colorbar**
Normalize RGBPoints to the preset's own domain before drawing the colorbar.

**Proposal B: React warning** (deferred)
Isolate the originating component, then move the prop off the Fragment.

**Review (2026-11-17):** Split: accept colorbar domain fix; React warning deferred until its component is isolated.

**Evidence**
e2e/out/nv-D2-step1.png, nv-D2-step2.png; e2e/out/baseline.jsonl (cs-D2, declared KNOWN); scorecard D2-05.
