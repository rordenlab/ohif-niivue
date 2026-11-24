// M1/M2 scorecard rows asserted in the browser on /niivue-viewer (D3 study;
// D5 = mprAnd3DVolumeViewport) and, where the row is a parity check, on
// cornerstone's /viewer with the same gestures. One JSON line per row
// {row, pass, detail}; exit 1 on any failure (a failure is a finding: the
// criterion is never relaxed). Groups run in fresh browser contexts.
// node e2e/rows.mjs [group ...]   groups: mpr layout track sr rotate
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(new URL('../viewers/package.json', import.meta.url))
const { chromium } = require('@playwright/test')
const uid = require('../scripts/studies.json').D3
const out = new URL('out/', import.meta.url).pathname
const D5 = '&hangingprotocolId=mprAnd3DVolumeViewport'
// Hardware GL, as a user's browser (e2e/dynamic.mjs).
const GPU = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']
const results = []
const report = (row, pass, detail) => {
  results.push({ row, pass })
  console.log(JSON.stringify({ row, pass, detail }))
}

const browser = await chromium.launch({ args: GPU })

async function open(route, query = '', study = uid) {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true })
  const page = await context.newPage()
  await page.addInitScript(() => {
    localStorage.setItem('shownTours', JSON.stringify(['basicViewerTour']))
    // The NiiVue instance a pane's React component holds (nvRef).
    window.__nvOf = el => {
      const k = el && Object.keys(el).find(k => k.startsWith('__reactFiber$'))
      for (let f = el?.[k]; f; f = f.return)
        for (let h = f.memoizedState; h && typeof h === 'object' && 'next' in h; h = h.next) {
          const v = h.memoizedState?.current
          if (v?.canvas instanceof HTMLCanvasElement && 'volumes' in v) return v
        }
    }
    // WebGL contexts made / released (any lost event) / lost while on the page.
    const gl = (window.__gl = { created: 0, released: 0, lost: 0 })
    const get = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      const ctx = get.call(this, type, ...rest)
      if (ctx && /webgl/.test(type) && !this.__gl) {
        this.__gl = 1
        gl.created++
        this.addEventListener('webglcontextlost', () => (gl.released++, this.isConnected && gl.lost++))
      }
      return ctx
    }
  })
  const url = `${process.env.RIG_URL ?? 'http://localhost:3000'}/${route}?StudyInstanceUIDs=${study}${query}`
  // Another agent may restart the dev server: retry connection failures.
  for (let i = 0; ; i++) {
    try {
      await page.goto(url, { timeout: 60000 })
      break
    } catch (e) {
      if (i === 10) throw e
      await page.waitForTimeout(6000)
    }
  }
  await ready(page)
  return page
}
// All panes show their display set (NiiVue data-loaded; cornerstone: a canvas per pane, then settle).
async function ready(page, n = 1) {
  await page.waitForFunction(
    n => {
      const p = [...document.querySelectorAll('[data-viewportid]')]
      return p.length >= n && p.every(e => (e.dataset.view ? e.dataset.loaded : e.querySelector('canvas')))
    },
    n,
    { timeout: 180000 }
  )
  await page.waitForTimeout(3000)
}
const isNv = route => route.startsWith('niivue')
const cy = (page, id) => page.locator(`[data-cy="${id}"]`).first()
// Pane element for a view: NiiVue data-view; cornerstone by position in the D5 grid.
const CS_D5 = { axial: 0, render: 1, coronal: 2, sagittal: 3 }
async function paneBox(page, view) {
  return page.evaluate(([view, idx]) => {
    const panes = [...document.querySelectorAll('[data-viewportid]')]
    const el = panes.find(p => p.dataset.view === view) ?? (view === 'default' ? panes[0] : panes[idx])
    const r = el.getBoundingClientRect()
    return { x: r.left, y: r.top, width: r.width, height: r.height, id: el.dataset.viewportid }
  }, [view, CS_D5[view]])
}
const center = b => [b.x + b.width / 2, b.y + b.height / 2]
// Text of the grid cell holding a pane (overlays sit beside cornerstone's element).
const cellText = (page, id) =>
  page.evaluate(id => {
    let c = document.querySelector(`[data-viewportid="${id}"]`)
    while (c.parentElement?.querySelectorAll('[data-viewportid]').length === 1) c = c.parentElement
    return c.innerText
  }, id)
const wl = t => /W:\s*(-?[\d.]+)\s*L:\s*(-?[\d.]+)/.exec(t)?.slice(1).map(Number) ?? null
const pos = t => /\((\d+)\s*\/\s*(\d+)\)/.exec(t)?.slice(1).map(Number) ?? null
async function nvState(page, view) {
  return page.evaluate(view => {
    const nv = window.__nvOf(document.querySelector(`[data-view="${view}"]`))
    const v = nv.volumes[0]
    return {
      azimuth: nv.azimuth,
      elevation: nv.elevation,
      pan2D: Array.from(nv.pan2Dxyzmm),
      renderPan: nv.renderPan && Array.from(nv.renderPan),
      scale: nv.scaleMultiplier,
      crosshair: Array.from(nv.crosshairPos),
      cal: [v.calMin, v.calMax],
      colormap: v.colormap,
    }
  }, view)
}
// Make a pane active with a plain click away from corner overlays/menus.
async function activate(page, b) {
  await page.bringToFront()
  await page.mouse.click(b.x + b.width / 2, b.y + b.height * 0.12)
  await page.waitForTimeout(300)
}
async function drag(page, [x0, y0], [x1, y1], button = 'left') {
  await page.mouse.move(x0, y0)
  await page.mouse.down({ button })
  await page.mouse.move(x1, y1, { steps: 12 })
  await page.mouse.up({ button })
  await page.waitForTimeout(600)
}
const shot = (page, box) => page.screenshot({ clip: box })
const same = (a, b, eps = 1e-6) => a.every((x, i) => Math.abs(x - b[i]) <= eps)
async function tool(page, id) {
  // Tools may sit behind a split button's menu.
  const b = page.locator(`[data-cy="${id}"]`).first()
  if (!(await b.isVisible())) {
    for (const menu of ['MeasurementTools-split-button-secondary', 'MoreTools-split-button-secondary']) {
      await cy(page, menu).click()
      if (await b.isVisible()) break
      await page.keyboard.press('Escape')
    }
  }
  await b.click()
  await page.waitForTimeout(300)
}
async function check(row, fn) {
  try {
    const [pass, detail] = await fn()
    report(row, pass, detail)
  } catch (e) {
    report(row, false, `error: ${e.message.split('\n')[0]}`)
  }
}

