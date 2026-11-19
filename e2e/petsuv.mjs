// D6-05: OHIF's petSUV panel on /tmtv (cornerstone) and /niivue-tmtv. Doubling
// the patient weight and pressing Reload Data must double the PT SUV in each
// pane (SUVbw is proportional to weight). Reads the ptAXIAL value at the volume
// centre: NiiVue's crosshair readout, cornerstone's voxel at the camera focal
// point. Exit 1 unless both scale by 2 (1%).
// node e2e/petsuv.mjs   env: WAIT=ms (load and reload)
import { createRequire } from 'node:module'
const require = createRequire(new URL('../viewers/package.json', import.meta.url))
const { chromium } = require('@playwright/test')
const uid = require('../scripts/studies.json').D6
const out = new URL('out/', import.meta.url).pathname
const WAIT = Number(process.env.WAIT ?? 15000)

async function run(route, prefix, read) {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
  await page.addInitScript(() => localStorage.setItem('shownTours', JSON.stringify(['basicViewerTour'])))
  await page.goto(`${process.env.RIG_URL ?? 'http://localhost:3000'}/${route}?StudyInstanceUIDs=${uid}`)
  await page.waitForLoadState('networkidle', { timeout: 180000 }).catch(() => {})
  await page.waitForTimeout(WAIT)
  await page.locator('[data-cy="petSUV-btn"]').click()
  const weight = page.locator('#weight-input')
  const kg = Number(await weight.inputValue())
  const before = await read(page)
  await page.screenshot({ path: `${out}${prefix}-petsuv-before.png` })
  await weight.fill(String(2 * kg))
  await page.getByRole('button', { name: 'Reload Data' }).click()
  await page.waitForTimeout(WAIT)
  const after = await read(page)
  await page.screenshot({ path: `${out}${prefix}-petsuv-after.png` })
  await browser.close()
  return { kg, before, after, ratio: after / before }
}

const nv = page =>
  page.evaluate(() => {
    const text = document.querySelector('[data-viewportid="ptAXIAL"]')?.closest('[data-cy="viewport-pane"]')
      ?.querySelector('[data-cy="niivue-crosshair-value"]')?.textContent
    return Number(/-?[\d.]+(e-?\d+)?/.exec(text ?? '')?.[0])
  })
const cs = page =>
  page.evaluate(() => {
    const vp = window.services.cornerstoneViewportService.getCornerstoneViewport('ptAXIAL')
    const { imageData, voxelManager } = vp.getImageData()
    const ijk = imageData.worldToIndex(vp.getCamera().focalPoint).map(Math.round)
    return voxelManager.getAtIJK(...ijk)
  })

const results = { cs: await run('tmtv', 'cs-D6', cs), nv: await run('niivue-tmtv', 'nv-D6', nv) }
console.log(JSON.stringify(results))
const bad = Object.entries(results).filter(([, r]) => !(Math.abs(r.ratio - 2) < 0.02))
if (bad.length) {
  console.error(`SUV did not double: ${bad.map(([k]) => k)}`)
  process.exit(1)
}
