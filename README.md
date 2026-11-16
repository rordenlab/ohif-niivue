# ohif-niivue

Local rig for evaluating NiiVue (`@niivue/nv-ohif`) as an OHIF viewport. It runs a real OHIF 3.14.0-beta.70 app (pinned `~/src/Viewers` commit `f4a15ef911`, as a generated worktree) with NiiVue modes as sibling routes to the cornerstone originals, against a fully offline DICOMweb mirror of OHIF's 7 public demos (6 studies). It measures parity per demo (`scorecard.md`) and drives core changes in mono/dcm2niix. State and decisions: `plan-niivue4ohif.md`.

## Prerequisites

- `~/src/Viewers` clone (contains commit `f4a15ef911`); override with `VIEWERS_REPO`.
- `~/src/mono-ohif` worktree of mono on `ohif/integration` (`git -C ~/src/mono worktree add ~/src/mono-ohif ohif/integration`); override with `MONO`.
- node, bun (mono builds/packs), pnpm 12.8.1 via `npx -y pnpm@12.8.1` (no global install).

## Quick start

```sh
node scripts/mirror.mjs mirror          # all studies -> data/ (resumable); `verify` re-hashes
node scripts/import.mjs <dicom dir>     # a local study (e.g. dcm_qa_ct Philips S21610, gantry tilt) -> data/
sh scripts/setup.sh                     # worktree viewers/, tarballs, patch, install (idempotent)
node scripts/serve.mjs &                # offline DICOMweb on 127.0.0.1:5050 (--record fetches misses)
(cd viewers/platform/app && APP_CONFIG=config/niivue4ohif.js npx -y pnpm@12.8.1 run dev)   # :3000
```

Demo URL pairs (UIDs from `scripts/studies.json`; D5 reuses D3's study). Prefix `http://localhost:3000`.

| Demo | Cornerstone | NiiVue |
|---|---|---|
| D1 SEG | `/viewer?StudyInstanceUIDs=$D1` (+ `/segmentation`) | `/niivue-viewer?...=$D1` (+ `/niivue-segmentation`) |
| D2 4D | `/dynamic-volume?...=$D2` | `/niivue-dynamic?...=$D2` |
| D3 tracking | `/viewer?...=$D3` | `/niivue-viewer?...=$D3` |
| D4 RTSTRUCT | `/viewer?...=$D4` | `/niivue-viewer?...=$D4` |
| D5 MPR+3D | `/viewer?...=$D3&hangingprotocolId=mprAnd3DVolumeViewport` | `/niivue-viewer?` same query |
| D6 TMTV | `/tmtv?...=$D6` | `/niivue-tmtv?...=$D6` |
| D7 microscopy | `/microscopy?...=$D7` | `/niivue-microscopy?...=$D7` |

`node -p "require('./scripts/studies.json').D1"` prints a UID.

## Iteration loop

1. Edit in `~/src/mono-ohif` (on an `ohif/<topic>` branch, merged into `ohif/integration`) and commit.
2. `sh scripts/repack.sh [pkgs]` (default `nv-ohif`; e.g. `niivue nv-ohif`). Refuses a dirty tree.
3. Restart the dev server.

Why: OHIF consumes packed tarballs, not symlinks (bundled duplicates break floating-ui). Each pack gets a fresh `+<sha>` name so pnpm reinstalls, and repack clears the rspack cache, which trusts package versions (unchanged by a repack). The dev server must restart to pick up either.

## Testing

`node e2e/open.mjs <name> <path>` opens one URL headless with all non-local requests blocked, writes `e2e/out/<name>.png` and a JSON line, exits 1 on console/page errors, HTTP >= 400 (except nv-ohif's expected RetrieveInstance 403), external requests, error overlays, or no load evidence (OHIF 404 page, no canvas, zero frames fetched). Env:

- `WAIT=ms` render wait after network idle (default 3000).
- `SERIES=<text>` double-click that thumbnail first.
- `ACTIONS='click x y; drag x1 y1 x2 y2; wheel x y N; key K; shot NAME'` page-px steps; `shot` saves `<name>-<NAME>.png`.

`sh e2e/baseline.sh` runs all 16 URLs (8 cs, 8 nv) -> `e2e/out/baseline.jsonl`, prints a summary and SHAs, exits 1 if any case has no result or a problem not matching its `KNOWN` pattern (only `cs-D2`: OHIF's own React `Fragment` warning; anything else on that route still fails).

`e2e/specs.sh [viewer] [niivue-viewer]` runs OHIF's **own Playwright specs** (`viewers/tests`, only those whose study is mirrored, 40 today) against the rig in each mode, with screenshots recorded (`OHIF_SCREENSHOTS=record`) rather than compared to cornerstone's pixels; their functional and numeric assertions still run. Results: `e2e/out/specs-<mode>.json/.log`, screenshots in `e2e/out/specs-results-<mode>/`; exits 1 on any failing spec or missing report. A pass proves the actions and assertions ran, not pixel parity (review the screenshots). Latest: cs 95/98, NiiVue 55/98 (see scorecard "OHIF spec oracle"). `SPECS="A.spec.ts B.spec.ts"` limits the run.

`node e2e/sheet.mjs` builds `e2e/out/index.html`: cornerstone left, NiiVue right.

## Layout

| Path | Role |
|---|---|
| `plan-niivue4ohif.md` | goal, decisions, gates, milestones, Status, sign-off queue |
| `scorecard.md` | per-demo parity rows with evidence |
| `audit_response.md` | audit findings and resolutions (R1-R3) |
| `scripts/` | `mirror`, `store`, `serve`, `setup`, `repack`, `patch-viewers`, `studies.json` |
| `config/niivue4ohif.js` | OHIF app config (local data source, modes) |
| `modes/` | NiiVue modes: `niivue-{viewer,segmentation,dynamic,tmtv,microscopy}` |
| `e2e/` | Playwright harness; output in `e2e/out/` |
| `data/` | mirror (`www/`, `manifest.jsonl`), logs, `rig-versions.txt`: Viewers SHA, mono source SHA, **installed** tarballs + sha1 (gitignored). `NIIVUE4OHIF_DATA=<dir>` points the mirror/server at another store (cold-cache tests) |
| `tarballs/` | packed mono packages (generated) |
| `viewers/` | generated Viewers worktree (gitignored) |