// ---- mpr: D5 2x2 (axial, 3D, coronal, sagittal) -------------------------
async function mpr() {
  const nv = await open('niivue-viewer', D5)
  const cs = await open('viewer', D5)
  await nv.screenshot({ path: `${out}nv-rows-d5.png` })

  await check('D5-05', async () => {
    const box = await paneBox(nv, 'render')
    const before = await nvState(nv, 'render')
    const img0 = await shot(nv, box)
    await nv.mouse.move(...center(box))
    await cy(nv, 'niivue-orientation-menu').click()
    const names = await nv.locator('[data-cy="niivue-orientation-menu"] + div button').allInnerTexts()
    const pick = names.find(n => /CT-Lung|CT-Soft|CT-Muscle/.test(n))
    if (!pick) return [false, `no VIEWPORT_PRESETS entries in the menu: ${names}`]
    await nv.locator('[data-cy="niivue-orientation-menu"] + div button', { hasText: pick }).click()
    await nv.waitForTimeout(1500)
    const after = await nvState(nv, 'render')
    const changed = !(await shot(nv, box)).equals(img0)
    await nv.screenshot({ path: `${out}nv-rows-vr-preset.png` })
    return [
      before.colormap === 'ct_bones' && after.colormap !== before.colormap && changed,
      `default ${before.colormap}; menu ${names.length} items; picked ${pick} -> ${after.colormap}; render changed ${changed}`,
    ]
  })

  await check('C04', async () => {
    const box = await paneBox(nv, 'render')
    const a = await nvState(nv, 'render')
    const c = center(box)
    await drag(nv, c, [c[0] + 120, c[1] + 40])
    const b = await nvState(nv, 'render')
    return [a.azimuth !== b.azimuth || a.elevation !== b.elevation, `azimuth ${a.azimuth}->${b.azimuth}, elevation ${a.elevation}->${b.elevation}`]
  })

  await check('D5-07', async () => {
    const box = await paneBox(nv, 'render')
    const c = center(box)
    const r0 = await nvState(nv, 'render')
    await drag(nv, c, [c[0] - 80, c[1] + 60])
    const r1 = await nvState(nv, 'render')
    await tool(nv, 'Zoom')
    await drag(nv, c, [c[0], c[1] - 80])
    const z = await nvState(nv, 'render')
    await tool(nv, 'Pan')
    await drag(nv, c, [c[0] + 60, c[1] + 40])
    const p = await nvState(nv, 'render')
    await tool(nv, 'WindowLevel')
    const rotated = r0.azimuth !== r1.azimuth || r0.elevation !== r1.elevation
    const zoomed = z.scale !== r1.scale || z.pan2D[3] !== r1.pan2D[3]
    const panned = JSON.stringify(p.renderPan) !== JSON.stringify(z.renderPan) || !same(p.pan2D, z.pan2D)
    return [rotated && zoomed && panned, `rotate ${rotated}; zoom ${zoomed} (scale ${r1.scale}->${z.scale}, pan2D ${r1.pan2D}->${z.pan2D}); pan ${panned} (renderPan ${z.renderPan}->${p.renderPan})`]
  })

  // Zoom / Pan / Reset on the axial pane.
  const axial = await paneBox(nv, 'axial')
  const ac = center(axial)
  const a0 = await nvState(nv, 'axial')
  await check('C02', async () => {
    await tool(nv, 'Zoom')
    await drag(nv, ac, [ac[0], ac[1] - 100])
    const s = await nvState(nv, 'axial')
    return [s.pan2D[3] !== a0.pan2D[3], `pan2Dxyzmm zoom ${a0.pan2D[3]} -> ${s.pan2D[3]}`]
  })
  await check('C03', async () => {
    const s0 = await nvState(nv, 'axial')
    await tool(nv, 'Pan')
    await drag(nv, ac, [ac[0] + 80, ac[1] + 50])
    const s = await nvState(nv, 'axial')
    return [!same(s.pan2D.slice(0, 3), s0.pan2D.slice(0, 3)), `pan2Dxyzmm xyz ${s0.pan2D.slice(0, 3)} -> ${s.pan2D.slice(0, 3)}`]
  })
  await check('C09', async () => {
    await nv.mouse.click(...ac) // activate the pane
    await tool(nv, 'Reset')
    await nv.waitForTimeout(800)
    const s = await nvState(nv, 'axial')
    return [same(s.pan2D, a0.pan2D), `pan2Dxyzmm after zoom+pan+Reset ${s.pan2D} (initial ${a0.pan2D})`]
  })

  await check('C08', async () => {
    // NiivueCrosshair toggles visibility; OHIF's Crosshairs tool = NiiVue crosshair drag mode.
    await nv.evaluate(() => window.commandsManager.runCommand('setToolActive', { toolName: 'Crosshairs' }))
    const c0 = await nvState(nv, 'coronal'), s0 = await nvState(nv, 'sagittal')
    const boxes = [await paneBox(nv, 'coronal'), await paneBox(nv, 'sagittal')]
    const lines0 = await Promise.all(boxes.map(async b => redLines(nv, await shot(nv, b))))
    await nv.mouse.click(axial.x + axial.width * 0.35, axial.y + axial.height * 0.4)
    await nv.waitForTimeout(800)
    const a = await nvState(nv, 'axial'), c = await nvState(nv, 'coronal'), s = await nvState(nv, 'sagittal')
    await nv.screenshot({ path: `${out}nv-rows-crosshair.png` })
    const moved = !same(c.crosshair, c0.crosshair) && !same(s.crosshair, s0.crosshair)
    const linked = same(a.crosshair, c.crosshair, 1e-3) && same(a.crosshair, s.crosshair, 1e-3)
    // Cornerstone's Crosshairs draws each linked plane as a line in the other panes: NiiVue's
    // crosshair lines must be on screen there and move with the click (pixels, not options).
    const lines1 = await Promise.all(boxes.map(async b => redLines(nv, await shot(nv, b))))
    const drawnMoved = lines1.map((l, i) => l.cols.length > 0 && l.rows.length > 0 && JSON.stringify(l) !== JSON.stringify(lines0[i]))
    return [moved && linked && drawnMoved.every(Boolean), `axial click -> crosshair ${a.crosshair.map(v => v.toFixed(3))}; coronal/sagittal state moved ${moved}, equal ${linked}; red line px (cols|rows) coronal ${JSON.stringify(lines0[0])} -> ${JSON.stringify(lines1[0])}, sagittal ${JSON.stringify(lines0[1])} -> ${JSON.stringify(lines1[1])} (nv-rows-crosshair.png)`]
  })

  // W/L drag and presets 1-5: same keys on both routes, readouts compared.
  await check('C05', async () => {
    await tool(nv, 'WindowLevel')
    const nb = await paneBox(nv, 'axial'), cb = await paneBox(cs, 'axial')
    const s0 = await nvState(nv, 'axial')
    await drag(nv, center(nb), [center(nb)[0] + 60, center(nb)[1] + 60])
    const s1 = await nvState(nv, 'axial')
    const dragged = !same(s0.cal, s1.cal)
    const keys = {}
    for (const [page, b] of [[nv, nb], [cs, cb]]) await activate(page, b)
    for (const k of ['1', '2', '3', '4', '5']) {
      for (const page of [nv, cs]) {
        await page.bringToFront() // a background page skips rAF renders
        await page.keyboard.press(k)
        await page.waitForTimeout(800)
      }
      keys[k] = { nv: wl(await cellText(nv, nb.id)), cs: wl(await cellText(cs, cb.id)) }
    }
    const presetsMatch = Object.values(keys).every(v => v.nv && v.cs && same(v.nv, v.cs, 0.5))
    return [dragged && presetsMatch, `drag cal ${s0.cal.map(Math.round)} -> ${s1.cal.map(Math.round)}; presets W/L nv vs cs ${JSON.stringify(keys)}`]
  })

  // Slice keys + wheel + StackScroll drag, axial pane, both routes.
  await check('C13', async () => {
    const seq = async (page, b) => {
      const p = []
      const read = async () => p.push(pos(await cellText(page, b.id))?.[0] ?? null)
      await activate(page, b)
      await read()
      for (const k of ['ArrowDown', 'ArrowDown', 'ArrowUp', 'Home', 'End']) {
        await page.keyboard.press(k)
        await page.waitForTimeout(500)
        await read()
      }
      await page.mouse.move(...center(b))
      for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -100), await page.waitForTimeout(200)
      await page.waitForTimeout(500)
      await read()
      await page.evaluate(() => window.commandsManager.runCommand('setToolActive', { toolName: 'StackScroll' }))
      const c = center(b)
      await drag(page, c, [c[0], c[1] + 80])
      await read()
      return p
    }
    const n = await seq(nv, await paneBox(nv, 'axial'))
    const c = await seq(cs, await paneBox(cs, 'axial'))
    const keysOk = n[1] !== n[0] && n[2] !== n[1] && n[3] === n[1] && n[4] === 1 && n[5] > n[4] && same(n.slice(0, 6), c.slice(0, 6))
    const wheelOk = n[6] !== n[5]
    const dragOk = n[7] !== n[6]
    return [keysOk && wheelOk && dragOk, `slice pos [start,down,down,up,home,end,wheel,stackScrollDrag] nv ${n} cs ${c}; keys ${keysOk} wheel ${wheelOk} drag ${dragOk}`]
  })
  await nv.context().close()
  await cs.context().close()
}

// Pixel stats of a PNG, decoded in the page: [width, height, distinct grey levels].
const pngStats = (page, buf) =>
  page.evaluate(async b64 => {
    const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob())
    const c = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')
    c.drawImage(bmp, 0, 0)
    const d = c.getImageData(0, 0, bmp.width, bmp.height).data
    const levels = new Set()
    for (let i = 0; i < d.length; i += 4) levels.add(d[i])
    return [bmp.width, bmp.height, levels.size]
  }, buf.toString('base64'))
// Screen columns / rows of a PNG that are mostly crosshair red (full-length lines).
const redLines = (page, buf) =>
  page.evaluate(async b64 => {
    const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob())
    const w = bmp.width, h = bmp.height
    const c = new OffscreenCanvas(w, h).getContext('2d')
    c.drawImage(bmp, 0, 0)
    const d = c.getImageData(0, 0, w, h).data
    const col = new Uint32Array(w), row = new Uint32Array(h)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = 4 * (y * w + x)
        if (d[i] > 90 && d[i] > 3 * (d[i + 1] + d[i + 2])) col[x]++, row[y]++
      }
    return { cols: [...col.keys()].filter(x => col[x] > 0.4 * h), rows: [...row.keys()].filter(y => row[y] > 0.4 * w) }
  }, buf.toString('base64'))
const loadSeries = async (page, text) => {
  await page.getByText(text, { exact: true }).first().dblclick()
  await page.waitForTimeout(1000)
  await ready(page)
}

// ---- layout + capture: D3 Body 3.0 CE on /niivue-viewer --------------------
async function layout() {
  const nv = await open('niivue-viewer')
  const warnings = []
  nv.on('console', m => /WebGL|context/i.test(m.text()) && /warning|error/.test(m.type()) && warnings.push(m.text().slice(0, 120)))
  await loadSeries(nv, 'Body 3.0 CE')

  await check('C06', async () => {
    const download = nv.waitForEvent('download', { timeout: 15000 })
    await cy(nv, 'NiivueCapture').click()
    // OHIF's download form (nv-ohif captureForm): name + type, then Download.
    await cy(nv, 'file-name').fill('niivue')
    await cy(nv, 'file-type').selectOption('png')
    await cy(nv, 'download-btn').click()
    const d = await download
    const buf = readFileSync(await d.path())
    const isPng = buf.subarray(1, 4).toString() === 'PNG'
    const [w, h, levels] = isPng ? await pngStats(nv, buf) : [0, 0, 0]
    return [isPng && w > 100 && h > 100 && levels > 16, `${d.suggestedFilename()} ${buf.length} B, PNG ${isPng}, ${w}x${h}, ${levels} grey levels`]
  })

  const grid = async () =>
    nv.evaluate(() => {
      const p = [...document.querySelectorAll('[data-viewportid]')]
      return { panes: p.length, loaded: p.filter(e => e.dataset.loaded).length, cells: document.querySelectorAll('[data-cy="viewport-pane"]').length }
    })
  const pick = async ids => {
    await cy(nv, 'Layout').click()
    await nv.waitForTimeout(500)
    for (const id of ids) await cy(nv, id).click()
    await nv.waitForTimeout(4000)
    return grid()
  }
  const cycles = []
  const gl0 = await nv.evaluate(() => ({ ...window.__gl }))
  await check('C07', async () => {
    for (let i = 0; i < 3; i++) {
      const g = {
        '1x2': await pick(['Layout-1-0']),
        '2x2': await pick(['Layout-1-1']),
        MPR: await pick(['MPR']),
        '1x1': await pick(['Layout-0-0']),
      }
      if (i === 0) await nv.screenshot({ path: `${out}nv-rows-layout.png` })
      cycles.push({ ...g, gl: await nv.evaluate(() => ({ ...window.__gl })) })
    }
    const g = cycles[0]
    const ok = g['1x2'].cells === 2 && g['2x2'].cells === 4 && g.MPR.panes === 3 && g.MPR.loaded === 3 && g['1x1'].cells === 1 && g['1x1'].loaded === 1
    return [ok, `cells/panes/loaded: ${['1x2', '2x2', 'MPR', '1x1'].map(k => `${k} ${g[k].cells}/${g[k].panes}/${g[k].loaded}`).join(', ')}`]
  })
  await check('D5-08', async () => {
    const live = cycles.map(c => c.gl.created - c.gl.released)
    const live0 = gl0.created - gl0.released
    const last = cycles.at(-1).gl
    // Every cycle ends on 1x1, as it began: live contexts must return to the starting count.
    return [cycles.length === 3 && last.lost === 0 && live.every(n => n <= live0) && !warnings.length, `3 layout cycles (1x2, 2x2, MPR, 1x1): live contexts before ${live0}, after each cycle ${live}; created ${last.created}, released ${last.released}, lost on page ${last.lost}; GL warnings ${warnings.length ? warnings : 'none'}`]
  })
  await nv.context().close()
}

