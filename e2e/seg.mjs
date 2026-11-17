// M8: segmentation edit + export on /niivue-segmentation (D1), driven through
// OHIF's panel and toolbar. Brush, eraser, undo/redo (bitmap identity),
// threshold (strict subset of the same plain stroke), add/lock/delete segment,
// CSV = panel, Save DICOM SEG + RTSS by STOW, server restart, reload and
// hydrate: exact voxel identity per segment (NiiVue -> NiiVue); the saved SEG
// on cornerstone /segmentation: Dice >= 0.99 per segment by world position.
// Saves go to a private serve.mjs (temp stow dir; the page's :5050 requests
// are routed there), so the shared store is never written.
// Prints JSON; exit 1 on any miss.  node e2e/seg.mjs
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const require = createRequire(new URL('../viewers/package.json', import.meta.url))
const { chromium, selectors } = require('@playwright/test')
selectors.setTestIdAttribute('data-cy') // OHIF's test ids
const uid = require('../scripts/studies.json').D1
const out = new URL('out/', import.meta.url).pathname
const GPU = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']
const PORT = 5000 + Math.floor(Math.random() * 40) + 60 // 5060..5099, apart from :5050
const LABEL = `e2e seg ${Date.now()}`
const problems = []
const result = {}
const check = (ok, what) => ok || problems.push(what)

// Private DICOMweb (same mirror, temp stow dir).
const stowDir = mkdtempSync(join(tmpdir(), 'seg-stow-'))
let server
async function startServer() {
  server = spawn('node', [new URL('../scripts/serve.mjs', import.meta.url).pathname, '--port', String(PORT)], {
    env: { ...process.env, NIIVUE4OHIF_STOW: stowDir },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  await new Promise((ok, fail) => {
    server.stdout.on('data', d => /DICOMweb/.test(d) && ok())
    server.on('exit', c => fail(new Error(`serve.mjs exited ${c}`)))
  })
}
async function stopServer() {
  if (!server || server.exitCode !== null) return
  const done = new Promise(r => server.once('exit', r))
  server.kill()
  await done
}
const qidoSeries = async () =>
  (await (await fetch(`http://localhost:${PORT}/dicomweb/studies/${uid}/series`)).json()).map(s => ({
    uid: s['0020000E'].Value[0],
    modality: s['00080060']?.Value?.[0],
    description: s['0008103E']?.Value?.[0],
  }))

async function open(route) {
  const browser = await chromium.launch({ args: GPU })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true })
  await context.route('http://localhost:5050/**', r => r.continue({ url: r.request().url().replace(':5050/', `:${PORT}/`) }))
  const page = await context.newPage()
  await page.addInitScript(() => {
    localStorage.setItem('shownTours', JSON.stringify(['basicViewerTour']))
    window.__b64 = a => {
      const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength)
      let s = ''
      for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000))
      return btoa(s)
    }
  })
  page.on('pageerror', e => problems.push(`${route}: pageerror ${e.message.slice(0, 200)}`))
  await page.goto(`http://localhost:3000/${route}?StudyInstanceUIDs=${uid}`)
  return { browser, page }
}
async function until(page, ok, ms, what) {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    if (await ok().catch(() => false)) return true
    await page.waitForTimeout(250)
  }
  problems.push(`${what}: not within ${ms / 1000} s`)
  return false
}
const decode = b64 => {
  const b = Buffer.from(b64, 'base64')
  return new Uint8Array(b.buffer, b.byteOffset, b.byteLength)
}
const counts = label => {
  const n = {}
  for (const v of label) if (v) n[v] = (n[v] ?? 0) + 1
  return n
}
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i])
const voxelsOf = (label, v) => {
  const s = []
  for (let i = 0; i < label.length; i++) if (label[i] === v) s.push(i)
  return s
}

// NiiVue page helpers.
const drawing = async page => {
  const d = await page.evaluate(async () => {
    const r = await window.commandsManager.runCommand('niivueGetDrawing')
    return r && { label: window.__b64(r.label), dims: r.dims, affine: r.affine }
  })
  return d && { ...d, label: decode(d.label) }
}
// The panel's rows (cornerstone state OHIF's panel lists): label, count, locked.
const panelRows = page =>
  page.evaluate(() => {
    const { segmentationService } = window.services
    const [s] = segmentationService.getSegmentations()
    if (!s) return null
    return {
      id: s.segmentationId,
      label: s.label,
      segments: Object.values(s.segments).map(g => ({ index: g.segmentIndex, label: g.label, count: g.cachedStats?.count, locked: !!g.locked })),
    }
  })
