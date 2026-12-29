import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'

const url = process.argv[2] ?? new URL('../dist/tactical/index.html', import.meta.url).href
const browser = await chromium.launch()
const errors = []
async function pageForTest(xr = false) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(10000)
  page.on('pageerror', err => { errors.push(err.message); console.error(err) })
  page.on('console', m => { if (m.type() === 'error') { errors.push(m.text()); console.error(m.text()) } })
  // Watch actual labels painted onto the HUD. No game state or debug API is exposed by the build.
  await page.addInitScript(() => {
    window.labels = []
    const proto = CanvasRenderingContext2D.prototype
    const clear = proto.clearRect, print = proto.fillText
    proto.clearRect = function (...args) {
      if (this.canvas.id === 'overlay') window.labels = []
      clear.apply(this, args)
    }
    proto.fillText = function (...args) {
      if (this.canvas.id === 'overlay') window.labels.push(String(args[0]))
      print.apply(this, args)
    }
  })
  if (xr) {
    await page.addInitScript({ path: fileURLToPath(new URL('../node_modules/iwer/build/iwer.min.js', import.meta.url)) })
    await page.addInitScript(() => {
      delete Navigator.prototype.xr
      const device = new IWER.XRDevice(IWER.metaQuest3, { stereoEnabled: true })
      device.installRuntime()
      device.position.set(0, 1.6, 0)
      device.primaryInputMode = 'controller'
      window.device = device
      const request = navigator.xr.requestSession.bind(navigator.xr)
      navigator.xr.requestSession = async (...args) => {
        const session = window.session = await request(...args)
        // Drive time from XR frames, independent of software GPU throughput.
        let tick = performance.now(), prev
        const raf = session.requestAnimationFrame.bind(session)
        session.requestAnimationFrame = fn => raf((time, frame) => {
          if (prev !== time) { tick += 25; prev = time }
          fn(tick, frame)
        })
        return session
      }
    })
  }
  await page.goto(url)
  await page.getByRole('button', { name: 'Start match' }).waitFor()
  return page
}

const waitLabel = async (page, label) => {
  try { await page.waitForFunction(value => labels.includes(value), label) }
  catch (e) { console.error('Waiting for', label, await page.evaluate(() => labels)); throw e }
}
const click = (p, name) => p.getByRole('button', { name, exact: true }).click()
const screenshot = (p, name) => process.env.CAPTURE ? p.screenshot({ path: process.env.CAPTURE + '/' + name + '.png' }) : null

