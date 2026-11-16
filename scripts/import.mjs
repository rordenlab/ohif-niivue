#!/usr/bin/env node
// Import a local DICOM study (e.g. the dcm_qa_ct Philips gantry-tilt fixture) into
// the store, in the same static DICOMweb shape the mirror replays:
//   node scripts/import.mjs <dir>     then restart serve.mjs
// Series thumbnails and instance thumbnails are rendered here (PNG); RetrieveInstance
// is stored as 403 like the remote, so nv-ohif takes the same frames path.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { loadManifest, put, read } from './store.mjs'

const require = createRequire(new URL('../viewers/package.json', import.meta.url))
const { data: dcm } = require('dcmjs')
const JSON_TYPE = 'application/dicom+json'
const UNCOMPRESSED = new Set(['1.2.840.10008.1.2', '1.2.840.10008.1.2.1'])
const BINARY_VR = new Set(['OB', 'OW', 'OF', 'OD', 'OL', 'UN'])

const files = dir => readdirSync(dir).flatMap(n => {
  const f = join(dir, n)
  return statSync(f).isDirectory() ? files(f) : /^(DIRFILE|DICOMDIR)$/.test(n) ? [] : [f]
})

// dcmjs dict -> DICOM JSON (drop dcmjs's _rawValue, binary inline as base64).
const toJson = dict => Object.fromEntries(Object.entries(dict).map(([tag, el]) => {
  const out = { vr: el.vr }
  if (el.vr === 'SQ') out.Value = (el.Value ?? []).map(toJson)
  else if (BINARY_VR.has(el.vr)) {
    if (el.Value?.[0]) out.InlineBinary = Buffer.from(el.Value[0]).toString('base64')
  } else if (el.Value?.length) out.Value = el.Value
  return [tag, out]
}))
const v = (dict, tag) => dict[tag]?.Value?.[0]

function frames(dict, ts) {
  const px = dict['7FE00010'].Value
  if (!UNCOMPRESSED.has(ts)) return px.map(b => Buffer.from(b))
  const all = Buffer.from(px[0])
  const n = Number(v(dict, '00280008')) || 1
  const size = all.length / n
  return Array.from({ length: n }, (_, i) => all.subarray(i * size, (i + 1) * size))
}

const multipart = (body, ts) => {
  const b = 'BOUNDARY_niivue4ohif'
  return [`multipart/related; type="application/octet-stream"; boundary=${b}`, Buffer.concat([
    Buffer.from(`--${b}\r\nContent-Type: application/octet-stream;transfer-syntax=${ts}\r\n\r\n`),
    body, Buffer.from(`\r\n--${b}--\r\n`)])]
}

// 8-bit grayscale PNG of an uncompressed mono frame, windowed by its DICOM
// window (else min-max), nearest-neighbour down to <= 128 px.
const chunk = (type, data) => {
  const t = Buffer.concat([Buffer.from(type), data]), len = Buffer.alloc(4), sum = Buffer.alloc(4)
  len.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(t))
  return Buffer.concat([len, t, sum])
}
function thumbnail(dict, frame) {
  const rows = v(dict, '00280010'), cols = v(dict, '00280011')
  const s = Math.max(1, Math.ceil(Math.max(rows, cols) / 128)), tw = Math.floor(cols / s), th = Math.floor(rows / s)
  if (v(dict, '00280002') === 3) return rgbThumbnail(dict, frame, rows, cols, s, tw, th)
  const signed = v(dict, '00280103') === 1, bits = v(dict, '00280100')
  const px = bits === 8 ? new Uint8Array(frame.buffer, frame.byteOffset, frame.length)
    : new (signed ? Int16Array : Uint16Array)(frame.buffer.slice(frame.byteOffset, frame.byteOffset + frame.length))
  const slope = Number(v(dict, '00281053') ?? 1), icpt = Number(v(dict, '00281052') ?? 0)
  let lo = Infinity, hi = -Infinity
  for (const p of px) { if (p < lo) lo = p; if (p > hi) hi = p }
  const w = Number(v(dict, '00281051')), c = Number(v(dict, '00281050'))
  if (w > 0) { lo = (c - w / 2 - icpt) / slope; hi = (c + w / 2 - icpt) / slope }
  const raw = Buffer.alloc(th * (tw + 1)), k = 255 / (hi - lo || 1)
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++)
    raw[y * (tw + 1) + 1 + x] = Math.max(0, Math.min(255, (px[y * s * cols + x * s] - lo) * k))
  return png(raw, tw, th, 0)
}
// 8-bit RGB, interleaved (PlanarConfiguration 0) or planar (1: RRR..GGG..BBB).
function rgbThumbnail(dict, frame, rows, cols, s, tw, th) {
  const planar = v(dict, '00280006') === 1, n = rows * cols
  const raw = Buffer.alloc(th * (tw * 3 + 1))
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
    const i = y * s * cols + x * s, o = y * (tw * 3 + 1) + 1 + x * 3
    for (let c = 0; c < 3; c++) raw[o + c] = frame[planar ? c * n + i : i * 3 + c]
  }
  return png(raw, tw, th, 2)
}
function png(raw, tw, th, colorType) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(tw); ihdr.writeUInt32BE(th, 4); ihdr[8] = 8; ihdr[9] = colorType
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