// Wait until the drawing differs from `before` (an edit landed) and return it.
async function changed(page, before, what) {
  let d
  await until(page, async () => (d = await drawing(page)) && !same(d.label, before), 10000, what)
  await page.waitForTimeout(300)
  return (await drawing(page)) ?? d
}
async function panelMatches(page, label, what) {
  const n = counts(label)
  let rows
  const ok = await until(
    page,
    async () => (rows = await panelRows(page)) && rows.segments.every(s => (s.count ?? 0) === (n[s.index] ?? 0)),
    5000,
    `${what}: panel counts ${JSON.stringify(rows?.segments)} vs drawing ${JSON.stringify(n)}`
  )
  return ok
}

// Pane geometry: drag in pane-normalized coordinates on the NiiVue canvas.
async function drag(page, from, to, steps = 20) {
  const box = await page.locator('[data-viewportid] canvas').first().boundingBox()
  const at = p => [box.x + p[0] * box.width, box.y + p[1] * box.height]
  await page.mouse.move(...at(from))
  await page.mouse.down()
  for (let i = 1; i <= steps; i++) await page.mouse.move(...at([from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps]))
  await page.mouse.up()
}
async function wheel(page, n) {
  const box = await page.locator('[data-viewportid] canvas').first().boundingBox()
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.1)
  for (let i = 0; i < Math.abs(n); i++) {
    await page.mouse.wheel(0, Math.sign(n) * 100)
    await page.waitForTimeout(80)
  }
}
const tool = async (page, id, radius) => {
  await page.getByTestId(`${id}-btn`).click()
  if (radius !== undefined) {
    const input = page.locator(`div[data-cy="${id.toLowerCase()}-radius"] input`)
    await input.fill(String(radius))
    await input.press('Enter')
  }
  await page.waitForTimeout(300)
}
const rowAction = async (page, label, action) => {
  await page.getByTestId('data-row').filter({ hasText: label }).getByTestId('actionsMenuTrigger').click()
  await page.getByTestId(action).click()
  await page.waitForTimeout(300)
}
const moreMenu = async (page, ...items) => {
  await page.getByTestId('segmentation-collapsed-more-btn-Labelmap').click()
  for (const name of items) await page.getByRole('menuitem', { name }).click()
  // Save items keep the menu open (preventDefault); others close it (let them finish).
  await page.waitForTimeout(500)
  while (await page.getByRole('menu').count()) {
    await page.keyboard.press('Escape')
    await page.waitForTimeout(100)
  }
}

// Primary toolbar ids, for the route parity check.
const primaryBar = page =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-cy$="-btn"], [data-cy="layout-button"], [data-cy$="-split-button-primary"]')]
      .filter(e => e.getBoundingClientRect().bottom < 48 && !/^(undefined|undo|redo)-btn$/.test(e.dataset.cy))
      .map(e => e.dataset.cy.replace(/-btn$|-split-button-primary$/, ''))
  )
// Pane count and grid cells (as tmtv.mjs).
const panes = page =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-viewportid]')].map(p => {
      const r = p.getBoundingClientRect()
      return { id: p.dataset.viewportid, w: Math.round(r.width / 10), h: Math.round(r.height / 10) }
    })
  )

