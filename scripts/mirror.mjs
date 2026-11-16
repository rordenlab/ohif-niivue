#!/usr/bin/env node
// Mirror OHIF demo studies (scripts/studies.json; D5 shares D3's study) from the
// remote static DICOMweb server into data/.
// node scripts/mirror.mjs mirror [D#...] -> data/www + data/manifest.jsonl (resumable)
// node scripts/mirror.mjs verify         -> re-hash every stored body against the manifest
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { REMOTE, fetchStore, loadManifest, put, read } from './store.mjs'

const STUDIES = JSON.parse(readFileSync(new URL('studies.json', import.meta.url)))
const v = (ds, tag) => ds[tag]?.Value?.[0]

// Every BulkDataURI in a dataset, recursing into sequences.
function bulkUris(ds, out = []) {
  for (const el of Object.values(ds)) {
    if (el.BulkDataURI) out.push(el.BulkDataURI)
    if (el.vr === 'SQ') for (const item of el.Value ?? []) bulkUris(item, out)
  }
  return out
}

async function pool(keys, n, fn) {
  let i = 0, done = 0
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < keys.length) {
      const k = keys[i++]
      for (let attempt = 0; ; attempt++) {
        try { await fn(k); break } catch (e) { if (attempt === 3) throw e }
      }
      if (++done % 500 === 0) console.log(`  ${done}/${keys.length}`)
    }
  }))
}

const FRAME_ACCEPT = 'multipart/related; type="application/octet-stream"; transfer-syntax=*'
const JSON_ACCEPT = 'application/dicom+json'

async function mirror(ids) {
  const manifest = loadManifest()
  const need = (k, accept) => manifest.has(k) ? null : fetchStore(manifest, k, accept)
  for (const id of ids) {
    const base = `/studies/${STUDIES[id]}`
    await need(base, JSON_ACCEPT)
    await need(`${base}/series`, JSON_ACCEPT)
    const keys = new Set()
    for (const s of JSON.parse(read(`${base}/series`))) {
      const sb = `${base}/series/${v(s, '0020000E')}`
      await need(`${sb}/metadata`, JSON_ACCEPT)
      keys.add(`${sb}/thumbnail`)
      for (const m of JSON.parse(read(`${sb}/metadata`))) {
        const sop = v(m, '00080018')
        keys.add(`${sb}/instances/${sop}`).add(`${sb}/instances/${sop}/thumbnail`)
        for (const uri of bulkUris(m)) {
          if (/^https?:/.test(uri)) throw new Error(`absolute BulkDataURI ${uri}`)
          // OHIF bulkDataURI.relativeResolution 'studies': bulkdata/ is study-relative, instances/ series-relative.
          const k = uri.startsWith('bulkdata/') ? `${base}/${uri}` : `${sb}/${uri}`
          if (uri.endsWith('/frames')) {
            for (let f = 1; f <= Number(v(m, '00280008') ?? 1); f++) keys.add(`${k}/${f}`)
          } else keys.add(k)
        }
      }
    }
    const todo = [...keys].filter(k => !manifest.has(k))
    console.log(id, `${keys.size} resources, ${todo.length} to fetch`)
    await pool(todo, 16, k => fetchStore(manifest, k, k.includes('/frames/') ? FRAME_ACCEPT : '*/*'))
  }
  // Study index: the remote serves one static list for any /studies query.
  // Keep the studies mirrored so far, so the offline study list never 404s.
  const r = await fetch(REMOTE + '/studies', { headers: { Accept: JSON_ACCEPT } })
  if (!r.ok) throw new Error(`${r.status} /studies`)
  const mirrored = new Set(Object.values(STUDIES).filter(uid => manifest.has(`/studies/${uid}/series`)))
  const remote = await r.json()
  const remoteUids = new Set(remote.map(s => v(s, '0020000D')))
  // Studies added by import.mjs are not on the remote: keep them.
  const imported = manifest.has('/studies') ? JSON.parse(read('/studies')).filter(s => !remoteUids.has(v(s, '0020000D'))) : []
  const local = [...remote.filter(s => mirrored.has(v(s, '0020000D'))), ...imported]
  put(manifest, '/studies', 200, JSON_ACCEPT, Buffer.from(JSON.stringify(local)))
  console.log(`study index: ${local.length} studies`)
}

function verify() {
  let bad = 0
  const byStatus = {}
  const manifest = loadManifest()
  for (const e of manifest.values()) {
    byStatus[e.status] = (byStatus[e.status] ?? 0) + 1
    if (createHash('sha1').update(read(e.key)).digest('hex') !== e.sha1) { bad++; console.log('BAD', e.key) }
  }
  console.log(`${manifest.size} entries, ${bad} bad, status counts`, byStatus)
  if (bad) process.exitCode = 1
}

const [cmd, ...args] = process.argv.slice(2)
if (cmd === 'mirror') await mirror(args.length ? args : Object.keys(STUDIES))
else if (cmd === 'verify') verify()
else console.log('usage: node scripts/mirror.mjs mirror [D#...] | verify')
