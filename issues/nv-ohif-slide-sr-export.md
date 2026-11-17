# Slide measurements: SR export
Repo: niivue/mono (nv-ohif) · Rows: D7-04

**Problem**
Slide rows appear in OHIF's panel (µm) and CSV, but no SR export: OHIF's microscopy SR path belongs to dicom-microscopy-viewer.

**Proposal**
Write slide rows as a TID 1500 SR with SCOORD (image coordinates per frame of reference), matching what dicom-microscopy-viewer reads back; reuse OHIF's SR download/save commands.

**Evidence**
e2e/out/nv-D7-tools.png; scorecard D7-04; PRs #836/#837 (R16).