async function edit() {
  const { browser, page } = await open('niivue-segmentation')
  const loaded = () => page.evaluate(() => [...document.querySelectorAll('[data-viewportid]')].some(e => e.dataset.loaded))
  try {
    if (!(await until(page, loaded, 120000, 'nv D1 pane'))) return
    await page.waitForTimeout(2000)
    // Route parity (S2 / D1-13): the panel opens with its tools; segmentation primary bar.
    result.route = { primary: await primaryBar(page), panes: await panes(page), panelOpen: await page.getByTestId('addSegmentation').isVisible() }
    check(result.route.panelOpen, 'S2: segmentation panel not open at load (Add segmentation hidden)')
    await page.screenshot({ path: `${out}nv-D1-seg-mode.png` })

    await page.evaluate(() => window.commandsManager.runCommand('niivueSetSliceType', { sliceType: 'axial' }))
    await page.getByTestId('addSegmentation').click()
    let rows
    await until(page, async () => (rows = await panelRows(page))?.segments.length === 1, 10000, 'create segmentation: one segment row')
    const empty = await drawing(page)
    if (!check(empty && counts(empty.label)[1] === undefined, 'create segmentation: no empty drawing')) return
    const steps = (result.steps = {})

    // Brush: segment 1, two strokes on two slices (left of centre, anterior).
    await tool(page, 'Brush', 6)
    await drag(page, [0.3, 0.35], [0.45, 0.4])
    const brush1 = await changed(page, empty.label, 'brush stroke 1')
    await wheel(page, 3)
    await drag(page, [0.3, 0.42], [0.42, 0.45])
    const brush = await changed(page, brush1.label, 'brush stroke 2')
    steps.brush = counts(brush.label)
    check(steps.brush[1] > counts(brush1.label)[1], 'brush: second stroke added nothing')
    await panelMatches(page, brush.label, 'brush')

    // Eraser across the strokes.
    await tool(page, 'Eraser', 4)
    await drag(page, [0.37, 0.3], [0.37, 0.5])
    const erased = await changed(page, brush.label, 'eraser stroke')
    steps.erase = counts(erased.label)
    check(steps.erase[1] > 0 && steps.erase[1] < steps.brush[1], `eraser: ${steps.brush[1]} -> ${steps.erase[1]}`)
    check(erased.label.every((v, i) => !v || brush.label[i] === v), 'eraser painted voxels')
    await panelMatches(page, erased.label, 'eraser')

    // Undo / redo: whole bitmaps.
    await page.getByTestId('undo-btn').click()
    const undone = await changed(page, erased.label, 'undo')
    check(same(undone.label, brush.label), 'undo: bitmap differs from before the erase')
    await page.getByTestId('redo-btn').click()
    const redone = await changed(page, undone.label, 'redo')
    check(same(redone.label, erased.label), 'redo: bitmap differs from after the erase')
    await panelMatches(page, redone.label, 'undo/redo')

    // Threshold vs plain brush on one path crossing scalp, air and brain.
    const path = [[0.55, 0.1], [0.62, 0.6]]
    await tool(page, 'Threshold', 6)
    await drag(page, ...path)
    const thr = await changed(page, redone.label, 'threshold stroke')
    const T = voxelsOf(thr.label, 1).filter(i => redone.label[i] !== 1)
    await page.getByTestId('undo-btn').click()
    const thrUndone = await changed(page, thr.label, 'threshold undo')
    check(same(thrUndone.label, redone.label), 'threshold undo: bitmap differs')
    await tool(page, 'Brush', 6)
    await drag(page, ...path)
    const plain = await changed(page, thrUndone.label, 'plain stroke')
    const B = new Set(voxelsOf(plain.label, 1).filter(i => redone.label[i] !== 1))
    steps.threshold = { threshold: T.length, plain: B.size }
    check(T.length > 0 && T.length < B.size && T.every(i => B.has(i)), `threshold: ${T.length} voxels not a strict nonempty subset of plain ${B.size}`)
    await page.getByTestId('undo-btn').click()
    const base = await changed(page, plain.label, 'plain undo')
    check(same(base.label, redone.label), 'plain undo: bitmap differs')

    // Add segment 2 (right, posterior; two slices).
    await page.getByRole('button', { name: 'Add Segment' }).click()
    await until(page, async () => (rows = await panelRows(page))?.segments.length === 2, 5000, 'add segment 2')
    await drag(page, [0.6, 0.65], [0.7, 0.7])
    const s2a = await changed(page, base.label, 'segment 2 stroke')
    await wheel(page, -6)
    await drag(page, [0.58, 0.62], [0.68, 0.66])
    const s2 = await changed(page, s2a.label, 'segment 2 stroke 2')
    steps.segment2 = counts(s2.label)
    check(steps.segment2[2] > 0 && steps.segment2[1] === steps.erase[1], `segment 2: ${JSON.stringify(steps.segment2)}`)

    // Lock segment 1: painting segment 2 and erasing over it keep its voxels.
    await wheel(page, 6)
    const seg1 = voxelsOf(s2.label, 1)
    await rowAction(page, 'Segment 1', 'LockToggle')
    await until(page, async () => (await panelRows(page))?.segments[0].locked, 5000, 'lock segment 1')
    await drag(page, [0.25, 0.37], [0.5, 0.37])
    const overPaint = await changed(page, s2.label, 'paint over locked')
    await tool(page, 'Eraser', 8)
    await drag(page, [0.25, 0.4], [0.5, 0.4])
    const overErase = await changed(page, overPaint.label, 'erase over locked')
    check(same(voxelsOf(overPaint.label, 1), seg1) && same(voxelsOf(overErase.label, 1), seg1), 'lock: segment 1 voxels changed')
    steps.locked = { segment1: seg1.length, afterPaint: voxelsOf(overPaint.label, 1).length, afterErase: voxelsOf(overErase.label, 1).length }
    await rowAction(page, 'Segment 1', 'LockToggle')

    // Segment 3 painted between, then deleted (gapped values 1, 3 -> saved).
    await page.getByRole('button', { name: 'Add Segment' }).click()
    await until(page, async () => (await panelRows(page))?.segments.length === 3, 5000, 'add segment 3')
    await tool(page, 'Brush', 5)
    await drag(page, [0.45, 0.75], [0.55, 0.8])
    const s3 = await changed(page, overErase.label, 'segment 3 stroke')
    check(counts(s3.label)[3] > 0, 'segment 3: nothing painted')
    await rowAction(page, 'Segment 2', 'Delete')
    const deleted = await changed(page, s3.label, 'delete segment 2')
    steps.deleted = counts(deleted.label)
    check(!steps.deleted[2] && steps.deleted[1] && steps.deleted[3], `delete segment 2: ${JSON.stringify(steps.deleted)}`)
    await until(page, async () => (await panelRows(page))?.segments.length === 2, 5000, 'delete segment 2: row')
    await page.getByTestId('undo-btn').click()
    const restored = await changed(page, deleted.label, 'undo delete')
    check(same(restored.label, s3.label), 'undo delete: segment 2 voxels not restored')
    await page.getByTestId('redo-btn').click()
    const final = await changed(page, restored.label, 'redo delete')
    check(same(final.label, deleted.label), 'redo delete: bitmap differs')
    await panelMatches(page, final.label, 'final')

    // Rename (series description of the saves) and CSV.
    await moreMenu(page, 'Rename')
    await page.getByTestId('dialog-input').fill(LABEL)
    await page.getByTestId('input-dialog-save-button').click()
    rows = await panelRows(page)
    check(rows.label === LABEL, `rename: label ${rows.label}`)
    const csvDownload = page.waitForEvent('download', { timeout: 20000 })
    await moreMenu(page, 'Save', 'CSV Report')
    const csv = readFileSync(await (await csvDownload).path(), 'utf8')
    result.csv = csv.split('\n').slice(0, 12)
    for (const s of rows.segments) check(csv.includes(String(s.count)), `CSV: ${s.label} count ${s.count} missing`)

    // Save SEG and RTSS (STOW to the private server).
    const before = (await qidoSeries()).length
    await moreMenu(page, 'Save', 'DICOM SEG')
    await until(page, async () => (await qidoSeries()).some(s => s.modality === 'SEG' && s.description === LABEL), 30000, 'save SEG: not in QIDO')
    // As cornerstone, the stored SEG replaces the segmentation (hydrate prompt): hydrate it, save its RTSS.
    await until(page, () => page.getByTestId('yes-hydrate-btn').isVisible(), 30000, 'save SEG: stored SEG not shown')
    await page.getByTestId('yes-hydrate-btn').click()
    if (await until(page, async () => (await panelRows(page))?.label === LABEL, 30000, 'save SEG: stored SEG not hydrated in the session')) {
      await moreMenu(page, 'Save', 'DICOM RTSS')
      await until(page, async () => (await qidoSeries()).some(s => s.modality === 'RTSTRUCT' && s.description === LABEL), 30000, 'save RTSS: not in QIDO')
    } else if (process.env.DEBUG) result.debug = await page.evaluate(() => {
      const { segmentationService: ss, viewportGridService: vg, displaySetService: ds } = window.services
      const vp = [...vg.getState().viewports.values()].map(v => ({ id: v.viewportId, ds: v.displaySetInstanceUIDs.map(u => { const d = ds.getDisplaySetByUID(u); return [d?.Modality, d?.SeriesDescription, d?.isHydrated, d?.isLoaded, u] }) }))
      const segs = ss.getSegmentations().map(x => [x.segmentationId, x.label, Object.keys(x.segments)])
      const all = ds.getActiveDisplaySets().map(d => [d.Modality, d.SeriesDescription, d.isHydrated, d.displaySetInstanceUID, d.referencedDisplaySetInstanceUID, d.referencedSeriesInstanceUID, d.isLoaded, d.instances?.length, d.instance?.imageId ?? d.instances?.[0]?.imageId, d.instance?.url, Object.keys(d).join(" ")])
      return { vp, segs, all }
    })
    result.stored = (await qidoSeries()).slice(before)
    result.saved = { counts: counts(final.label), labels: Object.fromEntries(rows.segments.map(s => [s.index, s.label])) }
    await page.screenshot({ path: `${out}nv-D1-seg-edit.png` })
    return { ...final, labels: result.saved.labels }
  } catch (e) {
    await page.screenshot({ path: `${out}nv-D1-seg-error.png` })
    throw e
  } finally {
    await browser.close()
  }
}

