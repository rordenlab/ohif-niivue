// STOW-RS for serve.mjs (X13). Stored instances live under data/stow/, apart
// from the mirror (manifest.jsonl and data/www are never written), and are
// merged into QIDO/WADO answers at serve time; the index persists, so they
// survive a restart. ponytail: new series in mirrored studies only (no study
// list merge); a re-stored SOP instance replaces the earlier one.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { DATA } from './store.mjs'

const dcmjs = createRequire(new URL('../viewers/', import.meta.url))('dcmjs')
// NIIVUE4OHIF_STOW: another stow dir (e2e/seg.mjs keeps its saves out of the shared store).
const DIR = process.env.NIIVUE4OHIF_STOW ?? join(DATA, 'stow')
const INDEX = join(DIR, 'index.jsonl')
const tag = (r, t) => r.meta[t]?.Value?.[0]

export function loadStow() {
  const m = new Map()
  if (existsSync(INDEX))
    for (const line of readFileSync(INDEX, 'utf8').split('\n')) if (line) { const r = JSON.parse(line); m.set(r.sop, r) }
  return m
}

// Binary values become InlineBinary (DICOM JSON); PixelData a BulkDataURI, as the mirror's.
function toJson(dict, sop) {
  const out = {}
  for (const [t, e] of Object.entries(dict)) {
    if (t === '7FE00010') { out[t] = { vr: e.vr, BulkDataURI: `instances/${sop}/frames` }; continue }
    const v = e.Value
    if (v?.[0] instanceof ArrayBuffer) out[t] = { vr: e.vr, InlineBinary: Buffer.from(v[0]).toString('base64') }
    else if (e.vr === 'SQ') out[t] = { vr: 'SQ', Value: (v ?? []).map(item => toJson(item, sop)) }
    else out[t] = v === undefined || v.length === 0 ? { vr: e.vr } : { vr: e.vr, Value: v }
  }
  return out
}

function store(stow, part10) {
  const ab = part10.buffer.slice(part10.byteOffset, part10.byteOffset + part10.byteLength)
  const { dict } = dcmjs.data.DicomMessage.readFile(ab)
  const sop = dict['00080018']?.Value?.[0]
  const study = dict['0020000D']?.Value?.[0]
  const series = dict['0020000E']?.Value?.[0]
  if (!sop || !study || !series || /[/\\]|\.\./.test(sop)) throw new Error('instance lacks study/series/SOP UIDs')
  mkdirSync(DIR, { recursive: true })
  writeFileSync(join(DIR, `${sop}.dcm`), part10)
  const pixel = dict['7FE00010']?.Value?.[0]
  if (pixel) writeFileSync(join(DIR, `${sop}.pixel`), Buffer.from(pixel))
  const r = { study, series, sop, meta: toJson(dict, sop) }
  appendFileSync(INDEX, JSON.stringify(r) + '\n')
  stow.set(sop, r)
  return r
}

function parts(body, contentType) {
  const boundary = /boundary="?([^";]+)"?/.exec(contentType ?? '')?.[1]
  if (!boundary) return [body]
  const sep = Buffer.from(`--${boundary}`)
  const out = []
  let at = body.indexOf(sep)
  while (at >= 0) {
    const next = body.indexOf(sep, at + sep.length)
    if (next < 0) break
    const part = body.subarray(at + sep.length, next)
    const head = part.indexOf('\r\n\r\n')
    if (head >= 0) out.push(part.subarray(head + 4, part.length - 2)) // drop the CRLF before the next boundary
    at = next
  }
  return out
}

const multipart = (res, cors, type, bodies) => {
  const b = `BOUNDARY_${Date.now()}`
  const chunks = bodies.flatMap(x => [Buffer.from(`--${b}\r\nContent-Type: ${type}\r\n\r\n`), x, Buffer.from('\r\n')])
  chunks.push(Buffer.from(`--${b}--\r\n`))
  const body = Buffer.concat(chunks)
  res.writeHead(200, { ...cors, 'Content-Type': `multipart/related; type="${type}"; boundary=${b}`, 'Content-Length': body.length })
  res.end(body)
}
const json = (res, cors, value) => {
  const body = Buffer.from(JSON.stringify(value))
  res.writeHead(200, { ...cors, 'Content-Type': 'application/dicom+json', 'Content-Length': body.length })
  res.end(body)
}

