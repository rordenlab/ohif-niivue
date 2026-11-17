// M9/M10 parity: the same scripted ROI and threshold on cornerstone and NiiVue.
// D6 (/tmtv vs /niivue-tmtv): RectangleROIStartEndThreshold, Max% (0.41) and
// Range (PT 2.5-100, CT -1024..1024): TMTV and TLG within 2%, labelmap Dice
// >= 0.98 matched by world position (D6-07/08/09).
// D2 (/dynamic-volume vs /niivue-dynamic): SUM/AVERAGE/SUBTRACT over frames
// 5..20, max voxel error < 1e-3 relative (zero rule: denominator floored at
// 1e-3 x max |reference|), matched by world position (D2-10); a box ROI (full
// range threshold) gives a time-activity curve whose per-frame mean is within
// 1% of OHIF's ROI Stats CSV Mean row, once both routes report the same PT
// units (D2-09/11). Cornerstone runs OHIF's own commands; NiiVue nv-ohif's.
// Prints JSON; exit 1 on any miss.  node e2e/quant.mjs [d6|d2]
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(new URL('../viewers/package.json', import.meta.url))
const { chromium } = require('@playwright/test')
const studies = require('../scripts/studies.json')
const GPU = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']
const D2_FRAMES = 9400
const RANGE = [5, 20]
const problems = []

async function open(route, uid) {
  const browser = await chromium.launch({ args: GPU })
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true })
  await page.addInitScript(() => {
    localStorage.setItem('shownTours', JSON.stringify(['basicViewerTour']))
    // Typed arrays out of the page as base64 (structured JSON would take minutes).
    window.__b64 = a => {
      const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength)
      let s = ''
      for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000))
      return btoa(s)
    }
    // A NiiVue pane's instance (the viewport's nvRef, via its React fiber).
    window.__nv = id => {
      const el = document.querySelector(`[data-viewportid="${id}"]`)
      for (const n of el ? [el, ...el.querySelectorAll('*')] : []) {
        const key = Object.keys(n).find(k => k.startsWith('__reactFiber$'))
        for (let f = n[key]; f; f = f.return)
          for (let h = f.memoizedState; h && typeof h === 'object' && 'next' in h; h = h.next)
            if (h.memoizedState?.current?.canvasToMM) return h.memoizedState.current
      }
    }
  })
  let frames = 0
  page.on('requestfinished', r => r.url().includes('/frames/') && frames++)
  page.on('pageerror', e => problems.push(`${route}: pageerror ${e.message.slice(0, 200)}`))
  await page.goto(`http://localhost:3000/${route}?StudyInstanceUIDs=${uid}`)
  return { browser, page, frames: () => frames }
}
// Name and text of the download `act` triggers.
async function downloaded(page, act, what) {
  try {
    const d = page.waitForEvent('download', { timeout: 120000 })
    await act()
    const dl = await d
    return { name: dl.suggestedFilename(), text: readFileSync(await dl.path(), 'utf8') }
  } catch (e) {
    problems.push(`${what}: no download (${e.message.split('\n')[0]})`)
  }
}
// Opens side panel tab `name` unless `sel` is already visible (OHIF's tab buttons).
async function showPanel(page, name, sel) {
  if (!(await page.locator(sel).isVisible())) await page.locator(`[data-cy="${name}-btn"]`).click({ timeout: 10000 }).catch(() => {})
}
// Relative error with the plan's zero rule: denominator floored at 1e-3 x `scale`.
const relErr = (got, ref, scale) => (got === ref ? 0 : Math.abs(got - ref) / Math.max(Math.abs(ref), 1e-3 * scale))
const decode = (b64, Type) => {
  const b = Buffer.from(b64, 'base64')
  return new Type(b.buffer, b.byteOffset, b.byteLength / Type.BYTES_PER_ELEMENT)
}
async function until(page, ok, ms, what) {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    if (await ok().catch(() => false)) return true
    await page.waitForTimeout(500)
  }
  problems.push(`${what}: not ready in ${ms / 1000} s`)
  return false
}
const nvLoaded = page =>
  page.evaluate(() => {
    const p = [...document.querySelectorAll('[data-viewportid]')]
    return p.length > 0 && p.every(e => e.dataset.loaded)
  })

