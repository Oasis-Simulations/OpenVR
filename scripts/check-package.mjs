// Install exactly what npm pack produces into an independent project.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { packHTML } from '../porter/single.mjs'
import { buildAdapter, buildAgentFiles } from './build-ports.mjs'

const app = await mkdtemp(join(tmpdir(), 'openvr-consumer-'))
const npm = (cwd, ...args) => execFileSync('npm', args, {
  cwd, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8',
  env: { ...process.env, npm_config_audit: 'false', npm_config_fund: 'false' },
})

try {
  const assets = await buildAgentFiles(await buildAdapter(), { local: true })
  const starter = join(app, 'starter.zip')
  await writeFile(starter, packHTML(new TextDecoder().decode(assets['openvr-starter.html']), assets['openvr-three.zip']))
  const [pack] = JSON.parse(npm(process.cwd(), 'pack', '--ignore-scripts', '--json', '--pack-destination', app))
  assert(pack.files.some(f => f.path === 'LICENSE'))
  for (const { path } of pack.files) {
    assert.match(path, /^(?:LICENSE|package\.json|README\.md|docs\/[\w-]+\.md|dist\/[\w-]+(?:\.d\.ts|\.js)|porter\/[\w-]+\.mjs)$/)
    assert.doesNotMatch(path, /^(?:dist\/(?:player|game-input)|porter\/ai)/)
  }
  await writeFile(join(app, 'package.json'), '{"private":true,"type":"module"}')
  npm(app, 'install', '--ignore-scripts', join(app, pack.filename), 'three@0.185.1')
  execFileSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict'
    import { readFile } from 'node:fs/promises'
    import { mount, attachOpenVR } from '@oasis-simulations/openvr'
    import { convertGame } from '@oasis-simulations/openvr/convert'
    import { packHTML } from '@oasis-simulations/openvr/single'
    assert([mount, attachOpenVR, packHTML].every(f => typeof f === 'function'))
    const adapter = await readFile(new URL(import.meta.resolve('@oasis-simulations/openvr/openvr-adapter.js')))
    const { report } = await convertGame(await readFile(process.argv[1]), { adapter })
    assert.equal(report.title, 'OpenVR Starter')
  `, starter], { cwd: app, stdio: 'inherit' })
  console.log('Installed the packed viewer and converter into a separate app and converted OpenVR Starter.')
} finally {
  await rm(app, { recursive: true, force: true })
}
