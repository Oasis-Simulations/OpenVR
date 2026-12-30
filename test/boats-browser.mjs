import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { buildBoats, buildBoatsSite, serveBoats } from '../scripts/boats.mjs'
import { STORE } from '../games/boats/catalog.js'

const html = await buildBoats()
const server = await serveBoats(0, html)
const url = 'http://127.0.0.1:' + server.address().port + '/'
let browser
const errors = []
const action = (p, id) => p.locator('[data-action="' + id + '"]:visible').last()
const press = (p, id) => action(p, id).click()
const phase = (p, name) => p.waitForSelector('body[data-screen="' + name + '"]')
const modal = (p, name) => p.waitForSelector('body[data-overlay="' + name + '"]', { timeout: 120000 })
const saved = (p) => p.evaluate((key) => JSON.parse(localStorage.getItem(key)), STORE)
const frames = (p, n = 4) =>
  p.evaluate(async (n) => {
    for (let i = 0; i < n; i++) await new Promise(requestAnimationFrame)
  }, n)

async function open(options = {}, init) {
  const p = await browser.newPage({ viewport: { width: 1320, height: 810 }, ...options })
  p.setDefaultTimeout(20000)
  p.on('pageerror', (e) => errors.push(e.message.slice(0, 200)))
  p.on('console', (m) => {
    if (m.type() === 'error' || m.text().startsWith('Could not decode')) errors.push(m.text().slice(0, 200))
  })
  p.on('request', (request) => {
    if (/^https?:/.test(request.url()) && request.url() !== url) errors.push('Unexpected network request')
  })
  await p.addInitScript(() => {
    // Speed up the game clock for full laps without skipping the renderer,
    // input sampling, physics, sound cues or requestAnimationFrame callbacks.
    const raf = requestAnimationFrame.bind(window)
    window.timeScale = 1
    window.requestAnimationFrame = (fn) => raf((t) => fn(t * window.timeScale))
    window.buffers = []
    window.tracks = []
    const decode = AudioContext.prototype.decodeAudioData
    AudioContext.prototype.decodeAudioData = async function (...args) {
      const buffer = await decode.apply(this, args)
      window.buffers.push(buffer.duration)
      return buffer
    }
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.buffer?.duration > 60) window.tracks.push(this.buffer)
      return start.apply(this, args)
    }
  })
  if (init) await p.addInitScript(init)
  await p.goto(url)
  await phase(p, 'lobby')
  await p.waitForSelector('#load', { state: 'hidden' })
  return p
}

async function layout(p) {
  const errors = await p.evaluate(() => {
    const issues = []
    for (const el of document.querySelectorAll('button,input,a[href]')) {
      if (el.disabled || el.closest('[inert]') || el.closest('.scroll')) continue
      const b = el.getBoundingClientRect()
      if (!b.width || !b.height) continue
      const id = el.dataset.action ?? el.dataset.hold ?? el.id
      if (b.left < -0.5 || b.top < -0.5 || b.bottom > innerHeight + 0.5 || b.right > innerWidth + 0.5)
        issues.push('Clipped ' + id)
      if (!el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)))
        issues.push('Covered ' + id)
    }
    return issues
  })
  assert.deepEqual(
    errors,
    [],
    'Hit targets on ' +
      (await p.locator('body').getAttribute('data-screen')) +
      ' at ' +
      p.viewportSize().width +
      ' px: ' +
      errors.join(', '),
  )
}