// LPS world -> cornerstone voxel index on `g` ({dimensions, origin, spacing, direction}).
function worldToIndex(g) {
  const [nx, ny, nz] = g.dimensions
  const d = g.direction
  return p => {
    const v = [p[0] - g.origin[0], p[1] - g.origin[1], p[2] - g.origin[2]]
    const ijk = [0, 1, 2].map(a => Math.round((d[3 * a] * v[0] + d[3 * a + 1] * v[1] + d[3 * a + 2] * v[2]) / g.spacing[a]))
    const [i, j, k] = ijk
    return i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz ? -1 : i + j * nx + k * nx * ny
  }
}
// Each NiiVue RAS voxel (dims, row-major 3x4 RAS affine) as a cornerstone index.
function nvToCs(dims, affine, g) {
  const toIdx = worldToIndex(g)
  const [nx, ny, nz] = dims
  const out = new Int32Array(nx * ny * nz)
  let n = 0
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        const mm = [0, 1, 2].map(r => affine[4 * r] * x + affine[4 * r + 1] * y + affine[4 * r + 2] * z + affine[4 * r + 3])
        out[n++] = toIdx([-mm[0], -mm[1], mm[2]])
      }
  return out
}
const within = (a, b, tol) => Math.abs(a - b) <= tol * Math.abs(b)

// In-page (cornerstone): a RectangleROIStartEndThreshold annotation as the tool
// leaves it, selected, from LPS corners and start/end z (projection points
// recomputed as cornerstone's _computeProjectionPoints).
const CS_HELPERS = () => {
  window.__cs = () => window.extensionManager.getModuleEntry('@ohif/extension-cornerstone.utilityModule.common').exports.getCornerstoneLibraries()
  window.__addRoi = (roi, volume, element) => {
    const { cornerstoneTools: t } = window.__cs()
    const { points, startCoordinate: s, endCoordinate: e } = roi
    const step = volume.spacing[2]
    const dir = Math.sign(e - s)
    const projectionPoints = []
    for (let d = 0; d < Math.abs(e - s); d += step) projectionPoints.push(points.map(p => [p[0], p[1], s + dir * d]))
    const annotation = {
      highlighted: false,
      invalidated: false,
      metadata: {
        toolName: 'RectangleROIStartEndThreshold',
        viewPlaneNormal: [0, 0, -1],
        viewUp: [0, -1, 0],
        FrameOfReferenceUID: volume.metadata.FrameOfReferenceUID,
        referencedImageId: volume.imageIds[0],
        volumeId: volume.volumeId,
        spacingInNormal: step,
      },
      data: { label: '', startCoordinate: s, endCoordinate: e, handles: { points, activeHandleIndex: null, textBox: {} }, cachedStats: { projectionPoints } },
    }
    t.annotation.state.addAnnotation(annotation, element)
    t.annotation.selection.setAnnotationSelected(annotation.annotationUID, true)
    return annotation.annotationUID
  }
  // OHIF creates a PT labelmap as a stack and converts it to a volume once its
  // representation lands on a volume viewport (SegmentationService
  // handleVolumeViewport), after the create command resolves; the panel's Run
  // button comes later. The threshold commands read that volumeId.
  window.__labelmapVolume = async segmentationId => {
    const { cornerstoneTools: t } = window.__cs()
    const t0 = Date.now()
    while (!t.segmentation.state.getSegmentation(segmentationId)?.representationData?.Labelmap?.volumeId) {
      if (Date.now() - t0 > 60000) throw new Error(`labelmap ${segmentationId} has no volume after 60 s`)
      await new Promise(r => setTimeout(r, 250))
    }
  }
  window.__grid = v => ({ dimensions: [...v.dimensions], origin: [...v.origin], spacing: [...v.spacing], direction: [...v.direction] })
  window.__element = () => {
    const svc = window.services.cornerstoneViewportService
    for (const id of svc.getViewportIds()) {
      const el = svc.getCornerstoneViewport(id)?.element
      if (el) return el
    }
  }
}

