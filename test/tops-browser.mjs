import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { buildTops, serveTops } from '../scripts/tops.mjs'
import { SETTINGS_KEY } from '../games/tops/game.js'

const html = await buildTops()
const server = await serveTops(0, html)
const url = 'http://127.0.0.1:' + server.address().port + '/'
let browser
const errors = []
const phase = (page, state) => page.waitForSelector('body[data-phase="' + state + '"]')
const menu = (page, state) => page.waitForSelector('body[data-menu="' + state + '"]')
const item = (page, command) => page.locator('[data-do="' + command + '"]').first()
const press = (page, command) => item(page, command).click()
const saved = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), SETTINGS_KEY)
const waitFrames = (page, count = 4) =>
  page.evaluate(async (n) => {
    for (let i = 0; i < n; i++) await new Promise(requestAnimationFrame)
  }, count)

async function open(options = {}, init, slowLoad = false) {
  const page = await browser.newPage({ viewport: { width: 1120, height: 700 }, ...options })
  page.setDefaultTimeout(30000)
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 180)))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 180))
  })
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && r.url() !== url) errors.push('External request in the standalone game')
  })
  if (init) await page.addInitScript(init)
  if (slowLoad)
    await page.addInitScript(() => {
      // Keep font readiness pending to exercise the actual loading screen
      // for long enough to see it move, even on a warm file cache.
      if (sessionStorage.getItem('loadingTest')) return
      sessionStorage.setItem('loadingTest', 'complete')
      const fonts = document.fonts,
        load = fonts.load.bind(fonts)
      const ready = new Promise((resolve) => (window.releaseFonts = resolve))
      fonts.load = async (...args) => {
        const result = await load(...args)
        await ready
        return result
      }
    })
  await page.goto(url)
  if (slowLoad) {
    await page.waitForSelector('#load')
    assert.ok(await page.locator('#load').evaluate((el) => el.getAnimations({ subtree: true }).length >= 4))
    await movement(page, { x: 100, y: 170, width: 240, height: 445 })
    await page.evaluate(() => window.releaseFonts())
  }
  await page.waitForSelector('#arena[data-ready]')
  await phase(page, 'ready')
  await page.evaluate(() => document.fonts.ready)
  return page
}
async function layout(page) {
  const clipped = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('button')]
    const out = []
    for (const button of buttons) {
      const b = button.getBoundingClientRect()
      if (!b.width || button.closest('.inventory,.help,.dialog')) continue
      if (b.x < -0.5 || b.right > innerWidth + 0.5 || b.y < -0.5 || b.bottom > innerHeight + 0.5)
        out.push(button.dataset.do)
      const target = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)
      if (!button.contains(target)) out.push('covered ' + button.dataset.do)
    }
    return out
  })
  assert.deepEqual(clipped, [])
}

async function movement(page, clip) {
  const before = await page.screenshot({ clip })
  await page.waitForTimeout(560)
  const after = await page.screenshot({ clip })
  assert.ok(!before.equals(after), 'The scenery should still be moving')
}