async function jump(p, tap) {
  const remaining = await p.locator('.fuel b').evaluate((el) => parseInt(el.textContent))
  await tap()
  await p.waitForFunction(
    (litres) => parseInt(document.querySelector('.fuel b').textContent) <= litres - 14,
    remaining,
  )
}
async function launcher() {
  const p = await browser.newPage()
  const hosted = url + 'wake-rush/'
  const site = await buildBoatsSite()
  assert.ok(site.html.length < html.length / 5, 'Hosted HTML should leave large assets outside the launch path')
  const requests = []
  p.on('pageerror', (error) => errors.push(error.message.slice(0, 180)))
  await p.addInitScript(() => {
    window.decoded = 0
    const decode = AudioContext.prototype.decodeAudioData
    AudioContext.prototype.decodeAudioData = async function (...args) {
      const result = await decode.apply(this, args)
      window.decoded++
      return result
    }
  })
  await p.route(hosted + 'assets/*', (r) => {
    const file = r.request().url().slice(hosted.length)
    requests.push(file)
    const data = site.assets.get(file)
    assert.ok(data, 'Missing hosted asset ' + file)
    return r.fulfill({ contentType: file.endsWith('mp3') ? 'audio/mpeg' : 'image/webp', body: Buffer.from(data) })
  })
  await p.route(hosted, (r) => r.fulfill({ contentType: 'text/html', body: site.html }))
  await p.route(url, (r) => r.fulfill({ contentType: 'text/html', body: '<title>Simulations</title>' }))
  await p.goto(hosted)
  await phase(p, 'lobby')
  await p.waitForSelector('#load', { state: 'hidden' })
  const home = p.getByRole('link', { name: 'Back to simulations' })
  assert.equal(await home.getAttribute('href'), '/')
  for (const [width, height] of [
    [1280, 720],
    [844, 390],
    [390, 844],
    [320, 568],
  ]) {
    await p.setViewportSize({ width, height })
    await layout(p)
    const logo = await home.boundingBox()
    const tools = await p.locator('.tools').boundingBox()
    assert.ok(logo.x + logo.width <= tools.x, 'Link overlaps the toolbar at ' + width)
  }
  assert.ok(!requests.some((file) => file.endsWith('.mp3')), 'No audio downloads blocking the marina')
  await p.setViewportSize({ width: 1152, height: 648 })
  for (const track of [0, 1]) {
    await press(p, 'arena:' + track)
    await p.keyboard.down('KeyW')
    await phase(p, 'race')
    await p.waitForSelector('.coach.charged')
    await p.waitForFunction((track) => window.decoded === 12 + track, track)
    assert.equal(requests.filter((file) => file.endsWith('.mp3')).length, 12 + track)
    await p.keyboard.up('KeyW')
    await p.keyboard.press('Escape')
    await press(p, 'home')
    await phase(p, 'lobby')
  }
  assert.equal(requests.length, site.assets.size, 'Every hosted texture and recording requested once')
  await home.press('Enter')
  await p.waitForURL(url)
  assert.equal(await p.title(), 'Simulations')
  await p.close()
}
async function desktop() {
  const p = await open()
  await layout(p)
  assert.equal(await p.getByRole('link').count(), 0, 'Standalone copies have no launcher')
  const initial = await p.screenshot({ clip: { x: 150, y: 158, width: 550, height: 258 } })
  await p.waitForTimeout(390)
  assert.ok(!initial.equals(await p.screenshot({ clip: { x: 150, y: 158, width: 550, height: 258 } })))
  assert.equal(await p.locator('.selectBoat h1').textContent(), 'Vortex')
  await press(p, 'boat:1')
  await press(p, 'custom')
  await layout(p)
  await press(p, 'paint:2')
  await press(p, 'pattern:1')
  await p.locator('#raceNumber').fill('49')
  await press(p, 'engine:1')
  await press(p, 'fins:1')
  await press(p, 'tank:-1')
  await press(p, 'equip')
  const build = { id: 1, number: 49, paint: 2, pattern: 1, engine: 1, fins: 1, tank: 2 }
  assert.deepEqual((await saved(p)).builds[1], build)
  await press(p, 'custom')
  await press(p, 'reset')
  await p.keyboard.press('Escape')
  assert.deepEqual((await saved(p)).builds[1], build)
  await p.waitForFunction(() => window.buffers.length === 13)
  assert.equal(await p.evaluate(() => window.buffers.filter((t) => t > 90).length), 2)
  await press(p, 'arena:1')
  await press(p, 'laps:-1')
  await press(p, 'laps:-1')
  await press(p, 'opponents:-1')
  await press(p, 'difficulty:-1')
  await press(p, 'controls')
  await modal(p, 'controls')
  await p.keyboard.press('Escape')
  await press(p, 'settings')
  await layout(p)
  await press(p, 'assist:1')
  await press(p, 'units:1')
  await press(p, 'quality:1')
  await press(p, 'auto:1')
  await p.locator('#music').fill('75')
  await press(p, 'back')
  await p.reload()
  await phase(p, 'lobby')
  assert.equal(await p.locator('.arena.chosen b').textContent(), 'Neon Harbor')
  assert.deepEqual((await saved(p)).builds[1], build)
  assert.equal((await saved(p)).music, 75)
  await press(p, 'start')
  await phase(p, 'race')
  await layout(p)
  await p.keyboard.down('Space')
  await p.waitForSelector('.burn', { timeout: 40000 })
  assert.equal(await p.locator('.dial label').textContent(), 'km/h')
  await p.waitForFunction(() => parseInt(document.querySelector('.fuel b').textContent) < 120)
  assert.ok(Number(await p.locator('.speed').textContent()) > 60)
  await p.keyboard.up('Space')
  await frames(p, 2)
  await jump(p, () => p.keyboard.press('KeyE'))
  await p.keyboard.press('KeyC')
  assert.equal((await saved(p)).camera, 1)
  await p.keyboard.down('KeyQ')
  await frames(p, 3)
  await p.keyboard.up('KeyQ')
  await p.keyboard.press('Escape')
  await modal(p, 'pause')
  const time = await p.locator('.time').textContent()
  await frames(p)
  assert.equal(await p.locator('.time').textContent(), time)
  await press(p, 'settings')
  assert.equal((await saved(p)).quality, 1)
  await press(p, 'quality:-1')
  assert.equal((await saved(p)).quality, 0)
  await press(p, 'mute')
  assert.equal((await saved(p)).master, false)
  await press(p, 'back')
  await press(p, 'resume')
  await p.keyboard.press('KeyM')
  await p.keyboard.press('KeyR')
  assert.equal((await saved(p)).master, true)
  await p.waitForSelector('.callout:visible')
  // Simulate sustained long frames. Auto graphics should lower the drawing
  // buffer resolution while the DOM instruments keep their original size.
  const mapWidth = await p.locator('.radar').evaluate((el) => el.clientWidth)
  await p.evaluate(() => (window.timeScale = 7))
  await p.waitForFunction(() => {
    const canvas = document.querySelector('#view')
    return canvas.width < canvas.clientWidth * 0.8
  })
  assert.equal(await p.locator('.radar').evaluate((el) => el.clientWidth), mapWidth)
  await p.waitForSelector('.flagShot', { timeout: 120000 })
  await p.keyboard.press('Space')
  await modal(p, 'results')
  assert.equal(await p.locator('.result tbody tr').count(), 7)
  assert.equal(await p.locator('.result tr.me').count(), 1)
  assert.equal((await saved(p)).records['arena-1'].runs, 1)
  await press(p, 'restart')
  await p.keyboard.press('KeyP')
  await press(p, 'home')
  assert.equal(await p.locator('#view').evaluate((canvas) => canvas.width), p.viewportSize().width)
  await press(p, 'arena:0')
  await press(p, 'boat:-1')
  await press(p, 'start')
  await modal(p, 'results')
  assert.ok((await saved(p)).records['arena-0'].best > 30)
  assert.equal(await p.evaluate(() => new Set(window.tracks).size), 2)
  await press(p, 'home')
  await press(p, 'records')
  assert.equal(await p.locator('.records tbody tr').count(), 2)
  await press(p, 'back')
  await press(p, 'cup')
  await modal(p, 'cup')
  await press(p, 'round:0')
  assert.ok(await action(p, 'startCup').isDisabled())
  await press(p, 'round:0')
  await press(p, 'startCup')
  assert.equal(await p.locator('.timing small').textContent(), 'Round 1 / 2')
  await modal(p, 'results')
  assert.ok((await p.locator('.summaryTitle label').textContent()).includes('Neon Harbor'))
  await press(p, 'next')
  await modal(p, 'results')
  assert.ok((await p.locator('.summaryTitle label').textContent()).includes('Palm Bay'))
  assert.equal((await saved(p)).cups, 1)
  const score = await p.locator('.series tr.me td:last-child').textContent()
  assert.ok(Number(score) >= 12 && Number(score) <= 50)
  await press(p, 'home')
  await layout(p)
  await p.close()
  console.log(
    'Workshop, saved settings, audio decoding and playback, both arenas, pause, reset, finish and cup points passed',
  )
}

