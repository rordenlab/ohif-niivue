# Drawing: outline width and inactive-segment styling
Repo: niivue/mono (core) · Rows: D1-07

**Problem**
OHIF segmentation panel sets outline width and separate fill/outline alpha for inactive segments. NiiVue drawings support fill/outline and opacity, but no outline width or per-segment active/inactive styling.

**Proposal**
Drawing render options `outlineWidth` (px) and an active label whose fill/outline alpha differ from the rest. Core API change: needs sign-off.

**Review (2026-11-17):** Accept outline width and inactive rim; reuse palette alpha where it already suffices.

**Evidence**
scorecard D1-07; nv-ohif PR #838 (R17).
