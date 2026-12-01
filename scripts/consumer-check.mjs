// Consumer installation test (M11): install the packed nv-ohif tarball that
// data/rig-versions.txt records (never another checkout's build, nor a quick.sh
// copy) into a temp app beside the viewers/ OHIF packages, generate OHIF's plugin
// imports from the pluginConfig nv-ohif's README documents, load every mode as
// appInit does and list its routes; tsc the packed mode declarations. Exit 1 on
// any missing mode/route or TS error. Run with bun (OHIF modes are TSX).
// MONO (default ~/src/mono-ohif) only supplies tsc and happy-dom.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { nvPluginConfig } from './nv-plugin-config.mjs'
const rig = new URL('..', import.meta.url).pathname
const mono = process.env.MONO || `${process.env.HOME}/src/mono-ohif`
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, encoding: 'utf8' })

if (process.argv[2] !== '--load') {
const tmp = mkdtempSync(`${tmpdir()}/nv-consumer-`), app = `${tmp}/app`
const tgz = /^installed \S+ +(.*\/niivue-nv-ohif-.*\.tgz)$/m.exec(readFileSync(`${rig}data/rig-versions.txt`, 'utf8'))?.[1]
if (!tgz) throw new Error('data/rig-versions.txt records no nv-ohif tarball: run scripts/repack.sh')
const pkgDir = `${app}/node_modules/@niivue/nv-ohif`
mkdirSync(pkgDir, { recursive: true })
run('tar', ['-xzf', tgz, '-C', pkgDir, '--strip-components=1'])
const pkg = JSON.parse(readFileSync(`${pkgDir}/package.json`, 'utf8'))
if (JSON.stringify([pkg.dependencies, pkg.peerDependencies]).includes('workspace:')) throw new Error('packed package.json keeps a workspace: range')
symlinkSync(`${rig}viewers/node_modules/@ohif`, `${app}/node_modules/@ohif`)
// Packed mode declarations under a strict consumer, no skipLibCheck ('.' needs niivue's types).
const modePaths = Object.keys(pkg.exports).filter(k => k.startsWith('./modes/'))
writeFileSync(`${app}/typecheck.ts`, modePaths.map((p, i) => `import m${i} from '@niivue/nv-ohif${p.slice(1)}'\n`).join('') + `void [${modePaths.map((_, i) => `m${i}`)}]\n`)
writeFileSync(`${app}/tsconfig.json`, JSON.stringify({ compilerOptions: { noEmit: true, strict: true, module: 'Preserve', moduleResolution: 'bundler', target: 'ESNext', types: [] }, include: ['typecheck.ts'] }))
try { execFileSync('bun', [`${mono}/node_modules/typescript/bin/tsc`, '-p', `${app}/tsconfig.json`], { stdio: 'inherit' }) } catch { console.log('FAIL: packed mode declarations'); process.exit(1) }

// OHIF's pinned pluginConfig + nv-ohif's documented block, through OHIF's own generator.
const nvpc = nvPluginConfig(tgz)
const pc = JSON.parse(run('git', ['-C', `${rig}viewers`, 'show', 'HEAD:platform/app/pluginConfig.json']))
pc.extensions.splice(pc.extensions.findIndex(e => e.packageName === '@ohif/extension-cornerstone') + 1, 0, ...nvpc.extensions)
pc.modes.push(...nvpc.modes)
writeFileSync(`${app}/pluginConfig.json`, JSON.stringify(pc, null, 2))
mkdirSync(`${app}/.webpack`); mkdirSync(`${app}/src`)
cpSync(`${rig}viewers/platform/app/.webpack/writePluginImportsFile.js`, `${app}/.webpack/writePluginImportsFile.js`)
createRequire(`${app}/`)('./.webpack/writePluginImportsFile.js')(`${app}/src`, `${app}/dist`)
// OHIF's webpack aliases (.webpack/resolveConfig.js: @routes, @components, ...) as NODE_PATH scopes.
const { alias } = createRequire(import.meta.url)(`${rig}viewers/.webpack/resolveConfig.js`)
mkdirSync(`${tmp}/aliases`)
for (const [k, dir] of Object.entries(alias)) if (/^@\w+$/.test(k)) symlinkSync(dir, `${tmp}/aliases/${k}`)
try {
  execFileSync('bun', [import.meta.path, '--load', app, tgz], { stdio: 'inherit', env: { ...process.env, NODE_PATH: `${tmp}/aliases` } })
} catch { process.exit(1) }
process.exit(0)
}
const [, , , app, tgz] = process.argv
const nvpc = nvPluginConfig(tgz)
const pc = JSON.parse(readFileSync(`${app}/pluginConfig.json`, 'utf8'))
const pkgDir = `${app}/node_modules/@niivue/nv-ohif`
// OHIF's packages expect a DOM at import (mousetrap etc.): mono's happy-dom.
const { GlobalRegistrator } = await import(`${mono}/node_modules/@happy-dom/global-registrator/lib/index.js`)
GlobalRegistrator.register()
const imports = await import(`${app}/src/pluginImports.js`)

const nvNames = nvpc.modes.map(m => m.packageName)
const missing = nvNames.filter(n => !imports.modes.includes(n))
const routes = []
for (const name of nvNames) {
  // As appInit: load the default export, then modeFactory(modeConfiguration).
  const mode = await imports.loadModule(name)
  const instance = mode.modeFactory ? await mode.modeFactory({ modeConfiguration: {} }) : mode
  const paths = instance.routes.map(r => r.path)
  routes.push(instance.routeName)
  console.log(`${name}  id=${mode.id}  /${instance.routeName}  routes=${paths}  hp=${instance.hangingProtocol}  ext=${Object.keys(instance.extensions).filter(e => !pc.extensions.some(x => x.packageName === e)).join(',') || 'all in pluginConfig'}`)
  if (!paths.includes(instance.routeName)) missing.push(`${name} route`)
}
const extOk = pc.extensions.some(e => e.packageName === '@niivue/nv-ohif') && readFileSync(`${pkgDir}/lib/index.js`).length > 0
// Mode chunks load at app start: NiiVue itself must wait for the extension.
for (const f of readdirSync(`${pkgDir}/lib/modes`)) if (/from\s*"@niivue\//.test(readFileSync(`${pkgDir}/lib/modes/${f}`, 'utf8'))) missing.push(`lib/modes/${f} imports @niivue`)
if (new Set(routes).size !== nvNames.length) missing.push('duplicate routes')
if (!extOk) missing.push('@niivue/nv-ohif extension')
console.log(missing.length ? `FAIL: ${missing.join(', ')}` : `ok: ${routes.length} NiiVue routes from ${tgz}`)
process.exit(missing.length ? 1 : 0)