// ---- track: D3 scout, Length click-click, both routes ----------------------
const thumbsTracked = page =>
  page.locator('[data-cy=study-browser-thumbnail]').evaluateAll(e => e.map(x => x.querySelectorAll('svg.text-highlight').length))
async function drawLength(page, at = [[0.35, 0.4], [0.55, 0.42]], toolId = 'Length') {
  const b = await page.locator('[data-viewportid]').first().boundingBox()
  await tool(page, toolId)
  for (const [fx, fy] of at) {
    await page.mouse.move(b.x + b.width * fx, b.y + b.height * fy, { steps: 5 })
    await page.mouse.click(b.x + b.width * fx, b.y + b.height * fy)
    await page.waitForTimeout(400)
  }
  await page.waitForTimeout(1200)
}
const notification = page => page.locator('[data-cy=viewport-notification]').first()
async function openPanel(page) {
  if (!(await page.locator('[data-cy=trackedMeasurements-panel]').last().isVisible())) await cy(page, 'trackedMeasurements-btn').click()
  await page.waitForTimeout(800)
}
const csvRows = text => text.trim().split(/\r?\n/).map(l => l.split(',').map(c => c.replace(/^"|"$/g, '')))
async function trackRun(route) {
  const page = await open(route)
  const r = {}
  const t0 = await thumbsTracked(page)
  await drawLength(page)
  r.prompt = await notification(page).innerText().catch(() => null)
  r.buttons = await page.locator('[data-cy=viewport-notification] [data-cy]').evaluateAll(e => e.map(x => x.dataset.cy))
  await page.screenshot({ path: `${out}${isNv(route) ? 'nv' : 'cs'}-rows-track-prompt.png` })
  await cy(page, 'prompt-begin-tracking-yes-btn').click()
  await page.waitForTimeout(1500)
  r.trackedThumbs = (await thumbsTracked(page)).map((n, i) => n - t0[i])
  await openPanel(page)
  r.rows = await page.locator('[data-cy^="measurement-table-row-"]').allInnerTexts()
  r.span = isNv(route) ? await page.locator('[data-measurements] span').evaluateAll(e => e.map(x => ({ ...x.dataset }))) : null
  const download = page.waitForEvent('download', { timeout: 15000 })
  await page.locator('button:visible').filter({ hasText: /^\s*CSV\s*$/ }).click()
  r.csv = csvRows(readFileSync(await (await download).path(), 'utf8'))
  // A second series: draw there -> track-new-series prompt.
  await loadSeries(page, 'Lung 3.0 CE')
  await drawLength(page)
  r.prompt2 = await notification(page).innerText().catch(() => null)
  await page.screenshot({ path: `${out}${isNv(route) ? 'nv' : 'cs'}-rows-track-new-series.png` })
  await page.context().close()
  return r
}
async function track() {
  const [nv, cs] = [await trackRun('niivue-viewer'), await trackRun('viewer')]
  const want = ['prompt-begin-tracking-cancel-btn', 'prompt-begin-tracking-no-do-not-ask-again-btn', 'prompt-begin-tracking-yes-btn']
  report('D3-01', /Track measurements/.test(nv.prompt) && want.every(b => nv.buttons.includes(b)) && nv.rows.length === 1,
    `click-click Length -> "${nv.prompt?.split('\n')[0]}" buttons ${nv.buttons}; Yes -> ${nv.rows.length} tracked row "${nv.rows[0]?.replace(/\n/g, ' | ')}" (cs "${cs.rows[0]?.replace(/\n/g, ' | ')}")`)
  report('D3-02', nv.trackedThumbs.some(n => n > 0) && JSON.stringify(nv.trackedThumbs) === JSON.stringify(cs.trackedThumbs),
    `tracked-marker icons gained per thumbnail after Yes: nv ${nv.trackedThumbs} cs ${cs.trackedThumbs}`)
  report('D3-03', !!nv.prompt2 && nv.prompt2 === cs.prompt2, `Length on Lung 3.0 CE after tracking the scout: nv "${nv.prompt2?.replace(/\n/g, ' | ')}" cs "${cs.prompt2?.replace(/\n/g, ' | ')}"`)
  {
    const [head, row] = nv.csv
    const col = head.findIndex(h => /^Length/i.test(h))
    const csvLen = Number(row?.[col])
    const spanLen = Number(nv.span?.[0]?.length)
    const sameCols = JSON.stringify(head) === JSON.stringify(cs.csv[0])
    report('D3-05', nv.csv.length === 2 && Math.abs(csvLen - spanLen) < 0.01 && sameCols,
      `CSV ${nv.csv.length - 1} row, ${head[col]}=${csvLen} vs pane ${spanLen} mm (panel "${nv.rows[0]?.split('\n')[2]}"); columns = cs ${sameCols}${sameCols ? '' : ` (nv-only [${head.filter(h => !cs.csv[0].includes(h))}], cs-only [${cs.csv[0].filter(h => !head.includes(h))}])`}`)
  }
}

// D3-03 (new study): two studies in one session; after tracking a D3 series, a
// Length on the D4 CT asks whether to track the new study.
async function trackStudyRun(route) {
  const D4 = require('../scripts/studies.json').D4
  const page = await open(route, `,${D4}`)
  // Two studies open on D4's CT first: track a D3 series, then draw on D4.
  await loadSeries(page, 'Body 3.0 CE')
  await drawLength(page)
  await cy(page, 'prompt-begin-tracking-yes-btn').click()
  await page.waitForTimeout(1500)
  // The second study's series list may be collapsed: open it by its CT series.
  const ct = page.getByText('O-MAR, 3 MINUTES', { exact: true }).first()
  if (!(await ct.isVisible())) await page.getByText(/O-MAR|ARIA|2017|CT/).first().click().catch(() => {})
  await loadSeries(page, 'O-MAR, 3 MINUTES')
  await drawLength(page)
  const prompt = await notification(page).innerText().catch(() => null)
  await page.screenshot({ path: `${out}${isNv(route) ? 'nv' : 'cs'}-rows-track-new-study.png` })
  await page.context().close()
  return prompt
}
async function trackStudy() {
  const [nv, cs] = [await trackStudyRun('niivue-viewer'), await trackStudyRun('viewer')]
  report('D3-03', !!nv && nv === cs, `new study (D4 CT after tracking D3): nv "${nv?.replace(/\n/g, ' | ')}" cs "${cs?.replace(/\n/g, ' | ')}"`)
}

// ---- sr: draw Length + Rectangle, track, download + store SR, hydrate on both routes
const dcmjs = require('dcmjs')
function srNums(buf) {
  const ds = dcmjs.data.DicomMessage.readFile(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))
  const nat = dcmjs.data.DicomMetaDictionary.naturalizeDataset(ds.dict)
  const nums = []
  const walk = items => {
    for (const it of [items ?? []].flat()) {
      const mv = [it.MeasuredValueSequence ?? []].flat()[0]
      if (mv) nums.push({ name: [it.ConceptNameCodeSequence].flat()[0]?.CodeMeaning, value: Number(mv.NumericValue), unit: [mv.MeasurementUnitsCodeSequence].flat()[0]?.CodeValue })
      walk(it.ContentSequence)
    }
  }
  walk(nat.ContentSequence)
  return { modality: nat.Modality, sop: nat.SOPInstanceUID, description: nat.SeriesDescription, nums }
}
const nvRows = page => page.locator('[data-measurements] span').evaluateAll(e => e.map(x => ({ ...x.dataset })))
// Cornerstone's own stats for the same measurements (first imageId's cachedStats).
const csRows = page =>
  page.evaluate(() =>
    window.services.measurementService.getMeasurements().map(m => {
      const s = Object.values(m.data ?? {})[0] ?? {}
      return { toolName: m.toolName, length: s.length, area: s.area }
    })
  )
