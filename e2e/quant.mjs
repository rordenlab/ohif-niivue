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
// D6-12 (d6save): TMTV panel SEG/RTSS saves, private server, reload counts.
// Prints JSON; exit 1 on any miss.  node e2e/quant.mjs [d6|d2|d6save]
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(new URL('../viewers/package.json', import.meta.url))
const { chromium } = require('@playwright/test')
const studies = require('../scripts/studies.json')
const GPU = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']
const D2_FRAMES = 9400
const RANGE = [5, 20]
const D2_TIMEPOINTS = 40
const OUT = new URL('out/', import.meta.url).pathname
const problems = []

async function open(route, uid, port) {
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
  // A private serve.mjs (d6save): the page's :5050 requests go there.
  if (port) await page.route('http://localhost:5050/**', r => r.continue({ url: r.request().url().replace(':5050/', `:${port}/`) }))
  await page.goto(`${process.env.RIG_URL ?? 'http://localhost:3000'}/${route}?StudyInstanceUIDs=${uid}`)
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
    problems.push(`${what}: no download (${e.message.replace(/\u001b\[\d+m/g, '').split('\n').slice(0, 12).join(' ')})`)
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

// Centre of a scripted ROI (corners LPS, hottest/centre voxel 4 slices above start) in RAS mm.
function roiCentre(roi) {
  const [x, y] = roi.points.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4], [0, 0])
  return [-x, -y, roi.startCoordinate + (4 * (roi.endCoordinate - roi.startCoordinate)) / 9.5]
}

