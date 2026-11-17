#!/usr/bin/env node
// Static DICOMweb replay server for data/ (see store.mjs), on 127.0.0.1 only.
// node scripts/serve.mjs [--port 5050] [--record]
// --record fetches misses from the remote and stores them; otherwise a miss is a
// logged 404, so offline tests fail loudly on anything not mirrored.
import { createServer } from 'node:http'
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { DATA, fetchStore, loadManifest, read } from './store.mjs'
import { handleStow, loadStow } from './stow.mjs'

const args = process.argv.slice(2)
const port = Number(args[args.indexOf('--port') + 1]) || 5050
const record = args.includes('--record')
const manifest = loadManifest()
const stow = loadStow() // STOW-RS instances (stow.mjs), kept apart from the mirror
const PREFIX = '/dicomweb'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}

const miss = (res, line) => {
  console.log(line)
  appendFileSync(join(DATA, 'misses.log'), `${new Date().toISOString()} ${line}\n`)
  res.writeHead(404, cors).end()
}

createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return res.writeHead(204, cors).end()
  const url = new URL(req.url, 'http://x')
  if (!url.pathname.startsWith(PREFIX)) return res.writeHead(404, cors).end()
  const path = url.pathname.slice(PREFIX.length).replace(/\/$/, '')
  // The remote is a static store: /studies ignores its query, and so do other
  // resources (includefield etc.); an exact path+query entry wins if recorded.
  let e = manifest.get(path + url.search) ?? manifest.get(path)
  try {
    const mirrored = () => (e && e.status === 200 ? JSON.parse(read(e.key)) : undefined)
    if (await handleStow(req, res, path, stow, mirrored, cors)) return
    if (!e && record) e = await fetchStore(manifest, path + url.search, req.headers.accept)
    if (!e) return miss(res, `MISS ${req.method} ${path}${url.search}`)
    const body = read(e.key)
    res.writeHead(e.status, { ...cors, 'Content-Type': e.type, 'Content-Length': body.length })
    res.end(body)
  } catch (err) {
    miss(res, `ERROR ${path}${url.search}: ${err.message}`)
  }
}).listen(port, '127.0.0.1', () => console.log(`DICOMweb ${record ? 'record' : 'offline'} http://localhost:${port}${PREFIX} (${manifest.size} entries, ${stow.size} stored)`))
