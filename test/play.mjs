import assert from 'node:assert/strict'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { play } from '../scripts/play.mjs'
import { launchGame } from '../scripts/game-host.mjs'

// Exercise the real tab capture, WebRTC and stereo pipeline without an external game.
const fixture = `<!doctype html><body style="margin:0"><script type=module>
import * as T from '/three.module.js'
const scene = new T.Scene(), camera = new T.PerspectiveCamera(60, innerWidth / innerHeight, .01, 100)
const renderer = new T.WebGLRenderer()
renderer.setSize(innerWidth, innerHeight)
addEventListener('resize', () => renderer.setSize(innerWidth, innerHeight))
document.body.append(renderer.domElement)
window.moves = []
window.triggers = 0
addEventListener('keydown', e => moves.push(e.code + ' down'))
addEventListener('keyup', e => moves.push(e.code + ' up'))
addEventListener('click', () => { window.triggers++ })
scene.background = new T.Color(0x113355)
const tile = new T.Mesh(new T.PlaneGeometry(.08, .5), new T.MeshBasicMaterial({ color: 0xff3010 }))
tile.position.z = -.5
scene.add(tile)
renderer.setAnimationLoop(time => { tile.rotation.z = .03 * Math.sin(time / 500); renderer.render(scene, camera) })
</script>`
let hostPage, closed = false
const server = await play({
  port: 0, validate: async () => 'https://game.test/',
  start: (url, offer, done) => launchGame(url, offer, () => { closed = true; done() }, async page => {
    hostPage = page
    await page.route('**/*', route => {
      const { hostname, pathname } = new URL(route.request().url())
      if (hostname === 'game.test') return route.fulfill({
        contentType: 'text/html', body: '<iframe style="position:absolute;left:160px;top:90px;border:0;width:960px;height:540px" src="https://embedded.test/"></iframe>',
      })
      if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: fixture })
      if (!['/three.core.js', '/three.module.js'].includes(pathname)) return route.abort()
      return route.fulfill({ path: join(import.meta.dirname, '../node_modules/three/build', pathname), contentType: 'text/javascript' })
    })
  }),
})
const url = 'http://localhost:' + server.address().port
const browser = await chromium.launch({ channel: 'chromium' })
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', error => { errors.push(error.message); console.error(error) })
  page.on('console', msg => { if (msg.type() === 'error') console.error('receiver', msg.text()) })
  await page.addInitScript({ path: join(import.meta.dirname, '../node_modules/iwer/build/iwer.min.js') })
  await page.addInitScript(() => {
    delete Navigator.prototype.xr
    window.device = new IWER.XRDevice(IWER.metaQuest3, { stereoEnabled: true })
    device.installRuntime()
    device.position.set(0, 1.6, 0)
    device.primaryInputMode = 'controller'
    const request = navigator.xr.requestSession.bind(navigator.xr)
    navigator.xr.requestSession = async (...args) => window.session = await request(...args)
    const context = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      const gl = context.call(this, type, ...args)
      if (type === 'webgl2') window.gl = gl
      return gl
    }
  })
  await page.goto(url)
  assert.equal((await fetch(url + '/connect', { method: 'POST' })).status, 403)
  assert.equal(await page.locator('#url').inputValue(), '')
  await page.locator('#url').fill('https://game.test/')
  await page.locator('#play').click()
  try {
    await page.waitForFunction(() => !document.querySelector('#enter').disabled, null, { timeout: 20000 })
    await page.getByText(/camera detected/).waitFor()
  } catch (error) {
    console.error('Launcher status:', await page.locator('#status').innerText())
    throw error
  }
  await page.waitForFunction(() => document.getElementById('game').videoHeight === 720)
  assert.deepEqual(await page.evaluate(() => {
    const video = document.getElementById('game')
    return [video.videoWidth, video.videoHeight, video.srcObject.getAudioTracks().length]
  }), [1280, 720, 1])
  const game = hostPage.frame({ url: 'https://embedded.test/' })
  assert.equal(await game.evaluate(() => innerWidth), 960)
  await page.locator('#enter').click()
  await page.waitForFunction(() => window.session?.renderState?.baseLayer)
  await page.evaluate(async () => {
    const right = device.controllers.right
    right.position.set(2, 1.6, -0.1)
    right.quaternion.set(0, 0, 0, 1)
    right.updateButtonValue('trigger', 1)
    const step = () => new Promise(resolve => session.requestAnimationFrame(resolve))
    for (let i = 0; i < 4; i++) await step()
    right.updateButtonValue('trigger', 0)
    for (let i = 0; i < 4; i++) await step()
    right.position.set(0, 1.6, -0.1)
    right.updateButtonValue('trigger', 1)
  })
  await hostPage.waitForFunction(() => document.activeElement.tagName === 'IFRAME', null, { timeout: 4000 })
  await page.evaluate(() => device.controllers.left.updateAxes('thumbstick', 0, -1))
  await game.waitForFunction(() => moves.includes('KeyW down'), null, { timeout: 5000 })
  await page.evaluate(() => {
    const right = device.controllers.right
    right.updateButtonValue('trigger', 0)
    device.controllers.left.updateAxes('thumbstick', 0, 0)
    right.updateButtonValue('thumbstick', 1)
  })
  await game.waitForFunction(() => __openVR.status().rendered > 4, null, { timeout: 6000 })
  assert.deepEqual(await game.evaluate(() => [moves, triggers]), [['KeyW down', 'KeyW up'], 1])
  await page.evaluate(() => device.controllers.right.updateButtonValue('thumbstick', 0))
  // Inspect each emulated eye's pixels, after WebRTC decode and the headset shader.
  const readEyes = () => page.evaluate(async () => {
    const space = await session.requestReferenceSpace('local')
    return new Promise(resolve => session.requestAnimationFrame((_, frame) => {
      const layer = session.renderState.baseLayer
      gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer)
      resolve(frame.getViewerPose(space).views.map(view => {
        const { x, y, width, height } = layer.getViewport(view)
        const pixels = new Uint8Array(width * 4)
        gl.readPixels(x, y + Math.floor(height / 2), width, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
        let n = 0, sum = 0
        for (let i = 0; i < width; i++) if (pixels[i * 4] > 160 && pixels[i * 4 + 1] < 110) {
          n++; sum += (i + 0.5) / width
        }
        return n ? sum / n : 0
      }))
    }))
  })
  async function expectEyes(condition) {
    let values
    for (let i = 0; i < 40; i++) {
      values = await readEyes()
      if (condition(...values)) return values
      await page.waitForTimeout(50)
    }
    assert.fail('Unexpected Quest eye image centers ' + JSON.stringify(values))
  }
  assert.equal(await game.evaluate(() => innerWidth), 1280)
  const centered = await expectEyes((l, r) => l > 0.51 && r > 0 && r < 0.49)
  await page.evaluate(() => device.position.x = 0.12)
  const moved = await expectEyes((l, r) => l < 0.48 && l > r && r > 0)
  console.log('Decoded Quest eye centers before and after movement', centered, moved)
  // A headset may present fresh frames while its quality counter stalls and
  // the tiny sync word is unreadable. Keep the actual video and eye pixels intact.
  await page.evaluate(() => {
    document.getElementById('game').getVideoPlaybackQuality = () => ({ totalVideoFrames: 1000000 })
    const read = CanvasRenderingContext2D.prototype.getImageData
    CanvasRenderingContext2D.prototype.getImageData = function (...args) {
      if (this.canvas.width === 16 && this.canvas.height === 1) return new ImageData(16, 1)
      return read.apply(this, args)
    }
  })
  const disparity = (l, r) => l > 0.53 && r > 0 && r < 0.47
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.evaluate(() => device.controllers.right.updateButtonValue('thumbstick', 1))
    await game.waitForFunction(() => !__openVR.status().stereo && !__openVR.status().locked && innerWidth === 960, null, { timeout: 4000 })
    await page.evaluate(() => device.controllers.right.updateButtonValue('thumbstick', 0))
    if (attempt === 1) {
      // Only WebRTC decode statistics will advance during this Resume.
      await page.evaluate(() => { document.getElementById('game').requestVideoFrameCallback = () => 0 })
    }
    await game.evaluate(() => document.body.requestPointerLock())
    await game.waitForFunction(() => __openVR.status().locked && __openVR.status().stereo, null, { timeout: 5000 })
    const resumed = await expectEyes(disparity)
    if (attempt === 0) {
      await page.waitForTimeout(6500) // Past both the old timeout and the headset confirmation.
      assert.ok(await game.evaluate(() => __openVR.status().locked && __openVR.status().stereo))
      await expectEyes(disparity)
    }
    console.log('Resume with unreadable marker', attempt + 1, resumed)
  }
  // A genuinely frozen picture must not remain in the headset as live stereo.
  await page.evaluate(() => document.getElementById('game').pause())
  await expectEyes((l, r) => l === 0 && r === 0)
  await page.evaluate(() => session.end())
  await game.waitForFunction(() => !__openVR.status().locked && !__openVR.status().stereo, null, { timeout: 4000 })
  await game.waitForFunction(() => innerWidth === 960, null, { timeout: 3000 })
  await page.locator('#stop').click()
  await page.locator('#launch').waitFor()
  for (let i = 0; i < 60 && !closed; i++) await page.waitForTimeout(100)
  assert.ok(closed, 'game browser was not released')
  assert.deepEqual(errors, [])
  console.log('Game tab, WebRTC audio/video, Quest menu, movement, stereo views and shutdown passed.')
} finally {
  await browser.close()
  server.close()
}
