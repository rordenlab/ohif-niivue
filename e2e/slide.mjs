// D7 slide annotations on /niivue-viewer, against a private serve.mjs
// (temp stow dir; the page's :5050 requests go there, as seg.mjs).
// D7-03: draw a rectangle from the toolbar, select it (click its outline), drag
// a corner handle: its panel row's area changes; undo restores it exactly.
// D7-03-length: the same cycle with Length (row length).
// D7-04: the measurement panel's Save (new series) stores a Comprehensive 3D SR
// (QIDO) whose SCOORD3D polyline length matches the Length row within 1%.
// JSON lines {row, pass, detail}; exit 1 on any miss.  node e2e/slide.mjs
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const require = createRequire(new URL('../viewers/package.json', import.meta.url))
const { chromium } = require('@playwright/test')
const uid = require('../scripts/studies.json').D7
const out = new URL('out/', import.meta.url).pathname
const GPU = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']
const PORT = 5062 + Math.floor(Math.random() * 38) // Chrome blocks 5060/5061
const COMPREHENSIVE_3D_SR = '1.2.840.10008.5.1.4.1.1.88.34'
const DESCRIPTION = `e2e slide SR ${Date.now()}`
let failed = false
const row = (id, pass, detail) => {
  failed ||= !pass
  console.log(JSON.stringify({ row: id, pass: !!pass, detail }))
}

const stowDir = mkdtempSync(join(tmpdir(), 'slide-stow-'))
const server = spawn('node', [new URL('../scripts/serve.mjs', import.meta.url).pathname, '--port', String(PORT)], { env: { ...process.env, NIIVUE4OHIF_STOW: stowDir }, stdio: ['ignore', 'pipe', 'inherit'] })
const base = `http://localhost:${PORT}/dicomweb/studies/${uid}`
const qido = async () => (await (await fetch(`${base}/series`)).json()).map(s => ({ uid: s['0020000E'].Value[0], modality: s['00080060']?.Value?.[0], description: s['0008103E']?.Value?.[0] }))

