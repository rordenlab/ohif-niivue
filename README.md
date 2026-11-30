# ohif-niivue

Local rig for evaluating NiiVue (`@niivue/nv-ohif`) as an OHIF viewport. It runs a real OHIF 3.14.0-beta.70 app (pinned `~/src/Viewers` commit `f4a15ef911`, as a generated worktree) with NiiVue modes as sibling routes to the cornerstone originals, against a fully offline DICOMweb mirror of OHIF's 7 public demos (6 studies). It measures parity per demo (`scorecard.md`) and drives core changes in mono/dcm2niix. State and decisions: `plan-niivue4ohif.md`.

## State (2026-11-17)

M0 accepted; M1-M7 in progress; M8-M11 not started (details: `plan-niivue4ohif.md` Status, Sign-off queue R1-R20).

Upstream PRs on niivue/mono, stacked: #811/#812 (R2/R3), #814-#820 (R5-R11), #824-#844 (R12-R20); all open. Sign-off: R14 (#834/#835 core history API) **signed off** 2026-11-17; R15 (cancel-in-progress, same PRs) **signed off** 2026-11-17. R16-R20 (#836-#844: slides, SEG panel, RTSTRUCT, TMTV, SEG/RT hydrate) pushed, review pending. dcm2niix: R4, R10 pushed to `development`. Stack roots #824/#825 conflict with main, #827 with #824: to be merged (not rebased).

M7 (4D) bundle merged locally into mono `ohif/integration` (c3ba84bf: bundle + round 20-21 audit fixes); not pushed, gate pending Chris's sign-off. Evidence: `node e2e/dynamic.mjs`.

Cadence is break-fast (plan **Test cadence**): unit tests + typecheck while working; repack, `sh e2e/batch.sh`, full `e2e/specs.sh` (`SPECS_WORKERS`, default 2) and pushes only at a signed-off gate.

## Prerequisites

- `~/src/Viewers` clone (contains commit `f4a15ef911`); override with `VIEWERS_REPO`.
- `~/src/mono-ohif` worktree of mono on `ohif/integration` (`git -C ~/src/mono worktree add ~/src/mono-ohif ohif/integration`); override with `MONO`. To pack main instead (with `~/src/mono` on main; builds its committed HEAD there, refuses a dirty tree): `MONO=~/src/mono sh scripts/repack.sh niivue uikit nv-ext-tile nv-ext-drawing nv-ohif`.
- node, bun (mono builds/packs), pnpm 12.8.1 via `npx -y pnpm@12.8.1` (no global install).

## Quick start

```sh
node scripts/mirror.mjs mirror          # all studies -> data/ (resumable); `verify` re-hashes
node scripts/import.mjs <dicom dir>     # a local study (e.g. dcm_qa_ct Philips S21610, gantry tilt) -> data/
sh scripts/setup.sh                     # worktree viewers/, tarballs, patch, install (idempotent)
node scripts/serve.mjs &                # offline DICOMweb on 127.0.0.1:5050 (--record fetches misses)
(cd viewers/platform/app && APP_CONFIG=config/niivue4ohif.js npx -y pnpm@12.8.1 run dev)   # :3000, OHIF at /
sh scripts/dev.sh   # :3100: landing page at / (local mirror, IDC, example studies), OHIF at /ohif/
```

