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

async function open(route, query = '') {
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
  const url = `http://localhost:3000/${route}?StudyInstanceUIDs=${uid}${query}`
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
    await page.context().close()
  }
  const nv = seqs['niivue-viewer'], cs = seqs.viewer
  report('C10', changed && JSON.stringify(nv) === JSON.stringify(cs), `[start,r,r,l,h,v] rotation/flip nv ${nv} cs ${cs}; image changed on r ${changed}`)
}

const groups = { mpr, layout, track, sr, rotate }
const want = process.argv.slice(2)
const t0 = Date.now()
for (const [name, fn] of Object.entries(groups))
  if (!want.length || want.includes(name))
    await fn().catch(e => report(name, false, `group error: ${e.message.split("\n").slice(0, 3).join(" ")}`))
await browser.close()
const build = readFileSync(new URL('../data/rig-versions.txt', import.meta.url), 'utf8').trim().split('\n').filter(l => /nv-ohif/.test(l)).at(-1)
console.log(JSON.stringify({ build, pass: results.filter(r => r.pass).length, fail: results.filter(r => !r.pass).map(r => r.row), seconds: Math.round((Date.now() - t0) / 1000) }))
process.exitCode = results.every(r => r.pass) ? 0 : 1