// Frame n (1-based) of a stored instance's pixel data; 1-bit frames may straddle bytes.
function frame(r, n) {
  const pixel = readFileSync(join(DIR, `${r.sop}.pixel`))
  const bits = (tag(r, '00280010') ?? 0) * (tag(r, '00280011') ?? 0) * (tag(r, '00280002') ?? 1) * (tag(r, '00280100') ?? 8)
  const start = (n - 1) * bits
  if (start % 8 === 0) return pixel.subarray(start / 8, (start + bits + 7) >> 3)
  const out = Buffer.alloc((bits + 7) >> 3)
  for (let i = 0; i < bits; i++) if (pixel[(start + i) >> 3] & (1 << ((start + i) & 7))) out[i >> 3] |= 1 << (i & 7)
  return out
}

const SERIES_TAGS = ['0020000D', '0020000E', '00080060', '0008103E', '00200011', '00080021', '00080031']

/**
 * Answer `path` from the STOW store, merging into the mirror's JSON lists
 * (`mirrored(path)` gives the mirror's parsed body or undefined). Returns
 * true when it answered.
 */
export async function handleStow(req, res, path, stow, mirrored, cors) {
  if (req.method === 'POST' && /^\/studies(\/[^/]+)?$/.test(path)) {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const stored = parts(Buffer.concat(chunks), req.headers['content-type']).map(p => store(stow, p))
    console.log(`STOW ${stored.map(r => `${tag(r, '00080060')} ${r.sop}`).join(', ')}`)
    json(res, cors, { '00081199': { vr: 'SQ', Value: stored.map(r => ({ '00081155': { vr: 'UI', Value: [r.sop] } })) } })
    return true
  }
  if (req.method !== 'GET' || !stow.size) return false
  const all = [...stow.values()]
  let m = /^\/studies\/([^/]+)\/series$/.exec(path)
  if (m) {
    const mine = all.filter(r => r.study === m[1])
    if (!mine.length) return false
    const bySeries = new Map(mine.map(r => [r.series, r]))
    const rows = [...bySeries.values()].map(r => {
      const row = Object.fromEntries(SERIES_TAGS.filter(t => r.meta[t]).map(t => [t, r.meta[t]]))
      row['00201209'] = { vr: 'IS', Value: [mine.filter(x => x.series === r.series).length] }
      return row
    })
    json(res, cors, [...(mirrored(path) ?? []), ...rows])
    return true
  }
  m = /^\/studies\/([^/]+)\/series\/([^/]+)\/(metadata|instances)$/.exec(path)
  if (m) {
    const mine = all.filter(r => r.study === m[1] && r.series === m[2])
    if (!mine.length) return false
    json(res, cors, mine.map(r => r.meta))
    return true
  }
  m = /^\/studies\/([^/]+)\/series\/([^/]+)\/instances\/([^/]+)(\/frames(?:\/([\d,]+))?)?$/.exec(path)
  const r = m && stow.get(m[3])
  if (!r || r.study !== m[1] || r.series !== m[2]) return false
  // The metadata's PixelData BulkDataURI: all pixel data, single part (config `singlepart: 'bulkdata'`).
  if (m[4] && !m[5]) {
    const body = readFileSync(join(DIR, `${r.sop}.pixel`))
    res.writeHead(200, { ...cors, 'Content-Type': 'application/octet-stream', 'Content-Length': body.length })
    res.end(body)
  } else if (m[5]) multipart(res, cors, 'application/octet-stream', m[5].split(',').map(n => frame(r, Number(n))))
  else multipart(res, cors, 'application/dicom', [readFileSync(join(DIR, `${r.sop}.dcm`))])
  return true
}