const browser = await chromium.launch({ args: GPU })
try {
  await new Promise((ok, fail) => {
    server.stdout.on('data', d => /DICOMweb/.test(d) && ok())
    server.on('exit', c => fail(new Error(`serve.mjs exited ${c}`)))
  })
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
  await page.addInitScript(() => localStorage.setItem('shownTours', JSON.stringify(['basicViewerTour'])))
  await page.route('http://localhost:5050/**', r => r.continue({ url: r.request().url().replace(':5050/', `:${PORT}/`) }))
  page.on('pageerror', e => row('pageerror', false, e.message.slice(0, 300)))
  page.on('console', m => m.type() === 'error' && !/status of 403/.test(m.text()) && console.error(`console: ${m.text().slice(0, 300)}`))
  for (let i = 0; ; i++) {
    try {
      await page.goto(`${process.env.RIG_URL ?? 'http://localhost:3000'}/niivue-viewer?StudyInstanceUIDs=${uid}`, { timeout: 60000 })
      break
    } catch (e) {
      if (i === 10) throw e
      await page.waitForTimeout(6000)
    }
  }
  await page.waitForFunction(() => [...document.querySelectorAll('[data-viewportid]')].some(e => e.dataset.loaded), null, { timeout: 180000 })
  await page.waitForTimeout(4000)
  const cy = id => page.locator(`[data-cy="${id}"]`).first()
  const rows = () => page.locator('[data-measurements] span').evaluateAll(e => e.map(x => ({ ...x.dataset })))
  const box = await page.locator('[data-viewportid]').first().boundingBox()
  const at = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy]
  const drag = async (a, b) => {
    await page.mouse.move(...a)
    await page.mouse.down()
    await page.mouse.move(...b, { steps: 12 })
    await page.mouse.up()
    await page.waitForTimeout(800)
  }
  const yes = cy('prompt-begin-tracking-yes-btn')
  const area = r => Number(r?.[0]?.area)
  const length = r => Number(r?.[0]?.length)
  // Draw with `tool`, select it (click `pick`), drag handle `from` to `to`, undo.
  async function editCycle(tool, [p0, p1], pick, from, to) {
    const before = (await rows()).length
    await drag(p0, p1)
    if (await yes.isVisible({ timeout: 3000 }).catch(() => false)) {
      await yes.click()
      await page.waitForTimeout(800)
    }
    const drawn = (await rows()).slice(before)
    await page.mouse.click(...pick)
    await page.waitForTimeout(500)
    const selected = (await rows()).slice(before)
    await drag(from, to)
    const edited = (await rows()).slice(before)
    await cy('undo-btn').click()
    await page.waitForTimeout(800)
    const undone = (await rows()).slice(before)
    await page.screenshot({ path: `${out}nv-D7-slide-edit-${tool}.png` })
    return { drawn, selected, edited, undone }
  }
  // The toolbar's RectangleROI (behind the measurement tools' split button).
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.12) // activate the pane
  await cy('MeasurementTools-split-button-secondary').click()
  await page.waitForTimeout(400)
  const rectDisabled = (await cy('RectangleROI').getAttribute('aria-disabled')) === 'true'
  const [p0, p1] = [at(0.4, 0.4), at(0.55, 0.6)]
  let rect, rectByCommand
  if (!rectDisabled) {
    await cy('RectangleROI').click()
    rect = await editCycle('RectangleROI', [p0, p1], [(p0[0] + p1[0]) / 2, p0[1]], p1, [p1[0] + 80, p1[1] + 60])
  } else {
    // Detail only (the row stays failed): the core slide handles, with the tool set by command.
    await page.keyboard.press('Escape')
    await page.evaluate(() => window.commandsManager.runCommand('setToolActiveToolbar', { toolName: 'RectangleROI' }))
    await page.waitForTimeout(400)
    const byCommand = await editCycle('RectangleROI', [p0, p1], [(p0[0] + p1[0]) / 2, p0[1]], p1, [p1[0] + 80, p1[1] + 60])
    rectByCommand = { drawn: byCommand.drawn[0], edited: byCommand.edited[0], undone: byCommand.undone[0] }
  }
  const okRect = rect && [rect.drawn, rect.selected, rect.edited, rect.undone].every(r => r.length === 1) && area(rect.drawn) > 0 && area(rect.edited) > area(rect.drawn) && area(rect.undone) === area(rect.drawn)
  row('D7-03', okRect, { rectangleButtonDisabled: rectDisabled, rectangleByCommand: rectByCommand, ...(rect && { drawn: rect.drawn[0], edited: rect.edited[0], undone: rect.undone[0] }) })

  // The same select / handle drag / undo with Length, the one slide measurement tool the toolbar enables.
  // Picking RectangleROI made it the split button's primary: open the menu for Length.
  if (!(await cy('Length').isVisible())) await cy('MeasurementTools-split-button-secondary').click()
  await cy('Length').click()
  await page.waitForTimeout(400)
  const [l0, l1] = [at(0.3, 0.7), at(0.5, 0.75)]
  const len = await editCycle('Length', [l0, l1], [(l0[0] + l1[0]) / 2, (l0[1] + l1[1]) / 2], l1, [l1[0] + 100, l1[1] + 40])
  row('D7-03-length', [len.drawn, len.selected, len.edited, len.undone].every(r => r.length === 1) && length(len.drawn) > 0 && length(len.edited) > length(len.drawn) && length(len.undone) === length(len.drawn), {
    drawn: len.drawn[0], edited: len.edited[0], undone: len.undone[0],
  })
  const undone = len.undone

  // Slide Bidirectional (cornerstone's): a drag draws the long axis, the short
  // axis follows; dragging a long end changes the length; undo restores it.
  const pickTool = async id => {
    await page.keyboard.press('Escape')
    if (!(await cy(id).isVisible())) await cy('MeasurementTools-split-button-secondary').click()
    const disabled = (await cy(id).getAttribute('aria-disabled')) === 'true'
    await cy(id).click()
    await page.waitForTimeout(400)
    return disabled
  }
  // Left half: the tracking prompt and panels open on the right.
  const pane = await page.locator('[data-viewportid]').first().boundingBox()
  const in2 = (fx, fy) => [pane.x + pane.width * fx, pane.y + pane.height * fy]
  const bidiDisabled = await pickTool('Bidirectional')
  const [b0, b1] = [in2(0.15, 0.3), in2(0.35, 0.35)]
  const bidi = await editCycle('Bidirectional', [b0, b1], [(b0[0] + b1[0]) / 2, (b0[1] + b1[1]) / 2], b1, [b1[0] + 80, b1[1] + 30])
  const width = r => Number(r?.[0]?.width)
  row('D7-03-bidirectional', !bidiDisabled && [bidi.drawn, bidi.edited, bidi.undone].every(r => r.length === 1) && bidi.drawn[0]?.toolName === 'Bidirectional' && length(bidi.drawn) > 0 && width(bidi.drawn) > 0 && length(bidi.edited) > length(bidi.drawn) && length(bidi.undone) === length(bidi.drawn), {
    disabled: bidiDisabled, drawn: bidi.drawn[0], edited: bidi.edited[0], undone: bidi.undone[0],
  })

  // Slide ArrowAnnotate: a drag draws the arrow, OHIF's text dialog labels it.
  const arrowDisabled = await pickTool('ArrowAnnotate')
  const n0 = (await rows()).length
  await drag(in2(0.15, 0.6), in2(0.3, 0.68))
  const input = cy('dialog-input')
  const asked = await input.isVisible({ timeout: 5000 }).catch(() => false)
  if (asked) {
    await input.fill('e2e arrow')
    await cy('input-dialog-save-button').click()
    await page.waitForTimeout(800)
  }
  const arrow = (await rows()).slice(n0)
  row('D7-03-arrow', !arrowDisabled && asked && arrow.length === 1 && arrow[0]?.toolName === 'ArrowAnnotate' && arrow[0]?.label === 'e2e arrow', {
    disabled: arrowDisabled, asked, rows: arrow,
  })
  await page.screenshot({ path: `${out}nv-D7-slide-bidi-arrow.png` })

  // D7-04
  if (!(await page.locator('[data-cy=trackedMeasurements-panel]').last().isVisible())) await cy('trackedMeasurements-btn').click()
  await page.waitForTimeout(800)
  const before = await qido()
  await page.locator('button:visible').filter({ hasText: /^\s*Save\s*$/ }).click()
  await cy('report-destination-new').click()
  await cy('dialog-input').fill(DESCRIPTION)
  await cy('input-dialog-save-button').click()
  let stored = []
  for (let t = 0; t < 60 && !stored.length; t++) {
    await page.waitForTimeout(500)
    stored = (await qido()).filter(s => s.modality === 'SR' && !before.some(b => b.uid === s.uid))
  }
  const detail = { stored, rowLength: length(undone), rowUnit: undone[0]?.unit }
  if (stored.length === 1) {
    const [inst] = await (await fetch(`${base}/series/${stored[0].uid}/metadata`)).json()
    detail.sopClass = inst['00080016']?.Value?.[0]
    // SCOORD3D items with their graphic data (DICOM JSON, nested ContentSequence).
    const scoords = []
    const walk = items => {
      for (const it of items ?? []) {
        if (it['0040A040']?.Value?.[0] === 'SCOORD3D') scoords.push({ type: it['00700023']?.Value?.[0], data: it['00700022']?.Value ?? [] })
        walk(it['0040A730']?.Value)
      }
    }
    walk(inst['0040A730']?.Value)
    detail.scoord3d = scoords.map(s => ({ type: s.type, points: s.data.length / 3 }))
    const line = scoords.find(s => s.type === 'POLYLINE')
    if (line) {
      // Path length (slide mm) -> µm.
      const d = line.data
      let sum = 0
      for (let i = 3; i < d.length; i += 3) sum += Math.hypot(d[i] - d[i - 3], d[i + 1] - d[i - 2], d[i + 2] - d[i - 1])
      detail.srLengthUm = sum * 1000
    }
  }
  row('D7-04', stored.length === 1 && detail.sopClass === COMPREHENSIVE_3D_SR && detail.srLengthUm > 0 && Math.abs(detail.srLengthUm / detail.rowLength - 1) <= 0.01 && detail.rowUnit === 'µm', detail)

} catch (e) {
  row('error', false, e.message.split('\n').slice(0, 4).join(' | '))
} finally {
  await browser.close()
  server.kill()
  rmSync(stowDir, { recursive: true, force: true })
}
process.exitCode = failed ? 1 : 0