async function desktop() {
  const p = await open(
    {},
    () => {
      window.decoded = []
      const decode = AudioContext.prototype.decodeAudioData
      AudioContext.prototype.decodeAudioData = function (...args) {
        return decode.apply(this, args).then((result) => {
          window.decoded.push(result.duration)
          return result
        })
      }
    },
    true,
  )
  assert.deepEqual(await p.locator('.titleRow h1').allTextContents(), ['Storm Pegasus', 'Dark Bull'])
  await layout(p)
  await movement(p, { x: 0, y: 112, width: 97, height: 349 })
  await press(p, 'cycle:0:1')
  await p.waitForFunction(() => document.querySelector('h1').textContent === 'Dark Bull')
  await press(p, 'cycle:0:-1')
  await press(p, 'warehouse:0')
  await menu(p, 'warehouse')
  await layout(p)
  await movement(p, { x: 5, y: 165, width: 123, height: 316 })
  await press(p, 'part:tip')
  await press(p, 'select:2')
  await press(p, 'upgrade')
  await p.waitForSelector('[aria-label="Upgrade Steel point"]')
  await press(p, 'part:wheel')
  await press(p, 'select:7')
  await press(p, 'part:paint')
  await press(p, 'paint:color:3')
  await press(p, 'paint:metal:2')
  await press(p, 'spread')
  await p.waitForSelector('[aria-label="Explode"]')
  await p.mouse.move(292, 342)
  await p.mouse.down()
  await p.mouse.move(358, 267, { steps: 5 })
  await p.mouse.up()
  await press(p, 'equip')
  await menu(p, '')
  assert.equal(await p.locator('.titleRow h1').first().textContent(), 'Siphon Pegasus')
  const before = await saved(p)
  assert.equal(before.garage.credits, 280)
  assert.equal(before.garage.players[0].ranks.tip[2], 2)
  assert.deepEqual(before.garage.players[0].kits[0], {
    core: 0,
    wheel: 7,
    track: 0,
    tip: 2,
    color: 3,
    metal: 2,
  })
  await press(p, 'warehouse:1')
  await press(p, 'upgrade')
  await press(p, 'back')
  await menu(p, '')
  assert.deepEqual(await saved(p), before)
  await p.reload()
  await p.waitForSelector('#arena[data-ready]')
  assert.equal(await p.locator('.titleRow h1').first().textContent(), 'Siphon Pegasus')
  await p.context().setOffline(true)
  await press(p, 'options')
  await press(p, 'level:0')
  await press(p, 'target:1')
  await press(p, 'back')
  await press(p, 'start')
  await phase(p, 'countdown')
  await p.waitForFunction(() => window.decoded.length === 3)
  await phase(p, 'armed')
  const pos = async () => {
    const t = await item(p, 'pull').boundingBox()
    return [t.x + t.width / 2, t.y + t.height / 2]
  }
  let [x, y] = await pos()
  await p.mouse.click(x, y)
  await p.waitForFunction(() => document.querySelector('#notice').textContent.includes('farther'))
  await p.mouse.move(x, y)
  await p.mouse.down()
  await p.waitForSelector('#power')
  for (let step = 1; step <= 9; step++) {
    await p.waitForTimeout(82)
    await p.mouse.move(x, y + step * 18)
  }
  await waitFrames(p)
  const rpm = async () => Number((await p.textContent('#power')).replaceAll(',', ''))
  const slow = await rpm()
  assert.ok(slow > 2000 && slow < 7100)
  await p.mouse.up()
  await phase(p, 'battle')
  await p.keyboard.press('Escape')
  await menu(p, 'pause')
  await press(p, 'retry')
  await phase(p, 'armed')
  ;[x, y] = await pos()
  await p.mouse.move(x, y)
  await p.mouse.down()
  await p.waitForTimeout(360)
  await p.mouse.move(x, y + 162)
  await p.waitForFunction(() => document.querySelector('#power')?.textContent !== '0')
  const fast = await rpm()
  assert.ok(fast > slow + 1400, 'Faster draw should add spin')
  await p.mouse.up()
  await phase(p, 'battle')
  await p.waitForSelector('.strike:enabled')
  await press(p, 'strike')
  await p.waitForFunction(() => document.querySelector('.strike small')?.textContent === 'Used')
  await phase(p, 'result')
  await layout(p)
  assert.equal((await saved(p)).garage.records.rounds, 1)
  assert.equal((await saved(p)).garage.records.bestRPM, fast)
  await press(p, 'warehouse:0')
  await menu(p, 'warehouse')
  await press(p, 'stock')
  await press(p, 'equip')
  await menu(p, '')
  assert.equal(await p.locator('h1').first().textContent(), 'Storm Pegasus')
  await p.close()
  console.log('Desktop, animated scenery, warehouse, audio, offline battle and measured rip speeds passed')
}

