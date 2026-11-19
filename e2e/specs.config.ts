// Copied into viewers/ by scripts/patch-viewers.mjs. Runs OHIF's own specs
// against the running rig (dev server :3000, mirror :5050): no web server, no
// warm-up study (not mirrored), one worker, screenshots recorded, not compared.
import { defineConfig, devices } from '@playwright/test'
import base from './playwright.config'

const mode = process.env.OHIF_VIEWER_MODE ?? 'viewer'

export default defineConfig({
  ...base,
  globalSetup: undefined,
  webServer: undefined,
  fullyParallel: false,
  // Spec files run in parallel; within a file, in order. More than ~3 contends for WebGL and the local DICOMweb server.
  workers: Number(process.env.SPECS_WORKERS ?? 2),
  retries: 0,
  // The base stops at 10 failures under CI; the oracle needs every spec's result.
  maxFailures: 0,
  timeout: 180_000,
  globalTimeout: 3_600_000,
  outputDir: `../e2e/out/specs-results-${mode}`,
  reporter: [['json', { outputFile: `../e2e/out/specs-${mode}.json` }], ['line']],
  use: { ...base.use, baseURL: process.env.RIG_URL ?? 'http://localhost:3000', video: 'off', trace: 'off' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], deviceScaleFactor: 1 } }],
})
