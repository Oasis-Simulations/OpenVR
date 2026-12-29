// node test/port-roundtrip.mjs [--production]
// The production run loads the live launcher, converter, worker and starter.
// The cross-origin ZIP fixture and isolated download host are in memory in
// both modes. No account, publishing, AI, external game or uploaded asset.
import assert from 'node:assert/strict'
import { randomInt } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { strToU8, unzipSync, zipSync } from 'fflate'
import mime from 'mime'
import { chromium } from 'playwright'
import { buildAdapter, buildAgentFiles } from '../scripts/build-ports.mjs'

const live = process.argv.includes('--production')
const origin = 'https://openvr.dev'
const direct = 'https://downloads.example/Signal%20Run.ZIP?v=2'
const read = path => readFile(new URL('../' + path, import.meta.url))
const seed = randomInt(1000, 10000)
const title = 'Signal Run ' + seed
const iwer = await read('node_modules/iwer/build/iwer.min.js')

// Short procedural game. Reach the glowing beacon and click to turn it on.
// Only ordinary keyboard, mouse and Three.js APIs appear in the original.
const shell = `<!doctype html><meta charset="utf-8"><title>${title}</title>
    <style>body{margin:0}output{position:fixed;color:white;font:20px sans-serif;top:20px;left:20px}</style>
    <body><output>Press W, then click the beacon.</output>`
function game(follow) {
  return `import * as T from '${follow ? 'three' : './vendor/three.module.min.js'}'
    const stage = new T.Scene(), lens = new T.PerspectiveCamera(70, innerWidth / innerHeight, .05, 80)
    const screen = new T.WebGLRenderer()
    screen.setSize(innerWidth, innerHeight)
    document.body.append(screen.domElement)
    lens.position.y = 1.6
    stage.background = new T.Color(0x121b32)
    stage.add(new T.GridHelper(20, 40, 0x99aacc, 0x2d4160))
    const beacon = new T.Mesh(new T.OctahedronGeometry(0.32), new T.MeshBasicMaterial({color:0xff00ff}))
    beacon.position.set(0, 1.6, -${3 + (seed % 9) / 10})
    stage.add(beacon)
    const runner = new T.Mesh(new T.SphereGeometry(.12), new T.MeshBasicMaterial({color:0xffdd00}))
    if (${follow}) stage.add(runner)
    const label = document.querySelector('output')
    let walk = false
    addEventListener('keydown', event => { if (event.code === 'KeyW') walk = true })
    addEventListener('keyup', event => { if (event.code === 'KeyW') walk = false })
    screen.domElement.addEventListener('click', () => {
      if (lens.position.z > -0.5) { label.value = 'Closer'; return }
      label.value = 'Beacon lit'
      beacon.material.color.setHex(0x00ffbb)
    })
    function render() {
      if (walk) lens.position.z = Math.max(-1, lens.position.z - .08)
      runner.position.set(0, 1.25, lens.position.z - 1.2)
      beacon.rotation.y += .02
      screen.render(stage,lens)
      requestAnimationFrame(render)
    }
    render()`
}
const chase = shell + '<script type="module">' + game(true) + '</script>'
const project = {
  'index.html': strToU8(shell + '<script type="module" src="./game.js"></script>'),
  'game.js': strToU8(game(false)),
  'vendor/three.module.min.js': await read('node_modules/three/build/three.module.min.js'),
  'vendor/three.core.min.js': await read('node_modules/three/build/three.core.min.js'),
  'vendor/THREE-LICENSE.txt': await read('node_modules/three/LICENSE'),
}
const zip = Buffer.from(zipSync(Object.fromEntries(Object.entries(project).map(([path, data]) => [title + '/' + path, data]))))

async function offlineSite() {
  const adapter = await buildAdapter()
  const files = { ...await buildAgentFiles(adapter), 'openvr-adapter.js': adapter }
  const bundle = await build({
    absWorkingDir: fileURLToPath(new URL('../', import.meta.url)), write: false, bundle: true, target: 'es2022',
    entryPoints: { library: 'library/app.js', 'port-worker': 'library/port-worker.js' },
    outdir: 'public', format: 'esm', define: { __OPENVR_LOCAL__: 'false', __OPENVR_HOST__: JSON.stringify('openvr.dev') },
  })
  for (const file of bundle.outputFiles) files[file.path.split('/').pop()] = file.contents
  for (const path of ['index.html', 'style.css', 'creator.css', 'assets/icon.svg', 'assets/space-grotesk.woff2', 'assets/inter.woff2']) {
    files[path] = await read('library/' + path)
  }
  return files
}