async function touch() {
  const p = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  for (const [width, height] of [
    [320, 568],
    [375, 667],
    [390, 844],
    [768, 1024],
    [844, 390],
    [1024, 768],
    [1536, 864],
    [390, 844],
  ]) {
    await p.setViewportSize({ width, height })
    await waitFrames(p)
    await layout(p)
  }
  const tap = (command) => item(p, command).tap()
  await tap('warehouse:1')
  await menu(p, 'warehouse')
  await layout(p)
  await tap('part:tip')
  await tap('select:1')
  for (const [width, height] of [
    [320, 568],
    [812, 375],
    [390, 844],
  ]) {
    await p.setViewportSize({ width, height })
    await waitFrames(p)
    await layout(p)
    assert.ok(
      await p.locator('.detail').evaluate((el) => {
        const rect = el.getBoundingClientRect()
        return rect.bottom <= document.querySelector('.upgrade').getBoundingClientRect().top + 1
      }),
    )
  }
  await tap('upgrade')
  await tap('equip')
  await menu(p, '')
  assert.equal((await saved(p)).garage.players[1].kits[1].tip, 1)
  await tap('options')
  await tap('mode:local')
  await tap('back')
  await tap('start')
  await phase(p, 'armed')
  const cdp = await p.context().newCDPSession(p)
  const touch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  const drag = async (cancel = false) => {
    const r = await item(p, 'pull').boundingBox()
    const x = r.x + r.width / 2,
      y = r.y + r.height / 2
    await touch('touchStart', { x, y, id: 1 })
    await p.waitForSelector('#power')
    await touch('touchMove', { x: x + 33, y: y + 68, id: 1 })
    await touch(cancel ? 'touchCancel' : 'touchEnd')
  }
  await drag(true)
  await p.waitForSelector('.target')
  await drag()
  await phase(p, 'handoff')
  assert.equal(await p.getAttribute('body', 'data-turn'), '1')
  await p.setViewportSize({ width: 844, height: 390 })
  await tap('start')
  await phase(p, 'armed')
  await drag()
  await phase(p, 'battle')
  assert.equal(await p.locator('.strike').count(), 0)
  await phase(p, 'result')
  assert.equal((await saved(p)).garage.records.rounds, 1)
  await p.close()
  console.log('Phone, tablet and desktop layouts, touch cancellation, rotation and local handoff passed')
}

async function gamepad() {
  const p = await open({}, () => {
    window.rumbles = []
    window.pad = {
      connected: true,
      index: 0,
      mapping: 'standard',
      axes: [0.04, -0.04, 0.01, 0.05],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false })),
      vibrationActuator: {
        playEffect(_type, options) {
          window.rumbles.push(options.strongMagnitude)
          return Promise.resolve()
        },
      },
    }
    Object.defineProperty(navigator, 'getGamepads', { value: () => [null, window.pad] })
  })
  await p.waitForSelector('[data-input=gamepad]')
  const button = async (i) => {
    await p.evaluate((i) => (window.pad.buttons[i].pressed = true), i)
    await waitFrames(p)
    await p.evaluate((i) => (window.pad.buttons[i].pressed = false), i)
    await waitFrames(p)
  }
  await button(0)
  await phase(p, 'armed')
  assert.equal(await p.locator('#power').count(), 0)
  await p.evaluate(() => (window.pad.axes[3] = 1))
  await p.waitForSelector('#power')
  await p.evaluate(() => (window.pad.axes[3] = 0))
  await phase(p, 'battle')
  await button(9)
  await menu(p, 'pause')
  assert.ok(await p.evaluate(() => window.rumbles.some((n) => n > 0.4)))
  await button(0)
  await menu(p, '')
  await button(9)
  await menu(p, 'pause')
  await press(p, 'retry')
  await phase(p, 'armed')
  // Gradually squeezing a real analog trigger should increase the dial
  // before release. A button-only implementation would miss this stroke.
  const trigger = async (amount) => {
    await p.evaluate((v) => (window.pad.buttons[7] = { value: v, pressed: v > 0.5 }), amount)
    await waitFrames(p)
  }
  await trigger(0.29)
  const weak = await p.locator('#power').textContent()
  await trigger(0.95)
  const strong = await p.locator('#power').textContent()
  assert.ok(Number(strong.replaceAll(',', '')) > Number(weak.replaceAll(',', '')))
  await trigger(0)
  await phase(p, 'battle')
  await p.evaluate(() => (window.pad.connected = false))
  await menu(p, 'pause')
  await press(p, 'quit')
  await phase(p, 'ready')
  await p.close()
  console.log('Gamepad dead zone, stick flick, analog trigger, vibration and disconnect pause passed')
}

