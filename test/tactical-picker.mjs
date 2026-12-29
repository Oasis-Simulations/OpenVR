// Exercise the embeddable Tactical entry against a live WebXR renderer.
// Serve everything from memory and keep the player's page and session open.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
      import { BoxGeometry, Mesh, MeshStandardMaterial, WebGLRenderer, PerspectiveCamera, Scene } from 'three'
      import { mountTactical } from './arena/picker.js'

      const renderer = new WebGLRenderer({ antialias: true })
      const lobby = new Scene(), camera = new PerspectiveCamera()
      // Warm the renderer's shared DFG texture before comparing resource counts.
      const box = new Mesh(new BoxGeometry(), new MeshStandardMaterial())
      box.position.set(0, 1.6, -2)
      lobby.add(box)
      renderer.xr.enabled = true
      renderer.xr.setReferenceSpaceType('local-floor')
      let game
      window.lobbyFrames = 0
      window.memory = () => ({ ...renderer.info.memory })
      window.play = async () => {
        game = await mountTactical({ renderer, onReturn: close })
      }
      function close() {
        game?.dispose()
        game = null
      }
      renderer.setAnimationLoop((time, frame) => {
        if (!frame) return
        if (game) game.frame(time, frame)
        else {
          renderer.render(lobby, camera)
          window.lobbyFrames++
        }
      })
      document.querySelector('#open').onclick = async () => {
        const session = window.session = await navigator.xr.requestSession('immersive-vr', { requiredFeatures: ['local-floor'] })
        session.addEventListener('end', close)
        await renderer.xr.setSession(session)
      }
    `,
  },
  bundle: true, write: false, format: 'iife',
})
const browser = await chromium.launch({ channel: 'chromium' })
const errors = []
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  await page.route('**/*', async route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/') return route.fulfill({ contentType: 'text/html', body:
      '<!doctype html><link rel="icon" href="data:,"><button id="open">Enter VR</button><script src="/test.js"></script>' })
    if (path === '/test.js') return route.fulfill({ contentType: 'text/javascript', body: bundle.outputFiles[0].text })
    if (/^\/tactical\/fonts\/(barlow|condensed)\.woff2$/.test(path)) return route.fulfill({
      contentType: 'font/woff2', body: await readFile(path.replace('/tactical/', 'arena/')),
    })
    errors.push(path)
    return route.abort()
  })
  await page.addInitScript({ path: 'node_modules/iwer/build/iwer.min.js' })
  await page.addInitScript(() => {
    delete Navigator.prototype.xr
    const device = window.device = new IWER.XRDevice(IWER.metaQuest3, { stereoEnabled: true })
    device.installRuntime()
    device.position.set(0, 1.6, 0)
    device.primaryInputMode = 'controller'
    const ctx = CanvasRenderingContext2D.prototype
    const { clearRect, fillText } = ctx
    window.labels = []
    ctx.clearRect = function (...args) {
      if (this.canvas.width === 1440) window.labels = []
      return clearRect.apply(this, args)
    }
    ctx.fillText = function (...args) {
      if (this.canvas.width === 1440) window.labels.push(args[0])
      return fillText.apply(this, args)
    }
    window.sounds = []
    window.AudioContext = class extends AudioContext { constructor() { super(); sounds.push(this) } }
  })
  await page.goto('http://localhost/')
  await page.locator('#open').click()
  await page.waitForFunction(() => lobbyFrames > 3)
  const start = await page.evaluate(() => memory())

  const aim = (x, y) => page.evaluate(([x, y]) => {
    const hand = device.controllers.right
    const dx = (x / 1440 - .5) * 2.02, dy = -(y / 900 - .5) * 1.2625 - .055
    const { x: ax, y: ay, z: az } = device.position
    if (window.turned) {
      hand.position.set(ax - .3, ay + dy, az - dx)
      hand.quaternion.set(0, Math.SQRT1_2, 0, Math.SQRT1_2)
    } else {
      hand.position.set(ax + dx, ay + dy, az - .3)
      hand.quaternion.set(0, 0, 0, 1)
    }
  }, [x, y])
  const press = (id, value) => page.evaluate(async ([id, value]) => {
    device.controllers.right.updateButtonValue(id, value)
    for (let i = 0; i < 4; i++) await new Promise(resolve => session.requestAnimationFrame(resolve))
  }, [id, value])
  const click = async id => { await press(id, 1); await press(id, 0) }
  const wait = name => page.waitForFunction(name => labels.includes(name), name)
  for (const round of [1, 2]) {
    if (round === 2) await page.evaluate(() => {
      // A person may have turned to a different cover and walked around.
      window.turned = true
      device.position.set(-.8, 1.6, .6)
      device.quaternion.set(0, Math.SQRT1_2, 0, Math.SQRT1_2)
    })
    await aim(635, 640)
    await press('trigger', 1)
    await page.evaluate(() => play())
    await press('trigger', 0)
    await wait('GAMES')
    await wait('START MATCH')
    await click('trigger')
    await wait('GRIP')
    assert(!await page.evaluate(() => labels.includes('DEATHMATCH')))
    await click('trigger')
    assert(!await page.evaluate(() => labels.includes('30')), 'firing did not consume ammunition')
    await click('thumbstick')
    await wait('PAUSED')
    const before = await page.evaluate(() => lobbyFrames)
    await aim(1346, 115)
    await click('trigger')
    await page.waitForFunction(n => lobbyFrames >= n + 3, before)
    assert.equal(await page.evaluate(() => sounds.at(-1).state), 'closed')
    assert.deepEqual(await page.evaluate(() => memory()), start)
    console.log('Tactical round ' + round + ' started, shot, paused, returned to the picker and released its resources.')
  }
  await page.evaluate(() => play())
  await wait('GAMES')
  await page.evaluate(() => session.end())
  await page.waitForFunction(() => sounds.length === 3 && sounds.every(sound => sound.state === 'closed'))
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