const pickVals = rows => ({
  length: Number(rows.find(r => (r.toolName ?? r.toolName) === 'Length')?.length),
  area: Number(rows.find(r => r.toolName === 'RectangleROI')?.area),
})
async function hydrate(route, description) {
  const page = await open(route)
  await page.getByText(description, { exact: true }).first().dblclick()
  await cy(page, 'yes-hydrate-btn').click({ timeout: 60000 })
  await page.waitForTimeout(6000)
  if (isNv(route)) await ready(page)
  const rows = isNv(route) ? await nvRows(page) : await csRows(page)
  await page.screenshot({ path: `${out}${isNv(route) ? 'nv' : 'cs'}-rows-sr-hydrated.png` })
  await page.context().close()
  return rows
}
// Draw Length + Rectangle on the scout, track, then the save dialog's Download
// or Save (STOW). OHIF clears the tracked rows after either, so each gets its own page.
async function drawAndSave(description, button) {
  const page = await open('niivue-viewer')
  const stored = []
  page.on('console', m => m.type() === 'error' && !/status of 403/.test(m.text()) && console.error('console', m.text().slice(0, 300)))
  page.on('pageerror', e => console.error('pageerror', e.message.slice(0, 300)))
  page.on('response', async r => {
    if (r.request().method() === 'POST' && /\/studies(\/[^/]+)?$/.test(r.url()))
      stored.push(...((await r.json().catch(() => ({})))['00081199']?.Value ?? []).map(v => v['00081155'].Value[0]))
  })
  await drawLength(page)
  await cy(page, 'prompt-begin-tracking-yes-btn').click()
  await page.waitForTimeout(800)
  await drawLength(page, [[0.4, 0.55], [0.6, 0.7]], 'RectangleROI')
  const drawn = pickVals(await nvRows(page))
  await page.screenshot({ path: `${out}nv-rows-sr-drawn.png` })
  await openPanel(page)
  await page.locator('button:visible').filter({ hasText: /^\s*Save\s*$/ }).click()
  // Earlier runs' SRs are in the study: always a new series.
  await cy(page, 'report-destination-new').click()
  await cy(page, 'dialog-input').fill(description)
  await page.screenshot({ path: `${out}nv-rows-sr-dialog.png` })
  const download = button === 'report-download-button' && page.waitForEvent('download', { timeout: 30000 })
  await cy(page, button).click()
  const file = download && readFileSync(await (await download).path())
  await page.waitForTimeout(5000)
  await page.context().close()
  return { drawn, file, stored }
}
async function sr() {
  const description = `rows-${Date.now()}`
  const { drawn, file } = await drawAndSave(`${description}-dl`, 'report-download-button')
  const dl = srNums(file)
  const { drawn: drawn2, stored } = await drawAndSave(description, 'input-dialog-save-button')
  const near = (a, b, tol) => Math.abs(a - b) <= tol
  const dlLen = dl.nums.find(n => /Length/i.test(n.name))?.value
  const dlArea = dl.nums.find(n => /Area/i.test(n.name))?.value
  const nv = pickVals(await hydrate('niivue-viewer', description))
  const cs = pickVals(await hydrate('viewer', description))
  const ok06 = dl.modality === 'SR' && near(dlLen, drawn.length, 0.1) && near(dlArea, drawn.area, 0.01 * drawn.area) && stored.length === 1 && near(drawn2.length, drawn.length, 1e-6) && near(nv.length, drawn.length, 0.1) && near(nv.area, drawn.area, 0.01 * drawn.area)
  report('D3-06', ok06,
    `drawn Length ${drawn.length} mm, Rectangle ${drawn.area} mm2; downloaded SR (${file.length} B, ${dl.modality}, "${dl.description}") NUMs ${JSON.stringify(dl.nums)}; STOW SOP ${stored}; re-import on NiiVue: Length ${nv.length}, area ${nv.area}`)
  report('D3-07', ok06 && near(cs.length, drawn.length, 0.1) && near(cs.area, drawn.area, 0.01 * drawn.area),
    `SR "${description}" (SOP ${stored}) hydrated: NiiVue Length ${nv.length} area ${nv.area}; cornerstone Length ${cs.length} area ${cs.area}`)
}

// ---- rotate: r / l / h / v hotkeys on the D3 scout, both routes -----------
const presentation = (page, nv) =>
  page.evaluate(nv => {
    if (nv) {
      const v = window.__nvOf(document.querySelector('[data-viewportid]'))
      return { rotation: ((v.rotation2D % 360) + 360) % 360, flipH: !!v.isFlipped2DHorizontal, flipV: !!v.isFlipped2DVertical }
    }
    const cs = window.extensionManager.getModuleEntry('@ohif/extension-cornerstone.utilityModule.common').exports.getCornerstoneLibraries()
    const p = cs.cornerstone.getEnabledElements()[0].viewport.getViewPresentation()
    // Cornerstone reports rotation after the flip, NiiVue's rotation2D before it (nv-ohif turn() 'set' negates it): compare in NiiVue's terms.
    const r = p.flipHorizontal !== p.flipVertical ? -p.rotation : p.rotation
    return { rotation: ((r % 360) + 360) % 360, flipH: !!p.flipHorizontal, flipV: !!p.flipVertical }
  }, nv)
async function rotate() {
  const seqs = {}
  const scout = {}
  let changed = false
  for (const route of ['niivue-viewer', 'viewer']) {
    const page = await open(route)
    const b = await page.locator('[data-viewportid]').first().boundingBox()
    await activate(page, b)
    const img0 = await shot(page, b)
    const seq = [await presentation(page, isNv(route))]
    for (const k of ['r', 'r', 'l', 'h', 'v']) {
      await page.keyboard.press(k)
      await page.waitForTimeout(700)
      if (isNv(route) && seq.length === 1) changed = !(await shot(page, b)).equals(img0)
      seq.push(await presentation(page, isNv(route)))
      if (k === 'h') await page.screenshot({ path: `${out}${isNv(route) ? 'nv' : 'cs'}-rows-rotate-h.png`, clip: b })
    }
    await page.screenshot({ path: `${out}${isNv(route) ? 'nv' : 'cs'}-rows-rotate.png` })
    seqs[route] = seq.map(p => `${p.rotation}${p.flipH ? 'H' : ''}${p.flipV ? 'V' : ''}`)
    // StackScroll drag across the scout's two single-slice outputs (1/2 -> 2/2).
    const id = await page.locator('[data-viewportid]').first().getAttribute('data-viewportid')
    const before = pos(await cellText(page, id))
    await page.evaluate(() => window.commandsManager.runCommand('setToolActive', { toolName: 'StackScroll' }))
    const c = [b.x + b.width / 2, b.y + b.height / 2]
    await drag(page, c, [c[0], c[1] + 200])
    await page.waitForTimeout(1500)
    scout[route] = [before, pos(await cellText(page, id))]
    await page.context().close()
  }
  const sn = scout['niivue-viewer'], sc = scout.viewer
  report('C13-scout', JSON.stringify(sn) === JSON.stringify(sc) && JSON.stringify(sn?.[0]) !== JSON.stringify(sn?.[1]), `StackScroll drag on the D3 scout [before, after] nv ${JSON.stringify(sn)} cs ${JSON.stringify(sc)}`)
  const nv = seqs['niivue-viewer'], cs = seqs.viewer
  report('C10', changed && JSON.stringify(nv) === JSON.stringify(cs), `[start,r,r,l,h,v] rotation/flip nv ${nv} cs ${cs}; image changed on r ${changed}`)
}

// ---- contour: freehand / spline / livewire, same gestures on both routes ----
// C29-C31: OHIF's own specs stop at cornerstone SVG handle checks, so compare
// the measured values (area within 1%, as the SR tolerance).
const RING = [[0.42, 0.42], [0.55, 0.4], [0.62, 0.5], [0.55, 0.62], [0.42, 0.6], [0.38, 0.5]]
async function drawContour(page, toolId) {
  const b = await page.locator('[data-viewportid]').first().boundingBox()
  const at = ([fx, fy]) => [b.x + b.width * fx, b.y + b.height * fy]
  await tool(page, toolId)
  if (toolId === 'PlanarFreehandROI') {
    const [x0, y0] = at(RING[0])
    await page.mouse.move(x0, y0)
    await page.mouse.down()
    for (const p of [...RING.slice(1), RING[0]]) {
      const [x, y] = at(p)
      await page.mouse.move(x, y, { steps: 8 })
    }
    await page.mouse.up()
  } else
    for (const p of [...RING, RING[0]]) {
      const [x, y] = at(p)
      await page.mouse.move(x, y, { steps: 4 })
      await page.mouse.click(x, y)
      await page.waitForTimeout(250)
    }
  await page.waitForTimeout(1500)
  const yes = page.locator('[data-cy=prompt-begin-tracking-yes-btn]')
  if (await yes.isVisible()) await yes.click()
  await page.waitForTimeout(800)
}
async function contour() {
  const tools = { C29: 'PlanarFreehandROI', C30: 'SplineROI', C31: 'LivewireContour' }
  const vals = {}
  for (const route of ['niivue-viewer', 'viewer']) {
    for (const [row, id] of Object.entries(tools)) {
      const page = await open(route)
      if (isNv(route)) await ready(page)
      await drawContour(page, id)
      const rows = isNv(route) ? await nvRows(page) : await csRows(page)
      const r = rows.find(x => x.toolName === id)
      ;(vals[row] ??= {})[route] = r && Number(r.area)
      if (!r?.area) console.error(row, route, JSON.stringify(rows).slice(0, 400))
      await page.screenshot({ path: `${out}${isNv(route) ? 'nv' : 'cs'}-rows-${id}.png` })
      await page.context().close()
    }
  }
  // OHIF's Spline/Livewire specs: Escape or Backspace cancels an in-progress
  // contour, and the viewport still draws afterwards (they assert on SVG).
  await check('C30-cancel', async () => {
    const out = {}
    for (const id of ['SplineROI', 'LivewireContour'])
      for (const key of ['Escape', 'Backspace', 'menu']) {
        const page = await open('niivue-viewer')
        await ready(page)
        const b = await page.locator('[data-viewportid]').first().boundingBox()
        await tool(page, id)
        for (const [fx, fy] of RING.slice(0, 3)) {
          await page.mouse.move(b.x + b.width * fx, b.y + b.height * fy, { steps: 4 })
          await page.mouse.click(b.x + b.width * fx, b.y + b.height * fy)
          await page.waitForTimeout(250)
        }
        const during = await nvOfPane(page, 0, nv => nv.isAnnotationInProgress)
        if (key === 'menu') {
          // Right-click, then the annotation context menu's Delete.
          await page.mouse.click(b.x + b.width * 0.6, b.y + b.height * 0.55, { button: 'right' })
          await page.locator('[data-cy="context-menu-item"]').filter({ hasText: 'Delete' }).first().click({ timeout: 5000 })
        } else await page.keyboard.press(key)
        await page.waitForTimeout(500)
        const left = await nvOfPane(page, 0, nv => nv.annotations.length + (nv.isAnnotationInProgress ? 1 : 0))
        await drawContour(page, id)
        const area = Number((await nvRows(page)).find(x => x.toolName === id)?.area)
        out[`${id} ${key}`] = { during: !!during, left, area: Math.round(area) }
        await page.context().close()
      }
    const ok = Object.values(out).every(o => o.during && o.left === 0 && o.area > 0)
    return [ok, `three clicks, cancel, then a full contour: ${JSON.stringify(out)}`]
  })
  for (const row of Object.keys(tools)) {
    const { 'niivue-viewer': nv, viewer: cs } = vals[row]
    report(row, nv > 0 && cs > 0 && Math.abs(nv - cs) <= 0.01 * cs, `${tools[row]} area nv ${nv} cs ${cs} mm2 (${((100 * (nv - cs)) / cs).toFixed(2)}%)`)
  }
}

// ---- tools: Reference Lines, Image Slice Sync, Cine, display menu, overlay test ids
const nvOfPane = (page, i, fn) =>
  page.evaluate(([i, fn]) => {
    const nv = window.__nvOf(document.querySelectorAll('[data-viewportid]')[i])
    return new Function('nv', `return (${fn})(nv)`)(nv)
  }, [i, fn.toString()])
