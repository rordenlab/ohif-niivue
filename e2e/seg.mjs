// M8: segmentation edit + export on /niivue-viewer (D1), driven through
// OHIF's panel and toolbar. Brush, eraser, undo/redo (bitmap identity),
// threshold (strict subset of the same plain stroke), add/lock/delete segment,
// CSV = panel, Save DICOM SEG + RTSS by STOW, server restart, reload and
// hydrate: exact voxel identity per segment (NiiVue -> NiiVue); the saved SEG
// on cornerstone /segmentation: Dice >= 0.99 per segment by world position.
// Saves go to a private serve.mjs (temp stow dir; the page's :5050 requests
// are routed there), so the shared store is never written.
// Groups (default all): tools = D1-06/08/09/15..20 + C39 scorecard rows on a
// fresh segmentation; rt = D4-05 RTSS re-save; sr = D1-28 SR STOW across a
// restart; main = the flow above. Rows print as JSON lines {row, pass, detail}.
// Prints JSON; exit 1 on any miss.  node e2e/seg.mjs [tools] [rt] [sr] [main]
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const require = createRequire(new URL('../viewers/package.json', import.meta.url))
const { chromium, selectors } = require('@playwright/test')
selectors.setTestIdAttribute('data-cy') // OHIF's test ids
const studies = require('../scripts/studies.json')
const uid = studies.D1
const sharp = require('sharp')
const out = new URL('out/', import.meta.url).pathname
const GPU = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']
const PORT = 5062 + Math.floor(Math.random() * 38) // 5062..5099: apart from :5050; Chrome blocks 5060/5061 (SIP) as unsafe ports
const LABEL = `e2e M8 ${Date.now()}`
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
const qidoSeries = async (study = uid) =>
  (await (await fetch(`http://localhost:${PORT}/dicomweb/studies/${study}/series`)).json()).map(s => ({
    uid: s['0020000E'].Value[0],
    modality: s['00080060']?.Value?.[0],
    description: s['0008103E']?.Value?.[0],
  }))

async function open(route, study = uid, query = '') {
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
    // The NiiVue instance a pane's React component holds (nvRef), as rows.mjs.
    window.__nvOf = el => {
      const k = el && Object.keys(el).find(k => k.startsWith('__reactFiber$'))
      for (let f = el?.[k]; f; f = f.return)
        for (let h = f.memoizedState; h && typeof h === 'object' && 'next' in h; h = h.next) {
          const v = h.memoizedState?.current
          if (v?.canvas instanceof HTMLCanvasElement && 'volumes' in v) return v
        }
    }
    window.__pane = () => window.__nvOf(document.querySelector('[data-viewportid]'))
    // Scaled base intensity at RAS voxel indices (as nv-ohif segEdit rasIntensity).
    window.__int = idx => {
      const v = window.__pane().volumes[0]
      const [, vx, vy] = v.dimsRAS
      const [dx, dy, dz] = v.img2RASstep
      const o = v.img2RASstart[0] + v.img2RASstart[1] + v.img2RASstart[2]
      const m = v.hdr?.scl_slope || 1, b = v.hdr?.scl_inter || 0
      return idx.map(i => Number(v.img[o + (i % vx) * dx + (Math.floor(i / vx) % vy) * dy + Math.floor(i / (vx * vy)) * dz]) * m + b)
    }
  })
  page.on('pageerror', e => problems.push(`${route}: pageerror ${e.message.slice(0, 200)}`))
  page.on('console', m => m.type() === 'error' && !/status of 403/.test(m.text()) && console.error(`${route} console: ${m.text().slice(0, 300)}`))
  // The dev server may restart under a run: retry connection failures (as rows.mjs).
  for (let i = 0; ; i++) {
    try {
      await page.goto(`${process.env.RIG_URL ?? 'http://localhost:3000'}/${route}?StudyInstanceUIDs=${study}${query}`, { timeout: 60000 })
      break
    } catch (e) {
      if (i === 10) throw e
      await page.waitForTimeout(6000)
    }
  }
  // The viewer routes start with the right panel closed (OHIF's default); the tab opens it.
  if (route === 'niivue-viewer' || route === 'viewer') await page.getByTestId('panelSegmentationWithToolsLabelMap-btn').click({ timeout: 60000 })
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
  // A hydrated RTSTRUCT is a contour segmentation (Contour panel).
  const type = (await page.getByTestId('segmentation-collapsed-more-btn-Contour').isVisible()) ? 'Contour' : 'Labelmap'
  await page.getByTestId(`segmentation-collapsed-more-btn-${type}`).click()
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
  const { browser, page } = await open('niivue-viewer')
  const loaded = () => page.evaluate(() => [...document.querySelectorAll('[data-viewportid]')].some(e => e.dataset.loaded))
  try {
    if (!(await until(page, loaded, 120000, 'nv D1 pane'))) return
    await page.waitForTimeout(2000)
    // Route parity (S2 / D1-13): the panel tab opens its tools; the viewer bar with segmentation editing.
    result.route = { primary: await primaryBar(page), panes: await panes(page), panelOpen: await page.getByTestId('addSegmentation').isVisible() }
    check(result.route.panelOpen, 'S2: segmentation panel tab shows no Add segmentation')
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
    const thrTools = await activeTools(page)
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
    steps.threshold = { threshold: T.length, plain: B.size, tools: thrTools }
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
    const csvRow = name => csv.split('\n').find(l => l.startsWith(`${name},`))?.split(',').slice(1)
    result.csv = { labels: csvRow('Label'), voxels: csvRow('Voxels') }
    check(same(result.csv.labels ?? [], rows.segments.map(s => s.label)), `CSV labels ${result.csv.labels}`)
    check(same((result.csv.voxels ?? []).map(Number), rows.segments.map(s => s.count)), `CSV voxels ${result.csv.voxels} vs panel ${rows.segments.map(s => s.count)}`)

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
    }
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

