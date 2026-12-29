// Pack, convert and render the template in Chromium with the network blocked, on the
// desktop and then in an emulated Quest 3. Add a folder path to save screenshots.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { build } from 'esbuild'
import { unzipSync, zipSync } from 'fflate'
import mime from 'mime'
import { chromium } from 'playwright'
import { starter } from '../library/agent-guide.js'
import { convertGame } from '../porter/convert.mjs'
import { packHTML } from '../porter/single.mjs'

const root = join(import.meta.dirname, '..'), shots = process.argv[2]
const read = async path => new Uint8Array(await readFile(join(root, path)))
const adapter = (await build({
  entryPoints: [join(root, 'src/adapter.ts')], bundle: true, minify: true, write: false, format: 'iife', globalName: 'OpenVRAdapter', target: 'es2022',
})).outputFiles[0].contents
const iwer = await readFile(join(root, 'node_modules/iwer/build/iwer.min.js'), 'utf8')
const packed = packHTML(starter, zipSync({
  'three.module.min.js': await read('node_modules/three/build/three.module.min.js'),
  'three.core.min.js': await read('node_modules/three/build/three.core.min.js'),
  'THREE-LICENSE.txt': await read('node_modules/three/LICENSE'),
}))
const converted = await convertGame(packed, { adapter })

const browser = await chromium.launch()
async function open(bytes) {
  const files = unzipSync(bytes), folder = '/games/starter/', errors = [], missing = []
  const context = await browser.newContext({ viewport: { width: 1000, height: 600 } })
  const tab = await context.newPage()
  tab.setDefaultTimeout(15_000)
  tab.on('pageerror', error => errors.push(error.message))
  tab.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  await tab.route('**/*', route => {
    const { hostname, pathname } = new URL(route.request().url()), path = pathname.slice(folder.length) || 'index.html'
    if (hostname === 'localhost' && pathname.startsWith(folder) && Object.hasOwn(files, path)) {
      return route.fulfill({ body: Buffer.from(files[path]), contentType: mime.getType(path) ?? 'application/octet-stream' })
    }
    if (!pathname.endsWith('favicon.ico')) missing.push(route.request().url())
    return route.fulfill({ status: 204 })
  })
  const done = async () => {
    assert.deepEqual(missing, [], 'nothing is requested from the network')
    assert.deepEqual(errors, [])
    await context.close()
  }
  return { tab, done }
}
const shot = (tab, name) => shots && tab.screenshot({ path: join(shots, name + '.png') })
try {
  {
    const { tab, done } = await open(packed)
    await tab.goto('http://localhost/games/starter/')
    await tab.waitForFunction(() => document.querySelector('canvas')?.width === innerWidth)
    await shot(tab, 'starter')
    await done()
    console.log('✓ the starter scene renders offline')
  }
  {
    const { tab, done } = await open(converted.bytes)
    await tab.addInitScript(iwer)
    await tab.addInitScript(() => {
      delete Navigator.prototype.xr
      const device = window.device = new IWER.XRDevice(IWER.metaQuest3, { stereoEnabled: true })
      device.installRuntime()
      device.position.set(0, 1.6, 0)
    })
    await tab.goto('http://localhost/games/starter/')
    await tab.getByRole('button', { name: 'Enter VR' }).click()
    await tab.getByRole('button', { name: 'Exit VR' }).waitFor()
    await shot(tab, 'vr')
    await tab.getByRole('button', { name: 'Exit VR' }).click()
    await tab.getByRole('button', { name: 'Enter VR' }).waitFor()
    await done()
    console.log('✓ the converted starter enters and leaves a Quest session')
  }
} finally { await browser.close() }