const crossMM = (page, i) => nvOfPane(page, i, nv => Array.from(nv.model.scene2mm(nv.model.scene.crosshairPos)))
async function tools() {
  const nv = await open('niivue-viewer')
  await loadSeries(nv, 'Body 3.0 CE')
  // A single 2D plane (setup only): SLICE_TYPE axial 0, coronal 1.
  const setView = (i, t) => nvOfPane(nv, i, new Function('nv', `nv.sliceType = ${t}`))
  await check('C22', async () => {
    await setView(0, 0)
    await nv.waitForTimeout(1000)
    const t = await nv.locator('[data-cy="viewport-overlay-top-left"] [title="Series description"]').first().innerText()
    const w = await nv.locator('[data-cy="viewport-overlay-bottom-left"] [title="Window Level"]').first().innerText()
    const i = await nv.locator('[data-cy="viewport-overlay-bottom-right"] [title="Instance Number"]').count()
    return [t.length > 0 && /W:/.test(w) && i === 1, `top-left series "${t}", bottom-left "${w}", bottom-right Instance Number ${i}`]
  })
  await check('C21', async () => {
    const b = await paneBox(nv, 'default')
    await nv.mouse.move(...center(b))
    await cy(nv, 'niivue-display-menu-btn').click()
    const menu = cy(nv, 'niivue-display-menu')
    const preset = menu.locator('button', { hasText: /\(1500 \/ -600\)/ }).first()
    await preset.click()
    await nv.waitForTimeout(800)
    const cal = await nvOfPane(nv, 0, nv => [nv.volumes[0].calMin, nv.volumes[0].calMax])
    await cy(nv, 'niivue-display-menu-btn').click()
    await menu.getByText('Colorbar').click()
    await nv.waitForTimeout(500)
    const bar = await nvOfPane(nv, 0, nv => nv.isColorbarVisible)
    const luts = await menu.locator('button').allInnerTexts()
    const lut = luts.find(n => /^hsv$|^hot_iron$|^jet$/i.test(n))
    if (lut) await menu.locator('button', { hasText: lut }).first().click()
    await nv.waitForTimeout(800)
    const colormap = await nvOfPane(nv, 0, nv => nv.volumes[0].colormap)
    await nv.screenshot({ path: `${out}nv-rows-display-menu.png` })
    return [cal[0] === -1350 && cal[1] === 150 && bar === true && !!lut && colormap !== 'gray', `Lung preset cal ${cal}; colorbar ${bar}; Color LUT ${lut} -> ${colormap}`]
  })
  await check('C16', async () => {
    await activate(nv, await paneBox(nv, 'default'))
    await tool(nv, 'Cine')
    const player = cy(nv, 'cine-player')
    await player.waitFor({ timeout: 5000 })
    const z0 = (await crossMM(nv, 0)).join()
    await player.getByRole('button', { name: 'Play' }).click()
    await nv.waitForTimeout(1500)
    const fps = Number(await player.getAttribute('data-fps'))
    const z1 = (await crossMM(nv, 0)).join()
    await player.getByRole('button', { name: 'Pause' }).click()
    await nv.waitForTimeout(400)
    const z2 = (await crossMM(nv, 0)).join()
    await nv.waitForTimeout(800)
    const z3 = (await crossMM(nv, 0)).join()
    await player.getByRole('button', { name: 'Close' }).click()
    return [z1 !== z0 && z2 === z3 && fps === 24, `player shown; crosshair mm ${z0} -> ${z1} after 1.5 s at ${fps} fps; paused holds ${z2} = ${z3}`]
  })
  await cy(nv, 'Layout').click()
  await nv.waitForTimeout(500)
  await cy(nv, 'Layout-1-0').click()
  await nv.waitForTimeout(5000)
  await ready(nv, 2)
  // C12: the basic modes enable Reference Lines: the other pane shows where the
  // active pane's plane cuts it (when the planes are not parallel).
  await check('C12', async () => {
    // Pane 0 Body 3.0 CE axial (C22), pane 1 coronal: pane 1 shows the axial cut.
    await setView(1, 1)
    await nv.waitForTimeout(1500)
    const views = await nv.evaluate(() => [...document.querySelectorAll('[data-viewportid]')].map(p => p.dataset.view))
    await activate(nv, await nv.locator('[data-viewportid]').nth(0).boundingBox())
    await nv.waitForTimeout(800)
    const on = await nv.locator('[data-reference-line]').count()
    await nv.screenshot({ path: `${out}nv-rows-reflines.png` })
    await tool(nv, 'ReferenceLines')
    await nv.waitForTimeout(800)
    const off = await nv.locator('[data-reference-line]').count()
    await tool(nv, 'ReferenceLines')
    await nv.waitForTimeout(800)
    const again = await nv.locator('[data-reference-line]').count()
    return [on === 1 && off === 0 && again === 1, `1x2 views ${views}: reference line on ${on}, toggled off ${off}, on again ${again}`]
  })
  await check('C11', async () => {
    // Two reconstructable series (the scout is not): Lung 3.0 CE into pane 1.
    await activate(nv, await nv.locator('[data-viewportid]').nth(1).boundingBox())
    await nv.getByText('Lung 3.0 CE', { exact: true }).first().dblclick()
    await nv.waitForTimeout(6000)
    await ready(nv, 2)
    const zA = async () => [(await crossMM(nv, 0)).map(v => +v.toFixed(3)).join(' '), (await crossMM(nv, 1)).map(v => +v.toFixed(3)).join(' ')]
    const before = await zA()
    await tool(nv, 'ImageSliceSync')
    const b0 = await nv.locator('[data-viewportid]').first().boundingBox()
    const scroll = async () => {
      await nv.mouse.move(b0.x + b0.width * 0.25, b0.y + b0.height * 0.25)
      for (let i = 0; i < 6; i++) await nv.mouse.wheel(0, 100), await nv.waitForTimeout(100)
      await nv.waitForTimeout(1000)
    }
    await scroll()
    const synced = await zA()
    await tool(nv, 'ImageSliceSync')
    await scroll()
    const free = await zA()
    return [synced[0] === synced[1] && free[0] !== free[1] && synced[0] !== before[0], `z mm panes before ${before}; synced after 6 down ${synced}; unsynced after 6 more ${free}`]
  })
  await nv.context().close()

  // C38: Philips S21610 series 401 (Exam Summary) carries a DICOM overlay plane.
  const P = '1.3.46.670589.33.1.15053592413351079234.27718218421047494460'
  const S401 = '1.3.46.670589.33.1.35397284851163290694.2184512514780678854'
  const ph = await open('niivue-viewer')
  await check('C38', async () => {
    await ph.goto(`${process.env.RIG_URL ?? 'http://localhost:3000'}/niivue-viewer?StudyInstanceUIDs=${P}&initialSeriesInstanceUID=${S401}`)
    await ready(ph)
    const marked = () => nvOfPane(ph, 0, nv => (nv.drawingVolume ? nv.drawingVolume.img.reduce((n, v) => n + (v ? 1 : 0), 0) : 0))
    // The overlay belongs to one of the series' outputs: step the stack to it.
    let n = await marked()
    for (let i = 0; i < 3 && !n; i++) {
      const b = await ph.locator('[data-viewportid]').first().boundingBox()
      await ph.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
      await ph.mouse.wheel(0, 120)
      await ph.waitForTimeout(2500)
      n = await marked()
    }
    await ph.screenshot({ path: `${out}nv-rows-overlay-plane.png` })
    await tool(ph, 'ImageOverlayViewer')
    await ph.waitForTimeout(800)
    const off = await marked()
    return [n > 0 && off === 0, `overlay plane voxels shown ${n}; after ImageOverlayViewer toggle ${off}`]
  })
  await ph.context().close()
}

// ---- pet: D6 TMTV PT window drag (upper bound only) and the fusion opacity ramp
const nvOfId = (page, id, fn) =>
  page.evaluate(([id, fn]) => {
    const nv = window.__nvOf(document.querySelector(`[data-viewportid="${id}"]`))
    return new Function('nv', `return (${fn})(nv)`)(nv)
  }, [id, fn.toString()])
async function pet() {
  const studies = require('../scripts/studies.json')
  const page = await open('niivue-tmtv', '', studies.D6)
  await page.waitForSelector('[data-viewportid="ptAXIAL"][data-loaded]', { timeout: 300000 })
  await page.waitForSelector('[data-viewportid="fusionAXIAL"][data-loaded]', { timeout: 300000 })
  await page.waitForTimeout(4000)
  await check('D6-06', async () => {
    const before = await nvOfId(page, 'ptAXIAL', nv => [nv.volumes[0].calMin, nv.volumes[0].calMax])
    await tool(page, 'WindowLevel')
    const b = await page.locator('[data-viewportid="ptAXIAL"]').boundingBox()
    const c = [b.x + b.width / 2, b.y + b.height / 2]
    await drag(page, c, [c[0] + 60, c[1] + 40])
    const after = await nvOfId(page, 'ptAXIAL', nv => [nv.volumes[0].calMin, nv.volumes[0].calMax])
    return [after[0] === before[0] && after[1] !== before[1], `PT window SUV [${before}] -> drag (+60, +40) -> [${after}]: lower bound kept, upper moved`]
  })
  await check('D6-03', async () => {
    const o = await nvOfId(page, 'fusionAXIAL', nv => {
      const v = nv.volumes[1]
      return { kept: !!v?.isColormapAlphaKept, colormap: v?.colormap, opacity: v?.opacity }
    })
    await page.screenshot({ path: `${out}nv-rows-tmtv-fusion.png` })
    return [o.kept === true, `fusion PT overlay ${JSON.stringify(o)} (exact opacity ramp: per-entry alpha kept)`]
  })
  await page.context().close()
}