Demo URL pairs (UIDs from `scripts/studies.json`; D5 reuses D3's study). Prefix `http://localhost:3000`.

| Demo | Cornerstone | NiiVue |
|---|---|---|
| D1 SEG | `/viewer?StudyInstanceUIDs=$D1` (+ `/segmentation`; editing parity: `&customization=segmentation/segmentationEditing`) | `/niivue-viewer?...=$D1` (segmentation editing included) |
| D2 4D | `/dynamic-volume?...=$D2` | `/niivue-dynamic?...=$D2` |
| D3 tracking | `/viewer?...=$D3` | `/niivue-viewer?...=$D3` |
| D4 RTSTRUCT | `/viewer?...=$D4` | `/niivue-viewer?...=$D4` |
| D5 MPR+3D | `/viewer?...=$D3&hangingprotocolId=mprAnd3DVolumeViewport` | `/niivue-viewer?` same query |
| D6 TMTV | `/tmtv?...=$D6` | `/niivue-tmtv?...=$D6` |
| D7 microscopy | `/microscopy?...=$D7` | `/niivue-viewer?...=$D7` |

`node -p "require('./scripts/studies.json').D1"` prints a UID.

## Iteration loop

1. Edit in `~/src/mono-ohif` (on an `ohif/<topic>` branch, merged into `ohif/integration`) and commit.
2. `sh scripts/repack.sh [pkgs]` (default `nv-ohif`; e.g. `niivue nv-ohif`). Refuses a dirty tree.
3. Restart the dev server.

Inner loop: `sh scripts/quick.sh [pkgs]` builds the mono working tree and copies the output over the installed packages (no pack). Sign-off evidence still needs `repack.sh`.

Why: OHIF consumes packed tarballs, not symlinks (bundled duplicates break floating-ui). Each pack gets a unique version (`<ver>-rig.<sha>.<time>`), so pnpm reinstalls and the rspack cache sees the change without a cold compile (`COLD=1` wipes it). The dev server must restart to pick up either.

## Testing

`node e2e/open.mjs <name> <path>` opens one URL headless with all non-local requests blocked, writes `e2e/out/<name>.png` and a JSON line, exits 1 on console/page errors, HTTP >= 400 (except nv-ohif's expected RetrieveInstance 403), external requests, error overlays, or no load evidence (OHIF 404 page, no canvas, zero frames fetched). Env:

- `WAIT=ms` render wait after network idle (default 3000).
- `SERIES=<text>` double-click that thumbnail first.
- `ACTIONS='click x y; drag x1 y1 x2 y2; wheel x y N; key K; shot NAME'` page-px steps; `shot` saves `<name>-<NAME>.png`.

`sh e2e/baseline.sh` runs all 15 URLs (8 cs, 7 nv) -> `e2e/out/baseline.jsonl`, prints a summary and SHAs, exits 1 if any case has no result or a problem not matching its `KNOWN` pattern (only `cs-D2`: OHIF's own React `Fragment` warning; anything else on that route still fails).

`e2e/specs.sh [viewer] [niivue-viewer]` runs OHIF's **own Playwright specs** (`viewers/tests`, only those whose study is mirrored, 40 today) against the rig in each mode, with screenshots recorded (`OHIF_SCREENSHOTS=record`) rather than compared to cornerstone's pixels; their functional and numeric assertions still run. Results: `e2e/out/specs-<mode>.json/.log`, screenshots in `e2e/out/specs-results-<mode>/`; exits 1 on any failing spec or missing report. A pass proves the actions and assertions ran, not pixel parity (review the screenshots). NiiVue routes skip specs listed in `e2e/specs-skip.txt` (milestones not started). Latest NiiVue full run 33/50 (R20, 2026-11-17); scorecard "OHIF spec oracle" has root causes. `SPECS="A.spec.ts B.spec.ts"` limits the run.

`node e2e/tmtv.mjs` checks the 4 TMTV stages hang the same panes in cs and NiiVue; `node e2e/petsuv.mjs` checks doubling weight in the petSUV panel doubles SUV in both. Each exits 1 on mismatch.

`node e2e/sheet.mjs` builds `e2e/out/index.html`: cornerstone left, NiiVue right.

## Layout

| Path | Role |
|---|---|
| `plan-niivue4ohif.md` | goal, decisions, gates, milestones, Status, sign-off queue |
| `scorecard.md` | per-demo parity rows with evidence |
| `audit_response.md` | audit findings and resolutions |
| `scripts/` | `mirror`, `store`, `serve`, `import`, `setup`, `repack`, `quick`, `patch-viewers`, `consumer-check` (packed nv-ohif + documented pluginConfig → every NiiVue route), `studies.json` |
| `config/niivue4ohif.js` | OHIF app config (local data source, modes) |
| `e2e/` | Playwright harness; output in `e2e/out/` |
| `data/` | mirror (`www/`, `manifest.jsonl`), logs, `rig-versions.txt`: Viewers SHA, mono source SHA, **installed** tarballs + sha1 (gitignored). `NIIVUE4OHIF_DATA=<dir>` points the mirror/server at another store (cold-cache tests) |
| `tarballs/` | packed mono packages (generated; repack keeps the newest per package) |
| `viewers/` | generated Viewers worktree (gitignored) |

## Public site

https://rordenlab.github.io/ohif-niivue/ is the landing page and a production build of OHIF for IDC data only: no local mirror, no study list, no URL customizations. Link format: `https://rordenlab.github.io/ohif-niivue/ohif/niivue-viewer/idc?StudyInstanceUIDs=<uid>` plus the options below. Other OHIF routes also open, through `404.html` (HTTP status 404).

1. `sh scripts/repack.sh ...` and the gate, then stop the dev server.
2. `sh scripts/pages.sh` builds `site/ohif-niivue/` from the installed packages (`versions.txt` lists them).
3. Serve `site/` with `/niivue-viewer/idc` mapped to `idc.html` and run `RIG_URL=<base>/ohif-niivue/ohif node e2e/idc.mjs`.
4. `sh scripts/pages.sh --push` replaces the `gh-pages` branch (one commit, deploy output only; work stays on `main`). Run `e2e/idc.mjs` on the live site.

## Imaging Data Commons (online)

`config/niivue4ohif.js` also defines data source `idc` (IDC's public DICOMweb proxy, IDC's own OHIF settings). The offline mirror stays the default.
- With `scripts/dev.sh`, the landing page `http://localhost:3100/` lists the [niivue.github.io/idc](https://niivue.github.io/idc/) examples (volumes and SEGs beside IDC's OHIF and SlicerRAD, slides beside Slim), takes any IDC study UID, and links both study lists (`/ohif/?datasources=ohif`, `/ohif/?datasources=idc`) and a local example study; OHIF's own picker is at `/ohif/datasources`; open a study from the row's "..." menu (Launch Workflow -> NiiVue Viewer). The proxy returns no modalities or instance counts, so those columns are empty/NaN.
- A study directly: `http://localhost:3100/ohif/niivue-viewer/idc?StudyInstanceUIDs=<uid>` (`/niivue-viewer/idc?...` on a root-served OHIF) (a viewer route takes the source from the path). Examples: CT + TotalSegmentator SEG `1.2.840.113654.2.55.187766322555605983451267194286230980878`; H&E slide `2.25.11321499043287739942958746184768363349`.
- Narrow a study with `&SeriesInstanceUIDs=<uid>,<uid>`; open a SEG over its image with `&initialSeriesInstanceUID=<SEG uid>` (a page loaded at `.../idc` skips the hydrate prompts, as IDC's OHIF does; set once per page load, so a study opened from the list still asks). A slide's optical paths, when stored in separate instances, are separate entries in the study panel.
- `node e2e/idc.mjs [n ...]` opens the landing page's examples live, one at a time (`n` is the row, from 0; `BROWSER=webkit` for WebKit; needs `scripts/dev.sh`). Online and quota'd: run it by hand, never in a gate.
- nv-ohif fetches IDC volume and SEG series from IDC's public S3 (SQL index lookup); slides tile over the proxy. The proxy is quota'd: interactive use only.