const dir = process.argv[2]
if (!dir) { console.error('usage: import.mjs <dicom dir>'); process.exit(1) }
const manifest = loadManifest()
const series = new Map()
let study
for (const f of files(dir)) {
  const b = readFileSync(f)
  let meta, dict
  try {
    ;({ meta, dict } = dcm.DicomMessage.readFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)))
  } catch {
    console.log(`skipped (not DICOM): ${f}`)
    continue
  }
  if (!dict['7FE00010']) continue
  const ts = v(meta, '00020010'), st = v(dict, '0020000D'), se = v(dict, '0020000E'), sop = v(dict, '00080018')
  // UIDs become store keys: digits and dots only, so one can't land on another's keys.
  if (![st, se, sop].every(u => /^[0-9.]{1,64}$/.test(u ?? ''))) throw new Error(`bad UID in ${f}`)
  study ??= dict
  if (st !== v(study, '0020000D')) throw new Error(`${dir} holds more than one study; import one at a time`)
  const base = `/studies/${st}/series/${se}/instances/${sop}`
  const frs = frames(dict, ts)
  frs.forEach((fr, i) => put(manifest, `${base}/frames/${i + 1}`, 200, ...multipart(fr, ts)))
  const thumb = UNCOMPRESSED.has(ts) ? thumbnail(dict, frs[0]) : null
  if (thumb) put(manifest, `${base}/thumbnail`, 200, 'image/png', thumb)
  put(manifest, base, 403, 'application/xml', Buffer.from('<Error>RetrieveInstance not served</Error>'))
  const json = toJson(dict)
  json['7FE00010'] = { vr: dict['7FE00010'].vr, BulkDataURI: `instances/${sop}/frames` }
  json['00020010'] = { vr: 'UI', Value: [ts]}
  if (!series.has(se)) series.set(se, { dict, items: [], png: thumb })
  series.get(se).items.push(json)
}
if (!study) { console.error(`no DICOM images under ${dir}`); process.exit(1) }

const st = v(study, '0020000D')
const pick = (dict, tags) => Object.fromEntries(tags.filter(t => dict[t]).map(t => [t, toJson({ [t]: dict[t] })[t]]))
const seriesList = [...series].map(([se, s]) => {
  put(manifest, `/studies/${st}/series/${se}/metadata`, 200, JSON_TYPE, Buffer.from(JSON.stringify(s.items)))
  if (s.png) put(manifest, `/studies/${st}/series/${se}/thumbnail`, 200, 'image/png', s.png)
  return { ...pick(s.dict, ['0020000D', '0008103E', '00200011', '0020000E', '00080060', '00080021', '00080031']),
    '00201209': { vr: 'IS', Value: [s.items.length] } }
})
put(manifest, `/studies/${st}/series`, 200, JSON_TYPE, Buffer.from(JSON.stringify(seriesList)))
const modalities = [...new Set([...series.values()].map(s => v(s.dict, '00080060')))]
const studyJson = { ...pick(study, ['00100020', '00100010', '00100030', '00100040', '00081030', '00080050', '0020000D', '00080020', '00080030', '00200010']),
  '00080061': { vr: 'CS', Value: modalities },
  '00201206': { vr: 'IS', Value: [series.size] },
  '00201208': { vr: 'IS', Value: [[...series.values()].reduce((n, s) => n + s.items.length, 0)] } }
put(manifest, `/studies/${st}`, 200, JSON_TYPE, Buffer.from(JSON.stringify([studyJson])))
const index = manifest.has('/studies') ? JSON.parse(read('/studies')) : []
put(manifest, '/studies', 200, JSON_TYPE, Buffer.from(JSON.stringify([...index.filter(s => v(s, '0020000D') !== st), studyJson])))
console.log(`imported ${st}: ${[...series].map(([, s]) => `${v(s.dict, '00200011')}:${s.items.length}`).join(' ')}`)