try {
  const p = await pageForTest()
  await screenshot(p, 'welcome')
  await click(p, 'Controls')
  await waitLabel(p, 'Gamepad')
  await p.keyboard.press('h')
  await p.keyboard.press('b')
  await click(p, 'Vandal')
  await click(p, 'Deagle')
  await click(p, 'Umbra')
  await waitLabel(p, 'EVIL EYE')
  await screenshot(p, 'armory')
  await click(p, 'Start match')
  await waitLabel(p, 'DEAGLE')
  await p.keyboard.press('q')
  await waitLabel(p, 'BLINDED')
  await screenshot(p, 'eye')
  await p.mouse.move(720, 450)
  await p.mouse.down({ button: 'right' })
  await p.mouse.down()
  await waitLabel(p, '5')
  await p.mouse.up()
  await p.mouse.up({ button: 'right' })
  await p.keyboard.press('r')
  await waitLabel(p, 'RELOADING')
  await p.keyboard.press('1')
  await waitLabel(p, 'VANDAL')
  await p.keyboard.press('b')
  await click(p, 'Cinder')
  await click(p, 'Resume')
  await p.keyboard.press('e')
  await p.keyboard.press('q')
  await p.keyboard.press('c')
  await waitLabel(p, '10')
  await p.waitForTimeout(480)
  await screenshot(p, 'fire')
  await p.keyboard.press('b')
  await click(p, 'Phantom')
  await click(p, 'Resume')
  await waitLabel(p, 'PHANTOM')
  await p.close()
  console.log('Fresh desktop session, armory, loadouts, shooting, reload and abilities passed.')

  const q = await pageForTest(true)
  const frames = n => q.evaluate(async count => {
    for (let i = 0; i < count; i++) await new Promise(r => session.requestAnimationFrame(r))
  }, n)
  const button = async (hand, name, duration = 4) => {
    const press = value => q.evaluate(([h, id, v]) => device.controllers[h].updateButtonValue(id, v), [hand, name, value])
    await press(1)
    await frames(duration)
    await press(0)
    await frames(4)
  }
  const point = async (x, y) => {
    // An identity pose points down -Z. Convert a HUD coordinate into the 2.02m panel.
    await q.evaluate(([x, y]) => {
      const right = device.controllers.right
      right.position.set((x / 1440 - .5) * 2.02, 1.6 - (y / 900 - .5) * 1.2625 - .055, -.3)
      right.quaternion.set(0, 0, 0, 1)
    }, [x, y])
    await frames(4)
  }
  await screenshot(q, 'headset')
  for (const mode of ['Enter VR', 'In my room']) {
    await click(q, mode)
    await q.waitForFunction(() => window.session?.renderState.baseLayer && labels.includes('EXIT XR'))
    if (mode === 'In my room') {
      await q.evaluate(() => {
        const hand = device.controllers.right
        hand.position.set(-.72, 1.3, -.23)
        hand.quaternion.set(-Math.sin(.27), 0, 0, Math.cos(.27))
      })
      await button('left', 'x-button')
      await waitLabel(q, 'Spawn marked')
    }
    await point(635, 640)
    await button('right', 'trigger')
    await waitLabel(q, 'GRIP')
    assert.ok(await q.evaluate(() => !labels.includes('DEATHMATCH')), 'menu selection failed')
    await button('right', 'a-button')
    await waitLabel(q, '5')
    await button('right', 'b-button')
    await waitLabel(q, '8')
    await button('right', 'squeeze')
    await waitLabel(q, '10')
    await button('right', 'trigger')
    assert.ok(await q.evaluate(() => !labels.includes('30')), 'trigger did not consume ammunition')
    await button('left', 'x-button')
    await waitLabel(q, 'RELOADING')
    await button('left', 'y-button')
    await waitLabel(q, 'BUY MENU')
    await point(295, 485)
    await button('right', 'trigger')
    await waitLabel(q, 'EVIL EYE')
    await point(685, 416)
    await button('right', 'trigger')
    await button('left', 'y-button')
    await waitLabel(q, 'VANDAL')
    await button('right', 'a-button')
    await waitLabel(q, '7')
    await button('right', 'thumbstick')
    await waitLabel(q, 'PAUSED')
    await q.evaluate(() => session.end())
    await q.getByRole('button', { name: 'Start match' }).waitFor()
    await q.evaluate(() => { window.session = null })
    console.log('Emulated Quest 3 passed', mode)
  }
  // Start with a fresh kit so the two hand gestures have independent timers.
  await click(q, 'In my room')
  await q.waitForFunction(() => window.session?.renderState.baseLayer && labels.includes('EXIT XR'))
  await point(635, 640)
  await button('right', 'trigger')
  await waitLabel(q, 'Flash  Ready       Eye  Ready')
  await q.evaluate(async () => {
    device.primaryInputMode = 'hand'
    const hand = device.hands.left
    window.pose = (poseId, z) => {
      hand.poseId = poseId
      hand.setPin({anchor:'wrist', target:[-.2, 1.4, z], wristRotation:[Math.SQRT1_2, 0, 0, Math.SQRT1_2]})
    }
    pose('open', -.51)
  })
  await frames(23)
  await waitLabel(q, 'Flash  Ready       Eye  7s')
  await q.evaluate(() => pose('pinch-middle', -.3))
  await frames(7)
  await q.evaluate(async () => {
    for (const z of [-.31, -.39, -.48, -.55]) {
      pose('open', z)
      await new Promise(resolve => session.requestAnimationFrame(resolve))
    }
  })
  await frames(4)
  await waitLabel(q, 'Flash  5s       Eye  7s')
  await q.evaluate(() => session.end())
  console.log('Emulated Quest 3 tracked palm, snap and throw passed.')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