// Reload in NiiVue: hydrate the saved series, read its drawing.
async function reload(modality, ref) {
  const { browser, page } = await open('niivue-segmentation')
  try {
    const thumb = page.getByTestId('study-browser-thumbnail-no-image').filter({ hasText: LABEL }).filter({ hasText: modality === 'SEG' ? 'SEG' : 'RT' })
    if (!(await until(page, async () => (await thumb.count()) === 1, 120000, `nv reload ${modality}: saved thumbnail`))) return
    await page.waitForTimeout(2000)
    await thumb.dblclick()
    await until(page, () => page.getByTestId('yes-hydrate-btn').isVisible(), 30000, `nv reload ${modality}: hydrate prompt`)
    await page.getByTestId('yes-hydrate-btn').click()
    let rows
    await until(page, async () => (rows = await panelRows(page))?.segments.length > 0, 30000, `nv reload ${modality}: panel rows`)
    await page.waitForTimeout(1000)
    const d = await drawing(page)
    await page.screenshot({ path: `${out}nv-D1-seg-reload-${modality}.png` })
    if (!check(d, `nv reload ${modality}: no drawing`)) return
    const r = { rows: rows.segments, counts: counts(d.label), identical: {} }
    check(same(d.dims, ref.dims), `nv reload ${modality}: dims ${d.dims} vs ${ref.dims}`)
    for (const [v, label] of Object.entries(ref.labels)) {
      const row = rows.segments.find(s => s.label === label)
      if (!check(row, `nv reload ${modality}: segment ${label} missing`)) continue
      const a = voxelsOf(ref.label, Number(v)), b = voxelsOf(d.label, row.index)
      r.identical[label] = { value: `${v}->${row.index}`, voxels: a.length, identical: same(a, b) }
      check(a.length > 0 && same(a, b), `nv reload ${modality}: ${label} ${a.length} vs ${b.length} voxels, not identical`)
    }
    return r
  } finally {
    await browser.close()
  }
}