async function convert(browser) {
  const launcher = live ? null : await offlineSite()
  const context = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce' })
  const tab = await context.newPage(), errors = [], writes = []
  tab.setDefaultTimeout(20000)
  tab.on('pageerror', error => errors.push(error.message))
  let links = 0
  await context.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url())
    if (req.method() !== 'GET') {
      writes.push(url.pathname)
      return route.abort()
    }
    if (url.href === direct) {
      links++
      const headers = await req.allHeaders()
      assert.equal(headers.cookie, undefined)
      assert.equal(headers.referer, undefined)
      return route.fulfill({ body: zip, contentType: 'application/zip', headers: { 'access-control-allow-origin': origin } })
    }
    if (live && [origin, 'https://electrical.openvr.dev'].includes(url.origin)) return route.continue()
    if (url.origin === origin && launcher) {
      if (url.pathname === '/api/catalog') return route.fulfill({ json: { games: [{
        id: 'browser', title: 'Browser title', url: 'https://games.example/browser', webxr: false,
      }] } })
      const key = url.pathname.slice(1) || 'index.html'
      if (Object.hasOwn(launcher, key)) return route.fulfill({ body: Buffer.from(launcher[key]), contentType: mime.getType(key) })
    }
    errors.push('Unexpected request to ' + url.origin + url.pathname)
    return route.abort()
  })
  const button = name => tab.getByRole('button', { name, exact: true }).click()
  const heading = name => tab.getByRole('heading', { name, exact: true }).waitFor()
  const file = (name, buffer) => tab.locator('#port-file').setInputFiles({ name, buffer, mimeType: mime.getType(name) })
  const link = async url => {
    await tab.locator('#link').fill(url)
    await tab.locator('#link').press('Enter')
  }
  const convert = async () => {
    await heading('Set up VR')
    await button('Convert to VR')
    await tab.locator('#port-summary:visible, #port-failure:visible').waitFor()
  }
  const download = async expected => {
    await convert()
    assert.equal(await tab.locator('#port-title').innerText(), 'Ready for VR', await tab.locator('#port-failure').textContent())
    assert.match(await tab.locator('#port-summary').innerText(), expected)
    const [result] = await Promise.all([tab.waitForEvent('download'), button('Download ZIP')])
    const bytes = await readFile(await result.path())
    await button('Port another game')
    return bytes
  }
  try {
    await tab.goto(origin + '/#port', { waitUntil: 'domcontentloaded' })
    await heading('Port a game')
    assert.equal(await tab.locator('#signin').textContent(), 'Sign in')
    await link('https://games.example/play')
    assert.match(await tab.locator('#port-note').innerText(), /web page/)
    await link('https://' + 'a'.repeat(26) + '.play.openvr.dev/')
    assert.match(await tab.locator('#port-note').innerText(), /available play modes/)
    if (!live) {
      await link('https://games.example/browser')
      assert.match(await tab.locator('#port-note').innerText(), /browser game/)
    }
    await file('broken.zip', Buffer.from('truncated'))
    await tab.locator('#port-error').filter({ hasText: /isn’t a ZIP/ }).waitFor()
    for (const type of ['module', 'text/javascript']) {
      await file('missing.zip', Buffer.from(zipSync({
        'index.html': strToU8(`<script type="${type}" src="absent.js"></script>`),
      })))
      await convert()
      assert.match(await tab.locator('#port-failure').innerText(), /absent\.js/)
      await button('Choose another game')
    }
    await file('not-a-game.html', Buffer.from('<title>Info</title><script>window.ranGame = true</script>'))
    await convert()
    assert.match(await tab.locator('#port-failure').innerText(), /Three\.js/)
    assert.equal(await tab.evaluate(() => window.ranGame), undefined, 'untrusted source is only parsed')
    await button('Choose another game')

    await file('signal.zip', zip)
    const first = await download(new RegExp(title + '.*first-person'))
    await link(direct)
    const again = await download(new RegExp(title + '.*first-person'))
    assert.equal(links, 1)
    assert(first.equals(again), 'identical ZIPs from a file and a direct HTTPS link')
    await link(origin + '/openvr-three.zip')
    await convert()
    assert.match(await tab.locator('#port-failure').innerText(), /index\.html/)
    await button('Choose another game')
    await link(origin + '/openvr-starter.html')
    const starter = await download(/first-person/)
    assert(unzipSync(starter)['openvr-adapter.js'])
    await file('follow.html', Buffer.from(chase))
    await heading('Set up VR')
    await tab.getByRole('radio', { name: 'Third person' }).check()
    const third = await download(new RegExp(title + '.*third-person'))
    assert.deepEqual(writes, [], 'conversion and download never upload the game')
    assert.deepEqual(errors, [])
    console.log('Signed-out ' + (live ? 'live' : 'offline') + ' converter, rejected builds, ZIP, HTTPS link and HTML starter passed.')
    return { first, third }
  } finally { await context.close() }
}