async function chart() {
  const p = await open()
  await press(p, 'builder')
  await phase(p, 'builder')
  await layout(p)
  const handle = p.locator('[data-handle="2"]')
  const before = await handle.boundingBox()
  const x = before.x + before.width / 2,
    y = before.y + before.height / 2
  await p.mouse.move(x, y)
  await p.mouse.down()
  await p.mouse.move(x + 26, y + 10, { steps: 4 })
  await p.mouse.up()
  assert.ok(Math.abs((await handle.boundingBox()).x - before.x) > 19)
  await press(p, 'undo')
  assert.ok(Math.abs((await handle.boundingBox()).x - before.x) < 0.5)
  await press(p, 'clear')
  assert.ok(await action(p, 'saveCourse').isDisabled())
  const svg = p.locator('.chart')
  const world = (points) =>
    svg.evaluate(
      (el, points) =>
        points.map(([x, z]) => {
          const p = new DOMPoint(x, z).matrixTransform(el.getScreenCTM())
          return [p.x, p.y]
        }),
      points,
    )
  const points = [
    [0, 148],
    [0, -187],
    [145, -319],
    [428, -319],
    [597, -158],
    [588, 183],
    [423, 354],
    [129, 340],
  ]
  for (const coords of await world(points)) await p.mouse.click(...coords)
  assert.ok(await action(p, 'saveCourse').isEnabled(), await p.locator('.mapInfo').textContent())
  await press(p, 'brush:2')
  await p.mouse.click(...(await world([[0, 148]]))[0])
  assert.ok(await action(p, 'trial').isDisabled())
  assert.ok(await p.locator('.problem').isVisible())
  await press(p, 'undo')
  await p.mouse.click(...(await world([[0, -34]]))[0])
  await press(p, 'brush:1')
  await p.mouse.click(...(await world([[276, -339]]))[0])
  await press(p, 'width:-1')
  await press(p, 'chop:1')
  await press(p, 'theme:1')
  await p.locator('#trackName').fill('Channel <A>')
  await press(p, 'trial')
  await phase(p, 'race')
  assert.equal(await p.locator('.timing small').textContent(), 'Test lap')
  await p.keyboard.press('Escape')
  await press(p, 'settings')
  await press(p, 'assist:1')
  await press(p, 'auto:1')
  await press(p, 'back')
  await press(p, 'home')
  await phase(p, 'builder')
  assert.equal(await p.locator('#trackName').inputValue(), 'Channel <A>')
  await p.evaluate(() => (window.timeScale = 7))
  await press(p, 'trial')
  await modal(p, 'results')
  assert.ok(await p.locator('.testResult').isVisible())
  assert.deepEqual((await saved(p)).records, {})
  assert.deepEqual((await saved(p)).courses, [])
  await p.evaluate(() => (window.timeScale = 1))
  await press(p, 'home')
  await phase(p, 'builder')
  assert.ok(await action(p, 'saveCourse').isEnabled(), await p.locator('.mapInfo').textContent())
  await press(p, 'saveCourse')
  await phase(p, 'lobby')
  await layout(p)
  assert.equal(await p.locator('.arena.chosen b').textContent(), 'Channel <A>')
  assert.equal(await p.locator('.arena.chosen b *').count(), 0)
  const profile = await saved(p),
    [custom] = profile.courses
  assert.equal(profile.venue, 2)
  assert.equal(custom.points.length, 8)
  assert.equal(custom.fuel.length, 1)
  assert.equal(custom.ramps.length, 1)
  assert.equal(custom.theme, 1)
  await p.reload()
  await phase(p, 'lobby')
  await press(p, 'library')
  await press(p, 'builder:2')
  await p.locator('#trackName').fill('Channel B')
  await press(p, 'reverse')
  await press(p, 'saveCourse')
  assert.equal((await saved(p)).courses.length, 1)
  await p.keyboard.down('KeyW')
  await phase(p, 'race')
  await p.waitForSelector('.coach.charged')
  await p.waitForFunction(() => Number(document.querySelector('.speed').textContent) > 25)
  await p.keyboard.down('ArrowLeft')
  await frames(p, 9)
  await p.keyboard.up('ArrowLeft')
  await p.keyboard.up('KeyW')
  await p.evaluate(() => window.dispatchEvent(new Event('blur')))
  await modal(p, 'pause')
  await press(p, 'home')
  await press(p, 'library')
  await press(p, 'delete:2')
  await press(p, 'remove:2')
  assert.equal((await saved(p)).courses.length, 0)
  assert.equal((await saved(p)).venue, 0)
  await p.close()
  console.log(
    'Drag, undo, invalid marker, test lap, pickups, reverse, custom race, automatic pause and deletion passed',
  )
}