// D6-11 / D2-08: OHIF's Brush, Eraser (and Threshold) toolbar buttons stroked
// across RAS `mm` on pane `id`, each into a new segment; label read back.
async function brush(page, id, mm, threshold) {
  const segment = v => page.evaluate(async v => (await window.commandsManager.runCommand('niivueTMTVStats'))?.segments.find(s => s.value === v) ?? null, v)
  const stroke = async tool => {
    const [x, y] = await page.evaluate(
      ({ id, mm }) => {
        const nv = window.__nv(id)
        nv.setCrosshairPos(mm)
        const p = nv.mmToCanvas(mm)
        const r = nv.canvas.getBoundingClientRect()
        const dpr = nv.canvas.width / r.width
        return [r.left + p.x / dpr, r.top + p.y / dpr]
      },
      { id, mm }
    )
    await page.waitForTimeout(500)
    await page.locator('[data-cy="NvSegmentationTools-split-button-secondary"]').click({ timeout: 10000 })
    await page.locator(`[data-cy="${tool}"]`).click({ timeout: 10000 })
    await page.mouse.move(x - 15, y)
    await page.mouse.down()
    await page.mouse.move(x + 15, y, { steps: 10 })
    await page.mouse.up()
    await page.waitForTimeout(1500)
  }
  const out = {}
  const where = `${id} brush`
  const v = await page.evaluate(() => window.commandsManager.runCommand('niivueAddSegment', {}))
  await stroke('NvBrush')
  out.brush = await segment(v)
  if (!out.brush?.count) problems.push(`${where}: Brush painted nothing in segment ${v}`)
  await stroke('NvEraser')
  out.eraser = await segment(v)
  if (!((out.eraser?.count ?? 0) < (out.brush?.count ?? 0))) problems.push(`${where}: Eraser left ${out.eraser?.count} of ${out.brush?.count} voxels`)
  if (threshold) {
    const t = await page.evaluate(() => window.commandsManager.runCommand('niivueAddSegment', {}))
    await stroke('NvThreshold')
    out.threshold = await segment(t)
    const s = out.threshold
    if (!s?.count) problems.push(`${where}: Threshold brush painted nothing`)
    else if (s.min < 2.5 || s.max > 50) problems.push(`${where}: Threshold brush kept SUV ${s.min}..${s.max}, outside 2.5..50`)
  }
  return out
}

const CONFIGS = [
  { strategy: 'roi_stat', weight: 0.41 },
  { strategy: 'range', ptLower: 2.5, ptUpper: 100, ctLower: -1024, ctUpper: 1024 },
]

// OHIF's TMTV CSV (createAndDownloadTMTVReport): segment 1's row by column
// name (cs carries more stats columns), the Patient ID / Study Date lines and
// the Total rows. Numbers within 2%, identifiers exact; id/label differ by design.
function compareTmtvCsv(what, cs, nv) {
  const parse = text => {
    const lines = text.split('\n')
    const head = lines[0].split(','), row = lines[1].split(',')
    const pick = k => lines.find(l => l.startsWith(k))?.split(',')
    return { head, col: Object.fromEntries(head.map((h, i) => [h, row[i]])), pick }
  }
  if (!cs?.text || !nv?.text) return problems.push(`${what}: missing (cs ${!!cs?.text}, nv ${!!nv?.text})`)
  const a = parse(cs.text), b = parse(nv.text)
  const out = { names: [cs.name, nv.name], csOnly: a.head.filter(h => !b.head.includes(h)), values: {} }
  const nvOnly = b.head.filter(h => !a.head.includes(h))
  if (nvOnly.length) problems.push(`${what}: columns not in cornerstone's: ${nvOnly}`)
  for (const k of b.head.filter(h => a.head.includes(h) && !['id', 'label'].includes(h))) {
    const [x, y] = [a.col[k], b.col[k]]
    out.values[k] = [x, y]
    const numeric = x !== '' && !Number.isNaN(Number(x)) && !/UID$/.test(k)
    if (numeric ? !within(Number(y), Number(x), 0.02) : x !== y) problems.push(`${what}: ${k} nv ${y} vs cs ${x}`)
  }
  for (const k of ['Patient ID', 'Study Date']) if (a.pick(k)?.join() !== b.pick(k)?.join()) problems.push(`${what}: '${k}' line nv ${b.pick(k)} vs cs ${a.pick(k)}`)
  for (const k of ['Total Metabolic Tumor Volume', 'Total Lesion Glycolysis']) {
    const [x, y] = [a.pick(k), b.pick(k)]
    out.values[k] = [x?.[2], y?.[2]]
    if (!x || !y || x[1] !== y[1] || !within(Number(y[2]), Number(x[2]), 0.02)) problems.push(`${what}: '${k}' nv ${y} vs cs ${x}`)
  }
  return out
}

