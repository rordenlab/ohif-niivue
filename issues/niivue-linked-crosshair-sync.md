# Linked crosshair: rounding in sync, and the first-load position
Repo: niivue/mono (core, then nv-ohif) · Rows: D6 (TMTV), X2

**Problem**
- Core (P3): `syncedState` compares the crosshair's mm position as strings. After the scene box resizes, rounding (up to 1.9e-5 mm) makes an unmoved crosshair look moved, so its old position overwrites a peer's pending move. Reproduced only with a forced sync order (192 of 200 runs).
- nv-ohif: on first load each linked pane centers on its own series and broadcasts, so the shared crosshair starts at the centre of whichever pane loads last (CT or PET in TMTV).

**Proposal**
- Core: compare with a tolerance near 1e-6 of the scene span, and keep the last sent value while within it.
- nv-ohif: a pane that joins a sync group adopts the group's crosshair if one is set, and centres only when it is the first.

**Evidence**
`e2e/out/linked-crosshair/` (traces); niivue/mono#915 "Out of scope".
