# Carry DICOM overlay planes (60xx) through conversion
Repo: rordenlab/dcm2niix · Rows: C38

**Problem**
OHIF ImageOverlayViewer shows DICOM overlay planes (60xx,3000). nv-ohif does not show the `_ROI<n>` overlays dcm2niix emits.

**Proposal** (revised 2026-11-17)
dcm2niix already emits overlay planes: each 60xx group becomes `<name>_ROI<n>.nii` (uint8: datatype 2, bitpix 8) on the image grid, with the image's flips/reorientation applied, for single multi-frame files and per-slice series (`nii_dicom_batch.cpp` ~12593; parsing `nii_dicom.cpp` ~9524; compiled out only with `myNoRois`). Keep uint8: 1-bit NIfTI (DT_BINARY) is exceptionally rare and poorly supported by readers; uint8 loads everywhere and maps directly to a NiiVue drawing (Chris, 2026-11-17).

Remaining work:
- nv-ohif: keep the `_ROI<n>` outputs dcm2niix returns (confirm the WASM `convert` passes them through) and show them as a toggleable drawing over the image, as OHIF's ImageOverlayViewer does. No core change.
- dcm2niix (small, optional): overlays with origin != (1,1) are rejected ("Unsupported overlay origin") and overlays whose rows/cols differ from the image are dropped; place them at their origin within the image grid instead. Overlays are not listed in the BIDS sidecar; a short `Overlays` entry would help consumers.

**Review (2026-11-17):** Accept: retain and expose `_ROI<n>` after verifying WASM output handling. Converter origin/size extensions deferred.

**Evidence**
scorecard C38.
