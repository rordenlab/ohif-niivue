// D6: the TMTV hanging protocol's 4 stages on /tmtv (cornerstone) and
// /niivue-tmtv must hang the same panes (viewport id + grid cell) with the
// same series; NiiVue panes must all load with no WebGL context lost.
// Stages advance with OHIF's nextStage hotkey ('.'). Exit 1 on any mismatch.
// node e2e/tmtv.mjs   env: WAIT=ms (per stage)
import { createRequire } from 'node:module'
const require = createRequire(new URL('../viewers/package.json', import.meta.url))
const { chromium } = require('@playwright/test')
const uid = require('../scripts/studies.json').D6
const out = new URL('out/', import.meta.url).pathname
const WAIT = Number(process.env.WAIT ?? 12000)
const STAGES = 4

async function stages(route, prefix) {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
  await page.addInitScript(() => {
    localStorage.setItem('shownTours', JSON.stringify(['basicViewerTour']))
    const gl = (window.__gl = { created: 0, lost: 0 })
    const get = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      const ctx = get.call(this, type, ...rest)
      if (ctx && /webgl/.test(type) && !this.__gl) {
        this.__gl = gl.created++ + 1
        this.addEventListener('webglcontextlost', () => this.isConnected && gl.lost++)
      }
      return ctx
    }
  })
  await page.goto(`${process.env.RIG_URL ?? 'http://localhost:3000'}/${route}?StudyInstanceUIDs=${uid}`)
  await page.waitForLoadState('networkidle', { timeout: 120000 }).catch(() => {})
  const result = []
  for (let s = 0; s < STAGES; s++) {
    if (s) {
      await page.locator('body').click({ position: { x: 5, y: 500 } }).catch(() => {})
      await page.keyboard.press('.')
    }
    await page.waitForTimeout(WAIT)
    await page.screenshot({ path: `${out}${prefix}-stage${s + 1}.png` })
    result.push(
      await page.evaluate(() => {
        const panes = [...document.querySelectorAll('[data-viewportid]')]
        const box = panes.reduce(
          (b, p) => {
            const r = p.getBoundingClientRect()
            return { x0: Math.min(b.x0, r.left), y0: Math.min(b.y0, r.top), x1: Math.max(b.x1, r.right), y1: Math.max(b.y1, r.bottom) }
          },
          { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
        )
        const cell = v => Math.round(v * 12) / 12
        return {
          gl: window.__gl,
          panes: panes.map(p => {
            const r = p.getBoundingClientRect()
            const w = box.x1 - box.x0, h = box.y1 - box.y0
            // Overlays (series label) sit beside cornerstone's element: read the pane's own grid cell.
            let cellEl = p
            while (cellEl.parentElement?.querySelectorAll('[data-viewportid]').length === 1) cellEl = cellEl.parentElement
            return {
              id: p.dataset.viewportid,
              cell: [cell((r.left - box.x0) / w), cell((r.top - box.y0) / h), cell(r.width / w), cell(r.height / h)].join(','),
              series: /PET AC|PET NAC|CT IMAGES/.exec(cellEl.innerText)?.[0] ?? '',
              loaded: p.dataset.loaded ?? null,
            }
          }).sort((a, b) => a.id.localeCompare(b.id)),
        }
      })
    )
  }
  await browser.close()
  return result
}

const [cs, nv] = [await stages('tmtv', 'cs-D6'), await stages('niivue-tmtv', 'nv-D6')]
const problems = []
for (let s = 0; s < STAGES; s++) {
  const key = p => `${p.id} ${p.cell} ${p.series || '-'}`
  const a = cs[s].panes.map(key), b = nv[s].panes.map(key)
  const missing = a.filter(k => !b.includes(k)), extra = b.filter(k => !a.includes(k))
  if (missing.length || extra.length) problems.push(`stage ${s + 1}: cs-only [${missing}] nv-only [${extra}]`)
  const unloaded = nv[s].panes.filter(p => p.loaded !== 'true').map(p => p.id)
  if (unloaded.length) problems.push(`stage ${s + 1}: NiiVue panes not loaded: ${unloaded}`)
  console.log(`stage ${s + 1}: ${nv[s].panes.length} panes, gl ${JSON.stringify(nv[s].gl)}`)
}
if (nv.at(-1).gl.lost) problems.push(`webgl: ${nv.at(-1).gl.lost} contexts lost`)
console.log(JSON.stringify({ problems, stages: nv.map(s => s.panes.map(p => `${p.id}@${p.cell}`)) }))
process.exitCode = problems.length ? 1 : 0
