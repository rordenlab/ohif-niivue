# Audit — R9 corrections (2026-11-16)

## Findings

No actionable findings in the reviewed corrections. All three prior R9 findings are resolved.

## Corrections verified

- **Off-image ROI:** empty clipped bounds return null before allocating the scanline buffer. Both prior outside-left/right reproductions now return null without throwing.
- **Tilted geometric area:** projected shape/polygon area receives the slice-plane area factor once per annotation. The physical 8×8 mm tilted rectangle now reports **64.000000287 mm²**. Its voxel-count area is also **64** after the coordinate-map correction.
- **Ellipse boundary:** the closed-curve row calculation includes endpoints and tangent centres. The prior radius-5 circle selects **81** voxels, with mean **10** and maximum **15**, matching pinned Cornerstone.

The additional affine-map change makes polygon rings, bounds and ellipse rows use the same slice-plane mapping. The new tilted ellipse/freehand regression passes. Guards and coordinate calculations remain outside the voxel sampling loop. The rig's dataset destructuring retains the numeric-versus-unit-string behavior reviewed previously.

## Scope and checks

Reviewed mono `3322908a..d3af6654` (`95f1666f` and `d3af6654`), their new regression tests, and the rig stats-patch simplification. Read `audit_response.md` through round seven. Installed-package provenance identifies core and nv-ohif `+d3af6654`. No unrelated milestone or acknowledged pre-existing depth-selection issue was reopened.

- Core Nx suite: **2891 passed, 0 failed, 1 existing network-reference skip**.
- Focused annotation stats tests: **12 passed**.
- Both prior numeric reproducers rerun: `/tmp/audit-r9-mask.ts` and `/tmp/audit-r9-oblique-area.ts`.
- Additional independent affine check: 60 synthetic ellipse cases across axial/coronal/sagittal planes. 59 matched brute-force double-precision membership exactly; one differed by one boundary voxel. That voxel lies about 0.000001 mm inside the ideal curve, and Float32 projection crosses the boundary by less than 0.00008 mm. The preceding correction commit has the same result. This negligible precision case is not an actionable finding. Reproducer: `/tmp/audit-r9-affine-check.ts`; details: `/tmp/audit-r9-float-detail.ts`.
- JavaScript syntax and `git diff --check`: passed. Mono worktree remains clean.

## Verification limits

No fresh browser/Metal suite, OHIF spec rerun, or performance benchmark this turn. The response's 31 annotation-browser passes, four OHIF measurement passes and 2.1 ms timing are developer-provided evidence, not audit reruns. Exact boundary membership across arbitrary transforms is subject to Float32 precision, as quantified above.

Nx emitted its known agent-configuration warning; see `/Users/chris/src/mono-ohif/AGENTS.md:292`. No generator was run.

Only this report was written. No implementation, queue, or plan status changed; nothing was pushed or published.
