// Play converted games in Chromium with the real adapter and an emulated Quest 3.
// OPENGAME_STARTER=/path/to/opengame/templates/game-kits also ports its 3D starter.
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { build } from 'esbuild'
import { unzipSync, zipSync } from 'fflate'
import mime from 'mime'
import { chromium } from 'playwright'
import { convertGame } from '../porter/convert.mjs'

const root = join(import.meta.dirname, '..')
const read = path => readFile(join(root, path))
const adapter = (await build({
  entryPoints: [join(root, 'src/adapter.ts')], bundle: true, minify: true, write: false, format: 'iife', globalName: 'OpenVRAdapter', target: 'es2022',
})).outputFiles[0].contents
const iwer = await readFile(join(root, 'node_modules/iwer/build/iwer.min.js'), 'utf8')
const three = {
  'vendor/three.module.min.js': await read('node_modules/three/build/three.module.min.js'),
  'vendor/three.core.min.js': await read('node_modules/three/build/three.core.min.js'),
}

const map = '<script type="importmap">{"imports":{"three":"./vendor/three.module.min.js"}}</script>'
const page = (scripts, body = '<button id="start">Start level</button>') =>
  `<!doctype html><html><head><meta charset="utf-8"><title>Ported game</title><style>body{margin:0}</style></head><body>${body}${scripts}</body></html>`
// A magenta box 3 m ahead. stats is the only thing the tests read from the game.
const world = `
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.6), new THREE.MeshBasicMaterial({ color: 0xff00ff }))
  box.position.set(0, 1.6, -3)
  window.stats = { updates: 0 }`
const size = r => `${r}.setPixelRatio(1); ${r}.setSize(innerWidth, innerHeight); document.body.append(${r}.domElement)`

const games = {
  'inline module with its own animation loop': {
    'index.html': page(map + `<script type="module">import * as THREE from 'three'
      const gfx = new THREE.WebGLRenderer(), stage = new THREE.Scene(), lens = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 100)
      ${size('gfx')}; lens.position.y = 1.6; ${world}; stage.add(box)
      gfx.setAnimationLoop(() => { stats.updates++; gfx.render(stage, lens) })</script>`), ...three,
  },
  'recursive requestAnimationFrame in a wrapper folder': Object.fromEntries(Object.entries({
    'index.html': page(map + '<script type="module" src="src/game.js"></script>'),
    'src/game.js': `import * as THREE from 'three'
      let renderer; try { renderer = new THREE.WebGLRenderer() } catch { throw Error('No WebGL') }
      const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 100)
      ${size('renderer')}; camera.position.y = 1.6; ${world}; scene.add(box)
      function animate() { requestAnimationFrame(animate); stats.updates++; renderer.render(scene, camera) }
      animate()`, ...three,
  }).map(([name, data]) => ['My Game/' + name, data])),
  'classes and a loop in different files, with a saved requestAnimationFrame': {
    'index.html': page(map + '<script type="module" src="./js/main.js"></script>'), ...three,
    'js/view.js': `import { WebGLRenderer } from 'three'
      export class View { constructor(place) { this.place = place; this.out = new WebGLRenderer(); ${size('this.out')} }
        look(eye) { this.eye = eye } draw() { this.out.render(this.place, this.eye) } }`,
    'js/main.js': `import * as THREE from 'three'; import { View } from './view.js'
      const raf = window.requestAnimationFrame; const place = new THREE.Scene(), eye = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 100)
      eye.position.y = 1.6; ${world}; place.add(box); const view = new View(place); view.look(eye)
      let running = true; const step = () => { if (!running) return; stats.updates++; view.draw(); raf(step) }; raf(step)`,
  },
  'a minified bundle with postprocessing': {
    'index.html': page('<script defer src="/assets/index-1a2b.js"></script>'),
    'assets/index-1a2b.js': (await build({
      stdin: {
        contents: `import * as THREE from 'three'
          import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
          import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
          import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
          import { CopyShader } from 'three/examples/jsm/shaders/CopyShader.js'
          const r = new THREE.WebGLRenderer(), s = new THREE.Scene(), c = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 100)
          ${size('r')}; c.position.y = 1.6; ${world}; s.add(box)
          const fx = new EffectComposer(r); fx.addPass(new RenderPass(s, c)); fx.addPass(new ShaderPass(CopyShader))
          const tick = () => { requestAnimationFrame(tick); stats.updates++; fx.render() }; tick()`,
        resolveDir: root,
      }, bundle: true, minify: true, write: false, format: 'iife',
    })).outputFiles[0].contents,
  },
}