async function d6() {
  const uid = studies.D6
  const res = { cs: [], nv: [] }
  // Cornerstone /tmtv.
  {
    const { browser, page } = await open('tmtv', uid)
    await page.evaluate(CS_HELPERS)
    const pt = async () =>
      page.evaluate(() => {
        const { cornerstone: cs } = window.__cs()
        const m = window.services.hangingProtocolService.getMatchDetails().displaySetMatchDetails.get('ptDisplaySet')
        const ds = window.services.displaySetService.getDisplaySetByUID(m.displaySetInstanceUID)
        const v = cs.cache.getVolumeContainingImageId(ds.imageIds[0])?.volume
        return !!v && v.voxelManager.getCompleteScalarDataArray().some(x => x > 0)
      })
    if (await until(page, pt, 300000, 'cs D6 PT volume')) {
      await page.waitForTimeout(3000)
      res.roi = await page.evaluate(() => {
        // ROI: 17x17 voxels x 9.5 slices around the hottest voxel, corners on voxel centres.
        const { cornerstone: cs } = window.__cs()
        const m = window.services.hangingProtocolService.getMatchDetails().displaySetMatchDetails.get('ptDisplaySet')
        const ds = window.services.displaySetService.getDisplaySetByUID(m.displaySetInstanceUID)
        const v = cs.cache.getVolumeContainingImageId(ds.imageIds[0]).volume
        const data = v.voxelManager.getCompleteScalarDataArray()
        let hot = 0
        for (let i = 1; i < data.length; i++) if (data[i] > data[hot]) hot = i
        const [nx, ny] = v.dimensions
        const ijk = [hot % nx, Math.floor(hot / nx) % ny, Math.floor(hot / (nx * ny))]
        const w = (di, dj, dk) => [...v.imageData.indexToWorld([ijk[0] + di, ijk[1] + dj, ijk[2] + dk])]
        const z0 = w(0, 0, -4)[2]
        const sz = w(0, 0, 1)[2] - w(0, 0, 0)[2]
        const points = [w(-8, -8, -4), w(8, -8, -4), w(-8, 8, -4), w(8, 8, -4)].map(p => [p[0], p[1], z0])
        return { points, startCoordinate: z0, endCoordinate: z0 + 9.5 * sz, grid: window.__grid(v), hot: ijk }
      })
      for (const config of CONFIGS) {
        res.cs.push(
          await page.evaluate(
            async ({ roi, config }) => {
              const { cornerstone: cs, cornerstoneTools: t } = window.__cs()
              const cm = window.commandsManager
              const svc = window.services.segmentationService
              t.annotation.state.removeAllAnnotations()
              for (const s of svc.getSegmentations()) svc.remove(s.segmentationId)
              const segmentationId = await cm.runCommand('createNewLabelmapFromPT', { label: 'Segmentation 1' })
              await window.__labelmapVolume(segmentationId)
              const m = window.services.hangingProtocolService.getMatchDetails().displaySetMatchDetails.get('ptDisplaySet')
              const ds = window.services.displaySetService.getDisplaySetByUID(m.displaySetInstanceUID)
              const v = cs.cache.getVolumeContainingImageId(ds.imageIds[0]).volume
              window.__addRoi(roi, v, window.__element())
              await cm.runCommand('thresholdSegmentationByRectangleROITool', { segmentationId, config, segmentIndex: 1 })
              const stats = await cm.runCommand('calculateTMTV', { segmentations: svc.getSegmentations() })
              // Segment stats (peakValue = SUVpeak, the CSV's columns) land from a 1 s debounced handler.
              const t0 = Date.now()
              let named
              while (!(named = svc.getSegmentation(segmentationId)?.segments[1]?.cachedStats?.namedStats)?.lesionGlycolysis) {
                if (Date.now() - t0 > 60000) throw new Error('cs segment stats missing after 60 s')
                await new Promise(r => setTimeout(r, 250))
              }
              const lm = t.utilities.segmentation.getOrCreateSegmentationVolume(segmentationId)
              const lab = lm.voxelManager.getCompleteScalarDataArray()
              const idx = []
              for (let i = 0; i < lab.length; i++) if (lab[i] === 1) idx.push(i)
              return { tmtv: stats.tmtv, tlg: stats.tlg, peak: named.peakValue?.value, idx: window.__b64(Int32Array.from(idx)), grid: window.__grid(lm) }
            },
            { roi: res.roi, config }
          )
        )
        // As the TMTV panel's CSV button (PanelROIThresholdExport).
        res.cs.at(-1).csv = await downloaded(page, () =>
          page.evaluate(tmtv => window.commandsManager.runCommand('exportTMTVReportCSV', { segmentations: window.services.segmentationService.getSegmentations(), tmtv, config: {} }), res.cs.at(-1).tmtv),
          `cs D6 ${config.strategy} TMTV CSV`
        )
      }
    }
    await browser.close()
  }
  // NiiVue /niivue-tmtv.
  if (res.roi) {
    const { browser, page } = await open('niivue-tmtv', uid)
    if (await until(page, () => nvLoaded(page), 300000, 'nv D6 panes')) {
      await page.waitForTimeout(3000)
      for (const config of CONFIGS) {
        res.nv.push(
          await page.evaluate(
            async ({ roi, config }) => {
              const cm = window.commandsManager
              const r = await cm.runCommand('niivueROIThreshold', { ...config, segmentIndex: 1, roi })
              const lm = await cm.runCommand('niivueGetLabelmap')
              const peak = r?.segments.find(s => s.value === 1)?.peak
              return r && lm && { tmtv: r.tmtv, tlg: r.tlg, peak, count: r.count, label: window.__b64(lm.label), dims: lm.dims, affine: lm.affine }
            },
            { roi: { points: res.roi.points, startCoordinate: res.roi.startCoordinate, endCoordinate: res.roi.endCoordinate }, config }
          )
        )
        await showPanel(page, 'tmtv', '[data-cy="exportTmtvCsvReport"]')
        res.nv.at(-1).csv = await downloaded(page, () => page.locator('[data-cy="exportTmtvCsvReport"]').click({ timeout: 10000 }), `nv D6 ${config.strategy} TMTV CSV`)
      }
      // D6-11 through the toolbar on ptAXIAL, across the hottest voxel; OHIF's default threshold-brush range.
      const [x, y] = res.roi.points.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4], [0, 0])
      const hot = [-x, -y, res.roi.startCoordinate + (4 * (res.roi.endCoordinate - res.roi.startCoordinate)) / 9.5]
      await page.evaluate(() => window.commandsManager.runCommand('niivueSetThresholdRange', { range: [2.5, 50] }))
      res.brush = await brush(page, 'ptAXIAL', hot, true).catch(e => problems.push(`ptAXIAL brush: ${e.message.split('\n')[0]}`))
    }
    await browser.close()
  }
  // Compare.
  const summary = []
  CONFIGS.forEach((config, k) => {
    const cs = res.cs[k], nv = res.nv[k]
    if (!cs || !nv) return problems.push(`D6 ${config.strategy}: missing result (cs ${!!cs}, nv ${!!nv})`)
    const A = new Set(decode(cs.idx, Int32Array))
    const map = nvToCs(nv.dims, nv.affine, cs.grid)
    const label = decode(nv.label, Uint8Array)
    let nB = 0, both = 0, outside = 0
    for (let i = 0; i < label.length; i++) {
      if (label[i] !== 1) continue
      nB++
      if (map[i] < 0) outside++
      else if (A.has(map[i])) both++
    }
    const dice = A.size + nB ? (2 * both) / (A.size + nB) : 1
    const row = { strategy: config.strategy, cs: { tmtv: cs.tmtv, tlg: cs.tlg, peak: cs.peak, voxels: A.size }, nv: { tmtv: nv.tmtv, tlg: nv.tlg, peak: nv.peak, voxels: nB }, dice, nvOutsideCsGrid: outside }
    if (!within(nv.peak, cs.peak, 0.02)) problems.push(`D6 ${config.strategy}: SUVpeak nv ${nv.peak} vs cs ${cs.peak} (> 2%)`)
    row.csv = compareTmtvCsv(`D6 ${config.strategy} CSV`, cs.csv, nv.csv)
    summary.push(row)
    if (!A.size) problems.push(`D6 ${config.strategy}: cornerstone labelmap empty`)
    if (!within(nv.tmtv, cs.tmtv, 0.02)) problems.push(`D6 ${config.strategy}: TMTV nv ${nv.tmtv} vs cs ${cs.tmtv} (> 2%)`)
    if (!within(nv.tlg, cs.tlg, 0.02)) problems.push(`D6 ${config.strategy}: TLG nv ${nv.tlg} vs cs ${cs.tlg} (> 2%)`)
    if (!(dice >= 0.98)) problems.push(`D6 ${config.strategy}: Dice ${dice.toFixed(4)} < 0.98`)
  })
  return { roi: res.roi && { ...res.roi, grid: undefined }, results: summary, brush: res.brush }
}

