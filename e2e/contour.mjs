// D1-21..23: contour segmentation on /niivue-viewer, driven through OHIF's
// contour panel and its tools. Rows print as JSON; exit 1 on any miss.
// node e2e/contour.mjs   (RIG_URL=http://localhost:3100/ohif with scripts/dev.sh)
import { createRequire } from 'node:module'
const require = createRequire(new URL('../viewers/package.json', import.meta.url))
const { chromium, selectors } = require('@playwright/test')
selectors.setTestIdAttribute('data-cy')
const studies = require('../scripts/studies.json')
const out = new URL('out/', import.meta.url).pathname
const GPU = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']
const problems = []
const result = {}
const check = (ok, what) => ok || problems.push(what)

const browser = await chromium.launch({ args: GPU })
const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true })).newPage()
const dcmjs = require('dcmjs')
const readDicom = async download => {
  const buf = require('node:fs').readFileSync(await download.path())
  const ds = dcmjs.data.DicomMessage.readFile(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))
  return dcmjs.data.DicomMetaDictionary.naturalizeDataset(ds.dict)
}
await page.addInitScript(() => {
  localStorage.setItem('shownTours', JSON.stringify(['basicViewerTour']))
  window.__nvOf = el => {
    const k = el && Object.keys(el).find(k => k.startsWith('__reactFiber$'))
    for (let f = el?.[k]; f; f = f.return)
      for (let h = f.memoizedState; h && typeof h === 'object' && 'next' in h; h = h.next) {
        const v = h.memoizedState?.current
        if (v?.canvas instanceof HTMLCanvasElement && 'volumes' in v) return v
      }
  }
  window.__pane = () => window.__nvOf(document.querySelector('[data-viewportid]'))
  // Shoelace area (slice mm^2) of every ring: outers minus holes.
  const ringArea = r => Math.abs(r.reduce((s, p, i) => s + p.x * r[(i + 1) % r.length].y - r[(i + 1) % r.length].x * p.y, 0)) / 2
  window.__area = a => a.polygons.reduce((s, p) => s + ringArea(p.outer) - p.holes.reduce((h, r) => h + ringArea(r), 0), 0)
  window.__shapes = () =>
    window.__pane().annotations.map(a => ({ id: a.id, group: a.group, label: a.label, n: a.polygons.length, holes: a.polygons.reduce((s, p) => s + p.holes.length, 0), stroke: a.style?.strokeColor?.map(v => Math.round(v * 255)), fill: a.style?.fillColor?.[3], tool: a.shape?.type, area: Math.round(window.__area(a)) }))
})
page.on('pageerror', e => problems.push(`pageerror ${e.message.slice(0, 200)}`))
page.on('console', m => m.type() === 'error' && !/status of 403/.test(m.text()) && console.error(`console: ${m.text().slice(0, 300)}`))
const until = async (ok, ms, what) => {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    if (await ok().catch(() => false)) return true
    await page.waitForTimeout(250)
  }
  problems.push(`${what}: not within ${ms / 1000} s`)
  return false
}
const shapes = () => page.evaluate(() => window.__shapes())
const measurementRows = () => page.evaluate(() => window.services.measurementService.getMeasurements().length)
let box
const at = p => [box.x + p[0] * box.width, box.y + p[1] * box.height]
async function drag(path) {
  await page.mouse.move(...at(path[0]))
  await page.mouse.down()
  for (const p of path.slice(1)) await page.mouse.move(...at(p), { steps: 12 })
  await page.mouse.up()
  await page.waitForTimeout(300)
}
async function clicks(points, dbl = true) {
  for (const p of points) {
    await page.mouse.click(...at(p))
    await page.waitForTimeout(120)
  }
  if (dbl) await page.mouse.dblclick(...at(points[0]))
  await page.waitForTimeout(300)
}
const square = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]
let rows = async (id, fn) => {
  try {
    const before = problems.length
    const detail = await fn()
    console.log(JSON.stringify({ row: id, pass: problems.length === before, detail }))
  } catch (e) {
    problems.push(`${id}: ${e.message.split('\n')[0]}`)
    console.log(JSON.stringify({ row: id, pass: false, detail: e.message.split('\n')[0] }))
  }
}