// ---- smoke: S1 D1 viewer, S3 D2 dynamic, S4 D4 viewer, S6 D6 tmtv (W/L, scroll, zoom)
async function smoke() {
  const studies = require('../scripts/studies.json')
  const routes = { S1: ['niivue-viewer', 'D1'], S3: ['niivue-dynamic', 'D2'], S4: ['niivue-viewer', 'D4'], S6: ['niivue-tmtv', 'D6'] }
  for (const [row, [route, study]] of Object.entries(routes))
    await check(row, async () => {
      const page = await open(route, '', studies[study])
      // D2's first step shows only PT, whose early frames are empty (no drag
      // gain; cornerstone's drag is a no-op there too): use the registration
      // step's CT pane.
      if (study === 'D2') {
        await page.evaluate(() => window.services.workflowStepsService.setActiveWorkflowStep('registration'))
        await page.waitForSelector('[data-viewportid^="ct"][data-loaded]', { timeout: 300000 })
        await page.waitForTimeout(3000)
      }
      await page.waitForSelector('[data-viewportid][data-loaded]', { timeout: 300000 })
      await page.waitForTimeout(4000)
      // A CT pane where the route has one (a PT pane windows its upper bound only).
      const ids = await page.locator('[data-viewportid][data-loaded]').evaluateAll(e => e.map(x => x.dataset.viewportid))
      const id = ids.find(i => /^ct/i.test(i)) ?? ids[0]
      const tile = 0.3
      const st = () => nvOfId(page, id, nv => ({ cal: [nv.volumes[0].calMin, nv.volumes[0].calMax], z: Array.from(nv.crosshairPos), zoom: nv.pan2Dxyzmm[3] }))
      const b = await page.locator(`[data-viewportid="${id}"]`).boundingBox()
      // Off centre: a multiplanar pane's centre is the gap between its tiles.
      const c = [b.x + b.width * tile, b.y + b.height * 0.7]
      const s0 = await st()
      await tool(page, 'WindowLevel')
      await drag(page, c, [c[0] + 50, c[1] + 50])
      const s1 = await st()
      // Each wheel step, the first included, moves the slice its own way.
      await page.mouse.move(...c)
      const zs = [s1.z]
      for (const dy of [300, 300, -300]) {
        await page.mouse.wheel(0, dy)
        await page.waitForTimeout(800)
        zs.push((await st()).z)
      }
      const dz = zs.slice(1).map((z, i) => z.reduce((sum, v, k) => sum + v - zs[i][k], 0))
      const s2 = await st()
      await tool(page, 'Zoom')
      await drag(page, c, [c[0], c[1] - 60])
      const s3 = await st()
      await page.screenshot({ path: `${out}nv-rows-smoke-${row}.png` })
      await page.context().close()
      const wl = s1.cal.join() !== s0.cal.join(), zoom = s3.zoom !== s2.zoom
      const scroll = dz.every(d => d !== 0) && Math.sign(dz[0]) === Math.sign(dz[1]) && Math.sign(dz[2]) === -Math.sign(dz[0])
      return [wl && scroll && zoom, `${route} ${study} pane ${id}: W/L ${s0.cal} -> ${s1.cal}; wheel steps ${dz.map(d => d.toFixed(4))} (each moves, last reverses: ${scroll}); zoom ${s2.zoom} -> ${s3.zoom}`]
    })
}

// ---- lens: Magnify / AdvancedMagnify (lens drawn in the canvas while held), WindowLevelRegion
async function lens() {
  const nv = await open('niivue-viewer')
  await loadSeries(nv, 'Body 3.0 CE')
  const b = await nv.locator('[data-viewportid]').first().boundingBox()
  const p = [b.x + b.width * 0.3, b.y + b.height * 0.35]
  const clip = { x: p[0] - 60, y: p[1] - 60, width: 120, height: 120 }
  for (const [row, id] of [['C17', 'Magnify'], ['C36', 'AdvancedMagnify']])
    await check(row, async () => {
      await tool(nv, id)
      await nv.mouse.move(...p)
      await nv.waitForTimeout(500)
      const before = await nv.screenshot({ clip })
      const cam0 = await nvOfPane(nv, 0, nv => [Array.from(nv.pan2Dxyzmm).join(), Array.from(nv.crosshairPos).join()].join('|'))
      await nv.mouse.down()
      await nv.mouse.move(p[0] + 4, p[1] + 4, { steps: 3 })
      await nv.waitForTimeout(500)
      const held = await nv.screenshot({ clip })
      await nv.mouse.up()
      await nv.waitForTimeout(500)
      const after = await nv.screenshot({ clip })
      const cam1 = await nvOfPane(nv, 0, nv => [Array.from(nv.pan2Dxyzmm).join(), Array.from(nv.crosshairPos).join()].join('|'))
      await nv.screenshot({ path: `${out}nv-rows-${id}.png` })
      const lensShown = !held.equals(before)
      // Magnify shows only while pressed (cornerstone); AdvancedMagnify's glass stays.
      const releasedOk = id === 'Magnify' ? after.equals(before) : true
      return [lensShown && releasedOk && cam0 === cam1, `${id}: lens drawn while held ${lensShown}; gone after release ${after.equals(before)}; pan/crosshair unchanged ${cam0 === cam1}`]
    })
  await check('C37', async () => {
    await tool(nv, 'WindowLevelRegion')
    const cal0 = await nvOfPane(nv, 0, nv => [nv.volumes[0].calMin, nv.volumes[0].calMax])
    await drag(nv, [b.x + b.width * 0.42, b.y + b.height * 0.42], [b.x + b.width * 0.5, b.y + b.height * 0.5])
    await nv.waitForTimeout(800)
    const cal1 = await nvOfPane(nv, 0, nv => [nv.volumes[0].calMin, nv.volumes[0].calMax])
    return [cal1.join() !== cal0.join() && cal1[1] > cal1[0], `WindowLevelRegion box: window ${cal0} -> ${cal1}`]
  })
  await nv.context().close()
}

// ---- handles: refine a placed measurement by dragging its handles (cornerstone: any tool but a drawing one)
async function handles() {
  const nv = await open('niivue-viewer')
  await loadSeries(nv, 'Body 3.0 CE')
  await nvOfPane(nv, 0, new Function('nv', 'nv.sliceType = 0'))
  await nv.waitForTimeout(1000)
  const b = await nv.locator('[data-viewportid]').first().boundingBox()
  const at = (fx, fy) => [b.x + b.width * fx, b.y + b.height * fy]
  const shape = () => nvOfPane(nv, 0, nv => nv.annotations.map(a => a.shape && [a.shape.type, a.shape.start.x, a.shape.start.y, a.shape.end.x, a.shape.end.y].map(v => (typeof v === 'number' ? +v.toFixed(2) : v))))
  for (const [row, active] of [['H1', 'Length'], ['H2', 'WindowLevel']]) {
    await check(row, async () => {
      // OHIF's measurements too: nv-ohif mirrors them back onto the pane.
      await nv.evaluate(() => window.services.measurementService.clearMeasurements())
      await nvOfPane(nv, 0, nv => { nv.annotations = [] })
      await drawLength(nv, [[0.35, 0.4], [0.55, 0.4]])
      const s0 = await shape()
      if (active !== 'Length') await tool(nv, active)
      await drag(nv, at(0.55, 0.4), at(0.55, 0.5))
      const s1 = await shape()
      const moved = s0.length === 1 && s1.length === 1 && JSON.stringify(s0) !== JSON.stringify(s1)
      return [moved, `${active} active: end handle drag ${JSON.stringify(s0)} -> ${JSON.stringify(s1)}`]
    })
  }
  await nv.screenshot({ path: `${out}nv-rows-handles.png` })
  await nv.context().close()
}

