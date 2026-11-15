// Side-by-side page of cornerstone (cs-*) vs NiiVue (nv-*) screenshots -> e2e/out/index.html
import { readdirSync, writeFileSync } from 'node:fs'
const out = new URL('out/', import.meta.url).pathname
const files = new Set(readdirSync(out))
const names = [...new Set([...files].filter(f => /^(cs|nv)-[^-]+(-seg)?\.png$/.test(f)).map(f => f.slice(3, -4)))].sort()
const img = f => files.has(f) ? `<img src="${f}">` : '<div class="gap">no NiiVue route yet</div>'
writeFileSync(out + 'index.html', `<!doctype html><meta charset="utf-8"><title>niivue4ohif baseline</title>
<style>body{background:#111;color:#ddd;font:14px system-ui;margin:16px}h2{margin:16px 0 4px}
.row{display:grid;grid-template-columns:1fr 1fr;gap:8px}img{width:100%;border:1px solid #333}.gap{border:1px dashed #555;padding:40px;text-align:center}</style>
<h1>Cornerstone (left) vs NiiVue (right)</h1>
${names.map(n => `<h2>${n}</h2><div class="row">${img(`cs-${n}.png`)}${img(`nv-${n}.png`)}</div>`).join('\n')}`)
console.log('wrote', out + 'index.html', names.join(' '))