const savedThumb = (page, modality) =>
  page
    .getByTestId('study-browser-thumbnail-no-image')
    .filter({ hasText: LABEL })
    .filter({ has: page.getByTestId('series-modality-label').getByText(modality, { exact: true }) })

// Reload in NiiVue: hydrate the saved series, read its drawing.
async function reload(modality, ref) {
  const { browser, page } = await open('niivue-viewer')
  try {
    const thumb = savedThumb(page, modality)
    if (!(await until(page, async () => (await thumb.count()) === 1, 120000, `nv reload ${modality}: saved thumbnail`))) return
    await page.waitForTimeout(2000)
    await thumb.dblclick()
    await until(page, () => page.getByTestId('yes-hydrate-btn').isVisible(), 30000, `nv reload ${modality}: hydrate prompt`)
    await page.getByTestId('yes-hydrate-btn').click()
    let rows
    await until(page, async () => (rows = await panelRows(page))?.segments.length > 0, 30000, `nv reload ${modality}: panel rows`)
    await page.waitForTimeout(1000)
    // A hydrated RTSTRUCT is a contour segmentation: its voxels per segment.
    const contour = modality === 'RTSTRUCT' ? rows.id : undefined
    const voxels = async index => {
      const v = await page.evaluate(async ([segmentationId, segmentIndex]) => {
        const r = await window.commandsManager.runCommand('niivueGetDrawing', { segmentationId, segmentIndex })
        return r && { label: window.__b64(r.label), dims: r.dims, affine: r.affine }
      }, [contour, index])
      return v && { ...v, label: decode(v.label) }
    }
    const d = await voxels()
    await page.screenshot({ path: `${out}nv-D1-seg-reload-${modality}.png` })
    if (!check(d, `nv reload ${modality}: no drawing`)) return
    const r = { rows: rows.segments, counts: counts(d.label), identical: {} }
    check(same(d.dims, ref.dims), `nv reload ${modality}: dims ${d.dims} vs ${ref.dims}`)
    for (const [v, label] of Object.entries(ref.labels)) {
      const row = rows.segments.find(s => s.label === label)
      if (!check(row, `nv reload ${modality}: segment ${label} missing`)) continue
      const a = voxelsOf(ref.label, Number(v)), b = voxelsOf(contour ? (await voxels(row.index)).label : d.label, row.index)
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
    const thumb = savedThumb(page, 'SEG')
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

// OHIF's viewer with its own segmentation editing customization: what the
// NiiVue viewer composes, for the bar and hang (S2 / D1-13).
async function csRoute() {
  const { browser, page } = await open('viewer', uid, '&customization=segmentation/segmentationEditing')
  try {
    await until(page, async () => (await page.locator('[data-viewportid]').count()) > 0, 120000, 'cs D1 pane')
    await page.waitForTimeout(5000)
    return { primary: await primaryBar(page), panes: await panes(page), panelOpen: await page.getByTestId('addSegmentation').isVisible() }
  } finally {
    await browser.close()
  }
}

// ---- Scorecard rows (JSON lines {row, pass, detail}; a miss is a finding, never relaxed).
result.rows = []
const row = (id, pass, detail) => {
  pass = !!pass
  result.rows.push({ row: id, pass, detail })
  console.log(JSON.stringify({ row: id, pass, detail }))
  if (!pass) problems.push(`${id}: ${JSON.stringify(detail)}`)
}
const rowTry = async (id, fn) => {
  try {
    await fn()
  } catch (e) {
    row(id, false, { error: e.message.split('\n').slice(0, 3).join(' | '), at: e.stack?.split('\n').find(l => l.includes('seg.mjs'))?.trim() })
  }
}
// RAS mm -> rounded RAS voxel, for a row-major 4x4 voxel -> mm affine.
function mm2vox(A) {
  const m = [0, 1, 2].map(r => [A[4 * r], A[4 * r + 1], A[4 * r + 2]])
  const det = M => M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0])
  const D = det(m)
  return mm => {
    const b = [0, 1, 2].map(r => mm[r] - A[4 * r + 3])
    return [0, 1, 2].map(c => Math.round(det(m.map((row, r) => row.map((e, q) => (q === c ? b[r] : e)))) / D))
  }
}
const spacingOf = A => [0, 1, 2].map(c => Math.hypot(A[c], A[4 + c], A[8 + c]))
const thumbOf = (page, text, modality) =>
  page
    .getByTestId('study-browser-thumbnail-no-image')
    .filter({ hasText: text })
    .filter({ has: page.getByTestId('series-modality-label').getByText(modality, { exact: true }) })
const paneLoaded = page => () => page.evaluate(() => [...document.querySelectorAll('[data-viewportid]')].some(e => e.dataset.loaded))
// Toolbar tool that may sit behind a split button's menu (as rows.mjs).
async function menuTool(page, id) {
  const b = (await page.getByTestId(`${id}-btn`).count()) ? page.getByTestId(`${id}-btn`).first() : page.getByTestId(id).first()
  if (!(await b.isVisible())) {
    for (const menu of ['MeasurementTools-split-button-secondary', 'MoreTools-split-button-secondary']) {
      if (!(await page.getByTestId(menu).count())) continue
      await page.getByTestId(menu).click()
      if (await b.isVisible()) break
      await page.keyboard.press('Escape')
    }
  }
  await b.click()
  await page.waitForTimeout(400)
}
const activeTools = page =>
  page.evaluate(() => {
    const t = window.extensionManager.getModuleEntry('@ohif/extension-cornerstone.utilityModule.common').exports.getCornerstoneLibraries().cornerstoneTools
    return t.ToolGroupManager.getAllToolGroups().map(g => `${g.id}:${g.getActivePrimaryMouseButtonTool()}`)
  })

// C40 OHIF's segmentation hotkeys on a NiiVue pane: b brush, e eraser,
// ] / [ brush size (NiiVue pen follows), a adds a segment.
async function hotkeys() {
  const { browser, page } = await open('niivue-viewer')
  try {
    if (!(await until(page, paneLoaded(page), 120000, 'hotkeys: pane'))) return
    await page.waitForTimeout(2000)
    await page.getByTestId('addSegmentation').click()
    await until(page, async () => (await panelRows(page))?.segments.length === 1, 10000, 'hotkeys: create segmentation')
    const box = await page.locator('[data-viewportid] canvas').first().boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    const pen = () => page.evaluate(() => { const nv = window.__pane(); return { on: nv.drawIsEnabled, size: nv.drawPenSize, value: nv.drawPenValue } })
    const key = async k => { await page.keyboard.press(k); await page.waitForTimeout(400) }
    await key('b')
    const brush = { tools: await activeTools(page), pen: await pen() }
    await key(']')
    const bigger = await pen()
    await key('[')
    const back = await pen()
    await key('e')
    const eraser = { tools: await activeTools(page), pen: await pen() }
    await key('a')
    const segments = (await panelRows(page))?.segments.length
    const ok =
      brush.tools.some(t => t.endsWith(':CircularBrush')) && brush.pen.on && brush.pen.value > 0 &&
      bigger.size > brush.pen.size && back.size === brush.pen.size &&
      eraser.tools.some(t => t.endsWith(':CircularEraser')) && eraser.pen.on && eraser.pen.value === 0 &&
      segments === 2
    row('C40', ok, { brush, bigger: bigger.size, back: back.size, eraser, segments })
  } finally {
    await browser.close()
  }
}

// D1 tools on /niivue-viewer: D1-15..20, D1-06/08/09, C39.
async function tools() {
  const { browser, page } = await open('niivue-viewer')
  try {
    if (!(await until(page, paneLoaded(page), 120000, 'tools: pane'))) return
    await page.waitForTimeout(2000)
    await page.evaluate(() => window.commandsManager.runCommand('niivueSetSliceType', { sliceType: 'axial' }))
    await page.getByTestId('addSegmentation').click()
    await until(page, async () => (await panelRows(page))?.segments.length === 1, 10000, 'tools: create segmentation')
    let cur = await drawing(page)
    const [nx, ny] = cur.dims
    const toVox = mm2vox(cur.affine)
    const sp = spacingOf(cur.affine)
    const A = cur.affine
    // |det| of the affine (nv-ohif's voxelMM3), not the spacing product: exact on a sheared grid.
    const voxMM3 = Math.abs(A[0] * (A[5] * A[10] - A[6] * A[9]) - A[1] * (A[4] * A[10] - A[6] * A[8]) + A[2] * (A[4] * A[9] - A[5] * A[8]))
    const idx = v => v[0] + nx * (v[1] + ny * v[2])
    const xyz = i => [i % nx, Math.floor(i / nx) % ny, Math.floor(i / (nx * ny))]
    const box = await page.locator('[data-viewportid] canvas').first().boundingBox()
    const client = p => [box.x + p[0] * box.width, box.y + p[1] * box.height]
    const mmAt = pts =>
      page.evaluate(cs => {
        const nv = window.__pane()
        return cs.map(([x, y]) => {
          const c = nv.clientToCanvas(x, y)
          return Array.from(nv.canvasToMM(c[0], c[1]))
        })
      }, pts.map(client))
    const voxAt = async pts => (await mmAt(pts)).map(toVox)
    const intensity = list => page.evaluate(l => window.__int(l), list)
    const extent = list => {
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
      for (const i of list) xyz(i).forEach((c, a) => ((lo[a] = Math.min(lo[a], c)), (hi[a] = Math.max(hi[a], c))))
      return lo.map((l, a) => hi[a] - l + 1) // voxels per axis
    }
    const count = v => cur.label.reduce((n, x) => n + (x === v), 0)
    // One edit: the voxels it added (now nonzero) and removed (now 0).
    const edit = async (what, act) => {
      const before = cur.label
      await act()
      cur = await changed(page, before, what)
      const added = [], removed = []
      for (let i = 0; i < before.length; i++) if (before[i] !== cur.label[i]) (cur.label[i] ? added : removed).push(i)
      return { added, removed, before }
    }
    const undo = async (what, want) => {
      const before = cur.label
      await page.getByTestId('undo-btn').click()
      cur = await changed(page, before, what)
      check(same(cur.label, want), `${what}: bitmap not restored`)
    }
    const pick = async id => {
      await page.getByTestId(id).click()
      await page.waitForTimeout(300)
    }
    const path = async pts => {
      await page.mouse.move(...client(pts[0]))
      await page.mouse.down()
      for (const p of pts.slice(1)) await page.mouse.move(...client(p))
      await page.mouse.up()
    }
    const aspect = box.width / box.height

    // D1-15 Sphere brush / eraser: a ball (round in mm) across slices.
    await rowTry('D1-15', async () => {
      const base = cur.label
      await tool(page, 'Brush', 4)
      await pick('brush-mode-SphereBrush')
      const toolBrush = await activeTools(page)
      const ball = await edit('sphere brush', () => drag(page, [0.35, 0.45], [0.36, 0.45], 4))
      const e = extent(ball.added)
      await tool(page, 'Eraser', 3)
      await pick('eraser-mode-SphereEraser')
      const toolEraser = await activeTools(page)
      const er = await edit('sphere eraser', () => drag(page, [0.355, 0.45], [0.356, 0.45], 2))
      const ee = extent(er.removed)
      const ballMM = { y: e[1] * sp[1], z: e[2] * sp[2] }
      row('D1-15', ball.added.length > 0 && !ball.removed.length && e[2] > 1 && Math.abs(ballMM.z - ballMM.y) <= 2 * Math.max(...sp) && !er.added.length && er.removed.length > 0 && ee[2] > 1, {
        tools: [toolBrush, toolEraser], brush: { voxels: ball.added.length, extentVox: e, extentMM: ballMM }, eraser: { removed: er.removed.length, added: er.added.length, extentVox: ee },
      })
      await undo('sphere eraser undo', er.before)
      await undo('sphere brush undo', base)
    })

    // D1-16 ThresholdCircularBrushDynamic: range = radius-3 disk at the first centre + later centres.
    await rowTry('D1-16', async () => {
      const base = cur.label
      await tool(page, 'Threshold', 5)
      await pick('threshold-shape-ThresholdCircularBrush')
      await pick('dynamic-mode-ThresholdDynamic')
      const toolNow = await activeTools(page)
      const [from, to] = [[0.4, 0.4], [0.43, 0.4]]
      const steps = 4
      const at = Array.from({ length: steps + 1 }, (_, i) => [from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps])
      const dyn = await edit('dynamic threshold stroke', () => drag(page, from, to, steps))
      const centres = (await voxAt(at)).filter((v, i, a) => !i || v.some((c, k) => c !== a[i - 1][k]))
      const [c0] = centres
      const disk = []
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (dx * dx + dy * dy <= 9) disk.push(idx([c0[0] + dx, c0[1] + dy, c0[2]]))
      const sample = await intensity([...disk, ...centres.slice(1).map(idx)])
      const [lo, hi] = [Math.min(...sample), Math.max(...sample)]
      const tInt = await intensity(dyn.added)
      await undo('dynamic undo', base)
      await tool(page, 'Brush', 5)
      await pick('brush-mode-CircularBrush')
      const plain = await edit('plain stroke (dynamic path)', () => drag(page, from, to, steps))
      const pInt = await intensity(plain.added)
      const B = new Set(plain.added)
      const outside = pInt.filter(v => v < lo || v > hi).length
      const inRange = tInt.every(v => v >= lo && v <= hi)
      row('D1-16', toolNow.some(t => t.endsWith(':ThresholdCircularBrushDynamic')) && dyn.added.length > 0 && inRange && dyn.added.every(i => B.has(i)) && outside > 0 && !(lo === 50 && hi === 600), {
        tools: toolNow, sampledRange: [lo, hi], centres: centres.length, painted: dyn.added.length, paintedRange: [Math.min(...tInt), Math.max(...tInt)], plain: plain.added.length, plainOutsideRange: outside,
      })
      await undo('plain undo', base)
    })

    // D1-17 scissors: the drag's shape filled into the active segment.
    await rowTry('D1-17', async () => {
      const base = cur.label
      await tool(page, 'Shapes')
      const out = {}
      const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
      await pick('shape-mode-CircleScissor')
      let [c, e] = [[0.6, 0.4], [0.625, 0.4]]
      let [cm, em] = await mmAt([c, e])
      let r = dist(cm, em)
      const circ = await edit('circle scissor', () => drag(page, c, e, 8))
      let x = extent(circ.added)
      out.circle = { tools: await activeTools(page), rMM: r, voxels: circ.added.length, expected: (Math.PI * r * r) / (sp[0] * sp[1]), extentVox: x }
      const okC = x[2] === 1 && Math.abs(circ.added.length / out.circle.expected - 1) < 0.15 && Math.abs(x[0] * sp[0] - 2 * r) <= 2 * sp[0] && Math.abs(x[1] * sp[1] - 2 * r) <= 2 * sp[1]
      await undo('circle scissor undo', base)
      await pick('shape-mode-RectangleScissor')
      const [a, b] = [[0.6, 0.4], [0.64, 0.45]]
      const [am, bm] = await mmAt([a, b])
      const rect = await edit('rectangle scissor', () => drag(page, a, b, 8))
      x = extent(rect.added)
      // Corner voxels inclusive: |corner a - corner b| + 1 voxels per axis.
      const [av, bv] = [toVox(am), toVox(bm)]
      const want = [Math.abs(av[0] - bv[0]) + 1, Math.abs(av[1] - bv[1]) + 1]
      out.rectangle = { tools: await activeTools(page), dragVox: want, extentVox: x, voxels: rect.added.length, fill: rect.added.length / (x[0] * x[1] * x[2]) }
      const okR = x[2] === 1 && Math.abs(x[0] - want[0]) <= 1 && Math.abs(x[1] - want[1]) <= 1 && out.rectangle.fill >= 0.98
      await undo('rectangle scissor undo', base)
      await pick('shape-mode-SphereScissor')
      ;[c, e] = [[0.6, 0.4], [0.62, 0.4]]
      ;[cm, em] = await mmAt([c, e])
      r = dist(cm, em)
      const ball = await edit('sphere scissor', () => drag(page, c, e, 8))
      x = extent(ball.added)
      out.sphere = { tools: await activeTools(page), rMM: r, voxels: ball.added.length, expected: ((4 / 3) * Math.PI * r ** 3) / voxMM3, extentVox: x }
      const okS = x[2] > 1 && Math.abs(ball.added.length / out.sphere.expected - 1) < 0.15
      await undo('sphere scissor undo', base)
      row('D1-17', okC && okR && okS && [circ, rect, ball].every(s => !s.removed.length), { ...out, ok: { circle: okC, rectangle: okR, sphere: okS } })
    })

    // D1-20 LabelMapEditWithContour: a closed freehand loop fills its inside (segment 1, kept).
    const s1c = [0.42, 0.62]
    const loop = rx => Array.from({ length: 33 }, (_, k) => [s1c[0] + rx * Math.cos((k * Math.PI) / 16), s1c[1] + rx * aspect * Math.sin((k * Math.PI) / 16)])
    await rowTry('D1-20', async () => {
      await menuTool(page, 'LabelMapEditWithContour')
      const toolNow = await activeTools(page)
      const [cm, em] = await mmAt([s1c, [s1c[0] + 0.03, s1c[1]]])
      const r = Math.hypot(cm[0] - em[0], cm[1] - em[1])
      const cont = await edit('contour fill', () => path(loop(0.03)))
      const centre = idx(toVox(cm))
      const disc = (Math.PI * r * r) / (sp[0] * sp[1])
      row('D1-20', cont.added.includes(centre) && cur.label[centre] === 1 && cont.added.length >= 0.8 * disc && extent(cont.added)[2] === 1, {
        tools: toolNow, rMM: r, voxels: cont.added.length, disc, centreValue: cur.label[centre],
      })
    })

    // Segment 2: a circle scissor (kept).
    const s2c = [0.6, 0.62]
    await page.getByRole('button', { name: 'Add Segment' }).click()
    await until(page, async () => (await panelRows(page))?.segments.length === 2, 5000, 'tools: add segment 2')
    await tool(page, 'Shapes')
    await pick('shape-mode-CircleScissor')
    const seg2 = await edit('segment 2 circle', () => drag(page, s2c, [s2c[0] + 0.03, s2c[1]], 8))
    check(seg2.added.length && seg2.added.every(i => cur.label[i] === 2), 'segment 2 circle: not value 2')

    // D1-06: a row click moves the crosshair onto that segment.
    await rowTry('D1-06', async () => {
      const got = {}
      for (const [label, v] of [['Segment 1', 1], ['Segment 2', 2]]) {
        const away = await page.evaluate(() => {
          const nv = window.__pane()
          nv.setCrosshairPos(nv.vox2mm([5, 5, 5]))
          return Array.from(nv.getCrosshairPos())
        })
        await page.getByTestId('data-row').filter({ hasText: label }).getByTestId('data-row-title').first().click()
        await page.waitForTimeout(600)
        const mm = await page.evaluate(() => Array.from(window.__pane().getCrosshairPos()))
        const vox = toVox(mm)
        got[label] = { away: toVox(away), crosshairVox: vox, value: cur.label[idx(vox)], want: v }
      }
      row('D1-06', Object.values(got).every(g => g.value === g.want), got)
    })

    // D1-09: the panel shows each segment's voxel count and volume (DOM), refreshed after edits.
    const statsOf = async (label, v) => {
      const svc = (await panelRows(page)).segments.find(s => s.index === v)
      const rowEl = page.getByTestId('data-row').filter({ hasText: label }).first()
      await rowEl.hover()
      await page.waitForTimeout(900)
      // The whole right panel (leaf text right of the viewport) and any hover card.
      const dom = (await page.evaluate(() => [...document.querySelectorAll('body *')].filter(e => !e.children.length && e.getBoundingClientRect().left > window.innerWidth - 300).map(e => e.textContent).join(' '))) + ' ' + (await page.locator('[data-radix-popper-content-wrapper]').allInnerTexts()).join(' ')
      await page.mouse.move(5, 500)
      const n = count(v)
      const volume = await page.evaluate(([id, v]) => window.services.segmentationService.getSegmentation(id)?.segments[v]?.cachedStats?.volume, [(await panelRows(page)).id, v])
      return { drawing: n, service: svc?.count, volume, volumeOk: Math.abs(volume - n * voxMM3) <= 1e-6 * n * voxMM3, dom: dom.replace(/\s+/g, ' ').trim(), shown: dom.includes(String(n)) }
    }
    const stats1 = await statsOf('Segment 1', 1)

    // D1-08 recolour / rename (delete below): the drawing follows the panel.
    const pixel = async p => {
      const [x, y] = client(p)
      const { data } = await sharp(await page.screenshot({ clip: { x: x - 1, y: y - 1, width: 3, height: 3 } })).raw().toBuffer({ resolveWithObject: true })
      const n = data.length / 3 / 4 === 3 ? 4 : 3
      const px = [0, 0, 0]
      for (let i = 0; i < data.length; i += n) for (let k = 0; k < 3; k++) px[k] += data[i + k] / (data.length / n)
      return px.map(Math.round)
    }
    const s2px = [s2c[0] + 0.012, s2c[1] + 0.012 * aspect]
    const recolour = {}
    await rowTry('D1-08', async () => {
      recolour.before = await pixel(s2px)
      await rowAction(page, 'Segment 2', 'Change Color')
      const hex = page.getByTestId('color-picker-dialog').getByLabel('hex')
      await hex.fill('#00FF00')
      await hex.press('Enter')
      await page.getByTestId('color-picker-save-btn').click()
      await page.waitForTimeout(1000)
      recolour.after = await pixel(s2px)
      recolour.swatch = await page.getByTestId('data-row').filter({ hasText: 'Segment 2' }).getByTestId('data-row-colorhex').evaluate(e => getComputedStyle(e).backgroundColor)
      await rowAction(page, 'Segment 2', 'Rename')
      await page.getByTestId('dialog-input').fill('Lesion e2e')
      await page.getByTestId('input-dialog-save-button').click()
      await page.waitForTimeout(500)
      recolour.renamed = { service: (await panelRows(page)).segments.find(s => s.index === 2)?.label, title: await page.getByTestId('data-row').filter({ hasText: 'Lesion e2e' }).count() }
    })

    // D1-18 InterpolateLabelmap: fills between two drawn slices of the ACTIVE segment only.
    await rowTry('D1-18', async () => {
      const z0 = xyz(cur.label.findIndex(v => v === 1))[2]
      const n2 = count(2)
      // A row click jumps to its segment (its slice): select first, then scroll away.
      await page.getByTestId('data-row').filter({ hasText: 'Segment 1' }).getByTestId('data-row-title').first().click()
      await page.waitForTimeout(300)
      await wheel(page, 6)
      await tool(page, 'Brush', 4)
      await pick('brush-mode-CircularBrush')
      const a = await edit('segment 1 second slice', () => drag(page, s1c, [s1c[0] + 0.01, s1c[1]], 4))
      await page.getByTestId('data-row').filter({ hasText: 'Lesion e2e' }).getByTestId('data-row-title').first().click()
      await page.waitForTimeout(300)
      await wheel(page, 6)
      const b = await edit('segment 2 second slice', () => drag(page, s2c, [s2c[0] + 0.01, s2c[1]], 4))
      const z1 = xyz(a.added[0])[2]
      const two = { before: count(2), z: xyz(b.added[0])[2] }
      await page.getByTestId('data-row').filter({ hasText: 'Segment 1' }).getByTestId('data-row-title').first().click()
      await page.waitForTimeout(300)
      const toolNow = await activeTools(page)
      const ip = await edit('interpolate', () => menuTool(page, 'InterpolateLabelmap'))
      const between = new Set(ip.added.map(i => xyz(i)[2]))
      const [lo, hi] = [Math.min(z0, z1), Math.max(z0, z1)]
      const filled = Array.from({ length: Math.max(0, hi - lo - 1) }, (_, k) => lo + 1 + k).every(z => between.has(z))
      row('D1-18', hi - lo >= 2 && filled && ip.added.every(i => cur.label[i] === 1) && !ip.removed.length && count(2) === two.before, {
        tools: toolNow, segment1Slices: [z0, z1], filledSlices: [...between].sort((p, q) => p - q), added: ip.added.length, segment2: { slicesAt: [z0, two.z], voxelsBefore: two.before, after: count(2), firstStroke: n2 },
      })
      // D1-09 refresh: after the edits.
      const stats1b = await statsOf('Segment 1', 1)
      row('D1-09', stats1.service === stats1.drawing && stats1.volumeOk && stats1b.volumeOk && stats1b.service === stats1b.drawing && stats1b.drawing !== stats1.drawing && stats1.shown && stats1b.shown, {
        voxelMM3: voxMM3, before: stats1, afterEdits: stats1b,
      })
    })

    // D1-19 SegmentBidirectional on the active segment (2).
    await rowTry('D1-19', async () => {
      await page.getByTestId('data-row').filter({ hasText: 'Lesion e2e' }).getByTestId('data-row-title').first().click()
      await page.waitForTimeout(400)
      // A 3D ball (not one axial disc): the search runs on the acquisition plane.
      await tool(page, 'Shapes')
      await pick('shape-mode-SphereScissor')
      await edit('segment 2 ball', () => drag(page, s2c, [s2c[0] + 0.02, s2c[1]], 8))
      const plane = await page.evaluate(() => ({ permRAS: window.__pane().volumes[0].permRAS, sliceType: window.__pane().sliceType }))
      await menuTool(page, 'SegmentBidirectional')
      await page.waitForTimeout(1200)
      const ms = await page.evaluate(() => window.services.measurementService.getMeasurements().filter(m => m.toolName === 'Bidirectional').map(m => ({ points: m.points, uid: m.uid })))
      const spans = await page.locator('[data-measurements] span[data-tool-name="Bidirectional"]').evaluateAll(e => e.map(x => ({ ...x.dataset })))
      const ends = (ms[0]?.points ?? []).map(p => toVox([-p[0], -p[1], p[2]]))
      const active = await page.evaluate(id => Object.values(window.services.segmentationService.getSegmentation(id).segments).filter(g => g.active).map(g => g.segmentIndex), (await panelRows(page)).id)
      const values = ends.map(v => cur.label[idx(v)])
      row('D1-19', ms.length === 1 && spans.length === 1 && Number(spans[0].length) > 0 && Number(spans[0].width) > 0 && values.length === 4 && values.every(v => v === 2), {
        plane, affineRows: [0, 4, 8].map(r => cur.affine.slice(r, r + 4).map(v => +v.toFixed(4))), activeSegment: active, segment2Voxels: count(2), toasts: await page.locator('[data-sonner-toast]').allInnerTexts(), measurements: ms.length, span: spans[0] && { length: spans[0].length, width: spans[0].width }, endpointsVox: ends, endpointValues: values,
      })
    })

    // D1-08 delete clears that segment's voxels only.
    await rowTry('D1-08', async () => {
      const n1 = count(1), n2 = count(2)
      await rowAction(page, 'Lesion e2e', 'Delete')
      await until(page, async () => (await panelRows(page))?.segments.length === 1, 5000, 'delete segment 2: row')
      const d = await drawing(page)
      cur = d
      const ok = { colour: recolour.after && recolour.after[1] > recolour.after[0] + 40 && recolour.after[1] > recolour.after[2] + 40 && Math.abs(recolour.after[1] - recolour.before[1]) > 30, rename: recolour.renamed?.service === 'Lesion e2e' && recolour.renamed.title === 1, delete: count(2) === 0 && count(1) === n1 && n2 > 0 }
      row('D1-08', ok.colour && ok.rename && ok.delete, { ...recolour, deleted: { segment2Before: n2, after: count(2), segment1: [n1, count(1)] }, ok })
    })
    await page.screenshot({ path: `${out}nv-D1-seg-tools.png` })
  } finally {
    await browser.close()
  }
}

// C39 SegmentLabelTool on /niivue-viewer (OHIF's segmentation route has no
// such button): the D1 SEG hydrated; hovering a segment shows its label, background none.
async function segLabel() {
  const { browser, page } = await open('niivue-viewer')
  try {
    const thumb = thumbOf(page, '', 'SEG')
    if (!(await until(page, async () => (await thumb.count()) > 0 && (await paneLoaded(page)()), 120000, 'C39: pane + SEG thumbnail'))) return
    await page.waitForTimeout(2000)
    await thumb.first().dblclick()
    await until(page, () => page.getByTestId('yes-hydrate-btn').isVisible(), 30000, 'C39: hydrate prompt')
    await page.getByTestId('yes-hydrate-btn').click()
    let d
    await until(page, async () => (d = await drawing(page)) && d.label.some(v => v), 60000, 'C39: SEG drawing')
    await page.waitForTimeout(1500)
    d = await drawing(page)
    const rows = (await panelRows(page))?.segments ?? []
    const box = await page.locator('[data-viewportid] canvas').first().boundingBox()
    const toVox = mm2vox(d.affine)
    const [nx, ny, nz] = d.dims
    // A 60x60 grid of pane points -> drawing value (off the volume: -1).
    const N = 60
    const pts = []
    for (let j = 1; j < N; j++) for (let i = 1; i < N; i++) pts.push([box.x + (box.width * i) / N, box.y + (box.height * j) / N])
    const mms = await page.evaluate(cs => {
      const nv = window.__pane()
      return cs.map(([x, y]) => {
        const c = nv.clientToCanvas(x, y)
        const m = c && nv.canvasToMM(c[0], c[1])
        return m ? Array.from(m) : null
      })
    }, pts)
    const value = mms.map(m => {
      const v = m && toVox(m)
      return !v || v.some((c, a) => c < 0 || c >= d.dims[a]) ? -1 : d.label[v[0] + nx * (v[1] + ny * v[2])]
    })
    // A segment point whose 4 grid neighbours share its value; a background (0) point.
    const W = N - 1
    const k = value.findIndex((v, i) => v > 0 && [i - 1, i + 1, i - W, i + W].every(n => value[n] === v))
    const bgk = value.findIndex((v, i) => v === 0 && [i - 1, i + 1, i - W, i + W].every(n => value[n] === 0))
    const hover = async p => {
      await page.mouse.move(...p, { steps: 3 })
      await page.waitForTimeout(400)
      return page.locator('[data-segment-label]').evaluateAll(e => e.map(x => x.dataset.segmentLabel))
    }
    if (!check(k >= 0 && bgk >= 0, `C39: no interior segment / background point on the shown slice (${nz} slices)`)) return
    const want = rows.find(r => r.index === value[k])?.label
    const off = await hover(pts[k])
    await menuTool(page, 'SegmentLabelTool')
    const on = await hover(pts[k])
    const bg = await hover(pts[bgk])
    await page.screenshot({ path: `${out}nv-D1-seg-label.png` })
    const labelMode = await page.evaluate(() => window.extensionManager.getModuleEntry('@ohif/extension-cornerstone.utilityModule.common').exports.getCornerstoneLibraries().cornerstoneTools.ToolGroupManager.getAllToolGroups().map(g => `${g.id}: SegmentLabelTool=${g.getToolInstance('SegmentLabelTool')?.mode} SegmentLabel=${g.getToolInstance('SegmentLabel')?.mode}`))
    row('C39', !off.length && !!want && on.length === 1 && on[0] === want && !bg.length, { segmentValue: value[k], panelLabel: want, beforeToggle: off, onSegment: on, background: bg, segmentLabelMode: labelMode, paneToolGroup: await page.evaluate(() => document.querySelector('[data-viewportid]').dataset.viewportid) })
  } finally {
    await browser.close()
  }
}

// D1-28 SR: the measurement panel's Save (new series) on /niivue-viewer, persisted across a restart.
async function srSave() {
  const SR = `e2e SR ${Date.now()}`
  const lengths = page => page.locator('[data-measurements] span[data-tool-name="Length"]').evaluateAll(e => e.map(x => Number(x.dataset.length)))
  let drawn
  {
    const { browser, page } = await open('niivue-viewer')
    try {
      if (!(await until(page, paneLoaded(page), 120000, 'sr: pane'))) return
      await page.waitForTimeout(2000)
      // One tile (the multiplanar canvas would put the clicks in different planes), the
      // acquisition plane as cornerstone's stack. SR_PLANE=axial repros a reformatted-plane
      // save failure (e2e/out/seg-sr-axial-finding.*).
      await page.evaluate(sliceType => window.commandsManager.runCommand('niivueSetSliceType', { sliceType }), process.env.SR_PLANE ?? 'sagittal')
      await page.waitForTimeout(500)
      const b = await page.locator('[data-viewportid]').first().boundingBox()
      await menuTool(page, 'Length')
      for (const [fx, fy] of [[0.35, 0.4], [0.55, 0.42]]) {
        await page.mouse.move(b.x + b.width * fx, b.y + b.height * fy, { steps: 5 })
        await page.mouse.click(b.x + b.width * fx, b.y + b.height * fy)
        await page.waitForTimeout(400)
      }
      await page.waitForTimeout(1200)
      await page.screenshot({ path: `${out}nv-D1-sr-drawn.png` })
      await page.getByTestId('prompt-begin-tracking-yes-btn').click()
      await page.waitForTimeout(800)
      ;[drawn] = await lengths(page)
      if (!(await page.locator('[data-cy=trackedMeasurements-panel]').last().isVisible())) await page.getByTestId('trackedMeasurements-btn').click()
      await page.waitForTimeout(800)
      await page.locator('button:visible').filter({ hasText: /^\s*Save\s*$/ }).click()
      await page.getByTestId('report-destination-new').click()
      await page.getByTestId('dialog-input').fill(SR)
      await page.getByTestId('input-dialog-save-button').click()
      await until(page, async () => (await qidoSeries()).some(s => s.modality === 'SR' && s.description === SR), 30000, 'D1-28 SR: not in QIDO')
    } finally {
      await browser.close()
    }
  }
  await stopServer()
  await startServer()
  const listed = (await qidoSeries()).filter(s => s.modality === 'SR' && s.description === SR)
  const { browser, page } = await open('niivue-viewer')
  try {
    await until(page, async () => (await page.getByText(SR, { exact: true }).count()) > 0, 120000, 'D1-28 SR: thumbnail after restart')
    await page.waitForTimeout(2000)
    await page.getByText(SR, { exact: true }).first().dblclick()
    await page.getByTestId('yes-hydrate-btn').click({ timeout: 60000 })
    let got = []
    await until(page, async () => (got = await lengths(page)).length > 0, 30000, 'D1-28 SR: hydrated Length')
    row('D1-28', listed.length === 1 && got.length === 1 && Math.abs(got[0] - drawn) <= 0.1, { description: SR, drawnLength: drawn, qidoAfterRestart: listed.length, hydratedLength: got })
  } finally {
    await browser.close()
  }
}

// D4-05: Save -> DICOM RTSS of a hydrated RTSTRUCT, reload + hydrate: same ROI names and voxel counts.
async function rtss() {
  const study = studies.D4
  const RT = `e2e RTSS ${Date.now()}`
  const rowsOf = async page => (await panelRows(page))?.segments.map(s => ({ label: s.label, count: s.count }))
  const hydrate = async (page, thumb, what) => {
    if (!(await until(page, async () => (await thumb.count()) > 0, 120000, `${what}: thumbnail`))) return
    await page.waitForTimeout(2000)
    await thumb.first().dblclick()
    await until(page, () => page.getByTestId('yes-hydrate-btn').isVisible(), 60000, `${what}: hydrate prompt`)
    await page.getByTestId('yes-hydrate-btn').click()
    let r
    await until(page, async () => (r = await rowsOf(page))?.length > 0 && r.every(s => s.count > 0), 60000, `${what}: panel rows with counts`)
    await page.waitForTimeout(1000)
    return rowsOf(page)
  }
  let orig, before
  {
    const { browser, page } = await open('niivue-viewer', study)
    try {
      orig = await hydrate(page, thumbOf(page, '', 'RTSTRUCT'), 'D4-05 original')
      if (!orig) return
      await page.getByTestId('panelSegmentationWithToolsContour-btn').click()
      await page.waitForTimeout(500)
      before = await qidoSeries(study)
      await moreMenu(page, 'Rename')
      await page.getByTestId('dialog-input').fill(RT)
      await page.getByTestId('input-dialog-save-button').click()
      await moreMenu(page, 'Save', 'DICOM RTSS')
      await until(page, async () => (await qidoSeries(study)).some(s => s.modality === 'RTSTRUCT' && s.description === RT), 60000, 'D4-05: saved RTSS not in QIDO')
    } finally {
      await browser.close()
    }
  }
  const added = (await qidoSeries(study)).filter(s => !before.some(b => b.uid === s.uid))
  const { browser, page } = await open('niivue-viewer', study)
  try {
    const back = await hydrate(page, thumbOf(page, RT, 'RTSTRUCT'), 'D4-05 reload')
    const label = (await panelRows(page))?.label
    const key = r => JSON.stringify([...(r ?? [])].sort((a, b) => a.label.localeCompare(b.label)))
    row('D4-05', added.length === 1 && label === RT && key(back) === key(orig), { stored: added, hydratedLabel: label, original: orig, reloaded: back })
  } finally {
    await browser.close()
  }
}

const groups = process.argv.slice(2)
const want = g => !groups.length || groups.includes(g)
try {
  await startServer()
  if (want('tools')) await tools()
  if (groups.includes('hotkeys')) await rowTry('C40', hotkeys)
  if (want('tools') || want('label')) await rowTry('C39', segLabel)
  if (want('rt')) await rowTry('D4-05', rtss)
  if (want('sr')) await rowTry('D1-28', srSave)
  const cs = want('main') && (await csRoute())
  const ref = want('main') && (await edit())
  if (result.route) {
    const swap = { Capture: 'NiivueCapture', Crosshairs: 'NiivueCrosshair' }
    // NiiVue's own menus (README toolbar), declared, not tolerated silently.
    const NV_ONLY = ['NiivueWindowLevel', 'NiivueWLAuto', 'NiivueColormap', 'NiivueCmapGray', 'NiivueClip', 'NiivueClipNone']
    // The NiiVue viewer bar omits 3D Rotate: a NiiVue render pane rotates on drag.
    const want = cs.primary.map(id => swap[id] ?? id).filter(id => id !== 'TrackballRotate')
    result.route.primary = result.route.primary.filter(id => !NV_ONLY.includes(id))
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