try {
  await page.goto(`${process.env.RIG_URL ?? 'http://localhost:3000'}/niivue-viewer?StudyInstanceUIDs=${studies.D1}`, { timeout: 60000 })
  await page.getByTestId('panelSegmentationWithToolsContour-btn').click({ timeout: 60000 })
  await until(() => page.evaluate(() => !!window.__pane()?.volumes?.[0]), 120000, 'pane')
  await page.waitForTimeout(2000)
  await page.evaluate(() => window.commandsManager.runCommand('niivueSetSliceType', { sliceType: 'axial' }))
  box = await page.locator('[data-viewportid] canvas').first().boundingBox()

  const only = process.argv[2] ? new RegExp(process.argv[2]) : null
  const rows0 = rows
  rows = async (id, fn) => (!only || only.test(id) || id === 'D1-21 freehand' ? rows0(id, fn) : undefined)
  await rows('D1-21 freehand', async () => {
    await page.getByTestId('addSegmentation').click()
    await until(async () => (await page.getByTestId('data-row').count()) === 1, 10000, 'segment row')
    await page.getByTestId('PlanarFreehandContourSegmentationTool-btn').click()
    await drag(square(0.4, 0.4, 0.6, 0.6))
    const s = await shapes()
    check(s.length === 1 && s[0].group.startsWith('seg:') && s[0].label === 1, `freehand: ${JSON.stringify(s)}`)
    check((await measurementRows()) === 0, 'freehand: contour became a measurement row')
    await page.screenshot({ path: `${out}contour-freehand.png` })
    return s
  })

  const ofLabel = (s, l) => s.filter(x => x.label === l)
  const row = label => page.getByTestId('data-row').filter({ hasText: label }).first()
  const rowAction = async (label, action) => {
    await row(label).getByTestId('actionsMenuTrigger').click()
    await page.getByTestId(action).click()
    await page.waitForTimeout(300)
  }
  let one
  await rows('D1-21 merge', async () => {
    const before = await shapes()
    await drag(square(0.55, 0.55, 0.65, 0.65))
    const s = await shapes()
    one = s[0]
    check(s.length === 1 && s[0].area > before[0].area, `merge: ${JSON.stringify(s)}`)
    return { before: before[0].area, after: s[0]?.area }
  })
  // cornerstone 5.12: a stroke merges with its own segment only; others overlap untouched.
  await rows('D1-21 another segment overlaps', async () => {
    await page.getByRole('button', { name: 'Add Segment' }).click()
    await until(async () => (await page.getByTestId('data-row').count()) === 2, 5000, 'segment 2 row')
    await drag(square(0.3, 0.3, 0.45, 0.45))
    const s = await shapes()
    const [a] = ofLabel(s, 1), [b] = ofLabel(s, 2)
    check(a && b && a.area === one.area && b.area > 0, `overlap: ${JSON.stringify(s)}`)
    check(b && JSON.stringify(b.stroke) !== JSON.stringify(a?.stroke), 'overlap: segment 2 drawn in segment 1 colour')
    one = a
    return { segment1: a?.area, segment2: b?.area, colours: [a?.stroke, b?.stroke] }
  })
  await rows('D1-21 locked segment', async () => {
    await rowAction('Segment 1', 'LockToggle')
    await drag(square(0.5, 0.35, 0.62, 0.5))
    const s = await shapes()
    const [a] = ofLabel(s, 1)
    check(a?.area === one.area, `lock: segment 1 ${one.area} -> ${a?.area}`)
    await rowAction('Segment 1', 'LockToggle')
    return { segment1: a?.area, segment2: ofLabel(s, 2).map(x => x.area) }
  })
  await rows('D1-21 shift hole + undo', async () => {
    await row('Segment 1').getByTestId('data-row-title').click()
    await page.waitForTimeout(300)
    await page.keyboard.down('Shift')
    await drag(square(0.47, 0.47, 0.53, 0.53))
    await page.keyboard.up('Shift')
    const s = await shapes()
    const [a] = ofLabel(s, 1)
    check(a?.holes === 1 && a.area < one.area && !s.some(x => x.label < 0), `hole: ${JSON.stringify(s)}`)
    await page.getByTestId('undo-btn').click()
    await page.waitForTimeout(300)
    const u = ofLabel(await shapes(), 1)[0]
    check(u?.holes === 0 && u.area === one.area, `hole undo: ${JSON.stringify(u)}`)
    return { holes: a?.holes, area: a?.area, undone: u?.area }
  })
  await rows('D1-21 hidden segment', async () => {
    await row('Segment 2').getByTestId('data-row-visibility-toggle').click()
    await page.waitForTimeout(300)
    const s = await shapes()
    const shown = await page.evaluate(() => window.__pane().annotationScreenShapes.length)
    check(ofLabel(s, 2).every(x => x.fill === 0), `hidden: fill ${JSON.stringify(ofLabel(s, 2))}`)
    await page.screenshot({ path: `${out}contour-hidden.png` })
    await row('Segment 2').getByTestId('data-row-visibility-toggle').click()
    return { fill: ofLabel(s, 2).map(x => x.fill), projected: shown }
  })
  for (const [id, btn, pts] of [
    ['D1-21 spline', 'SplineContourSegmentationTool', [[0.62, 0.2], [0.75, 0.22], [0.78, 0.33], [0.64, 0.34]]],
    ['D1-21 livewire', 'LivewireContourSegmentationTool', [[0.25, 0.62], [0.36, 0.6], [0.37, 0.72], [0.26, 0.73]]],
  ])
    await rows(id, async () => {
      const before = (await shapes()).length
      await page.getByTestId(`${btn}-btn`).click()
      await page.waitForTimeout(300)
      await clicks([...pts, pts[0]], false)
      const s = await shapes()
      const added = s.length - before
      check(added === 1 && s.at(-1).group.startsWith('seg:'), `${id}: ${JSON.stringify(s.at(-1))} (+${added})`)
      check((await measurementRows()) === 0, `${id}: contour became a measurement row`)
      return s.at(-1)
    })
  await rows('D1-21 delete segment', async () => {
    const before = await shapes()
    await rowAction('Segment 2', 'Delete')
    await until(async () => (await page.getByTestId('data-row').count()) === 1, 5000, 'segment 2 deleted')
    const s = await shapes()
    check(s.every(x => x.label === 1), `delete: ${JSON.stringify(s)}`)
    await page.getByTestId('undo-btn').click()
    await until(async () => (await page.getByTestId('data-row').count()) === 2, 5000, 'delete undo: row')
    const u = await shapes()
    check(ofLabel(u, 2).length === ofLabel(before, 2).length, `delete undo: ${JSON.stringify(u)}`)
    await page.getByTestId('redo-btn').click()
    await until(async () => (await page.getByTestId('data-row').count()) === 1, 5000, 'delete redo: row')
    return { after: s.map(x => x.label), undone: u.map(x => x.label) }
  })
  // A hole and a coronal contour, so the export and round trip cover both.
  await rows('D1-21 hole + coronal before export', async () => {
    await row('Segment 1').getByTestId('data-row-title').click()
    await page.getByTestId('PlanarFreehandContourSegmentationTool-btn').click()
    await page.waitForTimeout(300)
    await page.keyboard.down('Shift')
    await drag(square(0.47, 0.47, 0.53, 0.53))
    await page.keyboard.up('Shift')
    await page.evaluate(() => window.commandsManager.runCommand('niivueSetSliceType', { sliceType: 'coronal' }))
    await page.waitForTimeout(800)
    await drag(square(0.45, 0.45, 0.55, 0.52))
    const s = await shapes()
    await page.evaluate(() => window.commandsManager.runCommand('niivueSetSliceType', { sliceType: 'axial' }))
    await page.waitForTimeout(800)
    const coronal = await page.evaluate(() => window.__pane().annotations.filter(a => a.group.startsWith('seg:') && a.sliceType === 1).length)
    check(s.some(x => x.label === 1 && x.holes > 0) && coronal === 1, `hole + coronal: holes ${s.map(x => x.holes)} coronal ${coronal}`)
    return { holes: s.reduce((n, x) => n + x.holes, 0), coronal }
  })
  let exported // segment 1's voxels when saved
  // C3: panel statistics and export. The SEG is the shapes rasterized as the
  // panel counts them; the RTSTRUCT carries the drawn rings themselves.
  await rows('D1-21 stats + SEG/RTSS export', async () => {
    const info = await page.evaluate(() => {
      const svc = window.services.segmentationService
      const id = svc.getActiveSegmentation(document.querySelector('[data-viewportid]').dataset.viewportid).segmentationId
      const seg = svc.getSegmentation(id)
      const shapes = window.__pane().annotations.filter(a => a.group === `seg:${id}`)
      return { id, count: seg.segments[1]?.cachedStats?.count, rings: shapes.reduce((n, a) => n + a.polygons.reduce((m, p) => m + 1 + p.holes.length, 0), 0), first: shapes[0]?.polygons[0]?.outer[0] }
    })
    check(info.count > 0, `stats: segment 1 count ${info.count}`)
    exported = info.count
    const segDl = page.waitForEvent('download', { timeout: 30000 })
    await page.evaluate(id => window.commandsManager.runCommand('downloadSegmentation', { segmentationId: id }), info.id)
    const seg = await readDicom(await segDl)
    const frames = seg.NumberOfFrames
    const bits = new Uint8Array(seg.PixelData[0] ?? seg.PixelData)
    let voxels = 0
    for (const b of bits) for (let k = 0; k < 8; k++) voxels += (b >> k) & 1
    check(seg.Modality === 'SEG' && seg.SegmentSequence?.length === 1 && voxels === info.count, `SEG: ${seg.Modality} segments ${seg.SegmentSequence?.length} voxels ${voxels} vs panel ${info.count}`)
    const rtDl = page.waitForEvent('download', { timeout: 30000 })
    await page.evaluate(id => window.commandsManager.runCommand('downloadRTSS', { segmentationId: id }), info.id)
    const rt = await readDicom(await rtDl)
    const contours = rt.ROIContourSequence?.[0]?.ContourSequence ?? []
    const p0 = contours[0]?.ContourData?.slice(0, 3)
    check(rt.Modality === 'RTSTRUCT' && contours.length === info.rings && Math.abs(-p0?.[0] - info.first.x) < 1e-3 && Math.abs(-p0?.[1] - info.first.y) < 1e-3, `RTSS: ${rt.Modality} ${contours.length} contours vs ${info.rings} rings, first ${p0} vs ${JSON.stringify(info.first)}`)
    return { panelCount: info.count, segVoxels: voxels, frames, rtContours: contours.length, rings: info.rings }
  })
  // D1-23: OHIF's contour utilities, as its option panels run them.
  const run = (name, opts = {}) => page.evaluate(([n, o]) => window.commandsManager.runCommand(n, o), [name, opts])
  const segId = () => page.evaluate(() => window.services.segmentationService.getActiveSegmentation(document.querySelector('[data-viewportid]').dataset.viewportid).segmentationId)
  const points = s => s.reduce((n, x) => n + x.pts, 0)
  await page.evaluate(() => {
    const prev = window.__shapes
    window.__shapes = () => prev().map((x, i) => ({ ...x, pts: window.__pane().annotations[i].polygons.reduce((n, p) => n + p.outer.length, 0) }))
  })
  await rows('D1-23 combine (merge, subtract) + undo', async () => {
    const id = await segId()
    await page.getByRole('button', { name: 'Add Segment' }).click()
    await until(async () => (await page.getByTestId('data-row').count()) === 2, 5000, 'combine: segment 2')
    await page.getByTestId('PlanarFreehandContourSegmentationTool-btn').click()
    // Disjoint from segment 1 on its slice: merge adds the areas, subtract keeps 1.
    await drag(square(0.8, 0.1, 0.9, 0.2))
    const before = await shapes()
    await run('applyLogicalContourOperation', { segmentAInfo: { segmentationId: id, segmentIndex: 1 }, segmentBInfo: { segmentationId: id, segmentIndex: 2 }, resultSegmentInfo: { segmentationId: id, segmentIndex: 1 }, logicalOperation: 0 })
    const merged = await shapes()
    const area = (s, l) => ofLabel(s, l).reduce((n, x) => n + x.area, 0)
    check(Math.abs(area(merged, 1) - (area(before, 1) + area(before, 2))) <= 2, `union: ${area(before, 1)} + ${area(before, 2)} -> ${area(merged, 1)}`)
    await page.getByTestId('undo-btn').click()
    await page.waitForTimeout(300)
    const undone = await shapes()
    check(area(undone, 1) === area(before, 1) && undone.length === before.length, `union undo: ${area(undone, 1)} vs ${area(before, 1)}`)
    await run('applyLogicalContourOperation', { segmentAInfo: { segmentationId: id, segmentIndex: 1 }, segmentBInfo: { segmentationId: id, segmentIndex: 2 }, resultSegmentInfo: { segmentationId: id, segmentIndex: 1 }, logicalOperation: 1 })
    const diff = await shapes()
    check(Math.abs(area(diff, 1) - area(before, 1)) <= 2, `subtract disjoint: ${area(diff, 1)} vs ${area(before, 1)}`)
    return { a: area(before, 1), b: area(before, 2), union: area(merged, 1), undone: area(undone, 1) }
  })
  await rows('D1-23 duplicate segment', async () => {
    const id = await segId()
    const before = await shapes()
    await rowAction('Segment 1', 'Duplicate')
    await until(async () => (await page.getByTestId('data-row').count()) === 3, 5000, 'duplicate: row')
    const s = await shapes()
    check(ofLabel(s, 3).length === ofLabel(before, 1).length, `duplicate: ${ofLabel(s, 3).length} vs ${ofLabel(before, 1).length}`)
    await run('deleteSegment', { segmentationId: id, segmentIndex: 3 })
    return { copies: ofLabel(s, 3).map(x => x.area) }
  })
  await rows('D1-23 smooth + decimate', async () => {
    await row('Segment 1').getByTestId('data-row-title').click()
    await page.waitForTimeout(300)
    const before = ofLabel(await shapes(), 1)
    // Through OHIF's Smooth Contours button and its option panel.
    await page.getByTestId('SmoothContours-btn').click()
    await page.getByRole('button', { name: 'Remove Points' }).click({ timeout: 10000 })
    await page.waitForTimeout(300)
    const dec = ofLabel(await shapes(), 1)
    check(points(dec) < points(before) && Math.abs(dec.reduce((n, x) => n + x.area, 0) / before.reduce((n, x) => n + x.area, 0) - 1) < 0.02, `decimate: ${points(before)} -> ${points(dec)} pts`)
    await page.getByRole('button', { name: 'Smooth Edges' }).click()
    await page.waitForTimeout(300)
    await page.keyboard.press('Escape')
    const sm = ofLabel(await shapes(), 1)
    // A no-op keeps the decimated square's 4 corners and its area.
    check(points(sm) > points(dec) && Math.abs(sm.reduce((n, x) => n + x.area, 0) / dec.reduce((n, x) => n + x.area, 0) - 1) < 0.1, `smooth: ${points(dec)} -> ${points(sm)} pts, area ${dec.map(x => x.area)} -> ${sm.map(x => x.area)}`)
    return { points: [points(before), points(dec), points(sm)], area: [before, dec, sm].map(l => l.reduce((n, x) => n + x.area, 0)) }
  })
  await rows('D1-23 simplify: holes, small pieces', async () => {
    const id = await segId()
    await page.getByTestId('PlanarFreehandContourSegmentationTool-btn').click()
    await page.keyboard.down('Shift')
    await drag(square(0.47, 0.47, 0.53, 0.53))
    await page.keyboard.up('Shift')
    const holed = ofLabel(await shapes(), 1)
    await run('convertContourHoles')
    await until(async () => (await page.getByTestId('data-row').count()) === 3, 5000, 'holes to segment: row')
    const conv = await shapes()
    const holeArea = holed.reduce((n, x) => n + x.holes, 0)
    check(holeArea === 1 && ofLabel(conv, 3).length === 1, `holes -> segment: ${JSON.stringify(ofLabel(conv, 3))}`)
    await run('deleteSegment', { segmentationId: id, segmentIndex: 3 })
    await row('Segment 1').getByTestId('data-row-title').click()
    await page.waitForTimeout(300)
    await run('removeContourHoles')
    const filled = ofLabel(await shapes(), 1)
    check(filled.every(x => x.holes === 0), `fill holes: ${JSON.stringify(filled)}`)
    // Per piece (a shape can hold several after a merge): drop the smallest.
    const pieces = await page.evaluate(() => window.__pane().annotations.filter(a => a.label === 1 && a.group.startsWith('seg:')).flatMap(a => a.polygons.map(p => Math.round(window.__area({ polygons: [p] })))))
    const small = Math.min(...pieces)
    await run('removeSmallContours', { areaThreshold: small + 1 })
    const left = await page.evaluate(() => window.__pane().annotations.filter(a => a.label === 1 && a.group.startsWith('seg:')).flatMap(a => a.polygons.map(p => Math.round(window.__area({ polygons: [p] })))))
    check(left.length === pieces.length - 1 && left.every(x => x > small), `remove small (< ${small + 1} mm2): ${pieces} -> ${left}`)
    return { holes: holeArea, converted: ofLabel(conv, 3).map(x => x.area), pieces, left }
  })
  // D1-22: Sculptor pushes the active segment's outline out of its cursor.
  await rows('D1-22 sculptor + undo', async () => {
    await row('Segment 1').getByTestId('data-row-title').click()
    await page.waitForTimeout(300)
    await page.getByTestId('SculptorTool-btn').click()
    await page.waitForTimeout(300)
    // The cursor circle (cornerstone's CircleSculptCursor): smaller near the outline.
    const ringPx = async p => {
      await page.mouse.move(...at(p))
      await page.waitForTimeout(150)
      return page.evaluate(() => {
        const r = [...document.querySelectorAll('[data-viewportid] div')].find(d => d.style.borderRadius === '50%' && d.style.display === 'block')
        return r ? parseFloat(r.style.width) : 0
      })
    }
    const ringFar = await ringPx([0.5, 0.5])
    const ringNear = await ringPx([0.597, 0.5])
    const ringAt = await ringPx([0.5, 0.5])
    await page.screenshot({ path: `${out}contour-sculpt-cursor.png`, clip: { x: at([0.5, 0.5])[0] - 60, y: at([0.5, 0.5])[1] - 60, width: 120, height: 120 } })
    void ringAt
    check(ringFar > 0 && ringNear > 0 && ringNear < ringFar, `sculpt cursor: ${ringFar} px inside, ${ringNear} px near the edge`)
    const before = ofLabel(await shapes(), 1)
    const total = l => l.reduce((n, x) => n + x.area, 0)
    // From inside the segment's first square (0.4..0.6) across its right edge.
    await drag([[0.55, 0.5], [0.6, 0.5], [0.64, 0.5]])
    const after = ofLabel(await shapes(), 1)
    check(total(after) > total(before), `sculpt: ${total(before)} -> ${total(after)}`)
    await page.screenshot({ path: `${out}contour-sculpt.png` })
    await page.getByTestId('undo-btn').click()
    await page.waitForTimeout(300)
    const undone = ofLabel(await shapes(), 1)
    check(total(undone) === total(before), `sculpt undo: ${total(undone)} vs ${total(before)}`)
    // Dynamic Cursor Size (OHIF's default): a press just inside the edge
    // sculpts with a circle as small as that gap; switched off, the full one.
    const grow = async () => {
      const b = total(ofLabel(await shapes(), 1))
      await drag([[0.597, 0.5], [0.62, 0.5]])
      const a = total(ofLabel(await shapes(), 1))
      await page.getByTestId('undo-btn').click()
      await page.waitForTimeout(300)
      return a - b
    }
    const dynamic = await grow()
    await run('setDynamicCursorSizeForSculptorTool', { value: false })
    const fixed = await grow()
    await run('setDynamicCursorSizeForSculptorTool', { value: true })
    check(dynamic > 0 && fixed > 2 * dynamic, `dynamic cursor: grew ${dynamic} vs ${fixed} mm2 off`)
    return { before: total(before), after: total(after), undone: total(undone), dynamic, fixed }
  })
  await rows('D1-23 ops leave a locked segment', async () => {
    await row('Segment 1').getByTestId('data-row-title').click()
    await rowAction('Segment 1', 'LockToggle')
    const before = JSON.stringify(ofLabel(await shapes(), 1))
    await run('smoothContours')
    await run('decimateContours')
    await run('removeContourHoles')
    await page.waitForTimeout(300)
    const after = JSON.stringify(ofLabel(await shapes(), 1))
    await rowAction('Segment 1', 'LockToggle')
    check(after === before, 'locked segment changed by smooth/decimate/fill holes')
    return { unchanged: after === before }
  })
  await rows('D1-21 Length / W-L press does not grab a segment', async () => {
    await page.getByTestId('MeasurementTools-split-button-primary').click().catch(() => page.getByTestId('Length-btn').click())
    await page.waitForTimeout(300)
    const segs = async () => JSON.stringify(await page.evaluate(() => window.__pane().annotations.filter(a => a.group.startsWith('seg:')).map(a => a.polygons)))
    const before = await segs()
    await drag([[0.45, 0.45], [0.5, 0.52]])
    await page.getByTestId('WindowLevel-btn').click().catch(() => {})
    await page.waitForTimeout(300)
    await drag([[0.45, 0.45], [0.42, 0.4]])
    check(before !== '[]' && (await segs()) === before, 'grab: a Length or W/L press moved a contour segment')
    return { measurements: await measurementRows() }
  })
  // The saved RTSS opens as any RTSTRUCT does on a NiiVue pane: rasterized to
  // a labelmap (rtDrawing.ts), which must cover what the contours cover.
  await rows('D1-21 RTSS round trip', async () => {
    const want = exported
    const uid = await page.evaluate(() => window.services.displaySetService.getActiveDisplaySets().find(d => d.SOPClassHandlerId?.endsWith('dicom-rt'))?.displaySetInstanceUID)
    check(uid, 'RTSS round trip: no RTSTRUCT display set for the download')
    await page.getByTestId('panelSegmentationWithToolsLabelMap-btn').click()
    await page.locator(`#thumbnail-${uid}`).dblclick()
    await until(() => page.getByTestId('yes-hydrate-btn').isVisible(), 30000, 'RTSS round trip: hydrate prompt')
    await page.getByTestId('yes-hydrate-btn').click()
    // A hydrated RTSTRUCT is a contour segmentation (OHIF's segmentation mode).
    let got
    await until(async () => (got = await page.evaluate(id => window.services.segmentationService.getSegmentation(id)?.segments[1]?.cachedStats?.count, uid)) > 0, 30000, 'RTSS round trip: contour segment counts')
    await page.screenshot({ path: `${out}contour-rtss-reload.png` })
    check(Math.abs(got / want - 1) < 0.02, `RTSS round trip: ${got} voxels vs ${want} drawn`)
    check(await page.evaluate(id => window.services.segmentationService.getSegmentation(id)?.representationData?.Labelmap === undefined, uid), 'RTSS round trip: hydrated as a labelmap')
    await page.evaluate(id => window.services.segmentationService.remove(id), uid)
    await page.waitForTimeout(500)
    return { contourVoxels: want, reloadedVoxels: got }
  })
  await rows('D1-21 brush then contour tool', async () => {
    const drawn = () => page.evaluate(async () => {
      const d = await window.commandsManager.runCommand('niivueGetDrawing')
      return d ? d.label.reduce((n, v) => n + (v > 0), 0) : 0
    })
    await page.getByTestId('panelSegmentationWithToolsLabelMap-btn').click()
    await page.getByTestId('addSegmentation').click()
    await page.waitForTimeout(500)
    await page.getByTestId('Brush-btn').click()
    await page.waitForTimeout(300)
    const labelVoxels = await drawn()
    await page.getByTestId('panelSegmentationWithToolsContour-btn').click()
    await row('Segment 1').getByTestId('data-row-title').click()
    await page.getByTestId('PlanarFreehandContourSegmentationTool-btn').click()
    await page.waitForTimeout(300)
    const before = (await shapes()).length
    await drag(square(0.25, 0.2, 0.33, 0.28))
    check((await drawn()) === labelVoxels && (await shapes()).length === before + 1, `brush -> contour: labelmap ${labelVoxels} -> ${await drawn()}, shapes ${before} -> ${(await shapes()).length}`)
    return { labelVoxels, shapes: (await shapes()).length }
  })
  await rows('D1-21 panel: rename, colour, CSV, remove, delete', async () => {
    await rowAction('Segment 1', 'Rename')
    await page.getByTestId('dialog-input').fill('Contour e2e')
    await page.getByTestId('input-dialog-save-button').click()
    await page.waitForTimeout(300)
    await rowAction('Contour e2e', 'Change Color')
    const hex = page.getByTestId('color-picker-dialog').getByLabel('hex')
    await hex.fill('#FF0000')
    await hex.press('Enter')
    await page.getByTestId('color-picker-save-btn').click()
    await page.waitForTimeout(500)
    const red = ofLabel((await shapes()).filter(x => x.group.startsWith('seg:')), 1)
    check(red.length && red.every(x => x.stroke[0] === 255 && x.stroke[1] === 0), `recolour: ${JSON.stringify(red.map(x => x.stroke))}`)
    const csv = page.waitForEvent('download', { timeout: 20000 })
    const id = await segId()
    await run('downloadCSVSegmentationReport', { segmentationId: id })
    const text = require('node:fs').readFileSync(await (await csv).path(), 'utf8')
    check(/Contour e2e/.test(text), `CSV: ${text.slice(0, 120)}`)
    const segShapes = async () => (await shapes()).filter(x => x.group.startsWith('seg:')).length
    const n = await segShapes()
    await run('removeSegmentationFromViewport', { segmentationId: id })
    await page.waitForTimeout(500)
    check((await segShapes()) === n, `remove from viewport dropped shapes: ${n} -> ${await segShapes()}`)
    await run('deleteSegmentation', { segmentationId: id })
    await page.waitForTimeout(800)
    const left = (await shapes()).filter(x => x.group.startsWith('seg:'))
    const groups = await page.evaluate(() => window.__pane().annotationMergedGroups)
    check(left.length === 0 && groups.length === 0, `delete segmentation: ${left.length} shapes, groups ${JSON.stringify(groups)}`)
    return { csv: text.split('\n').length, kept: n, groups }
  })
  await rows('D1-21 measurement after contour', async () => {
    await page.getByTestId('MeasurementTools-split-button-primary').click().catch(() => page.getByTestId('Length-btn').click())
    await page.waitForTimeout(300)
    const tool = await page.evaluate(() => window.services.toolGroupService.getActivePrimaryMouseButtonTool('default'))
    await drag([[0.45, 0.8], [0.6, 0.85]])
    const s = await shapes()
    const m = s.find(x => !x.group.startsWith('seg:'))
    check(m && m.stroke[3] === 255 && (await measurementRows()) === 2, `measurement: ${tool} ${JSON.stringify(m)} rows ${await measurementRows()}`)
    await page.screenshot({ path: `${out}contour-final.png` })
    return { tool, group: m?.group, stroke: m?.stroke }
  })
  // D1-21 Interpolate Contours (cornerstone's): two drawn contours 4 slices
  // apart get 3 blended ones between, their areas between the two; an edit
  // regenerates them; switching off keeps them.
  await rows('D1-21 contour interpolation', async () => {
    await run('niivueSetSliceType', { sliceType: 'axial' })
    await run('createContourForViewport')
    await page.waitForTimeout(500)
    await page.getByTestId('PlanarFreehandContourSegmentationTool-btn').click()
    // The freehand tool's Interpolate Contours switch, as a user turns it on.
    const toggle = () => page.locator('#planarFreehandInterpolateContours').click({ timeout: 10000 })
    await toggle()
    await page.waitForTimeout(300)
    const had = new Set((await shapes()).map(x => x.group))
    await drag(square(0.45, 0.45, 0.55, 0.55))
    const group = (await shapes()).find(x => x.group.startsWith('seg:') && !had.has(x.group))?.group
    // Areas by slice (the keys first and last), not by rank: an edited key can
    // outgrow an in-between.
    const areas = () =>
      page.evaluate(g => window.__pane().annotations.filter(a => a.group === g)
        .map(a => [a.anchorMM?.[2] ?? a.slicePosition, Math.round(window.__area(a))])
        .sort((p, q) => p[0] - q[0]).map(x => x[1]), group)
    // The in-between contours' total.
    const middle = l => l.slice(1, -1).reduce((n, x) => n + x, 0)
    // Every in-between differs: none stayed frozen.
    const moved = (p, q) => p.slice(1, -1).every((x, i) => x !== q[i + 1])
    const slices = async k => (await page.evaluate(k => window.__pane().moveCrosshairInVox(0, 0, k), k), page.waitForTimeout(300))
    await slices(4)
    await drag(square(0.4, 0.4, 0.6, 0.6))
    await page.waitForTimeout(500)
    const made = await areas()
    // A key edit (a stroke merging into the large key) regenerates them.
    await drag(square(0.38, 0.38, 0.62, 0.62))
    await page.waitForTimeout(500)
    const grown = await areas()
    // Another tool (its own switch off) and back does not freeze them.
    await page.getByTestId('LivewireContourSegmentationTool-btn').click().catch(() => {})
    await page.waitForTimeout(300)
    await page.getByTestId('PlanarFreehandContourSegmentationTool-btn').click()
    await page.waitForTimeout(300)
    await slices(-4)
    await drag(square(0.44, 0.44, 0.56, 0.56))
    await page.waitForTimeout(500)
    const edited = await areas()
    // Undo, then edit again: the restored in-betweens still follow the keys.
    await page.getByTestId('undo-btn').click()
    await page.waitForTimeout(500)
    const undone = await areas()
    await drag(square(0.43, 0.43, 0.57, 0.57))
    await page.waitForTimeout(500)
    const again = await areas()
    await toggle()
    await page.waitForTimeout(300)
    const kept = (await areas()).length
    const five = l => l.length === 5
    check(five(made) && made.slice(1, -1).every(x => x > made[0] && x < made[4]) && five(grown) && moved(grown, made) && five(edited) && middle(edited) > middle(grown) && five(undone) && middle(undone) === middle(grown) && five(again) && moved(again, undone) && moved(edited, grown) && kept === 5,
      `interpolation: ${JSON.stringify({ made, grown, edited, undone, again, kept })}`)
    return { made, grown, edited, undone, again, kept }
  })
  // D1-07: another segmentation active on the pane draws this one with
  // cornerstone's inactive contour style (fill 0.3, outline opacity 0.85).
  await rows('D1-07 inactive segmentation style', async () => {
    // The panel's add button shows only while no segmentation exists.
    await run('createContourForViewport')
    await page.waitForTimeout(500)
    await page.getByTestId('PlanarFreehandContourSegmentationTool-btn').click()
    await drag(square(0.3, 0.3, 0.4, 0.4))
    const id = await segId()
    // [fill, outline opacity] drawn, and what cornerstone's getSVGStyleForSegment gives.
    const read = () => page.evaluate(id => {
      const cst = window.extensionManager.getModuleEntry('@ohif/extension-cornerstone.utilityModule.common').exports.getCornerstoneLibraries().cornerstoneTools.segmentation
      const vp = document.querySelector('[data-viewportid]').dataset.viewportid
      const st = cst.config.style.getStyle({ viewportId: vp, segmentationId: id, type: 'Contour' })
      const on = cst.activeSegmentation.getActiveSegmentation(vp)?.segmentationId === id
      const fill = (on ? st.renderFill : (st.renderFillInactive ?? st.renderFill)) === false ? 0 : (on ? st.fillAlpha : st.fillAlphaInactive) ?? 0
      const a = window.__pane().annotations.find(x => x.group === `seg:${id}`)
      return { on, drawn: [a?.style.fillColor[3], a?.style.strokeColor[3]], want: [fill, (on ? st.outlineOpacity : st.outlineOpacityInactive) ?? 1] }
    }, id)
    const active = await read()
    await run('createContourForViewport')
    await page.waitForTimeout(800)
    const inactive = await read()
    const near = (x, y) => x.every((v, i) => Math.abs(v - y[i]) < 1e-6)
    check(active.on && !inactive.on && near(active.drawn, active.want) && near(inactive.drawn, inactive.want) && !near(active.want, inactive.want), `inactive: ${JSON.stringify({ active, inactive })}`)
    return { active, inactive }
  })
  // Audit P1: a layout change keeps the contours. MPR's panes are new NiiVue
  // viewers; the shapes come back on the pane in their orientation, then
  // export, and survive the return to one pane.
  await rows('D1-21 layout change keeps contours', async () => {
    await run('createContourForViewport')
    await page.waitForTimeout(500)
    await page.getByTestId('PlanarFreehandContourSegmentationTool-btn').click()
    await drag(square(0.42, 0.42, 0.58, 0.58))
    const id = await segId()
    const all = () => page.evaluate(g => [...document.querySelectorAll('[data-viewportid]')].map(e => ({ vp: e.dataset.viewportid, n: window.__nvOf(e)?.annotations.filter(a => a.group === g).length ?? 0 })), `seg:${id}`)
    const total = l => l.reduce((n, x) => n + x.n, 0)
    const before = total(await all())
    const hang = async (protocolId, panes) => {
      await run('setHangingProtocol', { protocolId })
      await until(() => page.evaluate(n => { const e = [...document.querySelectorAll('[data-viewportid]')]; return e.length === n && e.every(x => x.dataset.loaded) }, panes), 120000, `layout ${protocolId}`)
      await page.waitForTimeout(1500)
      return all()
    }
    const mpr = await hang('mpr', 3)
    const count = await page.evaluate(i => window.services.segmentationService.getSegmentation(i).segments[1]?.cachedStats?.count, id)
    const dl = page.waitForEvent('download', { timeout: 30000 })
    await run('downloadSegmentation', { segmentationId: id })
    const seg = await readDicom(await dl)
    const bits = new Uint8Array(seg.PixelData[0] ?? seg.PixelData)
    let voxels = 0
    for (const b of bits) for (let k = 0; k < 8; k++) voxels += (b >> k) & 1
    const back = await hang('default', 1)
    // Every MPR pane showing the series holds the segmentation (mirrors).
    check(before > 0 && mpr.every(x => x.n === before) && total(back) === before, `layout: shapes ${before} -> MPR ${JSON.stringify(mpr)} -> 1 pane ${JSON.stringify(back)}`)
    check(voxels > 0 && voxels === count, `layout: SEG ${voxels} voxels vs panel ${count}`)
    return { before, mpr, back: total(back), voxels, count }
  })
  // Contours on every pane: in MPR each pane showing the series holds the
  // segmentation; a stroke on the sagittal pane joins it (shown on its plane,
  // counted once), and undo there takes it back everywhere.
  await rows('D1-21 contours on every pane', async () => {
    // An earlier layout change leaves the pane on its acquisition (sagittal) plane.
    await run('niivueSetSliceType', { sliceType: 'axial' })
    await page.waitForTimeout(300)
    await run('createContourForViewport')
    await page.waitForTimeout(500)
    await page.getByTestId('PlanarFreehandContourSegmentationTool-btn').click()
    const had = new Set((await shapes()).map(x => x.group))
    await drag(square(0.44, 0.44, 0.56, 0.56))
    const id = (await shapes()).find(x => x.group.startsWith('seg:') && !had.has(x.group))?.group.slice(4)
    const per = () => page.evaluate(g => [...document.querySelectorAll('[data-viewportid]')].map(e => ({ vp: e.dataset.viewportid, n: window.__nvOf(e)?.annotations.filter(a => a.group === g).length ?? 0 })), `seg:${id}`)
    const count = () => page.evaluate(i => window.services.segmentationService.getSegmentation(i).segments[1]?.cachedStats?.count, id)
    await run('setHangingProtocol', { protocolId: 'mpr' })
    await until(() => page.evaluate(() => { const e = [...document.querySelectorAll('[data-viewportid]')]; return e.length === 3 && e.every(x => x.dataset.loaded) }), 120000, 'every pane: mpr')
    await page.waitForTimeout(1500)
    const mpr = await per()
    const c0 = await count()
    // As a click on the segmentation in the panel for that pane.
    await page.evaluate(i => {
      window.services.viewportGridService.setActiveViewportId('mpr-sagittal')
      window.services.segmentationService.setActiveSegmentation('mpr-sagittal', i)
    }, id)
    await page.waitForTimeout(500)
    await page.getByTestId('PlanarFreehandContourSegmentationTool-btn').click()
    await page.waitForTimeout(300)
    const sb = await page.locator('[data-viewportid="mpr-sagittal"] canvas').first().boundingBox()
    const sat = p => [sb.x + p[0] * sb.width, sb.y + p[1] * sb.height]
    await page.mouse.move(...sat([0.45, 0.45]))
    await page.mouse.down()
    for (const p of [[0.55, 0.45], [0.55, 0.55], [0.45, 0.55], [0.45, 0.45]]) await page.mouse.move(...sat(p), { steps: 12 })
    await page.mouse.up()
    await page.waitForTimeout(800)
    const drawn = await per()
    const c1 = await count()
    await page.getByTestId('undo-btn').click()
    await page.waitForTimeout(800)
    const undone = await per()
    const c2 = await count()
    await run('setHangingProtocol', { protocolId: 'default' })
    await until(() => page.evaluate(() => { const e = [...document.querySelectorAll('[data-viewportid]')]; return e.length === 1 && e.every(x => x.dataset.loaded) }), 120000, 'every pane: back')
    const all = (l, n) => l.length === 3 && l.every(x => x.n === n)
    check(all(mpr, 1) && all(drawn, 2) && all(undone, 1) && c1 > c0 && c2 === c0, `every pane: ${JSON.stringify({ mpr, drawn, undone, counts: [c0, c1, c2] })}`)
    return { mpr, drawn, undone, counts: [c0, c1, c2] }
  })
  // Audit P1 (2): a series swap in the same pane and back keeps the contours
  // and their count (D3: Body 3.0 CE -> Lung 3.0 CE -> Body 3.0 CE).
  await rows('D1-21 series away and back keeps contours', async () => {
    await page.goto(`${process.env.RIG_URL ?? 'http://localhost:3000'}/niivue-viewer?StudyInstanceUIDs=${studies.D3}`, { timeout: 60000 })
    await page.getByTestId('panelSegmentationWithToolsContour-btn').click({ timeout: 60000 })
    await until(() => page.evaluate(() => !!window.__pane()?.volumes?.[0]), 120000, 'series: pane')
    const uid = name => page.evaluate(n => window.services.displaySetService.getActiveDisplaySets().find(d => d.SeriesDescription === n)?.displaySetInstanceUID, name)
    const body = await uid('Body 3.0 CE')
    const lung = await uid('Lung 3.0 CE')
    const show = async ds => {
      await page.locator(`#thumbnail-${ds}`).dblclick()
      await page.waitForTimeout(500)
      await page.waitForSelector('[data-viewportid][data-loaded]', { timeout: 120000 })
      await page.waitForTimeout(1000)
    }
    await show(body)
    await page.evaluate(() => window.commandsManager.runCommand('niivueSetSliceType', { sliceType: 'axial' }))
    box = await page.locator('[data-viewportid] canvas').first().boundingBox()
    await page.getByTestId('addSegmentation').click()
    await until(async () => (await page.getByTestId('data-row').count()) === 1, 10000, 'series: segment row')
    await page.getByTestId('PlanarFreehandContourSegmentationTool-btn').click()
    await drag(square(0.4, 0.4, 0.6, 0.6))
    const state = () => page.evaluate(() => {
      const [s] = window.services.segmentationService.getSegmentations()
      return { area: window.__pane().annotations.filter(a => a.group.startsWith('seg:')).reduce((n, a) => n + Math.round(window.__area(a)), 0), count: s?.segments[1]?.cachedStats?.count }
    })
    const before = await state()
    await show(lung)
    const away = await state()
    await show(body)
    const after = await state()
    check(before.area > 0 && away.area === 0 && after.area === before.area && after.count === before.count, `series: ${JSON.stringify({ before, away, after })}`)
    return { before, away, after }
  })
} catch (e) {
  problems.push(`error: ${e.message.split('\n').slice(0, 3).join(' | ')}`)
} finally {
  await browser.close()
}
console.log(JSON.stringify({ ...result, problems }, null, 1))
process.exitCode = problems.length ? 1 : 0
