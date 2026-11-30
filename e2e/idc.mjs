// Live IDC check, opt-in and never part of a gate (the proxy is quota'd): opens
// the landing page's NiiVue examples one at a time and reports where the bytes
// came from. JSON lines + e2e/out/idc-<browser>-<n>.png; exit 1 on a miss.
// node e2e/idc.mjs [n ...]   (n from 0; needs scripts/dev.sh)
// env: RIG_URL (default http://localhost:3100/ohif), BROWSER=webkit
import { createRequire } from 'node:module'
const require = createRequire(new URL('../viewers/package.json', import.meta.url))
const pw = require('@playwright/test')
const root = (process.env.RIG_URL ?? 'http://localhost:3100/ohif').replace(/\/ohif\/?$/, '')
const pick = process.argv.slice(2).map(Number)
const name = process.env.BROWSER === 'webkit' ? 'webkit' : 'chromium'
const browser = await pw[name].launch(name === 'chromium' ? { args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] } : {})
const LOSSLESS_JPEG = '1.2.840.10008.1.2.4.70' // Safari cannot decode it
// OHIF's report of the FRACTIONAL example's SEG, which names no series.
const EXPECTED = /ReferencedSeriesSequence is missing for the SEG/

const landing = await browser.newPage()
await landing.goto(`${root}/`)
const examples = (await landing.locator('a[data-expect]').evaluateAll(as =>
  as.map((a, i) => ({ i, href: a.href, expect: a.dataset.expect, title: a.closest('tr').cells[0].textContent }))))
  .filter(({ i }) => !pick.length || pick.includes(i))
await landing.close()
if (!examples.length || pick.some(n => !examples.some(({ i }) => i === n))) throw new Error('no such example on the landing page')

// Distinct colours mid-pane (off the minimap and scale bar): blank until tiles draw.
const drawnColours = page => page.locator('[data-viewportid] canvas').last().evaluate(c => {
  const t = Object.assign(document.createElement('canvas'), { width: 200, height: 200 })
  const g = t.getContext('2d')
  g.drawImage(c, c.width / 4, c.height / 4, c.width / 2, c.height / 2, 0, 0, 200, 200)
  return new Set(new Uint32Array(g.getImageData(0, 0, 200, 200).data.buffer)).size
})

let failed = false
for (const { i, href, expect, title } of examples) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
  await page.addInitScript(() => localStorage.setItem('shownTours', JSON.stringify(['basicViewerTour'])))
  const n = { s3: 0, frames: 0, frameTypes: {} }
  const problems = []
  page.on('pageerror', e => problems.push(`pageerror: ${e.message.slice(0, 200)}`))
  page.on('console', m => m.type() === 'error' && !EXPECTED.test(m.text()) && problems.push(`console: ${m.text().slice(0, 200)}`))
  page.on('response', r => {
    const u = r.url()
    if (!r.ok()) return
    if (/amazonaws\.com\/.*\.dcm$/.test(u)) n.s3++
    else if (u.includes('/frames/')) {
      n.frames++
      const ts = /transfer-syntax=([\d.*]+)/.exec(r.headers()['content-type'] ?? '')?.[1] ?? 'unknown'
      n.frameTypes[ts] = (n.frameTypes[ts] ?? 0) + 1
    }
  })
  const t0 = Date.now()
  await page.goto(href, { timeout: 120000 })
  const refusal = page.getByText('native (uncompressed) pixel data')
  const pane = page.locator('[data-viewportid][data-loaded]')
  await (expect === 'refused' ? refusal : pane).first().waitFor({ timeout: 60000 }).catch(() => {})
  const seconds = (Date.now() - t0) / 1000
  await page.waitForTimeout(8000)
  const loaded = (await pane.count()) > 0
  const text = await page.locator('[data-viewportid]').first().innerText().catch(() => '')
  let segments, colours
  if (expect === 'seg') {
    const rows = page.locator('[data-cy="data-row"]')
    if (!(await rows.count())) await page.locator('[data-cy="panelSegmentationWithToolsLabelMap-btn"]').first().click().catch(() => {})
    await page.waitForTimeout(1500)
    segments = await rows.count()
  }
  if (expect === 'slide' && loaded) colours = await drawnColours(page)
  await page.screenshot({ path: new URL(`out/idc-${name}-${i}.png`, import.meta.url).pathname })
  // A volume's few /frames/ requests are panel thumbnails.
  const isVolume = loaded && n.s3 > 0 && n.frames < 10
  const pass = !problems.length && {
    volume: isVolume,
    seg: isVolume && segments > 1,
    slide: loaded && n.frames > 0 && colours > 16 && !n.frameTypes[LOSSLESS_JPEG] && !n.frameTypes.unknown,
    refused: !loaded && (await refusal.count()) > 0,
  }[expect]
  failed ||= !pass
  console.log(JSON.stringify({ i, title, expect, pass, loaded, seconds, ...n, segments, colours, text: text.replace(/\s+/g, ' ').slice(0, 200), problems: problems.slice(0, 5) }))
  await page.close()
}
await browser.close()
process.exitCode = failed ? 1 : 0
