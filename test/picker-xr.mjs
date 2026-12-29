// Use the real built lobby and a stereo emulated Quest. Route external games
// to empty responses so the check never sends an input to a publisher.
import assert from 'node:assert/strict'
import { resolve, join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const live = process.argv.includes('--production'), local = process.argv.includes('--local')
const origin = live ? 'https://openvr.dev' : 'http://localhost:1234'
const root = local ? 'dist/local/public' : 'dist/openvr/public'
const destination = 'https://workshop.example/'
// Exercise more titles than can fit around one ring.
const catalog = { games: Array.from({ length: 11 }, (_, i) => ({
  id: 'workshop' + i, title: 'Workshop ' + i, url: i ? destination + i : destination, genre: 'Training', webxr: i !== 1,
  publisher: i ? 'Maker' : 'OpenVR', ...(i ? { handle: 'Maker' } : { handle: 'openvr', official: true }),
})) }
let target = destination
const browser = await chromium.launch({ channel: 'chromium' })
const errors = [], requests = []
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(15000)
  page.on('pageerror', error => { console.error(error); errors.push(error.message) })
  page.on('console', m => { if (m.type() === 'error') { console.error(m.text()); errors.push(m.text()) } })
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    requests.push(url.href)
    if (url.origin !== origin && route.request().isNavigationRequest() && route.request().frame() === page.mainFrame()) {
      return route.fulfill({ status: 204 })
    }
    if (live) return route.continue()
    if (url.pathname === (local ? '/catalog.json' : '/api/catalog')) return route.fulfill({ json: catalog })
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
  const switchGame = async x => page.evaluate(async x => {
    device.controllers.left.updateAxes('thumbstick', x, 0)
    await after(8)
    device.controllers.left.updateAxes('thumbstick', 0, 0)
    await after(4)
  }, x)
  const chosen = title => page.waitForFunction(t => document.querySelector('#selection').textContent === t, title)
  const ended = () => page.waitForFunction(() => !window.session && !document.querySelector('#enter-picker').disabled)
  await page.goto(origin + '/')
  await page.locator('.rail button[aria-current=true]').waitFor()
  const current = await page.locator('#selection').textContent()
  if (live) target = (await (await page.request.get(origin + '/api/catalog')).json()).games[0].url
  // The main button opens the game itself. It never starts VR on this site.
  assert(await page.locator('#next-step').isVisible(), 'headset hint')
  assert.equal(await page.locator('#start').innerText(), 'Play ' + current)
  await Promise.all([page.waitForRequest(target), page.locator('#start').click()])
  if (!live) {
    // The details do the same.
    await page.locator('#details').click()
    assert.equal(await page.locator('#detail-play').innerText(), 'Play ' + current)
    await Promise.all([page.waitForRequest(target), page.locator('#detail-play').click()])
  }
  assert.equal(await page.evaluate(() => sessions), 0)
  assert(!requests.some(url => url.endsWith('/picker-xr.js')))
  requests.length = 0
  console.log('Play opens the game without entering VR first.')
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

  if (!live) {
    // Select a side poster directly, then turn back to the original one.
    await aim(0, .09, -Math.PI / 4)
    await tap()
    await chosen('Workshop 1')
    await aim(0, .09)
    await tap()
    await chosen(current)
  }
  await switchGame(1)
  if (!live) {
    await chosen('Workshop 1')
    for (let i = 2; i <= 10; i++) {
      await switchGame(1)
      await chosen('Workshop ' + i)
    }
    await switchGame(1)
  } else if (await page.locator('.rail .tile button').count() > 1) await switchGame(-1)
  await chosen(current)
  await aim(0, -1.12)
  await tap()
  await ended()
  await enter()
  await aim(0, -.745)
  const opened = page.waitForRequest(target)
  await tap()
  // The headset says what comes next before the session ends.
  await page.evaluate(() => after(20))
  assert(await page.evaluate(() => !!window.session), 'time to read the notice')
  if (process.env.CAPTURE) {
    const [eye] = await page.evaluate(() => sample(true))
    await writeFile(join(process.env.CAPTURE, 'opening-eye.jpg'), Buffer.from(eye.split(',')[1], 'base64'))
  }
  await opened
  await ended()
  assert.equal(await page.evaluate(() => sessions), 2)
  assert.equal(requests.filter(url => url === target).length, 1)
  assert.deepEqual(errors, [])
  console.log('Quest selection, exit, re-entry and isolated game handoff passed.')
} finally { await browser.close() }
