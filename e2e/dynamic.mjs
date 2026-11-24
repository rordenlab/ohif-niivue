// D2 (M7): /dynamic-volume (cornerstone) vs /niivue-dynamic on the 4D PET/CT.
// Per route: load time, peak JS heap and peak browser RSS (D2-12); workflow
// steps 1-2 hang the same panes (viewport id + grid cell), every NiiVue pane
// loads in its protocol orientation (D2-03/04); W/L dragged in ctAxial reaches
// fusionAxial, not ptAxial; Pan + Zoom in ctAxial reach ptAxial and fusionAxial
// as the same physical window (world centre, mm per px), sagittal/coronal panes
// unchanged (D2-06 camera, NiiVue only). NiiVue only: cine auto-plays near 24 fps,
// PT panes step together, the panel's fps/pause/frame controls work (D2-01/02).
// Exit 1 on any problem.  node e2e/dynamic.mjs [cs|nv]
import { execSync } from 'node:child_process'
import { createRequire } from 'node:module'
const require = createRequire(new URL('../viewers/package.json', import.meta.url))
const { chromium } = require('@playwright/test')
const uid = require('../scripts/studies.json').D2
const out = new URL('out/', import.meta.url).pathname
const FRAMES = 9400 // PT instances (step 1 shows only PT)
const problems = []

// Sum of RSS (MB) over the browser's processes (CDP lists their pids).
async function browserRss(bcdp) {
  const { processInfo } = await bcdp.send('SystemInfo.getProcessInfo')
  const pids = new Set(processInfo.map(p => p.id))
  const rows = execSync('ps -A -o pid=,rss=').toString().trim().split('\n').map(l => l.trim().split(/\s+/).map(Number))
  return rows.filter(([pid]) => pids.has(pid)).reduce((s, r) => s + r[1], 0) / 1024
}
// Hardware GL, as a user's browser: headless SwiftShader caps NiiVue's cine at ~7 fps.
const GPU = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']

