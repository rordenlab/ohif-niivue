// nv-ohif's documented pluginConfig, or null: the first json block under its README's
// "Enable the NiiVue modes", read from a packed tarball (rig and consumer check share it).
import { execFileSync } from 'node:child_process'
export function nvPluginConfig(tgz) {
  const readme = execFileSync('tar', ['-xzOf', tgz, 'package/README.md'], { encoding: 'utf8' })
  const m = readme.match(/## Enable the NiiVue modes[\s\S]*?```json\n([\s\S]*?)```/)
  return m && JSON.parse(m[1]) // null: an nv-ohif from before the modes moved in (M11)
}