// OHIF's ROI Stats CSV: Mean / Standard Deviation / Min / Max -> per-frame numbers.
const roiStatsRows = (text = '') =>
  Object.fromEntries(
    text
      .split('\n')
      .filter(l => /^(Mean|Standard Deviation|Min|Max),/.test(l))
      .map(l => [l.split(',')[0], l.split(',').slice(2).map(Number)])
  )
// OHIF's Time Data CSV: voxel id (i_j_k) -> per-frame numbers.
const timeDataRows = (text = '') =>
  new Map(
    text
      .split('\n')
      .filter(l => /^\d+_\d+_\d+,/.test(l))
      .map(l => [l.split(',')[0], l.split(',').slice(2).map(Number)])
  )
// Worst per-value error of `got` vs `ref` rows (zero rule scaled by the largest |ref|).
function worstRow(got, ref) {
  let scale = 0
  for (const r of ref) for (const v of r) scale = Math.max(scale, Math.abs(v))
  let worst = 0
  got.forEach((r, k) => {
    if (r.length !== ref[k].length) worst = Infinity
    r.forEach((v, t) => (worst = Math.max(worst, relErr(v, ref[k][t], scale))))
  })
  return worst
}

// PT units a route reports: cornerstone's dynamic volume scaling; NiiVue's
// rule (nv-ohif suv.ts: BQML, ATTN+DECY corrected -> SUVbw).
async function d2() {
  const uid = studies.D2
  const res = {}
  const OPS = [
    ['SUM', RANGE],
    ['AVERAGE', RANGE],
    ['SUBTRACT', RANGE],
  ]
  // Cornerstone /dynamic-volume.
  {
    const { browser, page, frames } = await open('dynamic-volume', uid)
    await page.evaluate(CS_HELPERS)
    if (await until(page, async () => frames() >= D2_FRAMES, 900000, 'cs D2 frames')) {
      await page.waitForTimeout(5000)
      res.cs = await page.evaluate(
        async ({ OPS }) => {
          const { cornerstone: cs, cornerstoneTools: t } = window.__cs()
          const { cineService } = window.services
          cineService.setIsCineEnabled(false)
          const dv = cs.cache.getVolumes().find(v => v.isDynamicVolume?.())
          const computed = {}
          for (const [op, [a, b]] of OPS) {
            const groups = op === 'SUBTRACT' ? [a, b] : Array.from({ length: b - a + 1 }, (_, i) => a + i)
            computed[op] = window.__b64(t.utilities.dynamicVolume.generateImageFromTimeData(dv, op, { dimensionGroupNumbers: groups }))
          }
          return {
            grid: window.__grid(dv),
            units: dv.scaling?.PT?.suvbw ? 'SUV' : (dv.metadata?.Units ?? 'BQML'),
            frames: dv.numDimensionGroups,
            computed,
          }
        },
        { OPS }
      )
      // Step 3, a box ROI around the volume centre, full-range threshold.
      await page.evaluate(() => window.services.workflowStepsService.setActiveWorkflowStep('roiQuantification'))
      await page.waitForTimeout(15000)
      res.roi = await page.evaluate(() => {
        const { cornerstone: cs } = window.__cs()
        const dv = cs.cache.getVolumes().find(v => v.isDynamicVolume?.())
        const c = dv.dimensions.map(d => Math.floor(d / 2))
        const w = (di, dj, dk) => [...dv.imageData.indexToWorld([c[0] + di, c[1] + dj, c[2] + dk])]
        const z0 = w(0, 0, -4)[2]
        const sz = w(0, 0, 1)[2] - w(0, 0, 0)[2]
        const points = [w(-5, -5, -4), w(5, -5, -4), w(-5, 5, -4), w(5, 5, -4)].map(p => [p[0], p[1], z0])
        return { points, startCoordinate: z0, endCoordinate: z0 + 9.5 * sz }
      })
      const config = { strategy: 'range', ptLower: -1e30, ptUpper: 1e30, ctLower: -1e30, ctUpper: 1e30 }
      res.cs.tac = await page.evaluate(
        async ({ roi, config }) => {
          const { cornerstone: cs } = window.__cs()
          const cm = window.commandsManager
          const svc = window.services.segmentationService
          const segmentationId = await cm.runCommand('createNewLabelMapForDynamicVolume', { label: 'Segmentation 1' })
          await window.__labelmapVolume(segmentationId)
          const dv = cs.cache.getVolumes().find(v => v.isDynamicVolume?.())
          window.__addRoi(roi, dv, window.__element())
          await cm.runCommand('thresholdSegmentationByRectangleROITool', { segmentationId, config, segmentIndex: 1 })
          return { segmentationId }
        },
        { roi: res.roi, config }
      )
      // DynamicExport's two buttons.
      const exportCsv = summaryStats => () =>
        page.evaluate(summaryStats => window.commandsManager.runCommand('exportTimeReportCSV', { segmentations: window.services.segmentationService.getSegmentations(), summaryStats }), summaryStats)
      res.cs.roiStats = await downloaded(page, exportCsv(true), 'cs D2 ROI Stats CSV')
      res.cs.timeData = await downloaded(page, exportCsv(false), 'cs D2 Time Data CSV')
      res.cs.tac.mean = roiStatsRows(res.cs.roiStats?.text).Mean ?? null
    }
    await browser.close()
  }
  // NiiVue /niivue-dynamic.
  if (res.cs) {
    const { browser, page } = await open('niivue-dynamic', uid)
    const ready = async () => (await nvLoaded(page)) && page.evaluate(() => !!document.querySelector('[data-frames]'))
    if (await until(page, ready, 900000, 'nv D2 panes')) {
      await page.waitForTimeout(5000)
      res.nv = await page.evaluate(
        async ({ OPS, roi }) => {
          const cm = window.commandsManager
          const { cineService, viewportGridService, displaySetService } = window.services
          for (const id of viewportGridService.getState().viewports.keys()) cineService.setCine({ id, isPlaying: false })
          const pt = displaySetService.getActiveDisplaySets().find(d => d.Modality === 'PT')
          const i = pt?.instances?.[0] ?? {}
          const corrected = [i.CorrectedImage].flat().join('\\').split('\\')
          const units = i.Units === 'BQML' && corrected.includes('ATTN') && corrected.includes('DECY') ? 'SUV' : (i.Units ?? 'BQML')
          const computed = {}
          let grid
          for (const [operation, [start, end]] of OPS) {
            const r = await cm.runCommand('niivueComputeVolume', { operation, start, end, show: false })
            if (!r) return { units, error: 'niivueComputeVolume returned nothing' }
            computed[operation] = window.__b64(r.data)
            grid = { dims: r.dims, affine: r.affine }
          }
          await cm.runCommand('niivueROIThreshold', { strategy: 'range', ptLower: -1e30, ptUpper: 1e30, ctLower: -1e30, ctUpper: 1e30, segmentIndex: 1, roi })
          const tac = await cm.runCommand('niivueTimeActivity')
          return { units, computed, grid, tac: tac?.curves.find(c => c.value === 1) }
        },
        { OPS, roi: res.roi }
      )
    }
    await browser.close()
  }
  // Compare.
  const out = { units: { cs: res.cs?.units, nv: res.nv?.units }, computed: {}, tac: null }
  if (!res.cs || !res.nv) {
    problems.push(`D2: missing result (cs ${!!res.cs}, nv ${!!res.nv})`)
    return out
  }
  if (res.nv.error) problems.push(`D2 nv: ${res.nv.error}`)
  if (res.cs.units !== res.nv.units) problems.push(`D2: PT units cs ${res.cs.units} vs nv ${res.nv.units}; values not comparable`)
  if (res.nv.grid) {
    const map = nvToCs(res.nv.grid.dims, res.nv.grid.affine, res.cs.grid)
    for (const [op] of OPS) {
      const ref = decode(res.cs.computed[op], Float32Array)
      const got = decode(res.nv.computed[op], Float32Array)
      let maxRef = 0
      for (const v of ref) maxRef = Math.max(maxRef, Math.abs(v))
      const floor = 1e-3 * maxRef
      let worst = 0, at = -1, unmatched = 0
      const seen = new Uint8Array(ref.length)
      for (let i = 0; i < got.length; i++) {
        const j = map[i]
        if (j < 0 || seen[j]) {
          unmatched++
          continue
        }
        seen[j] = 1
        const e = Math.abs(got[i] - ref[j]) / Math.max(Math.abs(ref[j]), floor)
        if (e > worst) (worst = e), (at = j)
      }
      const missed = ref.length - seen.reduce((s, x) => s + x, 0)
      out.computed[op] = { maxRelError: worst, atIndex: at, absFloor: floor, unmatchedNv: unmatched, unmatchedCs: missed }
      if (unmatched || missed) problems.push(`D2 ${op}: grids differ (${unmatched} nv / ${missed} cs voxels unmatched)`)
      if (!(worst < 1e-3)) problems.push(`D2 ${op}: max voxel error ${worst} >= 1e-3 rel`)
    }
  }
  const a = res.cs.tac?.mean, b = res.nv.tac?.mean
  out.tac = { csMean: a, nvMean: b, nvVoxels: res.nv.tac?.count }
  if (!a?.length || !b?.length) problems.push('D2: TAC missing (cs ROI Stats Mean row or nv curve)')
  else {
    if (a.length !== b.length) problems.push(`D2: TAC frames cs ${a.length} vs nv ${b.length}`)
    // Pre-injection frames are 0 on both: an exact match, not 0/0.
    const worst = Math.max(...a.map((v, t) => (b[t] === v ? 0 : Math.abs((b[t] ?? Number.NaN) - v) / Math.abs(v))))
    out.tac.maxRelError = worst
    if (!(worst <= 0.01)) problems.push(`D2: TAC mean max error ${worst} > 1%`)
  }
  return out
}

const which = process.argv[2]
const summary = {}
if (which !== 'd2') summary.d6 = await d6()
if (which !== 'd6') summary.d2 = await d2()
console.log(JSON.stringify({ ...summary, problems }, null, 1))
process.exitCode = problems.length ? 1 : 0