const panes = page =>
  page.evaluate(() => {
    const els = [...document.querySelectorAll('[data-viewportid]')]
    const box = els.reduce(
      (b, p) => {
        const r = p.getBoundingClientRect()
        return { x0: Math.min(b.x0, r.left), y0: Math.min(b.y0, r.top), x1: Math.max(b.x1, r.right), y1: Math.max(b.y1, r.bottom) }
      },
      { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
    )
    const cell = v => Math.round(v * 6) / 6
    return els
      .map(p => {
        const r = p.getBoundingClientRect()
        let cellEl = p
        while (cellEl.parentElement?.querySelectorAll('[data-viewportid]').length === 1) cellEl = cellEl.parentElement
        const wl = /W:\s*(-?[\d.]+)\s*L:\s*(-?[\d.]+)/.exec(cellEl.innerText)
        const w = box.x1 - box.x0, h = box.y1 - box.y0
        return {
          id: p.dataset.viewportid,
          cell: [(r.left - box.x0) / w, (r.top - box.y0) / h, r.width / w, r.height / h].map(cell).join(','),
          loaded: p.dataset.loaded ?? null,
          view: p.dataset.view ?? null,
          frame: p.dataset.frame ?? null,
          frames: p.dataset.frames ?? null,
          wl: wl ? `${wl[1]}/${wl[2]}` : null,
          center: [r.left + r.width / 2, r.top + r.height / 2],
        }
      })
      .sort((a, b) => a.id.localeCompare(b.id))
  })

// Frame transitions per second on a pane, sampled every 10 ms.
async function fps(page, id, ms = 3000) {
  return page.evaluate(
    ([id, ms]) =>
      new Promise(resolve => {
        const el = document.querySelector(`[data-viewportid="${id}"]`)
        let cellEl = el
        while (cellEl?.parentElement?.querySelectorAll('[data-viewportid]').length === 1) cellEl = cellEl.parentElement
        // NiiVue: data-frame; cornerstone: its cine bar's "n /40".
        const frame = () => el?.dataset.frame ?? /(\d+)\s*\/\s*40\b/.exec(cellEl?.innerText ?? '')?.[1]
        let last = frame(), n = 0
        const t = setInterval(() => {
          if (frame() !== last) (last = frame()), n++
        }, 10)
        setTimeout(() => (clearInterval(t), resolve((n * 1000) / ms)), ms)
      }),
    [id, ms]
  )
}

// NiiVue pane window as drawn (canvasToMM: the last draw's MVP, not the sync
// code's own formula): in-plane world mm at the canvas centre, mm per CSS px.
// The NiiVue instance comes from the viewport's nvRef (React fiber).
const nvWindow = (page, id) =>
  page.evaluate(id => {
    const el = document.querySelector(`[data-viewportid="${id}"]`)
    let nv
    find: for (const n of [el, ...el.querySelectorAll('*')]) {
      const key = Object.keys(n).find(k => k.startsWith('__reactFiber$'))
      for (let f = n[key]; f; f = f.return)
        for (let h = f.memoizedState; h && typeof h === 'object' && 'next' in h; h = h.next)
          if (h.memoizedState?.current?.canvasToMM) {
            nv = h.memoizedState.current
            break find
          }
    }
    const r = nv.canvas.getBoundingClientRect()
    const mm = dx => nv.canvasToMM(...nv.clientToCanvas(r.left + r.width / 2 + dx, r.top + r.height / 2))
    const c = mm(0), x = mm(50)
    const depth = { Axial: 2, Sagittal: 0, Coronal: 1 }[/(Axial|Sagittal|Coronal)$/.exec(id)[1]]
    return { centre: c.filter((_, i) => i !== depth), mmPerPx: Math.hypot(...x.map((v, i) => v - c[i])) / 50 }
  }, id)
const sameWindow = (a, b, tol = 0.01) =>
  Math.abs(a.mmPerPx - b.mmPerPx) <= tol * b.mmPerPx && a.centre.every((v, i) => Math.abs(v - b.centre[i]) <= Math.max(0.5, b.mmPerPx))

async function run(route, prefix) {
  const browser = await chromium.launch({ args: GPU })
  const bcdp = await browser.newBrowserCDPSession()
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
  await page.addInitScript(() => localStorage.setItem('shownTours', JSON.stringify(['basicViewerTour'])))
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Performance.enable')
  const peak = { heapMB: 0, rssMB: 0 }
  let done = 0
  let fatal = false
  page.on('pageerror', e => (fatal = true) && problems.push(`${prefix}: pageerror ${e.message.slice(0, 200)}`))
  page.on('requestfinished', r => r.url().includes('/frames/') && done++)
  const sample = setInterval(async () => {
    const { metrics } = await cdp.send('Performance.getMetrics').catch(() => ({ metrics: [] }))
    const heap = metrics.find(m => m.name === 'JSHeapUsedSize')?.value ?? 0
    peak.heapMB = Math.max(peak.heapMB, heap / 2 ** 20)
    peak.rssMB = Math.max(peak.rssMB, await browserRss(bcdp).catch(() => 0))
  }, 500)
  const t0 = Date.now()
  await page.goto(`${process.env.RIG_URL ?? 'http://localhost:3000'}/${route}?StudyInstanceUIDs=${uid}`)
  // Loaded: cornerstone has every frame; NiiVue shows every pane (conversion included).
  const ready = async () =>
    prefix === 'cs' ? done >= FRAMES : (await panes(page)).every(p => p.loaded) && (await panes(page)).some(p => p.frames)
  while (!fatal && !(await ready()) && Date.now() - t0 < 600000) await page.waitForTimeout(250)
  const loadS = (Date.now() - t0) / 1000
  if (!(await ready())) problems.push(`${prefix}: not loaded in 600 s`)
  await page.waitForTimeout(3000)
  const result = { loadS, framesFetched: done }
  result.step1 = await panes(page)
  await page.screenshot({ path: `${out}${prefix}-D2-step1.png` })

  if (prefix === 'cs') result.cineFps = await fps(page, 'ptAxial')
  if (prefix === 'nv') {
    const pt = result.step1.filter(p => p.id.startsWith('pt'))
    result.cineFps = await fps(page, 'ptAxial')
    if (!(result.cineFps > 18 && result.cineFps < 30)) problems.push(`nv: auto cine ${result.cineFps} fps, want ~24`)
    if (pt.some(p => p.frames !== '40')) problems.push(`nv: PT frames ${pt.map(p => p.frames)}`)
    const panel = page.locator('[data-cy="niivue-dynamic-volume-panel"]')
    for (let i = 0; i < 14; i++) await panel.locator('[data-cy="niivue-4d-fps"] button').first().click()
    result.fps10 = await fps(page, 'ptAxial')
    if (!(result.fps10 > 7 && result.fps10 < 13)) problems.push(`nv: fps 10 measured ${result.fps10}`)
    await panel.locator('[data-cy="niivue-4d-play"]').click()
    result.pausedFps = await fps(page, 'ptAxial', 1000)
    if (result.pausedFps) problems.push(`nv: paused but ${result.pausedFps} fps`)
    const before = Number((await panes(page)).find(p => p.id === 'ptAxial').frame)
    await panel.locator('[data-cy="niivue-4d-frame"] button').last().click()
    await page.waitForTimeout(500)
    const frames = (await panes(page)).filter(p => p.id.startsWith('pt')).map(p => Number(p.frame))
    result.stepFrames = { before, after: frames }
    if (frames.some(f => f !== (before + 1) % 40)) problems.push(`nv: frame step ${before} -> ${frames}`)
    // Resume for the next step.
    await panel.locator('[data-cy="niivue-4d-play"]').click()
    // Primary toolbar on the dynamic4D tool groups (D2-07): Length draws in ptAxial.
    await page.locator('[data-cy="MeasurementTools-split-button-primary"]').click()
    const [x, y] = result.step1.find(p => p.id === 'ptAxial').center
    await page.mouse.move(x - 60, y - 60)
    await page.mouse.down()
    await page.mouse.move(x + 60, y + 60, { steps: 10 })
    await page.mouse.up()
    await page.waitForTimeout(1000)
    result.lengthTool = await page.locator('[data-viewportid="ptAxial"] [data-measurements] [data-annotation-id]').evaluateAll(e => e.map(s => s.dataset.toolName))
    if (!result.lengthTool.includes('Length')) problems.push(`nv: Length tool drew ${result.lengthTool}`)
    await page.locator('[data-cy="WindowLevel"]').click()
  }

  await page.evaluate(() => window.services.workflowStepsService.setActiveWorkflowStep('registration'))
  const t1 = Date.now()
  while (Date.now() - t1 < 120000) {
    const p = await panes(page)
    if (p.length === 9 && (prefix === 'cs' || p.every(x => x.loaded))) break
    await page.waitForTimeout(250)
  }
  await page.waitForTimeout(5000)
  result.step2 = await panes(page)
  await page.screenshot({ path: `${out}${prefix}-D2-step2.png` })
  if (prefix === 'nv') {
    const fusion = result.step2.find(p => p.id === 'fusionAxial')
    if (!fusion?.frames) problems.push('nv: fusion PT overlay has no frames')
  }

  // W/L drag in ctAxial (primary tool W/L): fusion follows, PT does not.
  const ct = result.step2.find(p => p.id === 'ctAxial')
  if (ct) {
    // cornerstone has no loaded marker: a drag while its 4D volumes stream is
    // ignored, so retry until the window responds (up to 30 s).
    let after
    for (let tries = 0; tries < (prefix === 'cs' ? 6 : 1); tries++) {
      if (tries) await page.waitForTimeout(5000)
      await page.mouse.move(ct.center[0], ct.center[1])
      await page.mouse.down()
      await page.mouse.move(ct.center[0] + 80, ct.center[1] + 40, { steps: 10 })
      await page.mouse.up()
      await page.waitForTimeout(1000)
      after = await panes(page)
      result.wlTries = tries + 1
      if (after.find(p => p.id === 'ctAxial')?.wl !== ct.wl) break
    }
    const wl = id => after.find(p => p.id === id)?.wl
    const was = id => result.step2.find(p => p.id === id)?.wl
    result.wl = { ctAxial: [was('ctAxial'), wl('ctAxial')], fusionAxial: [was('fusionAxial'), wl('fusionAxial')], ptAxial: [was('ptAxial'), wl('ptAxial')] }
    if (wl('ctAxial') === was('ctAxial')) problems.push(`${prefix}: W/L drag did not change ctAxial`)
    if (wl('fusionAxial') !== wl('ctAxial')) problems.push(`${prefix}: fusionAxial W/L ${wl('fusionAxial')} != ctAxial ${wl('ctAxial')}`)
    if (wl('ptAxial') !== was('ptAxial')) problems.push(`${prefix}: ptAxial W/L changed`)
  }
  clearInterval(sample)
  result.peak = { heapMB: Math.round(peak.heapMB), rssMB: Math.round(peak.rssMB) }
  if (prefix === 'nv' && ct) {
    const ids = result.step2.map(p => p.id)
    const before = Object.fromEntries(await Promise.all(ids.map(async id => [id, await nvWindow(page, id)])))
    const drag = async (tool, dx, dy) => {
      await page.locator(`[data-cy="${tool}"]`).click()
      await page.mouse.move(ct.center[0], ct.center[1])
      await page.mouse.down()
      await page.mouse.move(ct.center[0] + dx, ct.center[1] + dy, { steps: 10 })
      await page.mouse.up()
      await page.waitForTimeout(1000)
    }
    const windows = () => Promise.all(ids.map(async id => [id, await nvWindow(page, id)])).then(Object.fromEntries)
    result.camera = { before }
    for (const [tool, dx, dy] of [['Pan', 60, 40], ['Zoom', 0, -80]]) {
      const was = result.camera[tool === 'Pan' ? 'before' : 'Pan']
      await drag(tool, dx, dy)
      const now = (result.camera[tool] = await windows())
      const src = now.ctAxial
      const moved = src.centre.some((v, i) => Math.abs(v - was.ctAxial.centre[i]) > 1)
      const zoomed = Math.abs(src.mmPerPx - was.ctAxial.mmPerPx) > 0.05 * was.ctAxial.mmPerPx
      if (tool === 'Pan' ? !moved || zoomed : !zoomed) problems.push(`nv: ${tool} drag left ctAxial ${JSON.stringify(was.ctAxial)} -> ${JSON.stringify(src)}`)
      for (const id of ['ptAxial', 'fusionAxial'])
        if (!sameWindow(now[id], src)) problems.push(`nv: after ${tool} ${id} window ${JSON.stringify(now[id])} != ctAxial ${JSON.stringify(src)}`)
      for (const id of ids.filter(id => !id.endsWith('Axial')))
        if (!sameWindow(now[id], before[id], 1e-3)) problems.push(`nv: ${id} window changed by an axial ${tool}`)
    }
  }
  await browser.close()
  return result
}

const which = process.argv[2]
const res = {}
if (which !== 'nv') res.cs = await run('dynamic-volume', 'cs')
if (which !== 'cs') res.nv = await run('niivue-dynamic', 'nv')
for (const [prefix, r] of Object.entries(res))
  for (const p of r.step1.concat(r.step2))
    if (prefix === 'nv') {
      if (!p.loaded) problems.push(`nv: ${p.id} not loaded`)
      const want = /(Axial|Sagittal|Coronal)$/.exec(p.id)?.[1].toLowerCase()
      if (p.view !== want) problems.push(`nv: ${p.id} view ${p.view}, want ${want}`)
    }
if (res.cs && res.nv)
  for (const s of ['step1', 'step2']) {
    const key = p => `${p.id} ${p.cell}`
    const a = res.cs[s].map(key), b = res.nv[s].map(key)
    const missing = a.filter(k => !b.includes(k)), extra = b.filter(k => !a.includes(k))
    if (missing.length || extra.length) problems.push(`${s}: cs-only [${missing}] nv-only [${extra}]`)
  }
const strip = r => r && { ...r, step1: r.step1.map(({ center, ...p }) => p), step2: r.step2.map(({ center, ...p }) => p) }
console.log(JSON.stringify({ cs: strip(res.cs), nv: strip(res.nv), problems }, null, 1))
process.exitCode = problems.length ? 1 : 0
