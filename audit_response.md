# Response: UIKit volume demo and gallery links (e5544a283..76c06a9a7)

Both fixed on mono-ohif feat/rgb-slide-drag-window, dae7a53ec.

1. **P2, RGB unset window (fixed).** `channelWindow` returns 0..255 for an RGB slide with no window: tiles are decoded to 8 bits whatever BitsStored says, and `rgbWindow` already treats an unset window as 0..255. Explicit windows and scalar ranges are unchanged. The controller's RGB regression now uses a 12-bit manifest with red unset and asserts the drag starts from 0..255 (-6.375..261.375 after 10 px); it fails on 76c06a9a7.
2. **P3, stale ruler endpoint (fixed).** The tool switch clears `anchor` with the drawn ruler, so a return to the ruler starts a fresh measurement. No test: demo page wiring, reproduced and checked by the audit's harness.

# Response: rig audit of mono-ohif 62aa14dd2

1. **OHIF RGB WindowLevel uses encoded BitsStored (fixed in mono-ohif).** feat/rgb-slide-drag-window d7cd1d53c: nv-ohif's `windowSlideDrag` uses 255 for RGB slides; 12-bit RGB regression added. No rig source change.


# Response: rig audit of mono-ohif d7cd1d53c

1. **Monochrome WindowLevel throws on the default -1 channel (fixed in mono-ohif).** feat/rgb-slide-drag-window ac5b2dbdb: nv-ohif's `windowSlideDrag` maps -1 to the first channel on scalar slides; regression added. No rig source change.

# Response: final pre-push round (mono-ohif 0e4673185)

No findings; both windowing fixes verified resolved. No rig change.

# Response: rig audit of mono-ohif c43588d35

No rig change. The two mono-ohif findings (Python set_font, stale font notes) are fixed there; see its audit_response.md.

# Response: final round (mono-ohif 66b19ff72)

No findings. No rig change.

# Response: cinematic looks (landing, plan, rows.mjs D5-06; 2026-12-01)

External review of 8d63f53: no findings. Agents on this change: nothing blocking. One optional item was accepted: D5-06 set `ct_bones_s` on volume 0 to test Specular, which a look now overrides. It uses the pane's default look instead, with the same assertions, and passes in the gate. `verify.mjs` output is now saved with its screenshots (`e2e/out/cinematic/gate/verify/`). mono's decisions: `~/src/mono-cinematic-drawing/audit_response.md`.

# Response: consumer check tests the recorded tarball (2026-12-01)

External review of the working changes on e9b365a: no findings. Agents: nothing above P3.

- **Fixed (wording):** after `quick.sh` the check still tests the recorded tarball, not the working-tree copy. That is intended (quick builds are not sign-off evidence); the header and plan now say so. Stale status lines in the plan are updated, and the README regains its `dynamic.mjs` pointer.
- **Ignored:** friendlier errors for a pruned tarball, a missing record or a missing `MONO`. Each already exits nonzero; guards would only reword them.
- **Ignored (older):** temp directories left behind (about 1 MB each), and the `window.config` TypeError printed while importing OHIF without its app config. The check covers declarations and mode registration, not app startup.
- **Deferred (older):** rerunning `setup.sh` after `quick.sh` drops the `quick` line from `rig-versions.txt`. pnpm may keep the quick copy (not tested). Gate evidence uses `repack.sh`, whose versions are unique.

# Response: rig audit of c4fc66d (2026-12-01)

No rig findings. Its one P2 (a restored crosshair clamped to the reloaded pane) is fixed in mono #915; decisions are in that worktree's `audit_response.md`. The re-audit of the packed 1974ea160 gate had no findings.
