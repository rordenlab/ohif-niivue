# Drawing: 3D sphere pen and shape scissors
Repo: niivue/mono (core) · Rows: D1-15, D1-16, D1-17, D2-08, D6-11

**Problem**
- OHIF Sphere brush/eraser/threshold paint a ball across slices; NiiVue's pen is 2D, so sphere variants paint the current slice only.
- OHIF Scissors circle/rectangle/sphere fill by shape; nv-ohif maps all three to the closed freehand (lasso) fill.

**Proposal**
- Pen option for a 3D ball (radius in mm, voxel spacing aware), sharing the 2D pen's lock/threshold constraints.
- Shape fills (circle, rectangle, sphere) as drawing primitives taking mm geometry.
Core API change: **approved by Chris 2026-11-17** (in progress: core PR off main + nv-ohif wiring); pen stroke is a hot loop, benchmark before/after.

**Evidence**
scorecard D1-15..17, D2-08, D6-11; mono-ohif `ohif/m8` 5c516c95..831ebc53.