// D2-10 4D/Computed toggle: ptAxial's crosshair readout (3 significant digits)
// on the paused frame, after the panel's SUM (default range 1..40: the voxel's
// sum from niivueComputeVolume), and back after its 4D button; read right after
// each click and again after a crosshair move.
async function toggle(page) {
  const pane = page.locator('[data-viewportid="ptAxial"]')
  const panel = page.locator('[data-cy="niivue-dynamic-volume-panel"]')
  const button4D = panel.locator('[data-cy="niivue-4d-dynamic"]')
  const read = async () => Number((await pane.locator('[data-cy="niivue-crosshair-value"]').innerText()).replace(/^Value:\s*~?/, '').split(' ')[0])
  const box = await pane.boundingBox()
  // The readout follows the crosshair (locationChange): a slice scroll there and back refreshes it.
  const click = async () => {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    for (const dy of [100, -100]) {
      await page.mouse.wheel(0, dy)
      await page.waitForTimeout(500)
    }
  }
  await click()
  const out = { frame: await read() }
  out.expectedSum = await page.evaluate(async () => {
    const r = await window.commandsManager.runCommand('niivueComputeVolume', { operation: 'SUM', start: 1, end: 40, show: false })
    const mm = window.__nv('ptAxial').getCrosshairPos()
    const A = r.affine
    const m = [0, 1, 2].map(i => [A[4 * i], A[4 * i + 1], A[4 * i + 2]])
    const b = [0, 1, 2].map(i => mm[i] - A[4 * i + 3])
    const det = M => M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0])
    const [i, j, k] = [0, 1, 2].map(c => Math.round(det(m.map((row, r) => row.map((e, q) => (q === c ? b[r] : e)))) / det(m)))
    const [nx, ny] = r.dims
    return r.data[i + j * nx + k * nx * ny]
  })
  await panel.locator('[data-cy="niivue-4d-compute"] button', { hasText: 'SUM' }).click({ timeout: 10000 })
  await page.waitForTimeout(2000)
  out.sumNoMove = await read()
  await click()
  out.sum = await read()
  out.button4D = await button4D.isVisible()
  await button4D.click({ timeout: 10000 })
  await page.waitForTimeout(2000)
  out.backNoMove = await read()
  await click()
  out.back = await read()
  out.button4DAfter = await button4D.isVisible()
  const shown = (v, ref) => Math.abs(v - ref) <= 0.006 * Math.abs(ref)
  if (!shown(out.sumNoMove, out.expectedSum)) problems.push(`D2 toggle: readout ${out.sumNoMove} right after SUM, voxel sum ${out.expectedSum} (stale until the crosshair moves)`)
  if (out.backNoMove !== out.frame) problems.push(`D2 toggle: readout ${out.backNoMove} right after 4D, frame ${out.frame}`)
  if (!shown(out.sum, out.expectedSum)) problems.push(`D2 toggle: SUM shows ${out.sum}, voxel sum ${out.expectedSum}`)
  if (shown(out.sum, out.frame)) problems.push(`D2 toggle: SUM ${out.sum} indistinguishable from frame ${out.frame}`)
  if (out.back !== out.frame) problems.push(`D2 toggle: 4D shows ${out.back}, frame was ${out.frame}`)
  if (!out.button4D || out.button4DAfter) problems.push(`D2 toggle: 4D button visible ${out.button4D} on SUM, ${out.button4DAfter} after`)
  return out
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
    // The list item (the primary button repeats the active tool's data-cy); the list may still be open.
    const listed = await page.locator(['NvRectangleROIStartEndThreshold', 'NvBrush', 'NvEraser', 'NvThreshold'].map(t => `[data-cy="${t}"]:visible`).join()).count()
    if (listed < 4) await page.locator('[data-cy="NvSegmentationTools-split-button-secondary"]').click({ timeout: 10000 })
    const t1 = Date.now()
    await page.locator(`[data-cy="${tool}"]`).last().click({ timeout: 120000 })
    out.clickMs[tool] = Date.now() - t1
    await page.mouse.move(x - 15, y)
    await page.mouse.down()
    await page.mouse.move(x + 15, y, { steps: 10 })
    await page.mouse.up()
    // Main-thread time the stroke costs (label pull + stats): the page answers once it is done.
    const t0 = Date.now()
    await page.evaluate(() => new Promise(r => requestAnimationFrame(r)))
    out.busyMs[tool] = Date.now() - t0
    await page.waitForTimeout(1500)
  }
  const out = { busyMs: {}, clickMs: {} }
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
  // Declared (mono 186480b7): NiiVue's total TLG is mL x SUV, as both panels;
  // cornerstone's CSV sums mm3 x SUV, 1000x its own panel total.
  const scale = { 'Total Lesion Glycolysis': 1000 }
  for (const k of ['Total Metabolic Tumor Volume', 'Total Lesion Glycolysis']) {
    const [x, y] = [a.pick(k), b.pick(k)]
    out.values[k] = [x?.[2], y?.[2]]
    if (!x || !y || x[1] !== y[1] || !within(Number(y[2]) * (scale[k] ?? 1), Number(x[2]), 0.02)) problems.push(`${what}: '${k}' nv ${y} vs cs ${x}`)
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
      // D6-11 through the toolbar on ptAXIAL, across the hottest voxel; the threshold brush keeps its range (OHIF's default 2.5-50; no UI for it here).
      res.brush = await brush(page, 'ptAXIAL', roiCentre(res.roi), true).catch(e => problems.push(`ptAXIAL brush: ${e.message.replace(/\u001b\[\d+m/g, '').split('\n').slice(0, 12).join(' ')}`))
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
      res.nv.toggle = await toggle(page).catch(e => problems.push(`D2 toggle: ${e.message.replace(/\u001b\[\d+m/g, '').split('\n').slice(0, 12).join(' ')}`))
      // Step 3 (D2-08/11): the label on every fusion pane, Brush/Eraser, the ROI panel's CSV buttons.
      await page.evaluate(() => window.services.workflowStepsService.setActiveWorkflowStep('roiQuantification'))
      await page.waitForTimeout(3000)
      await until(page, () => nvLoaded(page), 120000, 'nv D2 step 3 panes')
      await page.waitForTimeout(2000)
      res.nv.labelPanes = await page.evaluate(() =>
        Object.fromEntries(
          [...document.querySelectorAll('[data-viewportid]')].map(e => {
            const img = window.__nv(e.dataset.viewportid)?.drawingVolume?.img
            return [e.dataset.viewportid, img ? img.reduce((n, v) => n + (v === 1), 0) : null]
          })
        )
      )
      const step3 = Object.keys(res.nv.labelPanes)
      if (step3.sort().join() !== 'fusionAxial,fusionCoronal,fusionSagittal') problems.push(`D2 step 3 panes ${step3}`)
      for (const [id, n] of Object.entries(res.nv.labelPanes)) if (!n) problems.push(`D2 step 3: ${id} shows no segment 1 label thresholded in step 1 (re-hung pane)`)
      // The ROI threshold run in step 3 (where OHIF's panel and tools are) reaches every fusion pane.
      await page.evaluate(roi => window.commandsManager.runCommand('niivueROIThreshold', { strategy: 'range', ptLower: -1e30, ptUpper: 1e30, ctLower: -1e30, ctUpper: 1e30, segmentIndex: 1, roi }), res.roi)
      await page.waitForTimeout(2000)
      res.nv.labelPanesStep3 = await page.evaluate(ids => Object.fromEntries(ids.map(id => [id, window.__nv(id)?.drawingVolume?.img?.reduce((n, v) => n + (v === 1), 0) ?? null])), step3)
      for (const [id, n] of Object.entries(res.nv.labelPanesStep3)) if (!n) problems.push(`D2 step 3: ${id} shows no label after a step-3 ROI threshold`)
      await page.screenshot({ path: `${OUT}nv-D2-step3.png` })
      await showPanel(page, 'roi-quantification', '[data-cy="niivue-roi-panel"]')
      const roiPanel = page.locator('[data-cy="niivue-roi-panel"]')
      res.nv.timeData = await downloaded(page, () => roiPanel.getByRole('button', { name: 'Time Data' }).click({ timeout: 10000 }), 'nv D2 Time Data CSV')
      res.nv.roiStats = await downloaded(page, () => roiPanel.getByRole('button', { name: 'ROI Stats' }).click({ timeout: 10000 }), 'nv D2 ROI Stats CSV')
      res.nv.labelGrid = await page.evaluate(async () => {
        const lm = await window.commandsManager.runCommand('niivueGetLabelmap')
        return lm && { dims: lm.dims, affine: lm.affine }
      })
      res.nv.brush = await brush(page, 'fusionAxial', roiCentre(res.roi), false).catch(async e => (await page.screenshot({ path: `${OUT}nv-D2-brush-fail.png` }), 0) || problems.push(`fusionAxial brush: ${e.message.replace(/\u001b\[\d+m/g, '').split('\n').slice(0, 12).join(' ')}`))
      // Step 4 (D2-09): OHIF's chart pane with one series per segment = nv-ohif's TAC.
      await page.evaluate(() => window.services.workflowStepsService.setActiveWorkflowStep('kineticAnalysis'))
      // The chart pane (LineChartViewport) carries no data-viewportid: the svg outside every pane.
      const chartSvg = () => [...document.querySelectorAll('svg')].find(s => !s.closest('[data-viewportid]') && s.getBoundingClientRect().height > 200)
      await until(page, () => page.evaluate(`!!(${chartSvg})()?.querySelector('path')`), 60000, 'nv D2 step 4 chart')
      await page.waitForTimeout(3000)
      res.nv.chart = await page.evaluate(async chartSvg => {
        const tac = await window.commandsManager.runCommand('niivueTimeActivity')
        const ds = window.services.displaySetService.getActiveDisplaySets().filter(d => d.Modality === 'CHT').at(-1)
        const pane = eval(`(${chartSvg})`)()?.parentElement
        return {
          panes: [...document.querySelectorAll('[data-viewportid]')].map(e => e.dataset.viewportid).sort(),
          tac,
          series: ds?.instance?.chartData?.series ?? [],
          pathPoints: [...(pane?.querySelectorAll('path') ?? [])].map(p => (p.getAttribute('d') ?? '').split(/[ML]/).length - 1),
          text: pane?.innerText ?? pane?.textContent ?? '',
        }
      }, chartSvg.toString())
      await page.screenshot({ path: `${OUT}nv-D2-step4.png` })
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
  // D2-11 CSVs: ROI Stats rows and Time Data voxels (matched by world position) vs cornerstone's.
  const csStats = roiStatsRows(res.cs.roiStats?.text), nvStats = roiStatsRows(res.nv.roiStats?.text)
  const rows = ['Mean', 'Standard Deviation', 'Min', 'Max']
  out.roiStatsCsv = { names: [res.cs.roiStats?.name, res.nv.roiStats?.name] }
  for (const r of rows) {
    if (!csStats[r]?.length || !nvStats[r]?.length) {
      problems.push(`D2 ROI Stats CSV: ${r} row missing (cs ${!!csStats[r]}, nv ${!!nvStats[r]})`)
      continue
    }
    out.roiStatsCsv[r] = worstRow([nvStats[r]], [csStats[r]])
    if (!(out.roiStatsCsv[r] <= 0.01)) problems.push(`D2 ROI Stats CSV: ${r} max error ${out.roiStatsCsv[r]} > 1%`)
  }
  const csTime = timeDataRows(res.cs.timeData?.text), nvTime = timeDataRows(res.nv.timeData?.text)
  out.timeDataCsv = { names: [res.cs.timeData?.name, res.nv.timeData?.name], voxels: { cs: csTime.size, nv: nvTime.size } }
  if (!csTime.size || !nvTime.size || !res.nv.labelGrid) problems.push(`D2 Time Data CSV: empty (cs ${csTime.size}, nv ${nvTime.size} voxels)`)
  else {
    const { dims, affine } = res.nv.labelGrid
    const map = nvToCs(dims, affine, res.cs.grid)
    const [NX, NY] = res.cs.grid.dimensions
    const csByIndex = new Map([...csTime].map(([k, v]) => {
      const [i, j, kk] = k.split('_').map(Number)
      return [i + j * NX + kk * NX * NY, v]
    }))
    const got = [], ref = []
    let unmatched = 0
    for (const [k, v] of nvTime) {
      const [x, y, z] = k.split('_').map(Number)
      const r = csByIndex.get(map[x + y * dims[0] + z * dims[0] * dims[1]])
      if (r) got.push(v), ref.push(r)
      else unmatched++
    }
    out.timeDataCsv.unmatchedNv = unmatched
    out.timeDataCsv.maxRelError = worstRow(got, ref)
    if (unmatched || csTime.size !== nvTime.size) problems.push(`D2 Time Data CSV: voxels cs ${csTime.size} / nv ${nvTime.size}, ${unmatched} nv unmatched`)
    if (!(out.timeDataCsv.maxRelError <= 0.01)) problems.push(`D2 Time Data CSV: max error ${out.timeDataCsv.maxRelError} > 1%`)
  }
  // D2-09 chart: one series per TAC curve, points (time, mean) exactly, each drawn as a 40-vertex path.
  const ch = res.nv.chart
  if (!ch) problems.push('D2 chart: step 4 not reached')
  else {
    const curves = ch.tac?.curves ?? []
    out.chart = { panes: ch.panes, series: ch.series.map(s => ({ label: s.label, points: s.points.length })), pathPoints: ch.pathPoints }
    if (ch.panes.join() !== 'fusionAxial,fusionCoronal,fusionSagittal') problems.push(`D2 step 4 panes ${ch.panes}`)
    if (!curves.length || ch.series.length !== curves.length) problems.push(`D2 chart: ${ch.series.length} series for ${curves.length} curves`)
    ch.series.forEach((s, k) => {
      const c = curves[k]
      if (!c || s.label !== c.label || s.points.some(([t, v], i) => t !== ch.tac.timePoints[i] || v !== c.mean[i]) || s.points.length !== c.mean.length)
        problems.push(`D2 chart: series ${s.label} != TAC curve ${c?.label}`)
      if (!ch.text.includes(s.label)) problems.push(`D2 chart: legend lacks ${s.label}`)
    })
    if (ch.pathPoints.filter(n => n >= D2_TIMEPOINTS).length < ch.series.length) problems.push(`D2 chart: drawn paths ${ch.pathPoints}, want ${ch.series.length} of >= ${D2_TIMEPOINTS} points`)
  }
  out.toggle = res.nv.toggle
  out.labelPanes = { afterRehang: res.nv.labelPanes, afterStep3Threshold: res.nv.labelPanesStep3 }
  out.brush = res.nv.brush
  return out
}