// LPS world -> cornerstone voxel index (as quant.mjs).
function nvToCs(dims, affine, g) {
  const [nx, ny, nz] = g.dimensions
  const d = g.direction
  const out = new Int32Array(dims[0] * dims[1] * dims[2])
  let n = 0
  for (let z = 0; z < dims[2]; z++)
    for (let y = 0; y < dims[1]; y++)
      for (let x = 0; x < dims[0]; x++) {
        const mm = [0, 1, 2].map(r => affine[4 * r] * x + affine[4 * r + 1] * y + affine[4 * r + 2] * z + affine[4 * r + 3])
        const v = [-mm[0] - g.origin[0], -mm[1] - g.origin[1], mm[2] - g.origin[2]]
        const [i, j, k] = [0, 1, 2].map(a => Math.round((d[3 * a] * v[0] + d[3 * a + 1] * v[1] + d[3 * a + 2] * v[2]) / g.spacing[a]))
        out[n++] = i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz ? -1 : i + j * nx + k * nx * ny
      }
  return out
}

async function cornerstone(ref) {
  const { browser, page } = await open('segmentation')
  try {
    const thumb = page.getByTestId('study-browser-thumbnail-no-image').filter({ hasText: LABEL }).filter({ hasText: 'SEG' })
    if (!(await until(page, async () => (await thumb.count()) === 1, 120000, 'cs: saved SEG thumbnail'))) return
    await page.waitForTimeout(3000)
    await thumb.dblclick()
    await until(page, () => page.getByTestId('yes-hydrate-btn').isVisible(), 60000, 'cs: hydrate prompt')
    await page.getByTestId('yes-hydrate-btn').click()
    const got = await page.evaluate(async label => {
      const { segmentationService } = window.services
      const t0 = Date.now()
      let s
      while (!(s = segmentationService.getSegmentations().find(x => x.label === label))) {
        if (Date.now() - t0 > 60000) return null
        await new Promise(r => setTimeout(r, 250))
      }
      const libs = window.extensionManager.getModuleEntry('@ohif/extension-cornerstone.utilityModule.common').exports.getCornerstoneLibraries()
      const v = libs.cornerstoneTools.utilities.segmentation.getOrCreateSegmentationVolume(s.segmentationId)
      const lab = v.voxelManager.getCompleteScalarDataArray()
      return {
        segments: Object.values(s.segments).map(g => ({ index: g.segmentIndex, label: g.label })),
        label: window.__b64(Uint8Array.from(lab)),
        grid: { dimensions: [...v.dimensions], origin: [...v.origin], spacing: [...v.spacing], direction: [...v.direction] },
      }
    }, LABEL)
    await page.screenshot({ path: `${out}cs-D1-seg-saved.png` })
    if (!check(got, 'cs: saved segmentation not hydrated')) return
    const cs = decode(got.label)
    const map = nvToCs(ref.dims, ref.affine, got.grid)
    const r = {}
    for (const [v, label] of Object.entries(ref.labels)) {
      const seg = got.segments.find(s => s.label === label)
      if (!check(seg, `cs: segment ${label} missing`)) continue
      const A = new Set()
      for (let i = 0; i < cs.length; i++) if (cs[i] === seg.index) A.add(i)
      let nB = 0, both = 0, outside = 0
      for (let i = 0; i < ref.label.length; i++) {
        if (ref.label[i] !== Number(v)) continue
        nB++
        if (map[i] < 0) outside++
        else if (A.has(map[i])) both++
      }
      const dice = A.size && nB ? (2 * both) / (A.size + nB) : 0
      r[label] = { cs: A.size, nv: nB, dice, nvOutsideCsGrid: outside }
      check(dice >= 0.99, `cs: ${label} Dice ${dice.toFixed(4)} < 0.99 (cs ${A.size}, nv ${nB})`)
    }
    return r
  } finally {
    await browser.close()
  }
}

