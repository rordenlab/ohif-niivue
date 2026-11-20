// Open an OHIF URL with every non-local request blocked; exit 1 on any problem:
// console/page errors, HTTP >= 400, failed or external requests, visible error
// overlays, or no positive sign the viewer loaded (a 404 page, no canvas, no
// pixel frames fetched).
// node e2e/open.mjs <name> <path>   env: WAIT=ms SERIES=<thumbnail text> ACTIONS=...
import { createRequire } from 'node:module'
const require = createRequire(new URL('../viewers/package.json', import.meta.url))
const { chromium } = require('@playwright/test')
const [name, path] = process.argv.slice(2)
const out = new URL(`out/${name}`, import.meta.url).pathname
const WAIT = Number(process.env.WAIT ?? 3000)
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
const problems = []
const requests = { frames: 0, instances: 0 }
// nv-ohif probes WADO-RS RetrieveInstance and falls back to frames on 403 (by
// design; the remote forbids it), so that 403 is expected.
const instanceUrl = u => /\/instances\/[\d.]+$/.test(u)
// Hide OHIF's onboarding tour (the banner is off in config/niivue4ohif.js).
await page.addInitScript(() => localStorage.setItem('shownTours', JSON.stringify(['basicViewerTour'])))
// WebGL contexts made and lost: browsers cap live contexts per page (~16) and
// drop the oldest past it, which shows only as a blank pane. Only on-page
// canvases count as lost: capability probes drop theirs on purpose.
await page.addInitScript(() => {
  const gl = (window.__gl = { created: 0, lost: 0 })
  for (const C of [HTMLCanvasElement, OffscreenCanvas]) {
    const get = C.prototype.getContext
    C.prototype.getContext = function (type, ...rest) {
      const known = this.__glType
      const ctx = get.call(this, type, ...rest)
      if (ctx && /webgl/.test(type) && !known) {
        this.__glType = type
        gl.created++
        this.addEventListener?.('webglcontextlost', () => this.isConnected && gl.lost++)
      }
      return ctx
    }
  }
})
page.on('request', r => {
  const u = r.url()
  if (u.includes('/frames/')) requests.frames++
  else if (instanceUrl(u)) requests.instances++
})
page.on('console', m => m.type() === 'error' && !/status of 403/.test(m.text()) && problems.push(`console: ${m.text().slice(0, 300)}`))
page.on('pageerror', e => problems.push(`pageerror: ${e.message.slice(0, 300)}`))
page.on('requestfailed', r => !instanceUrl(r.url()) && problems.push(`requestfailed: ${r.url()}`))
page.on('response', r => r.status() >= 400 && !(r.status() === 403 && instanceUrl(r.url())) && problems.push(`http ${r.status()}: ${r.url()}`))
await page.route(/^(https?|wss?):\/\/(?!localhost[:/])/, r => { problems.push(`external: ${r.request().url()}`); r.abort() })

// ponytail: network idle + a fixed render wait; per-demo viewport-state assertions come with each milestone.
const settle = async () => {
  await page.waitForLoadState('networkidle', { timeout: 120000 }).catch(() => problems.push('networkidle timeout'))
  await page.waitForTimeout(WAIT)
}

// ACTIONS: ';'-separated 'click x y' | 'drag x1 y1 x2 y2' | 'wheel x y N' | 'key K' | 'shot NAME'
// (page px); each 'shot' saves e2e/out/<name>-<NAME>.png.
async function runActions(spec) {
  for (const step of spec.split(';').map(s => s.trim()).filter(Boolean)) {
    const [op, ...a] = step.split(/\s+/)
    const n = a.map(Number)
    if (op === 'click') await page.mouse.click(n[0], n[1])
    else if (op === 'drag') {
      await page.mouse.move(n[0], n[1]); await page.mouse.down()
      await page.mouse.move(n[2], n[3], { steps: 10 }); await page.mouse.up()
    } else if (op === 'wheel') {
      await page.mouse.move(n[0], n[1])
      for (let i = 0; i < Math.abs(n[2]); i++) await page.mouse.wheel(0, Math.sign(n[2]) * 100)
    } else if (op === 'key') await page.keyboard.press(a[0])
    else if (op === 'shot') await page.screenshot({ path: `${out}-${a[0]}.png` })
    await page.waitForTimeout(500)
  }
}

await page.goto((process.env.RIG_URL ?? 'http://localhost:3000') + path)
await settle()
if (process.env.SERIES) {
  await page.getByText(process.env.SERIES, { exact: true }).first().dblclick()
  await settle()
}
if (process.env.ACTIONS) await runActions(process.env.ACTIONS)

// Errors caught by the dev overlay (an iframe) or an error boundary never reach the console.
for (const frame of page.frames()) {
  for (const t of ['Uncaught runtime errors', 'Something went wrong', 'Compiled with problems']) {
    if (await frame.getByText(t).count().catch(() => 0)) problems.push(`visible error: ${t}`)
  }
}
if (await page.getByText('Error (404)').count()) problems.push('not loaded: OHIF 404 page')
if (!(await page.locator('canvas').count())) problems.push('not loaded: no canvas')
if (!requests.frames) problems.push('not loaded: no pixel frames fetched')
const gl = await page.evaluate(() => window.__gl)
if (gl.lost) problems.push(`webgl: ${gl.lost} of ${gl.created} contexts lost`)
await page.screenshot({ path: `${out}.png` })
console.log(JSON.stringify({ name, path, problems, requests, gl }))
await browser.close()
process.exitCode = problems.length ? 1 : 0