// D6-12: the TMTV panel's DICOM SEG / DICOM RTSS buttons after a threshold run
// store to a private serve.mjs (temp stow dir, as seg.mjs); each stored series
// references the PT series and, hydrated on /niivue-viewer, gives the
// TMTV label's voxel counts exactly.
async function d6save() {
  const uid = studies.D6
  const PORT = 5062 + Math.floor(Math.random() * 38) // Chrome blocks 5060/5061
  const stowDir = mkdtempSync(join(tmpdir(), 'tmtv-stow-'))
  const server = spawn('node', [new URL('../scripts/serve.mjs', import.meta.url).pathname, '--port', String(PORT)], { env: { ...process.env, NIIVUE4OHIF_STOW: stowDir }, stdio: ['ignore', 'pipe', 'inherit'] })
  const base = `http://localhost:${PORT}/dicomweb/studies/${uid}`
  const qido = async () => (await (await fetch(`${base}/series`)).json()).map(s => ({ uid: s['0020000E'].Value[0], modality: s['00080060']?.Value?.[0], description: s['0008103E']?.Value?.[0] }))
  const tally = label => {
    const n = {}
    for (const v of label) if (v) n[v] = (n[v] ?? 0) + 1
    return n
  }
  const out = {}
  try {
    await new Promise((ok, fail) => {
      server.stdout.on('data', d => /DICOMweb/.test(d) && ok())
      server.on('exit', c => fail(new Error(`serve.mjs exited ${c}`)))
    })
    const before = await qido()
    {
      const { browser, page } = await open('niivue-tmtv', uid, PORT)
      try {
        if (!(await until(page, () => nvLoaded(page), 300000, 'D6-12 panes'))) return out
        await page.waitForTimeout(3000)
        const run = await page.evaluate(async () => {
          // ROI: 33x33 voxels x 10 slices at the PT grid centre; Max% 0.41 of its peak (never empty).
          const nv = window.__nv('ptAXIAL')
          const [, nx, ny, nz] = nv.volumes[0].dimsRAS
          const c = [nx, ny, nz].map(n => Math.floor(n / 2))
          const lps = v => {
            const m = nv.vox2mm(v)
            return [-m[0], -m[1], m[2]]
          }
          const z0 = lps([c[0], c[1], c[2] - 5])[2]
          const points = [[-16, -16], [16, -16], [-16, 16], [16, 16]].map(([i, j]) => [...lps([c[0] + i, c[1] + j, c[2] - 5]).slice(0, 2), z0])
          const roi = { points, startCoordinate: z0, endCoordinate: lps([c[0], c[1], c[2] + 5])[2] }
          const cm = window.commandsManager
          const r = await cm.runCommand('niivueROIThreshold', { strategy: 'roi_stat', weight: 0.41, segmentIndex: 1, roi })
          const lm = await cm.runCommand('niivueGetLabelmap')
          const m = window.services.hangingProtocolService.getMatchDetails().displaySetMatchDetails.get('ptDisplaySet')
          const pt = window.services.displaySetService.getDisplaySetByUID(m.displaySetInstanceUID)
          return { count: r?.count, label: window.__b64(lm.label), dims: [...lm.dims], ptSeries: pt.SeriesInstanceUID }
        })
        out.threshold = { count: run.count, dims: run.dims, ptSeries: run.ptSeries }
        out.counts = tally(decode(run.label, Uint8Array))
        await showPanel(page, 'tmtv', '[data-cy="niivue-tmtv-save-SEG"]')
        for (const modality of ['SEG', 'RTSTRUCT']) {
          await page.locator(`[data-cy="niivue-tmtv-save-${modality}"]`).click({ timeout: 10000 })
          await until(page, async () => (await qido()).some(s => s.modality === modality && !before.some(b => b.uid === s.uid)), 60000, `D6-12 ${modality}: not in QIDO`)
        }
        out.toasts = await page.locator('[data-sonner-toast]').allInnerTexts()
      } finally {
        await browser.close()
      }
    }
    out.stored = (await qido()).filter(s => !before.some(b => b.uid === s.uid))
    for (const s of out.stored) s.referencesPT = (await (await fetch(`${base}/series/${s.uid}/metadata`)).text()).includes(out.threshold.ptSeries)
    // Reload each on /niivue-viewer: hydrate, read the drawing.
    out.reload = {}
    for (const s of out.stored) {
      const { browser, page } = await open('niivue-viewer', uid, PORT)
      const errors = []
      page.on('console', m => ((m.type() === 'error' && !/status of 403/.test(m.text())) || /loadDrawing/.test(m.text())) && errors.push(m.text().slice(0, 300)))
      try {
        const thumb = page.locator('[data-cy="study-browser-thumbnail-no-image"]').filter({ hasText: s.description }).filter({ has: page.locator('[data-cy="series-modality-label"]').getByText(s.modality, { exact: true }) })
        if (!(await until(page, async () => (await thumb.count()) > 0, 300000, `D6-12 reload ${s.modality}: thumbnail`))) {
          await page.screenshot({ path: `${OUT}nv-D6-save-reload-${s.modality}.png` })
          out.reload[s.modality] = { thumbnails: await page.locator('[data-cy="study-browser-thumbnail-no-image"]').allInnerTexts(), all: await page.locator('[data-cy^="study-browser-thumbnail"]').count() }
          continue
        }
        await page.waitForTimeout(3000)
        await thumb.first().dblclick()
        await until(page, () => page.locator('[data-cy="yes-hydrate-btn"]').isVisible(), 60000, `D6-12 reload ${s.modality}: hydrate prompt`)
        await page.locator('[data-cy="yes-hydrate-btn"]').click()
        let d
        // A hydrated RTSTRUCT is a contour segmentation: its voxels.
        const get = () => page.evaluate(async modality => {
          const segmentationId = modality === 'RTSTRUCT' ? window.services.segmentationService.getSegmentations()[0]?.segmentationId : undefined
          const r = await window.commandsManager.runCommand('niivueGetDrawing', { segmentationId })
          return r && { label: window.__b64(r.label), dims: [...r.dims] }
        }, s.modality)
        await until(page, async () => (d = await get()) && Object.keys(tally(decode(d.label, Uint8Array))).length > 0, 120000, `D6-12 reload ${s.modality}: drawing`)
        await page.waitForTimeout(1500)
        d = await get()
        await page.screenshot({ path: `${OUT}nv-D6-save-reload-${s.modality}.png` })
        // What the panes say (e.g. "The segmentation could not be shown.") and console errors.
        const paneText = await page.locator('[data-viewportid]').allInnerTexts()
        out.reload[s.modality] = { ...(d && { dims: d.dims, counts: tally(decode(d.label, Uint8Array)) }), paneNotes: [...new Set(paneText.join('\n').split('\n').filter(l => /segmentation|could not|error/i.test(l)))], consoleErrors: errors }
      } finally {
        await browser.close()
      }
    }
  } finally {
    server.kill()
    if (process.env.KEEP_STOW) console.error(`stow kept: ${stowDir}`)
    else rmSync(stowDir, { recursive: true, force: true })
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const pass = ['SEG', 'RTSTRUCT'].every(m => {
    const s = out.stored?.find(x => x.modality === m)
    const r = out.reload?.[m]
    return s?.referencesPT && r && same(r.dims, out.threshold.dims) && same(r.counts, out.counts)
  }) && out.stored.length === 2 && out.counts?.[1] > 0
  console.log(JSON.stringify({ row: 'D6-12', pass, detail: out }))
  if (!pass) problems.push('D6-12: stored SEG/RTSS do not reference PT or reload with different counts')
  return out
}

const which = process.argv[2]
const summary = {}
if (which === 'd6save') summary.d6save = await d6save()
else {
  if (which !== 'd2') summary.d6 = await d6()
  if (which !== 'd6') summary.d2 = await d2()
}
console.log(JSON.stringify({ ...summary, problems }, null, 1))
process.exitCode = problems.length ? 1 : 0
