import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { buildRace, serveRace } from '../scripts/race.mjs'

const html = await buildRace()
const server = await serveRace(0, html)
const url = 'http://127.0.0.1:' + server.address().port + '/'
let browser
const errors = []

async function start(options = {}, init) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 620 }, ...options })
  page.setDefaultTimeout(15000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text().slice(0, 160))
  })
  // The standalone game should never need the network for an asset.
  page.on('request', (request) => {
    if (/^https?:/.test(request.url()) && request.url() !== url) errors.push('Unexpected external request')
  })
  if (init) await page.addInitScript(init)
  await page.goto(url)
  await page.waitForSelector('#field[data-ready]')
  await page.waitForSelector('body[data-phase=ready]')
  assert.equal(await page.textContent('#time'), '01:00')
  assert.equal(await page.textContent('#metres'), '100')
  assert.equal(await page.textContent('#alive'), '128')
  return page
}

const phase = (page, name) => page.waitForSelector('body[data-phase=' + name + ']')
const remaining = (page) => page.locator('#metres').evaluate((el) => Number(el.textContent))
const advanced = (page, metres) =>
  page.waitForFunction((limit) => Number(document.getElementById('metres').textContent) <= limit, metres, {
    polling: 35,
  })

async function restoreGraphics() {
  const page = await start()
  await page.keyboard.down('w')
  await advanced(page, 98)
  const supported = await page.evaluate(() => {
    const gl = document.getElementById('field').getContext('webgl2')
    window.contextControl = gl.getExtension('WEBGL_lose_context')
    window.contextControl?.loseContext()
    return Boolean(window.contextControl)
  })
  if (supported) {
    await page.waitForSelector('#field:not([data-ready])')
    await page.keyboard.up('w')
    const before = await remaining(page)
    await page.waitForTimeout(300)
    await page.evaluate(() => window.contextControl.restoreContext())
    await page.waitForSelector('#field[data-ready]')
    await page.waitForSelector('#overlay')
    assert.equal(await page.textContent('#headline'), 'Paused')
    assert.equal(await remaining(page), before)
    await page.click('#continue')
    await page.waitForSelector('#overlay', { state: 'hidden' })
    await page.keyboard.down('w')
    await advanced(page, before - 1)
    console.log('WebGL interruption, paused recovery and continued play passed')
  }
  await page.close()
}

async function keyboard() {
  const page = await start({ reducedMotion: 'reduce' }, () => {
    window.decoded = []
    const decode = AudioContext.prototype.decodeAudioData
    AudioContext.prototype.decodeAudioData = function (...args) {
      return decode.apply(this, args).then((buffer) => {
        window.decoded.push(buffer.duration)
        return buffer
      })
    }
  })
  await page.click('#controls')
  await page.waitForSelector('#overlay')
  assert.equal(await page.textContent('#headline'), 'Controls')
  await page.keyboard.press('Escape')
  await page.waitForSelector('#overlay', { state: 'hidden' })
  await page.keyboard.down('w')
  await advanced(page, 98)
  await page.keyboard.up('w')
  await page.waitForFunction(() => window.decoded.length === 2 && window.decoded.every((d) => d > 24))
  await page.keyboard.press('Escape')
  await page.waitForSelector('#overlay')
  assert.equal(await page.textContent('#headline'), 'Paused')
  await page.click('#continue')
  await phase(page, 'red')
  // A down/up pair can occur entirely in between two headset or browser frames.
  await page.evaluate(() => {
    for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { code: 'KeyA' }))
  })
  await phase(page, 'shot')
  await page.waitForSelector('#continue')
  assert.equal(await page.textContent('#reason'), 'You moved on red.')
  await page.click('#continue')
  await phase(page, 'ready')
  assert.equal(await remaining(page), 100)
  await page.close()
  console.log('Keyboard, audio, pause, quick red-light violation and immediate retry passed')
}