async function keyboard() {
  const p = await open({ reducedMotion: 'reduce' })
  await p.keyboard.press('KeyM')
  await p.waitForSelector('[aria-label="Turn sound on"]')
  await press(p, 'options')
  await press(p, 'mode:solo')
  await press(p, 'back')
  await p.keyboard.press('Space')
  await phase(p, 'armed')
  await p.keyboard.down('Space')
  await p.waitForSelector('#power')
  await p.waitForTimeout(306)
  await p.keyboard.up('Space')
  await phase(p, 'battle')
  const supported = await p.evaluate(() => {
    const gl = document.querySelector('canvas').getContext('webgl2')
    window.gpu = gl.getExtension('WEBGL_lose_context')
    window.gpu?.loseContext()
    return !!window.gpu
  })
  if (supported) {
    await p.waitForSelector('#arena:not([data-ready])')
    await p.waitForTimeout(200)
    await p.evaluate(() => window.gpu.restoreContext())
    await p.waitForSelector('#arena[data-ready]')
    await menu(p, 'pause')
    await p.keyboard.press('Escape')
    await menu(p, '')
  }
  assert.equal(await p.locator('.board').count(), 1)
  await phase(p, 'result')
  const record = (await saved(p)).garage.records
  assert.ok(record.bestTime > 0 && record.bestRPM > 0)
  await p.close()
  console.log('Keyboard, mute, solo practice and WebGL context recovery passed')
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
    navigator.xr.requestSession = async (...args) => (window.session = await request(...args))
  }
  const p = await open({}, { content: iwer + '\n;(' + install.toString() + ')()' })
  const frames = () =>
    p.evaluate(async () => {
      for (let i = 0; i < 4; i++)
        await new Promise((resolve) => window.session.requestAnimationFrame(() => resolve()))
    })
  const move = async (x, y, z, hand = 'right') => {
    await p.evaluate(
      ([x, y, z, hand]) => {
        const controller = window.device.controllers[hand]
        controller.position.set(x, y, z)
        controller.quaternion.set(0, 0, 0, 1)
      },
      [x, y, z, hand],
    )
    await frames()
  }
  const set = async (code, value, hand = 'right') => {
    await p.evaluate(([k, v, h]) => window.device.controllers[h].updateButtonValue(k, v), [code, value, hand])
    await frames()
  }
  const button = async (k) => {
    await set(k, 1)
    await set(k, 0)
  }
  const aim = async (x, y) => {
    // Point the controller down -Z at an actual button on the world sign.
    await move(x, 1.64 - 0.645 + y, -0.34)
    await button('trigger')
  }
  await press(p, 'vr')
  await p.waitForFunction(() => window.session?.renderState.baseLayer)
  await p.waitForSelector('#hud', { state: 'hidden' })
  await aim(-0.288, 0.76)
  await menu(p, 'warehouse')
  await aim(0.517, 0.828)
  await aim(0.18, 0.67)
  await aim(0.367, 0.38)
  await aim(0.367, 0.211)
  await menu(p, '')
  const inventory = await saved(p)
  assert.equal(inventory.garage.players[0].kits[0].tip, 2)
  assert.equal(inventory.garage.players[0].ranks.tip[2], 2)
  assert.equal(inventory.garage.credits, 280)
  await button('a-button')
  await phase(p, 'armed')
  await move(-0.16, 1.31, -0.52, 'left')
  await set('squeeze', 1, 'left')
  await move(-0.11, 1.32, -0.53, 'left')
  await move(0.025, 1.29, -0.48)
  await set('trigger', 1)
  await p.waitForSelector('#power', { state: 'attached' })
  await move(0.102, 1.26, -0.402)
  await move(0.176, 1.27, -0.35)
  await set('trigger', 0)
  await set('squeeze', 0, 'left')
  await phase(p, 'battle')
  await button('b-button')
  await menu(p, 'pause')
  await aim(0, 0.612 + (0.545 - (239 + 135 + 55.5) / 1000) * 0.921)
  await phase(p, 'armed')
  await move(-0.03, 1.32, -0.47, 'left')
  await set('trigger', 1, 'left')
  await p.waitForSelector('#power', { state: 'attached' })
  await move(-0.132, 1.31, -0.421, 'left')
  await move(-0.187, 1.27, -0.37, 'left')
  await set('trigger', 0, 'left')
  await phase(p, 'battle')
  await button('b-button')
  await menu(p, 'pause')
  await p.evaluate(() => window.session.end())
  await p.waitForSelector('#hud', { state: 'visible' })
  await menu(p, 'pause')
  await press(p, 'quit')
  await phase(p, 'ready')
  await layout(p)
  await p.close()
  console.log(
    'Emulated stereo Quest, ray menu, upgrade, two-hand grip, left and right launches, pause and exit passed',
  )
}

try {
  browser = await chromium.launch()
  for (const check of [desktop, touch, gamepad, keyboard, headset]) {
    await check()
    assert.deepEqual(errors, [])
  }
} finally {
  await browser?.close()
  server.close()
}