async function mobile() {
  const p = await open({ hasTouch: true, viewport: { width: 390, height: 844 } })
  for (const [width, height] of [
    [390, 844],
    [360, 640],
    [820, 1180],
    [768, 1024],
    [1024, 768],
    [667, 375],
    [844, 390],
  ]) {
    await p.setViewportSize({ width, height })
    await frames(p, 2)
    await layout(p)
    for (const id of ['builder', 'custom', 'settings']) {
      await action(p, id).tap()
      await layout(p)
      await action(p, id === 'settings' ? 'back' : 'cancel').tap()
    }
  }
  await action(p, 'start').tap()
  await p.waitForSelector('.touchPanel')
  assert.match(await p.locator('.coach').textContent(), /yellow pedal/)
  await layout(p)
  const cdp = await p.context().newCDPSession(p)
  const buttons = async (ids, type = 'touchStart') => {
    const points = await p.evaluate(
      (ids) =>
        ids.map((id, i) => {
          const box = document.querySelector('[data-hold="' + id + '"]').getBoundingClientRect()
          return { id: i, x: box.x + box.width * 0.5, y: box.y + box.height * 0.5 }
        }),
      ids,
    )
    await cdp.send('Input.dispatchTouchEvent', { type: points.length ? type : 'touchEnd', touchPoints: points })
  }
  await buttons(['gas', 'boost'])
  await p.waitForSelector('.burn')
  await p.waitForSelector('.jumpReady')
  assert.equal(await p.locator('.press.held').count(), 2)
  await buttons([])
  await p.waitForSelector('.press.held', { state: 'hidden' })
  await frames(p, 2)
  await jump(p, () => p.locator('[data-hold="jump"]').tap())
  await buttons(['left', 'gas'])
  await p.waitForSelector('[data-hold="left"].held')
  await buttons(['right', 'boost'], 'touchMove')
  await p.waitForSelector('[data-hold="right"].held')
  await p.waitForSelector('.burn')
  assert.equal(await p.locator('.press.held').count(), 2)
  await buttons(['left', 'gas'], 'touchMove')
  await p.waitForSelector('[data-hold="gas"].held')
  await p.waitForSelector('[data-hold="left"].held')
  await p.waitForSelector('.burn', { state: 'hidden' })
  await buttons([])
  await p.waitForSelector('.press.held', { state: 'hidden' })
  await p.setViewportSize({ width: 390, height: 844 })
  await layout(p)
  await p.keyboard.press('KeyC')
  assert.ok(await p.locator('.touchPanel').isHidden())
  await action(p, 'camera').tap()
  await p.waitForSelector('.touchPanel')
  assert.equal((await saved(p)).camera, 2)
  await action(p, 'pause').tap()
  await layout(p)
  await p.close()
  console.log(
    'Portrait, landscape, tablet, simultaneous touch throttle, boost, jump and sliding between controls passed',
  )
}