// ---- render: D5-06 cornerstone's volume rendering options on a NiiVue 3D pane
async function render() {
  const page = await open('niivue-viewer', '', require('../scripts/studies.json').D1)
  await page.waitForSelector('[data-viewportid][data-loaded]', { timeout: 120000 })
  await page.evaluate(() => window.commandsManager.runCommand('setHangingProtocol', { protocolId: 'mprAnd3DVolumeViewport' }))
  await page.waitForFunction(() => [...document.querySelectorAll('[data-viewportid]')].some(e => e.dataset.loaded && window.__nvOf(e)?.sliceType === 4 && window.__nvOf(e).volumes.length), null, { timeout: 120000 })
  await page.waitForTimeout(2000)
  const pane = await page.evaluate(() => [...document.querySelectorAll('[data-viewportid]')].find(e => window.__nvOf(e)?.sliceType === 4)?.dataset.viewportid)
  const box = await page.locator(`[data-viewportid="${pane}"]`).boundingBox()
  const state = () => page.evaluate(id => { const nv = window.__nvOf(document.querySelector(`[data-viewportid="${id}"]`)); return { rate: nv.volumeSampleRate, cal: [nv.volumes[0].calMin, nv.volumes[0].calMax], light: nv.volumeIllumination } }, pane)
  const run = (name, opts) => page.evaluate(([n, o]) => window.commandsManager.runCommand(n, o), [name, opts])
  const s0 = await state()
  const img0 = await page.screenshot({ clip: box })
  await run('setVolumeRenderingQulaity', { viewportId: pane, volumeQuality: 3 })
  await run('shiftVolumeOpacityPoints', { viewportId: pane, shift: 100 })
  await run('setVolumeLighting', { viewportId: pane, options: { shade: true } })
  await page.waitForTimeout(1500)
  const s1 = await state()
  const img1 = await page.screenshot({ clip: box })
  await page.screenshot({ path: `${out}nv-rows-render-options.png`, clip: box })
  // The pane's display menu offers the same three controls.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.locator(`[data-viewportid="${pane}"] [data-cy="niivue-display-menu-btn"]`).click({ timeout: 10000 })
  const sliders = () => page.locator(`[data-viewportid="${pane}"]`).evaluate(e => ['ambient', 'diffuse', 'specular'].map(k => e.querySelector(`[aria-label="Volume lighting ${k}"]`)?.disabled))
  const menu = await page.locator(`[data-viewportid="${pane}"]`).evaluate(e => ({ quality: !!e.querySelector('[aria-label="Volume rendering quality"]'), shift: !!e.querySelector('[aria-label="Volume opacity shift"]'), shade: /Shade/.test(e.textContent) }))
  menu.lightingStandard = await sliders() // disabled outside Cinematic
  // Lighting: ambient/diffuse/specular drive the pane's 3D Cinematic terms. A
  // few frames converge quickly, so a settled image is stable between shots.
  const cin = id => page.evaluate(i => { const c = window.__nvOf(document.querySelector(`[data-viewportid="${i}"]`)).volumeCinematic; return [c.ambient, c.volumetricDiffuse, c.specular] }, id)
  const others = await page.evaluate(id => [...document.querySelectorAll('[data-viewportid]')].map(e => e.dataset.viewportid).filter(v => v !== id), pane)
  const before = await Promise.all(others.map(cin))
  // Renderer changes go through the pane's orientation menu, as a user would.
  const pick = async label => {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.locator(`[data-viewportid="${pane}"] [data-cy="niivue-orientation-menu"]`).click()
    await page.locator(`[data-viewportid="${pane}"] button:not([data-cy])`, { hasText: new RegExp(`^${label}$`) }).click()
  }
  await pick('3D Cinematic')
  const btn = page.locator(`[data-viewportid="${pane}"] [data-cy="niivue-display-menu-btn"]`)
  menu.stayedOpen = await page.locator(`[data-viewportid="${pane}"] [data-cy="niivue-display-menu"]`).count() > 0
  if (!menu.stayedOpen) await btn.click()
  await page.evaluate(id => { window.__nvOf(document.querySelector(`[data-viewportid="${id}"]`)).volumeCinematic = { maxFrames: 4 } }, pane)
  // The open menu is hidden in these shots: its sliders move with each command.
  const settled = async () => { await page.waitForTimeout(2500); return page.screenshot({ clip: box, style: '[data-cy="niivue-display-menu"]{visibility:hidden}' }) }
  let last = await settled()
  const lit = { stable: last.equals(await settled()) }
  for (const [k, v] of [['ambient', 1], ['diffuse', 0], ['specular', 0]]) {
    if (k === 'specular') {
      // NiiVue's CT colormaps carry no specular channel (S), so the scale only
      // shows on a transfer function that has one: ct_bones plus S.
      await page.evaluate(id => { const nv = window.__nvOf(document.querySelector(`[data-viewportid="${id}"]`)); const c = nv.addColormap('ct_bones_s', { min: 180, max: 600, R: [0, 0, 113, 255], G: [0, 0, 109, 250], B: [0, 0, 101, 245], A: [0, 0, 100, 160], I: [0, 1, 128, 255], S: [0, 0, 255, 255] }); return nv.setVolume(0, { colormap: c }) }, pane)
      last = await settled()
    }
    await run('setVolumeLighting', { viewportId: pane, options: { [k]: v } })
    const img = await settled()
    lit[k] = !img.equals(last)
    last = img
  }
  lit.values = await cin(pane)
  await page.screenshot({ path: `${out}nv-rows-render-lighting.png`, clip: box })
  // The open menu follows command changes: slider values equal the state.
  menu.sliderValues = await page.locator(`[data-viewportid="${pane}"]`).evaluate(e => ['ambient', 'diffuse', 'specular'].map(k => Number(e.querySelector(`[aria-label="Volume lighting ${k}"]`)?.value)))
  menu.lightingCinematic = await sliders()
  await pick('3D')
  await pick('3D Cinematic')
  lit.kept = JSON.stringify(await cin(pane)) === JSON.stringify(lit.values)
  lit.local = JSON.stringify(await Promise.all(others.map(cin))) === JSON.stringify(before)
  await page.context().close()
  const litOk = lit.stable && lit.ambient && lit.diffuse && lit.specular && JSON.stringify(lit.values) === '[1,0,0]' && lit.kept && lit.local && menu.lightingStandard.every(d => d === true) && menu.lightingCinematic.every(d => d === false) && JSON.stringify(menu.sliderValues) === '[1,0,0]'
  const ok = litOk && menu.quality && menu.shift && menu.shade && !!pane && s1.rate === 3 && Math.abs(s1.cal[0] - s0.cal[0] - 100) < 1e-6 && Math.abs(s1.cal[1] - s0.cal[1] - 100) < 1e-6 && s1.light > 0 && !img1.equals(img0)
  report('D5-06', ok, `3D pane ${pane}: quality -> sampleRate ${s0.rate} -> ${s1.rate}; shift 100 -> window ${s0.cal.map(Math.round)} -> ${s1.cal.map(Math.round)}; shade -> illumination ${s0.light} -> ${s1.light}; render changed ${!img1.equals(img0)}; menu ${JSON.stringify(menu)}; cinematic lighting ${JSON.stringify(lit)}`)
}

// ---- glass: C36 AdvancedMagnify glasses (place, move, resize, zoom list,
// Passive keeps, toggle off removes, a two-finger pinch places none)
async function glass() {
  const nv = await open('niivue-viewer')
  const errors = []
  nv.on('pageerror', e => errors.push(e.message.slice(0, 200)))
  await loadSeries(nv, 'Body 3.0 CE')
  const b = await nv.locator('[data-viewportid]').first().boundingBox()
  const clip = { x: b.x + b.width * 0.15, y: b.y + b.height * 0.15, width: b.width * 0.7, height: b.height * 0.7 }
  const view = () => nv.screenshot({ clip })
  const p = [b.x + b.width * 0.4, b.y + b.height * 0.5]
  const R = 125
  const d = R / Math.SQRT2
  const r = {}
  const base = await view()
  await tool(nv, 'AdvancedMagnify')
  await nv.mouse.click(...p)
  await nv.waitForTimeout(600)
  const placed = await view()
  r.placed = !placed.equals(base)
  // The rim off its handles moves the glass; the right handle resizes it.
  await drag(nv, [p[0] + d, p[1] + d], [p[0] + d + 60, p[1] + d])
  const moved = await view()
  r.moved = !moved.equals(placed)
  const c = [p[0] + 60, p[1]]
  await drag(nv, [c[0] + R, c[1]], [c[0] + R + 50, c[1]])
  const resized = await view()
  r.resized = !resized.equals(moved)
  // Shift+right-click on the rim: the zoom list (1.5-5, 0.5 steps).
  // Opened twice, at opposite rim points (the second click must not land on
  // the open list): the second replaces the first while it still has focus.
  const rr = (R + 50) / Math.SQRT2
  let first
  for (const k of [1, -1]) {
    await nv.keyboard.down('Shift')
    await nv.mouse.click(c[0] + k * rr, c[1] + k * rr, { button: 'right' })
    await nv.keyboard.up('Shift')
    await nv.waitForTimeout(500)
    first ??= await nv.locator('[data-viewportid] select').first().elementHandle()
  }
  r.firstGone = !(await first.evaluate(e => e.isConnected))
  r.lists = await nv.locator('[data-viewportid] select').count()
  const list = nv.locator('[data-viewportid] select').first()
  r.zooms = await list.locator('option').allTextContents().catch(() => [])
  await list.selectOption('5').catch(() => {})
  await nv.waitForTimeout(600)
  const zoomed = await view()
  r.zoomed = !zoomed.equals(resized)
  await nv.screenshot({ path: `${out}nv-rows-glass-zoom.png` })
  // Another tool: Passive keeps the glass; toggling the button off removes it.
  await tool(nv, 'Length')
  await nv.mouse.move(b.x + 5, b.y + 5)
  await nv.waitForTimeout(600)
  r.passiveKeeps = (await view()).equals(zoomed)
  await tool(nv, 'AdvancedMagnify')
  await tool(nv, 'AdvancedMagnify')
  await nv.waitForTimeout(600)
  const off = await view()
  r.offRemoves = off.equals(base)
  await nv.screenshot({ path: `${out}nv-rows-glass.png` })
  // Two fingers on an Active pane: core's pinch zooms, no glass is placed
  // (restoring the camera must give back the frame from before).
  await tool(nv, 'AdvancedMagnify')
  const cam = () => nvOfPane(nv, 0, nv => Array.from(nv.pan2Dxyzmm))
  const cam0 = await cam()
  const before = await view()
  const cdp = await nv.context().newCDPSession(nv)
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 })
  const t = (dx, id) => ({ x: p[0] + dx, y: p[1], id })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [t(-30, 1)] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [t(-30, 1), t(30, 2)] })
  for (let k = 1; k <= 8; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [t(-30 - 8 * k, 1), t(30 + 8 * k, 2)] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [t(-94, 1)] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await nv.waitForTimeout(800)
  const cam1 = await cam()
  r.pinchZoomed = cam1.join() !== cam0.join()
  await nvOfPane(nv, 0, new Function('nv', `nv.pan2Dxyzmm = [${cam0}]; nv.drawScene()`))
  await nv.waitForTimeout(600)
  r.pinchNoGlass = (await view()).equals(before)
  await nv.context().close()
  r.errors = errors
  const ok = !errors.length && r.firstGone && r.lists === 1 && r.placed && r.moved && r.resized && r.zooms.join() === '1.5,2,2.5,3,3.5,4,4.5,5' && r.zoomed && r.passiveKeeps && r.offRemoves && r.pinchZoomed && r.pinchNoGlass
  report('C36', ok, `AdvancedMagnify on Body 3.0 CE: ${JSON.stringify(r)}; pinch camera ${cam0.map(v => +v.toFixed(2))} -> ${cam1.map(v => +v.toFixed(2))}`)
}

