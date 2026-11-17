# Magnify glass tool
Repo: niivue/mono (core) · Rows: C17, C36

**Problem**
OHIF Magnify (ZoomIn.spec) and AdvancedMagnify show a zoomed loupe under the cursor. NiiVue has no magnifier; both rows not started/blocked.

**Proposal**
A drag mode that renders the current 2D tile at k x zoom into a circular inset at the pointer (reuse the existing tile render with a scissor/viewport; no new data path). New drag mode enum value: core API change, needs sign-off. AdvancedMagnify (persistent, resizable loupe) can follow on the same primitive.

**Evidence**
scorecard C17, C36; OHIF ZoomIn.spec (also blocked by a harness wait on cornerstoneViewportService, see ohif-specs-viewport-agnostic.md).