// The same route on cornerstone, for the bar and hang (S2 / D1-13).
async function csRoute() {
  const { browser, page } = await open('segmentation')
  try {
    await until(page, async () => (await page.locator('[data-viewportid]').count()) > 0, 120000, 'cs D1 pane')
    await page.waitForTimeout(5000)
    return { primary: await primaryBar(page), panes: await panes(page), panelOpen: await page.getByTestId('addSegmentation').isVisible() }
  } finally {
    await browser.close()
  }
}

try {
  await startServer()
  const cs = await csRoute()
  const ref = await edit()
  if (result.route) {
    const swap = { Capture: 'NiivueCapture', Crosshairs: 'NiivueCrosshair' }
    const want = cs.primary.map(id => swap[id] ?? id)
    check(same(result.route.primary, want), `S2: primary bar ${result.route.primary} vs cornerstone ${want}`)
    check(same(result.route.panes.map(p => `${p.w}x${p.h}`), cs.panes.map(p => `${p.w}x${p.h}`)), `D1-13: panes ${JSON.stringify(result.route.panes)} vs cornerstone ${JSON.stringify(cs.panes)}`)
    result.route.cs = cs
  }
  if (ref) {
    await stopServer() // STOW must survive a restart
    await startServer()
    result.reloadSeg = await reload('SEG', ref)
    if (result.stored.some(s => s.modality === 'RTSTRUCT')) result.reloadRtss = await reload('RTSTRUCT', ref)
    result.cornerstone = await cornerstone(ref)
  }
} catch (e) {
  problems.push(`error: ${e.message.split('\n').slice(0, 4).join(' | ')}`)
} finally {
  await stopServer()
  rmSync(stowDir, { recursive: true, force: true })
}
console.log(JSON.stringify({ ...result, problems }, null, 1))
process.exitCode = problems.length ? 1 : 0
