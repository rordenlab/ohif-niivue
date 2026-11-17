# Carry DICOM overlay planes (60xx) through conversion
Repo: rordenlab/dcm2niix · Rows: C38

**Problem**
OHIF ImageOverlayViewer shows DICOM overlay planes (60xx,3000). dcm2niix drops them, so NiiVue panes cannot display them.

**Proposal**
Optional output of overlay planes as a separate uint8 NIfTI on the image grid (or in the BIDS sidecar with origin/rows/cols), off by default.

**Evidence**
scorecard C38.