async function touch() {
  const page = await start({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const cdp = await page.context().newCDPSession(page)
  const touch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  const sticks = async () =>
    Promise.all(
      ['#move', '#look'].map(async (selector, id) => {
        const box = await page.locator(selector).boundingBox()
        assert.ok(box && box.width >= 84)
        return { id, x: box.x + box.width / 2, y: box.y + box.height / 2 }
      }),
    )
  const [left, right] = await sticks()
  await touch('touchStart', left)
  await touch('touchStart', left, right)
  await touch('touchMove', { ...left, y: left.y - 45 }, { ...right, x: right.x + 15 })
  await advanced(page, 98)
  assert.equal(await page.locator('.stick.engaged').count(), 2)
  await touch('touchCancel')
  await page.waitForSelector('.stick.engaged', { state: 'detached' })
  const before = await remaining(page)
  await page.setViewportSize({ width: 844, height: 390 })
  await phase(page, 'red')
  assert.equal(await remaining(page), before)
  const [move, look] = await sticks()
  await touch('touchStart', { ...look, x: look.x - 34 })
  await page.waitForTimeout(220)
  assert.equal(await page.getAttribute('body', 'data-phase'), 'red')
  await touch('touchEnd')
  await touch('touchStart', { ...move, y: move.y - 37 })
  await touch('touchEnd')
  await phase(page, 'shot')
  await page.tap('#continue')
  await phase(page, 'ready')
  await page.close()
  console.log('Two simultaneous touch sticks, cancellation, rotation, looking on red and retry passed')
}

async function gamepad() {
  const page = await start({}, () => {
    window.rumbles = []
    window.pad = {
      connected: true,
      mapping: 'standard',
      axes: [0.07, -0.05, 0, 0],
      buttons: Array.from({ length: 18 }, () => ({ pressed: false })),
      vibrationActuator: {
        playEffect(type, options) {
          window.rumbles.push(options.strongMagnitude)
          return Promise.resolve()
        },
      },
    }
    Object.defineProperty(navigator, 'getGamepads', { value: () => [null, window.pad] })
  })
  await page.waitForSelector('body[data-input=gamepad]')
  await page.waitForTimeout(220)
  assert.equal(await remaining(page), 100)
  await page.evaluate(() => {
    window.pad.axes = [0, -1, 0, 0]
  })
  await advanced(page, 98)
  await page.evaluate(() => {
    window.pad.buttons[9].pressed = true
  })
  await page.waitForSelector('#overlay')
  await page.evaluate(() => {
    window.pad.buttons[9].pressed = false
    window.pad.buttons[0].pressed = true
  })
  await page.waitForSelector('#overlay', { state: 'hidden' })
  const stopped = await remaining(page)
  await page.waitForTimeout(280)
  assert.equal(await remaining(page), stopped, 'held stick should need recentering after pause')
  await page.evaluate(() => {
    window.pad.buttons[0].pressed = false
    window.pad.axes[1] = -0.04
  })
  await page.waitForTimeout(150)
  await page.evaluate(() => {
    window.stops = 0
    const drive = () => {
      if (document.body.dataset.phase === 'red') window.stops++
      window.pad.axes[1] = document.body.dataset.phase === 'green' ? -1 : 0.04
    }
    new MutationObserver(drive).observe(document.body, { attributeFilter: ['data-phase'] })
    drive()
  })
  await page.waitForSelector('body:is([data-phase=won],[data-phase=timeout],[data-phase=shot])', {
    timeout: 100000,
  })
  await page.waitForSelector('#continue')
  assert.equal(await page.textContent('#headline'), 'You made it')
  assert.equal(await page.textContent('#score'), '100 m')
  assert.ok(await page.evaluate(() => window.stops >= 3 && window.rumbles.includes(0.42)))
  const elapsed = await page.textContent('#elapsed')
  await page.evaluate(() => {
    window.pad.buttons[0].pressed = true
  })
  await phase(page, 'ready')
  await page.close()
  console.log('Gamepad drift, pause, neutral lock, haptics and full 100 m race passed in ' + elapsed)
}

async function headset() {
  const iwer = await readFile('node_modules/iwer/build/iwer.min.js', 'utf8')
  function install() {
    delete Navigator.prototype.xr
    const device = new IWER.XRDevice(IWER.metaQuest3, { stereoEnabled: true })
    device.installRuntime()
    device.position.set(0, 1.64, 0)
    device.primaryInputMode = 'controller'
    window.device = device
    const request = navigator.xr.requestSession.bind(navigator.xr)
    navigator.xr.requestSession = async (...args) => (window.xrSession = await request(...args))
  }
  const page = await start({}, { content: iwer + '\n;(' + install.toString() + ')()' })
  await page.click('#vr')
  await page.waitForFunction(() => window.xrSession?.renderState.baseLayer)
  await page.waitForSelector('#hud', { state: 'hidden' })
  await page.evaluate(() => window.device.controllers.right.updateAxes('thumbstick', 1, 0))
  await page.waitForTimeout(280)
  await page.evaluate(() => {
    window.device.controllers.right.updateAxes('thumbstick', 0, 0)
    window.device.controllers.left.updateAxes('thumbstick', 0, -1)
  })
  await phase(page, 'green')
  await phase(page, 'warning')
  // A 30-degree snap turn covers about 19 m straight up the course during the first green.
  const distance = 100 - (await remaining(page))
  assert.ok(distance >= 18 && distance <= 20, 'Unexpected distance after snap turn: ' + distance)
  await phase(page, 'shot')
  await page.waitForTimeout(1250)
  await page.evaluate(() => {
    window.device.controllers.left.updateAxes('thumbstick', 0, 0)
    window.device.controllers.right.updateButtonValue('a-button', 1)
  })
  await phase(page, 'ready')
  await page.evaluate(() => window.xrSession.end())
  await page.waitForSelector('#hud')
  assert.equal(await remaining(page), 100)
  await page.close()
  console.log('Emulated Quest 3 stereo, snap turn, held stick on red, controller retry and XR exit passed')
}

try {
  browser = await chromium.launch()
  await restoreGraphics()
  await touch()
  await keyboard()
  await headset()
  await gamepad()
  assert.deepEqual(errors, [])
} finally {
  try {
    await browser?.close()
  } finally {
    server.close()
  }
}