async function gamepad() {
  const p = await open({}, () => {
    window.pad = {
      connected: true,
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
      axes: [0, 0, 0, 0],
    }
    navigator.getGamepads = () => [window.pad]
  })
  const set = async (i, value) => {
    await p.evaluate(
      ([i, value]) => {
        window.pad.buttons[i] = { value, pressed: value > 0.5 }
      },
      [i, value],
    )
    await frames(p, 3)
  }
  const tap = async (i) => {
    await set(i, 1)
    await set(i, 0)
  }
  await tap(5)
  assert.equal((await saved(p)).boat, 1)
  await set(7, 1)
  await phase(p, 'race')
  await p.waitForSelector('.coach.charged')
  await p.waitForFunction(() => Number(document.querySelector('.speed').textContent) > 24)
  await set(0, 1)
  await p.waitForSelector('.burn')
  await set(0, 0)
  await p.waitForFunction(() => Number(document.querySelector('.speed').textContent) > 43)
  await jump(p, () => tap(4))
  await tap(3)
  assert.equal((await saved(p)).camera, 1)
  await tap(9)
  await modal(p, 'pause')
  await tap(1)
  await modal(p, '')
  await set(7, 0)
  const lost = await p.evaluate(() => {
    const gl = document.querySelector('#view').getContext('webgl2')
    window.loss = gl.getExtension('WEBGL_lose_context')
    window.loss?.loseContext()
    return !!window.loss
  })
  if (lost) {
    await modal(p, 'pause')
    await p.waitForSelector('#load')
    await p.evaluate(() => window.loss.restoreContext())
    await p.waitForSelector('#load', { state: 'hidden' })
    await press(p, 'resume')
    await frames(p)
    await phase(p, 'race')
  }
  await p.close()
  console.log('Gamepad selection, throttle, boost, jump, camera, pause and WebGL recovery passed')
}

