# Windowing drag: PT upper-bound-only mode and cornerstone gain range
Repo: niivue/mono (core) · Rows: D6-06, C05

**Problem**
- PT: cornerstone's PT WindowLevel drag moves only the upper bound (lower stays at 0 SUV); NiiVue's drag changes width and level, so the floor moves (D6-06).
- Gain: 140 px drag on D5 CT gives W1940/L1470 in NiiVue vs W1674/L1223 in cornerstone (~11 vs ~9 HU/px). `windowingStep` (#811, merged) scales by the full robust range; cornerstone uses the middle-slice range (C05).

**Proposal A: PT upper bound**
New windowing mode option (e.g. `windowingMode: 'widthLevel' | 'upperBound'`), default unchanged; nv-ohif sets `upperBound` for PT panes. Core API change: needs sign-off.

**Proposal B: gain range** (deferred)
Optional range source for `windowingStep` (volume robust range vs current-slice range). Core API change: needs sign-off. Check the drag loop stays allocation-free; benchmark not needed (per-event, not per-voxel).

**Review (2026-11-17):** Split: accept PT upper-bound-only (other modalities unchanged); CT gain matching deferred (outside C05 acceptance).

**Evidence**
e2e/out/nv-D6-ptwl-wlup.png vs cs-D6-wl-cs-D6-wldown.png; e2e/out/nv-D5-wl.png vs cs-D5-wl.png; scorecard D6-06, C05; core PR #811 (R3).
