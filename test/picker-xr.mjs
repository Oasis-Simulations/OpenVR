// Use the real built lobby and a stereo emulated Quest. Route external games
// to empty responses so the check never sends an input to a publisher.
import assert from 'node:assert/strict'
import { resolve, join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const live = process.argv.includes('--production'), local = process.argv.includes('--local')
const origin = live ? 'https://openvr.dev' : 'http://localhost:1234'
const root = local ? 'dist/local/public' : 'dist/openvr/public'
const snow = 'https://voxelmafia.github.io/Snowboard-Pro-XR/'
const browser = await chromium.launch({ channel: 'chromium' })
const errors = [], requests = []
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(15000)
  page.on('pageerror', error => { console.error(error); errors.push(error.message) })
  page.on('console', m => { if (m.type() === 'error') { console.error(m.text()); errors.push(m.text()) } })
  let unblockFonts
  const fontsReady = new Promise(resolve => { unblockFonts = resolve })
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    requests.push(url.href)
    if (url.href === snow) return route.fulfill({ status: 204 })
    if (url.origin !== origin) { errors.push(url.href); return route.abort() }
    if (url.pathname.endsWith('/condensed.woff2')) await fontsReady
    if (live) return route.continue()
    return route.fulfill({ path: resolve(root + (url.pathname === '/' ? '/index.html' : url.pathname)) })
  })
  await page.addInitScript({ path: 'node_modules/iwer/build/iwer.min.js' })
  await page.addInitScript(() => {
    delete Navigator.prototype.xr
    const device = window.device = new IWER.XRDevice(IWER.metaQuest3, { stereoEnabled: true })
    device.installRuntime()
    device.position.set(0, 1.6, 0)
    device.primaryInputMode = 'controller'
    const get = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      const gl = get.call(this, type, ...args)
      if (type === 'webgl2' && gl) window.gl = gl
      return gl
    }
    const proto = CanvasRenderingContext2D.prototype, text = proto.fillText, clear = proto.clearRect
    window.labels = []
    proto.fillText = function (label, ...args) {
      if (this.canvas.width === 1440) labels.push(label)
      return text.call(this, label, ...args)
    }
    proto.clearRect = function (...args) {
      if (this.canvas.width === 1440) window.labels = []
      return clear.apply(this, args)
    }
    const request = navigator.xr.requestSession.bind(navigator.xr)
    window.sessions = 0
    navigator.xr.requestSession = async (...args) => {
      if (window.deny) throw new DOMException('No', 'NotAllowedError')
      const session = window.session = await request(...args)
      window.sessions++
      session.addEventListener('end', () => { window.session = null })
      return session
    }
    window.after = async n => {
      for (let i = 0; i < n && window.session; i++) await new Promise(done => session.requestAnimationFrame(done))
    }
    window.sample = async capture => {
      const space = await session.requestReferenceSpace('viewer')
      return new Promise(done => session.requestAnimationFrame((time, frame) => {
        const layer = session.renderState.baseLayer
        const old = gl.getParameter(gl.FRAMEBUFFER_BINDING)
        gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer)
        const views = frame.getViewerPose(space).views.map(view => {
          const { x, y, width, height } = layer.getViewport(view)
          const pixels = new Uint8Array(width * height * 4)
          gl.readPixels(x, y, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
          if (capture) {
            const out = Object.assign(document.createElement('canvas'), { width, height })
            const ctx = out.getContext('2d')
            const data = ctx.createImageData(width, height), row = width * 4
            for (let i = 0; i < height; i++) data.data.set(pixels.subarray(i * row, (i + 1) * row), (height - 1 - i) * row)
            ctx.putImageData(data, 0, 0)
            return out.toDataURL('image/jpeg', .94)
          }
          const blue = []
          for (let i = 2; i < pixels.length; i += 4 * 103) blue.push(pixels[i])
          return blue
        })
        gl.bindFramebuffer(gl.FRAMEBUFFER, old)
        done(views)
      }))
    }
  })
  const enter = async () => {
    await page.locator('#enter-picker').click()
    await page.waitForFunction(() => !!window.session?.renderState.baseLayer)
    await page.evaluate(() => after(8))
  }
  const aim = async (x, y, yaw = 0) => page.evaluate(([x, y, yaw]) => {
    const hand = device.controllers.right
    hand.position.set(x, 1.6 + y, -.28)
    hand.quaternion.set(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2))
    return after(3)
  }, [x, y, yaw])
  const tap = async (button = 'trigger') => page.evaluate(async button => {
    device.controllers.right.updateButtonValue(button, 1)
    await after(4)
    device.controllers.right.updateButtonValue(button, 0)
  }, button)
  const point = async (x, y) => { await aim((x / 1440 - .5) * 2.02, -(y / 900 - .5) * 1.2625 - .055); await tap() }
  const switchGame = async x => page.evaluate(async x => {
    device.controllers.left.updateAxes('thumbstick', x, 0)
    await after(8)
    device.controllers.left.updateAxes('thumbstick', 0, 0)
    await after(4)
  }, x)
  const chosen = title => page.waitForFunction(t => document.querySelector('#selection').textContent === t, title)
  const ended = () => page.waitForFunction(() => !window.session && !document.querySelector('#enter-picker').disabled)
  const label = text => page.waitForFunction(t => labels.includes(t), text)
  await page.goto(origin + '/')
  await page.evaluate(() => { window.deny = true })
  await page.locator('#enter-picker').click()
  await page.locator('#vr-help').waitFor()
  await page.keyboard.press('Escape')
  assert(!requests.some(url => url.endsWith('/picker-xr.js')))
  await page.evaluate(() => { window.deny = false })
  await enter()
  const [l, r] = await page.evaluate(() => sample(false))
  for (const eye of [l, r]) assert(Math.max(...eye) - Math.min(...eye) > 100, 'blank eye')
  assert(l.reduce((n, v, i) => n + Math.abs(v - r[i]), 0) / l.length > 1, 'missing stereo depth')
  if (process.env.CAPTURE) {
    const [eye] = await page.evaluate(() => sample(true))
    await writeFile(join(process.env.CAPTURE, 'lobby-eye.jpg'), Buffer.from(eye.split(',')[1], 'base64'))
  }
  console.log('Permission fallback and stereo headset gallery passed.')

  await aim(.21, 0, -Math.PI / 4)
  await tap()
  await chosen('Snowboard Pro XR')
  await aim(0, 0)
  await tap()
  await chosen('OpenVR Tactical')
  await switchGame(-1)
  await chosen('VR Drones Racing')
  await aim(1.095, -.745)
  await tap()
  await chosen('OpenVR Tactical')
  await page.evaluate(async () => {
    device.primaryInputMode = 'hand'
    const hand = device.hands.right
    hand.position.set(1.095, 1.6 - .745, -.28)
    hand.quaternion.set(0, 0, 0, 1)
    await after(8)
    hand.updatePinchValue(1)
    await after(5)
    hand.updatePinchValue(0)
    await after(5)
    device.primaryInputMode = 'controller'
    await after(8)
  })
  await chosen('Snowboard Pro XR')
  await switchGame(-1)
  await chosen('OpenVR Tactical')
  console.log('Pointing at covers, stick wraparound, pinch and in-world arrows passed.')

  // A slow game must never disable navigation in the headset.
  const pendingFont = page.waitForRequest('**/condensed.woff2')
  await aim(-.45, -.745)
  await tap()
  await pendingFont
  await switchGame(1)
  await chosen('Snowboard Pro XR')
  unblockFonts()
  await page.evaluate(() => after(10))
  await switchGame(-1)
  await chosen('OpenVR Tactical')
  await aim(-.45, -.745)
  await tap()
  await label('GAMES')
  await point(635, 640)
  await label('GRIP')
  await tap('thumbstick')
  await label('PAUSED')
  await point(1346, 115)
  await page.evaluate(() => after(8))
  await switchGame(1)
  await chosen('Snowboard Pro XR')
  assert.equal(await page.evaluate(() => sessions), 1)
  console.log('Started Tactical, paused and returned to another game without leaving VR.')

  await aim(0, -1.12)
  await tap()
  await ended()
  await chosen('Snowboard Pro XR')
  assert(!requests.includes(snow))
  await enter()
  await aim(0, -.745)
  await Promise.all([page.waitForRequest(snow), tap()])
  await ended()
  assert.equal(requests.filter(url => url === snow).length, 1)
  if (!local) {
    await page.getByRole('button', { name: 'Select Cats vs. Dogs' }).click()
    await enter()
    await aim(-.47, -.745)
    await tap()
    await ended()
    await page.locator('#pair-code').waitFor()
    assert.equal(await page.locator('#url').inputValue(), 'https://opengame.io/@bloo/cats-vs-dogs')
    assert(!requests.some(url => url.includes('/api/pair')))
  }
  assert.deepEqual(errors, [])
  console.log('Exit, re-entry, retained selection and deliberate external browser handoff passed.')
} finally { await browser.close() }