const starter = process.env.OPENGAME_STARTER
if (starter) {
  const files = {}
  for (const [folder, prefix] of [['coop-3d', ''], ['vendor', 'vendor/'], ['characters', 'characters/']]) {
    const base = join(starter, folder)
    for (const entry of await readdir(base, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue
      const path = join(entry.parentPath, entry.name)
      files[prefix + relative(base, path).split(sep).join('/')] = await readFile(path)
    }
  }
  games['the OpenGame 3D starter'] = files
}

const browser = await chromium.launch()
let failed = 0

async function play(name, source) {
  const zip = zipSync(Object.fromEntries(Object.entries(source).map(([path, data]) => [path, typeof data === 'string' ? new TextEncoder().encode(data) : data])))
  const { bytes, report } = await convertGame(zip, { adapter })
  // Serve the download itself, from a folder, as a player would host it.
  const files = unzipSync(bytes), folder = '/games/port/'
  const context = await browser.newContext({ viewport: { width: 1000, height: 600 } })
  const tab = await context.newPage(), errors = [], missing = []
  tab.setDefaultTimeout(15_000)
  tab.on('pageerror', error => errors.push(error.message))
  await tab.route('**/*', route => {
    const { hostname, pathname } = new URL(route.request().url())
    const path = decodeURIComponent(pathname).slice(folder.length) || 'index.html'
    if (hostname === 'localhost' && pathname.startsWith(folder) && Object.hasOwn(files, path)) {
      return route.fulfill({ body: Buffer.from(files[path]), contentType: mime.getType(path) ?? 'application/octet-stream' })
    }
    missing.push(route.request().url())
    return route.fulfill({ status: 404 })
  })
  await tab.addInitScript(iwer)
  await tab.addInitScript(() => {
    delete Navigator.prototype.xr
    const device = window.device = new IWER.XRDevice(IWER.metaQuest3, { stereoEnabled: true })
    device.installRuntime()
    device.position.set(0, 1.6, 0)
    const { requestSession } = navigator.xr
    navigator.xr.requestSession = async function (...args) { return window.session = await requestSession.apply(this, args) }
    window.xrFrames = async n => { for (let i = 0; i < n; i++) await new Promise(resolve => session.requestAnimationFrame(resolve)) }
    window.pixels = () => new Promise(resolve => session.requestAnimationFrame(() => session.requestAnimationFrame(() => {
      const canvas = document.querySelector('canvas'), gl = canvas.getContext('webgl2'), { width, height } = canvas
      const bound = gl.getParameter(gl.FRAMEBUFFER_BINDING)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      const data = new Uint8Array(width * height * 4), eyes = [0, 0], drawn = [0, 0]
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data)
      gl.bindFramebuffer(gl.FRAMEBUFFER, bound)
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4, eye = x < width / 2 ? 0 : 1
        if (data[i] > 240 && data[i + 1] < 20 && data[i + 2] > 240) eyes[eye]++
        if (data[i] + data[i + 1] + data[i + 2] > 300) drawn[eye]++ // brighter than the starter's background
      }
      resolve({ eyes, drawn })
    })))
  })
  try {
    await tab.goto('http://localhost' + folder)
    const enter = tab.getByRole('button', { name: 'Enter VR' })
    await enter.waitFor()
    assert.equal(await enter.count(), 1, 'one Enter VR button')
    const isStarter = name.includes('starter')
    if (!isStarter) await tab.waitForFunction(() => stats.updates > 5)
    await enter.click()
    await tab.getByRole('button', { name: 'Exit VR' }).waitFor()
    await tab.evaluate(() => xrFrames(10))
    const { eyes, drawn } = await tab.evaluate(() => pixels())
    if (isStarter) assert.ok(drawn.every(n => n > 1000), 'both eyes show the arena ' + drawn)
    else {
      assert.ok(eyes.every(n => n > 200), 'both eyes show the box ' + eyes)
      const before = await tab.evaluate(() => stats.updates)
      await tab.evaluate(() => xrFrames(20))
      const during = await tab.evaluate(() => stats.updates) - before
      assert.ok(during >= 18 && during <= 24, 'the game updates once per headset frame, got ' + during)
      await tab.getByRole('button', { name: 'Exit VR' }).click()
      await enter.waitFor()
      const after = await tab.evaluate(() => stats.updates)
      await tab.waitForFunction(count => stats.updates > count + 5, after)
    }
    // The starter expects OpenGame's own room server, which is not part of the game.
    assert.deepEqual(missing.filter(url => !/favicon|\/rooms\//.test(url)), [])
    assert.deepEqual(errors, [])
    console.log('✓ ' + name + ' (' + report.attach + ', ' + report.loop + ')')
  } catch (error) {
    failed++
    console.error('✗ ' + name + '\n', error, errors, missing, report)
  } finally { await context.close() }
}

try { for (const [name, files] of Object.entries(games)) await play(name, files) }
finally { await browser.close() }
if (failed) process.exitCode = 1