// ---- calib: C35 CalibrationLine x2 on both routes, reset, SR NUMs, hydration
// Draw a CalibrationLine and enter twice the dialog's default distance.
async function calibrate(page, factor = 2, pane = '[data-viewportid]') {
  const b = await page.locator(pane).first().boundingBox()
  await tool(page, 'CalibrationLine')
  for (const [fx, fy] of [[0.3, 0.6], [0.6, 0.65]]) {
    await page.mouse.move(b.x + b.width * fx, b.y + b.height * fy, { steps: 5 })
    await page.mouse.click(b.x + b.width * fx, b.y + b.height * fy)
    await page.waitForTimeout(400)
  }
  const input = page.locator('input[placeholder="Actual Physical distance (mm)"]').first()
  await input.waitFor({ timeout: 15000 })
  const shown = Number(await input.inputValue())
  await input.fill(String(shown * factor))
  await page.getByRole('button', { name: 'Save' }).last().click()
  await page.waitForTimeout(1500)
  return shown
}
const lengthOf = async (page, route) => pickVals(isNv(route) ? await nvRows(page) : await csRows(page)).length
async function calibRoute(route, description) {
  const page = await open(route)
  const r = { route }
  await drawLength(page)
  await cy(page, 'prompt-begin-tracking-yes-btn').click()
  await page.waitForTimeout(800)
  r.before = await lengthOf(page, route)
  r.calibShown = await calibrate(page)
  r.after = await lengthOf(page, route)
  // Cornerstone may rescale only measurements drawn after the calibration.
  await drawLength(page, [[0.35, 0.3], [0.55, 0.32]])
  r.lengths = isNv(route)
    ? (await nvRows(page)).filter(x => x.toolName === 'Length').map(x => Number(x.length))
    : (await csRows(page)).filter(x => x.toolName === 'Length').map(x => x.length)
  if (isNv(route)) r.marker = Number(await page.locator('[data-calibration-scale]').first().getAttribute('data-calibration-scale').catch(() => 0))
  await openPanel(page)
  r.panel = (await page.locator('[data-cy^="measurement-table-row-"]').allInnerTexts()).join(' | ').replace(/\s+/g, ' ')
  await page.screenshot({ path: `${out}${isNv(route) ? 'nv' : 'cs'}-rows-calib.png` })
  await page.locator('button:visible').filter({ hasText: /^\s*Save\s*$/ }).click()
  await cy(page, 'report-destination-new').click()
  await cy(page, 'dialog-input').fill(description)
  await cy(page, 'input-dialog-save-button').click()
  await page.waitForTimeout(5000)
  await page.context().close()
  return r
}
// Panes of one display set share its scale; another series stays native, and
// the scale is back when the pane returns to the calibrated series.
async function calibScope() {
  const r = {}
  const markers = page => page.locator('[data-calibration-scale]').evaluateAll(e => e.map(x => Number(x.dataset.calibrationScale)))
  const show = async (page, text) => {
    await page.getByText(text, { exact: true }).first().dblclick()
    await ready(page)
  }
  const layout = async (page, id) => {
    await cy(page, 'Layout').click()
    await page.waitForTimeout(500)
    await cy(page, id).click()
    await page.waitForTimeout(4000)
    await ready(page)
  }
  const page = await open('niivue-viewer')
  await show(page, 'Body 3.0 CE')
  await calibrate(page)
  r.shown = await markers(page)
  // MPR: three panes of the calibrated display set.
  await layout(page, 'MPR')
  r.mpr = await markers(page)
  r.mprPanes = await page.locator('[data-viewportid]').count()
  await page.screenshot({ path: `${out}nv-rows-calib-mpr.png` })
  await layout(page, 'Layout-0-0')
  await show(page, '2.0')
  r.swapped = await markers(page)
  await show(page, 'Body 3.0 CE')
  r.back = await markers(page)
  await page.context().close()
  return r
}
// An ROI-only report (no Length to carry the scale) restores it from area.
async function calibRoi(description) {
  const page = await open('niivue-viewer')
  await drawLength(page, [[0.4, 0.55], [0.6, 0.7]], 'RectangleROI')
  await cy(page, 'prompt-begin-tracking-yes-btn').click()
  await page.waitForTimeout(800)
  const native = pickVals(await nvRows(page)).area
  await calibrate(page)
  const saved = pickVals(await nvRows(page)).area
  await openPanel(page)
  await page.locator('button:visible').filter({ hasText: /^\s*Save\s*$/ }).click()
  await cy(page, 'report-destination-new').click()
  await cy(page, 'dialog-input').fill(description)
  await cy(page, 'input-dialog-save-button').click()
  await page.waitForTimeout(5000)
  await page.context().close()
  const back = await open('niivue-viewer')
  await back.getByText(description, { exact: true }).first().dblclick()
  await cy(back, 'yes-hydrate-btn').click({ timeout: 60000 })
  await back.waitForTimeout(6000)
  const rows = (await nvRows(back)).filter(x => x.toolName === 'RectangleROI').map(x => Number(x.area))
  const marker = Number(await back.locator('[data-calibration-scale]').first().getAttribute('data-calibration-scale').catch(() => 0))
  await back.context().close()
  return { native, saved, rows, marker }
}
// Reset returns measurements to native mm and drops the marker (OHIF's Save
// swaps the pane to its SR viewport, so this runs on its own page).
async function calibReset() {
  const page = await open('niivue-viewer')
  await drawLength(page)
  await cy(page, 'prompt-begin-tracking-yes-btn').click()
  await page.waitForTimeout(800)
  const before = await lengthOf(page, 'niivue-viewer')
  await calibrate(page)
  const after = await lengthOf(page, 'niivue-viewer')
  await cy(page, 'calibration-reset').click()
  await page.waitForTimeout(1000)
  const r = { before, after, reset: await lengthOf(page, 'niivue-viewer'), marker: await page.locator('[data-calibration-scale]').count() }
  await page.context().close()
  return r
}
// Hydrate an SR, recording the rows OHIF makes before a NiiVue pane adopts them.
async function hydrateRows(route, description) {
  const page = await open(route)
  await page.evaluate(() => {
    const ms = window.services.measurementService
    window.__hyd = []
    for (const ev of [ms.EVENTS.MEASUREMENT_ADDED, ms.EVENTS.RAW_MEASUREMENT_ADDED])
      ms.subscribe(ev, ({ measurement: m }) => window.__hyd.push({ toolName: m.toolName, source: m.source?.name, data: JSON.parse(JSON.stringify(m.data ?? {})) }))
  })
  await page.getByText(description, { exact: true }).first().dblclick()
  await cy(page, 'yes-hydrate-btn').click({ timeout: 60000 })
  await page.waitForTimeout(6000)
  const added = await page.evaluate(() => window.__hyd)
  const r = { route, nums: added.filter(m => m.source !== 'NiiVue' && m.toolName === 'Length').map(m => Object.values(m.data)[0]?.length) }
  r.lengths = isNv(route)
    ? (await nvRows(page)).filter(x => x.toolName === 'Length').map(x => Number(x.length))
    : (await csRows(page)).filter(x => x.toolName === 'Length').map(x => x.length)
  if (isNv(route)) r.marker = Number(await page.locator('[data-calibration-scale]').first().getAttribute('data-calibration-scale').catch(() => 0))
  await page.screenshot({ path: `${out}${isNv(route) ? 'nv' : 'cs'}-rows-calib-hydrated.png` })
  await page.context().close()
  return r
}
async function calib() {
  const stamp = Date.now()
  const near = (a, b) => Math.abs(a / b - 1) <= 1e-3
  const cs = await calibRoute('viewer', `calib-cs-${stamp}`)
  const nv = await calibRoute('niivue-viewer', `calib-nv-${stamp}`)
  const rs = await calibReset()
  const roi = await calibRoi(`calib-roi-${stamp}`)
  const sc = await calibScope()
  const nvBack = await hydrateRows('niivue-viewer', `calib-nv-${stamp}`)
  const csBack = await hydrateRows('viewer', `calib-nv-${stamp}`)
  const ok =
    near(nv.after, 2 * nv.before) && near(nv.marker, 2) && /mm User/.test(nv.panel) && sc.mpr.length >= 3 && sc.mpr.every(m => near(m, 2)) && sc.shown.length === 1 && sc.swapped.length === 0 && sc.back.length === 1 && near(sc.back[0], 2) && near(roi.saved, 4 * roi.native) && roi.rows.length === 1 && near(roi.rows[0], roi.saved) && near(roi.marker, 2) && near(rs.after, 2 * rs.before) && near(rs.reset, rs.before) && rs.marker === 0 &&
    nvBack.nums.length === nv.lengths.length && nvBack.lengths.length === nv.lengths.length && nvBack.nums.every((n, i) => near(n, nv.lengths[i])) && near(nvBack.marker, 2) && nvBack.lengths.every((l, i) => near(l, nv.lengths[i]))
  report('C35', ok,
    `NiiVue: Length ${nv.before.toFixed(2)} -> x2 calibration (dialog default ${nv.calibShown}) -> ${nv.after.toFixed(2)}, marker ${nv.marker}, panel "${nv.panel}", Reset: ${rs.before.toFixed(2)} -> ${rs.after.toFixed(2)} -> ${rs.reset.toFixed(2)}, markers after ${rs.marker}. ROI-only SR: area ${roi.native.toFixed(1)} -> x2 -> ${roi.saved.toFixed(1)}, re-import ${roi.rows.map(a => a.toFixed(1))} with marker ${roi.marker}. MPR (${sc.mprPanes} panes, one display set): markers ${sc.mpr.map(m => m.toFixed(3))}; calibrated Body 3.0 CE in 1x1, swap to 2.0 and back: markers ${sc.shown.length} -> ${sc.swapped.length} -> ${sc.back.length}. ` +
    `SR NUMs ${nvBack.nums.map(n => n.toFixed(2))} (drawn ${nv.lengths.map(n => n.toFixed(2))}); NiiVue re-import: marker ${nvBack.marker}, Lengths ${nvBack.lengths.map(n => n.toFixed(2))}; cornerstone re-import (recomputes from geometry): ${csBack.lengths.map(n => n?.toFixed(2))}. ` +
    `Cornerstone reference: existing Length ${cs.before.toFixed(2)} -> ${cs.after.toFixed(2)} after its x2 calibration (dialog default ${cs.calibShown}); Lengths then ${cs.lengths.map(n => n?.toFixed(2))}; panel "${cs.panel}"`)
}

const groups = { handles, mpr, layout, track, trackStudy, sr, rotate, contour, tools, pet, smoke, lens, render, calib, glass }
const want = process.argv.slice(2)
const t0 = Date.now()
for (const [name, fn] of Object.entries(groups))
  if (!want.length || want.includes(name))
    await fn().catch(e => report(name, false, `group error: ${e.message.split("\n").slice(0, 3).join(" ")}`))
await browser.close()
const build = readFileSync(new URL('../data/rig-versions.txt', import.meta.url), 'utf8').trim().split('\n').filter(l => /nv-ohif/.test(l)).at(-1)
console.log(JSON.stringify({ build, pass: results.filter(r => r.pass).length, fail: results.filter(r => !r.pass).map(r => r.row), seconds: Math.round((Date.now() - t0) / 1000) }))
process.exitCode = results.every(r => r.pass) ? 0 : 1