async function play(browser, bytes, mode) {
  const files = unzipSync(bytes)
  assert(files['openvr-adapter.js'] && files['index.html'])
  const tab = await browser.newPage({ viewport: { width: 960, height: 600 }, serviceWorkers: 'block' })
  const errors = []
  tab.setDefaultTimeout(18000)
  tab.on('pageerror', error => errors.push(error.message))
  await tab.route('**/*', route => {
    const url = new URL(route.request().url()), path = url.pathname.slice('/game/'.length) || 'index.html'
    if (url.origin === 'https://player.example' && url.pathname.startsWith('/game/') && Object.hasOwn(files, path)) {
      return route.fulfill({ body: Buffer.from(files[path]), contentType: mime.getType(path) })
    }
    errors.push('Unexpected file request ' + url.href)
    return route.abort()
  })
  await tab.addInitScript(iwer.toString())
  await tab.addInitScript(() => {
    delete Navigator.prototype.xr
    const device = window.device = new IWER.XRDevice(IWER.metaQuest3, { stereoEnabled: true })
    device.installRuntime()
    device.primaryInputMode = 'controller'
    device.position.set(0, 1.6, 0)
    const start = navigator.xr.requestSession
    navigator.xr.requestSession = async function (...args) {
      return window.session = await start.apply(this, args)
    }
    window.framesXR = async n => { for (let i = 0; i < n; i++) await new Promise(done => session.requestAnimationFrame(done)) }
    window.eyes = async ([r, g, b]) => {
      await framesXR(3)
      return new Promise(done => session.requestAnimationFrame(() => {
        const canvas = document.querySelector('canvas'), gl = canvas.getContext('webgl2')
        const { width, height } = canvas, data = new Uint8Array(width * height * 4)
        const initial = gl.getParameter(gl.FRAMEBUFFER_BINDING)
        gl.bindFramebuffer(gl.FRAMEBUFFER, null)
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data)
        gl.bindFramebuffer(gl.FRAMEBUFFER, initial)
        const eyes = [{ n: 0, x: 0 }, { n: 0, x: 0 }]
        for (let i = 0; i < data.length; i += 4) {
          if (Math.abs(data[i] - r) > 10 || Math.abs(data[i+1] - g) > 10 || Math.abs(data[i+2] - b) > 10) continue
          const x = i / 4 % width, eye = eyes[Number(x >= width / 2)]
          eye.n++
          eye.x += x % (width / 2)
        }
        done(eyes.map(({ n, x }) => ({ n, x: x / n / (width / 2) })))
      }))
    }
  })
  try {
    await tab.goto('https://player.example/game/')
    assert.equal(await tab.title(), title)
    const enter = tab.getByRole('button', { name: 'Enter VR' })
    await enter.waitFor()
    await tab.locator('canvas').click()
    assert.equal(await tab.locator('output').textContent(), 'Closer')
    await tab.keyboard.down('w')
    await tab.evaluate(async () => { for (let i=0; i<12; i++) await new Promise(requestAnimationFrame) })
    await tab.keyboard.up('w')
    await tab.locator('canvas').click()
    assert.equal(await tab.locator('output').textContent(), 'Beacon lit')
    await tab.reload()
    await enter.click()
    const exit = tab.getByRole('button', { name: 'Exit VR' })
    await exit.waitFor()
    const { initial, player, moved, win } = await tab.evaluate(async () => {
      const initial = await eyes([255,0,255])
      const player = await eyes([255,221,0])
      device.position.x = .35
      const moved = await eyes([255,0,255])
      device.position.x = 0
      device.controllers.left.updateAxes('thumbstick', 0, -1)
      await framesXR(14)
      device.controllers.left.updateAxes('thumbstick', 0, 0)
      device.controllers.right.updateButtonValue('trigger', 1)
      await framesXR(4)
      device.controllers.right.updateButtonValue('trigger', 0)
      return { initial, player, moved, win: await eyes([0,255,187]) }
    })
    if (mode === 'third-person') assert(player.every(eye => eye.n > 200), 'third-person player visible in both eyes')
    assert(initial.every(eye => eye.n > 200) && initial[0].x > initial[1].x, 'stereo parallax')
    assert(moved.every((eye, i) => eye.n > 200 && eye.x < initial[i].x - .01), 'tracking in both eyes')
    assert.equal(await tab.locator('output').textContent(), 'Beacon lit')
    assert(win.every(eye => eye.n > 200), 'both eyes show the win')
    await exit.click()
    await enter.waitFor()
    await enter.click()
    await exit.waitFor()
    await exit.click()
    assert.deepEqual(errors, [])
    console.log(title + ' ' + mode + ' completed by keyboard + mouse and Quest 3 emulation. Both eyes, head tracking, stick, trigger and re-entry passed.')
  } finally { await tab.close() }
}

const browser = await chromium.launch({ channel: 'chromium' })
try {
  const { first, third } = await convert(browser)
  await play(browser, first, 'first-person')
  await play(browser, third, 'third-person')
} finally { await browser.close() }