async function headset() {
  const runtime = await readFile('node_modules/iwer/build/iwer.min.js', 'utf8')
  function install() {
    delete Navigator.prototype.xr
    const device = (window.device = new IWER.XRDevice(IWER.metaQuest3, { stereoEnabled: true }))
    device.installRuntime()
    device.position.set(0, 1.64, 0)
    device.primaryInputMode = 'controller'
    const request = navigator.xr.requestSession.bind(navigator.xr)
    navigator.xr.requestSession = async (...args) => (window.session = await request(...args))
  }
  const p = await open(
    { viewport: { width: 1152, height: 648 } },
    { content: runtime + '\n;(' + install.toString() + ')()' },
  )
  const tick = () =>
    p.evaluate(async () => {
      for (let i = 0; i < 4; i++)
        await new Promise((resolve) => window.session.requestAnimationFrame(() => resolve()))
    })
  const set = async (code, value, side = 'right') => {
    await p.evaluate(([k, v, h]) => window.device.controllers[h].updateButtonValue(k, v), [code, value, side])
    await tick()
  }
  const tap = async (code, side) => {
    await set(code, 1, side)
    await set(code, 0, side)
  }
  const stick = async (x, y) => {
    await p.evaluate(([x, y]) => window.device.controllers.left.updateAxes('thumbstick', x, y), [x, y])
    await tick()
  }
  await press(p, 'vr')
  await p.waitForFunction(() => window.session?.renderState.baseLayer && document.body.dataset.vr === 'true')
  await tick()
  await modal(p, 'pause')
  await p.waitForSelector('#ui', { state: 'hidden' })
  const flick = async (x, y) => {
    await stick(x, y)
    await stick(0, 0)
  }
  // Back cancels edits and leaves the ready menu usable. Starting from
  // setup commits exactly the choices shown on the in-headset panel.
  await flick(0, 1)
  await tap('a-button')
  await flick(-1, 0)
  await tap('b-button')
  await modal(p, 'pause')
  await tap('a-button')
  await flick(1, 0)
  await flick(0, 1)
  await flick(1, 0)
  await flick(0, 1)
  await flick(1, 0)
  // A single right trigger pull starts the race and charges the launch.
  await set('trigger', 1)
  await modal(p, '')
  await p.waitForSelector('.coach.charged', { state: 'attached' })
  const config = await saved(p)
  assert.deepEqual([config.difficulty, config.venue, config.boat], [2, 1, 1])
  await p.waitForFunction(() => Number(document.querySelector('.speed').textContent) > 43)
  await jump(p, () => tap('thumbstick', 'left'))
  // No face button, no thumb movement away from the steering stick.
  const burning = (on) => p.waitForFunction((expected) => !!document.querySelector('.burn') === expected, on)
  await stick(-0.27, 0)
  await set('squeeze', 1, 'left')
  await burning(true)
  const remaining = parseInt(await p.locator('.fuel b').textContent())
  await set('squeeze', 0.34, 'left')
  await burning(true)
  await p.waitForFunction((v) => parseInt(document.querySelector('.fuel b').textContent) < v, remaining)
  assert.doesNotMatch(await p.locator('.callout').textContent(), /Back on course/)
  await set('squeeze', 0, 'left')
  await burning(false)
  await stick(0, 0)
  await set('squeeze', 1)
  await burning(true)
  await set('trigger', 1, 'left')
  await burning(false)
  await set('trigger', 0, 'left')
  await burning(true)
  await set('squeeze', 0)
  await burning(false)
  await set('a-button', 1)
  await burning(true)
  await set('a-button', 0)
  await burning(false)
  await set('trigger', 0)
  await tap('x-button', 'left')
  await tap('y-button', 'left')
  await tap('b-button')
  await modal(p, 'pause')
  await stick(0, 1)
  await stick(0, 0)
  await tap('a-button')
  await stick(0, -1)
  await stick(0, 0)
  await set('a-button', 1)
  await modal(p, '')
  await burning(false)
  await set('a-button', 0)
  await p.evaluate(() => window.session.end())
  await p.waitForSelector('#ui', { state: 'visible' })
  await modal(p, 'pause')
  await press(p, 'home')
  await phase(p, 'lobby')
  await layout(p)
  await p.close()
  console.log(
    'Emulated Quest stereo race, in-headset setup, trigger launch, both grips with steering, brake, jump, stick, camera, recenter, pause and exit passed',
  )
}

try {
  browser = await chromium.launch({ headless: true })
  await launcher()
  await desktop()
  await chart()
  await mobile()
  await gamepad()
  await headset()
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  server.close()
}
