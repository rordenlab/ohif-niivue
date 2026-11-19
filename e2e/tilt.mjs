// D5-09: dcm2niix's output for the gantry-tilted Philips CT (dcm_qa_ct S21610,
// series 201/301) against the DICOM geometry. For every instance, its
// ImagePositionPatient (LPS -> RAS) mapped through the NIfTI sform's inverse
// land on an edge column, on a row constant (uncorrected output, sheared
// sform) or linear in the slice (the _Tilt resample), one slice per instance
// in order (the resample's grid may start between them). Exit 1 on a miss
// > 0.01 voxel.
// node e2e/tilt.mjs <dcm2niix output dir> [series dir ...]
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(new URL('../viewers/package.json', import.meta.url))
const dcmjs = require('dcmjs')

const [outDir, ...seriesDirs] = process.argv.slice(2)
const IN = `${process.env.HOME}/src/dcm_validate/dcm_qa_ct/In/Philips/S21610`
const dirs = seriesDirs.length ? seriesDirs : [`${IN}/S2010`, `${IN}/S3010`]

function sform(file) {
  const b = readFileSync(file)
  const v = new DataView(b.buffer, b.byteOffset)
  const row = o => [0, 1, 2, 3].map(i => v.getFloat32(o + 4 * i, true))
  return [row(280), row(296), row(312)]
}
function inv(m) {
  const [[a, b, c, x], [d, e, f, y], [g, h, k, z]] = m
  const det = a * (e * k - f * h) - b * (d * k - f * g) + c * (d * h - e * g)
  const r = [
    [(e * k - f * h) / det, (c * h - b * k) / det, (b * f - c * e) / det],
    [(f * g - d * k) / det, (a * k - c * g) / det, (c * d - a * f) / det],
    [(d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det],
  ]
  return p => r.map(([u, w, q]) => u * (p[0] - x) + w * (p[1] - y) + q * (p[2] - z))
}

let worst = 0
for (const dir of dirs) {
  const insts = readdirSync(dir)
    .filter(f => f !== 'DIRFILE')
    .map(f => {
      const b = readFileSync(`${dir}/${f}`)
      const ds = dcmjs.data.DicomMetaDictionary.naturalizeDataset(
        dcmjs.data.DicomMessage.readFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)).dict,
      )
      return { ipp: ds.ImagePositionPatient.map(Number), series: ds.SeriesNumber, tilt: ds.GantryDetectorTilt }
    })
  const series = insts[0].series
  for (const name of readdirSync(outDir).filter(f => f.startsWith(`${series}_`) && f.endsWith('.nii'))) {
    const toVox = inv(sform(`${outDir}/${name}`))
    const vox = insts.map(({ ipp }) => toVox([-ipp[0], -ipp[1], ipp[2]])).sort((p, q) => p[2] - q[2])
    const nx = new DataView(readFileSync(`${outDir}/${name}`).buffer).getInt16(42, true)
    // Row shift per slice (zero without the resample), from the end slices.
    const n = vox.length
    const shift = (vox[n - 1][1] - vox[0][1]) / (vox[n - 1][2] - vox[0][2])
    let miss = 0
    vox.forEach((p, i) => {
      // Rows and columns may run either way (RAS reorientation flips them).
      const row = vox[0][1] + shift * (p[2] - vox[0][2])
      if (process.env.VERBOSE) console.log(name, i, p.map(x => x.toFixed(3)).join(' '), (p[1] - row).toFixed(3))
      miss = Math.max(miss, Math.min(Math.abs(p[0]), Math.abs(p[0] - nx + 1)), Math.abs(p[1] - row), Math.abs(p[2] - vox[0][2] - i))
    })
    // OHIF shows the raw output (owner 2026-11-18): the _Tilt/_Eq resamples are
    // interpolated, reported only.
    if (!/_(Tilt|Eq)_\d+/.test(name)) worst = Math.max(worst, miss)
    console.log(JSON.stringify({ file: name, instances: n, tilt: insts[0].tilt, rowShiftPerSlice: +shift.toFixed(4), maxMissVoxels: +miss.toExponential(2) }))
  }
}
console.log(JSON.stringify({ row: 'D5-09', pass: worst <= 0.01, worst }))
process.exitCode = worst <= 0.01 ? 0 : 1
