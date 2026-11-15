// Shared on-disk store for the DICOMweb mirror: bodies under data/www/<path>/_,
// one JSONL manifest line per stored response (last line wins).
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'

export const REMOTE = 'https://d14fa38qiwhyfd.cloudfront.net/dicomweb'
// NIIVUE4OHIF_DATA: another store root (e.g. a cold-cache test).
export const DATA = process.env.NIIVUE4OHIF_DATA ?? new URL('../data/', import.meta.url).pathname
const WWW = join(DATA, 'www') + '/'
const MANIFEST = join(DATA, 'manifest.jsonl')

// key = remote-relative path plus query, e.g. /studies/1.2/series/3/metadata.
// Keys come from request URLs and remote BulkDataURIs: refuse any that resolve
// outside data/www ('..' survives URL parsing in the query and in metadata).
function file(key) {
  const f = resolve(WWW, '.' + key.replace(/\?/g, '@'), '_')
  if (!f.startsWith(WWW)) throw new Error(`key escapes the store: ${key}`)
  return f
}

export function loadManifest() {
  const m = new Map()
  if (!existsSync(MANIFEST)) return m
  for (const line of readFileSync(MANIFEST, 'utf8').split('\n')) {
    if (line) { const e = JSON.parse(line); m.set(e.key, e) }
  }
  return m
}

let seq = 0
export function put(manifest, key, status, type, body) {
  const f = file(key)
  mkdirSync(dirname(f), { recursive: true })
  // Write then rename, so a crash never leaves a truncated body behind a manifest line.
  const tmp = `${f}.${process.pid}.${++seq}.tmp` // concurrent record-mode misses of one key
  writeFileSync(tmp, body)
  renameSync(tmp, f)
  const e = { key, status, type, size: body.length, sha1: createHash('sha1').update(body).digest('hex') }
  appendFileSync(MANIFEST, JSON.stringify(e) + '\n')
  manifest.set(key, e)
  return e
}

export const read = key => readFileSync(file(key))

// Fetch from the remote and store. 403/404 on instance or thumbnail resources
// (RTSTRUCT/SR series have no thumbnail) are stored too: replaying them keeps
// client fallbacks (nv-ohif's RetrieveInstance probe -> frames) identical
// offline. Anything else that is not 200 throws, so a throttled or failed
// request is retried instead of replayed forever.
export async function fetchStore(manifest, key, accept = '*/*') {
  const r = await fetch(REMOTE + key, { headers: { Accept: accept } })
  const replayable = (r.status === 403 || r.status === 404) && /\/instances\/|\/thumbnail$/.test(key)
  if (r.status !== 200 && !replayable) throw new Error(`${r.status} ${key}`)
  const body = Buffer.from(await r.arrayBuffer())
  return put(manifest, key, r.status, r.headers.get('content-type') ?? 'application/octet-stream', body)
}
