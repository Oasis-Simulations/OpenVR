import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { buildBasketball, serveBasketball } from '../scripts/basketball.mjs'

const html = await buildBasketball()
const server = await serveBasketball(0, html)
const url = 'http://127.0.0.1:' + server.address().port + '/'
let browser
const errors = []
const state = (page) => page.evaluate(() => ({ ...document.getElementById('court').dataset }))
const until = (page, wanted) =>
  page.waitForFunction(
    (wanted) => Object.entries(wanted).every(([key, value]) => document.getElementById('court').dataset[key] === String(value)),
    wanted,
    { polling: 'raf' },
  )

async function start(options = {}, init, query = '') {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, ...options })
  page.setDefaultTimeout(20000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text().slice(0, 200))
  })
  // The standalone game should never need the network for an asset.
  page.on('request', (request) => {
    if (/^https?:/.test(request.url()) && !request.url().startsWith(url)) errors.push('Unexpected external request ' + request.url())
  })
  if (init) await page.addInitScript(init)
  await page.goto(url + query)
  await page.waitForSelector('#court[data-ready]', { timeout: 60000 })
  return page
}

// Hold the key until the meter reaches the mark, as a player would.
async function load(page) {
  await until(page, { holding: 'true' })
  await page.keyboard.down('Space')
  await page.waitForFunction(
    () => {
      const meter = document.querySelector('.meter')
      if (meter.hidden) return false
      return parseFloat(meter.querySelector('.fill').style.width) >= parseFloat(meter.querySelector('.mark').style.left) - 1.2
    },
    null,
    { polling: 'raf' },
  )
  await page.keyboard.up('Space')
}

async function desktop() {
  const page = await start()
  assert.equal((await state(page)).menu, 'start')
  assert.ok(await page.isVisible('.menu h1'))
  assert.equal(await page.isVisible('.menu [data-do=vr]'), false, 'no headset, no VR button')
  await page.click('[data-do=play]')
  await until(page, { menu: '', mode: 'flat', spot: 'line' })

  await load(page)
  await until(page, { settled: 1 })
  let now = await state(page)
  assert.ok(['swish', 'made'].includes(now.last), 'a release at the mark from the line drops: ' + now.last)
  assert.equal(now.points, '2')
  assert.equal(now.measured, 'false', 'a mouse cannot measure backspin')
  assert.ok(+now.speed > 6.9 && +now.speed < 7.7, 'free-throw pace: ' + now.speed)
  assert.match(await page.textContent('.card'), /Entry angle\s*4\d°/)
  assert.match(await page.textContent('.tally'), /1\/1/)

  // A tap is not a shot, and a full load sails long.
  await until(page, { holding: 'true' })
  await page.keyboard.down('Space')
  await page.waitForTimeout(1900)
  await page.keyboard.up('Space')
  await until(page, { settled: 2 })
  now = await state(page)
  assert.equal(now.made, '1', 'an overcooked shot misses')
  assert.match(await page.textContent('.card .cue'), /long|Take|softer|arc/i)

  await page.keyboard.press('Digit8')
  await until(page, { spot: 'top' })
  await load(page)
  await until(page, { settled: 3 })
  now = await state(page)
  assert.ok(+now.speed > 8.4, 'a three needs more pace: ' + now.speed)
  if (now.made === '2') assert.equal(now.points, '5')

  await page.keyboard.press('KeyM')
  await until(page, { menu: 'menu' })
  await page.click('[data-mode=line]')
  await until(page, { drill: 'line', spot: 'line', settled: 0 })
  await page.click('[data-set=net]')
  await page.click('[data-set=rim]')
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('parkside.v1')).settings)
  assert.equal(saved.net, 'chain')
  assert.equal(saved.rim, 'double')
  await page.click('[data-do=play]')
  await load(page)
  await until(page, { settled: 1 })
  assert.match(await page.textContent('.tally'), /In a row [01] · best/)
  await page.reload()
  await page.waitForSelector('#court[data-ready]')
  assert.match(await page.textContent('[data-set=net]'), /Chain/, 'setup survives a reload')
  await page.close()
  console.log('Desktop: aimed release scores, overcooked release misses, spots, drill, saved setup passed')
}

async function touch() {
  const page = await start({ hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } })
  await page.tap('[data-do=play]')
  await until(page, { menu: '', holding: 'true' })
  const box = await page.locator('.shoot').boundingBox()
  assert.ok(box && box.width >= 88, 'a thumb-sized shoot button')
  const client = await page.context().newCDPSession(page)
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
  await page.waitForTimeout(820)
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await until(page, { settled: 1 })
  await page.close()
  console.log('Touch: hold-to-shoot button passed')
}

const iwer = await readFile('node_modules/iwer/build/iwer.min.js', 'utf8')
function install(mode) {
  delete Navigator.prototype.xr
  const device = new IWER.XRDevice(IWER.metaQuest3, { stereoEnabled: true })
  device.installRuntime()
  device.position.set(0, 1.62, 0)
  device.primaryInputMode = mode
  // Hands start at the player's sides, away from the rack.
  for (const [side, x] of [
    ['right', -0.1],
    ['left', -0.4],
  ]) {
    device.hands[side].position.set(x, 0.8, 0.45)
    device.controllers[side].position.set(x, 0.8, 0.45)
  }
  window.device = device
  const request = navigator.xr.requestSession.bind(navigator.xr)
  navigator.xr.requestSession = async (...args) => {
    const session = (window.session = await request(...args))
    // The emulator shows a pose one frame after it is set. A headset
    // reports each pose for the frame it is drawn in, so while a hand is
    // being driven, frames carry the time its pose was set for, on the
    // frame's own clock as well as the callback's.
    const frame = session.requestAnimationFrame.bind(session)
    session.requestAnimationFrame = (callback) =>
      frame((time, xrFrame) => {
        const at = tools.stamp ?? time
        try {
          Object.defineProperty(xrFrame, 'predictedDisplayTime', { value: at, configurable: true })
        } catch {}
        callback(at, xrFrame)
      })
    return session
  }
  // Small tools for moving an emulated hand along a path in real time.
  const tools = (window.tools = {
    frame: () => new Promise((resolve) => window.session.requestAnimationFrame(resolve)),
    axis: (x, y, z, a) => [x * Math.sin(a / 2), y * Math.sin(a / 2), z * Math.sin(a / 2), Math.cos(a / 2)],
    mul: (a, b) => [
      a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
      a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
      a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
      a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ],
    rot([x, y, z, w], v) {
      const ix = w * v[0] + y * v[2] - z * v[1],
        iy = w * v[1] + z * v[0] - x * v[2],
        iz = w * v[2] + x * v[1] - y * v[0],
        iw = -x * v[0] - y * v[1] - z * v[2]
      return [ix * w - iw * x - iy * z + iz * y, iy * w - iw * y - iz * x + ix * z, iz * w - iw * z - ix * y + iy * x]
    },
    lerp: (a, b, k) => a.map((v, i) => v + (b[i] - v) * k),
    smooth: (k) => k * k * (3 - 2 * k),
    // Where a point of the hand sits relative to the pose the emulator
    // is given, measured with the hand level.
    async offset(input, read) {
      input.position.set(0.1, 1.1, 0.5)
      input.quaternion.set(0, 0, 0, 1)
      for (let i = 0; i < 4; i++) await tools.frame()
      const p = read(),
        player = window.parkside.game.player
      return [p.x - player.x - 0.1, p.y - 1.1, p.z - player.z - 0.5]
    },
    // Put that point somewhere, in the player's own space.
    put(input, off, at, q) {
      const o = tools.rot(q, off)
      input.position.set(at[0] - o[0], at[1] - o[1], at[2] - o[2])
      input.quaternion.set(...q)
    },
    async run(seconds, each) {
      const began = performance.now()
      for (;;) {
        tools.stamp = performance.now()
        const t = (tools.stamp - began) / 1000
        each(Math.min(t, seconds), Math.min(1, t / seconds))
        await tools.frame()
        if (t >= seconds) break
      }
      // One more frame so the last pose is seen at its own time.
      tools.stamp = performance.now()
      await tools.frame()
      tools.stamp = null
    },
    // Distance along a shooting stroke whose speed rises to a peak and
    // falls away, as a real arm's does.
    stroke(peak, rise, fall) {
      const pace = (t) => (t < 0 ? 0 : t < rise ? peak * (0.5 - 0.5 * Math.cos((Math.PI * t) / rise)) : t < rise + fall ? peak * (0.5 + 0.5 * Math.cos((Math.PI * (t - rise)) / fall)) : 0)
      return (t) => {
        let s = 0
        for (let k = 0; k < 200; k++) s += pace((t * (k + 0.5)) / 200) * (t / 200)
        return t < 0 ? 0 : s
      }
    },
  })
}
const emulate = (mode) => iwer + '\n;(' + install.toString() + ')(' + JSON.stringify(mode) + ')'

async function enter(page) {
  assert.ok(await page.isVisible('.menu [data-do=vr]'))
  await page.click('.menu [data-do=vr]')
  await page.waitForFunction(() => window.session?.renderState.baseLayer)
  await page.waitForSelector('#hud', { state: 'hidden' })
  await until(page, { mode: 'vr' })
}

// Bare hands: no button is ever pressed.
async function hands() {
  const page = await start({ viewport: { width: 1600, height: 800 } }, emulate('hand'), '?debug')
  await enter(page)
  await until(page, { input: 'hands', holding: 'false' })
  // PARKSIDE_SHOTS=<folder> keeps pictures of the hand at work.
  const folder = process.env.PARKSIDE_SHOTS
  await page.exposeFunction('picture', async (name) => {
    if (folder) await page.screenshot({ path: `${folder}/${name}.png` })
  })
  const log = await page.evaluate(async () => {
    const { frame, axis, mul, rot, lerp, smooth, offset, put, run, stroke } = window.tools
    const { game, hold } = window.parkside
    const hand = window.device.hands.right
    const seen = {}
    const data = () => document.getElementById('court').dataset
    // With no assist, nothing about the release is filled in.
    game.set('assist', 'sim')
    const releases = []
    const shoot = game.shoot
    game.shoot = (e) => {
      releases.push({ reason: e.reason, speed: Math.hypot(e.v.x, e.v.y, e.v.z), angle: (Math.atan2(e.v.y, Math.hypot(e.v.x, e.v.z)) * 180) / Math.PI, spin: e.spin / (2 * Math.PI), measured: e.measured })
      return shoot.call(game, e)
    }
    const palm = await offset(hand, () => hold.hands[0].palm)
    const wrist = await offset(hand, () => hold.hands[0].wrist)
    const ball = game.balls[1]
    const top = [ball.p.x - game.player.x, ball.p.y + 0.125, ball.p.z - game.player.z]
    const level = [0, 0, 0, 1]
    // An open hand laid on top of a racked ball cannot lift it.
    await run(0.3, (t, k) => put(hand, palm, lerp([top[0] - 0.25, top[1] + 0.2, top[2]], top, smooth(k)), level))
    seen.touched = data().holding
    await run(0.8, (t, k) => put(hand, palm, lerp(top, [top[0], top[1] + 0.4, top[2]], smooth(k)), level))
    seen.openLift = data().holding
    while (!game.balls.every((b) => b.racked)) await frame()

    const under = axis(0, 0, 1, Math.PI)
    // The emulated hand is not flat along its pose: the line from wrist
    // to knuckles rises this far from it, which leans the surface the
    // ball sits on by as much once the hand is turned over.
    const dip = (Math.atan2(palm[1] - wrist[1], -(palm[2] - wrist[2])) * 180) / Math.PI
    seen.dip = dip
    // A shooter's hand: palm up and cocked back, fingers pointing back
    // over the shoulder, wrist under the ball and nearest the basket. The
    // palm faces `degrees` forward of straight up.
    const tilted = (degrees) => axis(1, 0, 0, Math.PI - ((degrees + dip) * Math.PI) / 180)
    const clear = [0.45, 1.3, -0.15]
    const set = [0.16, 1.42, -0.2]
    // Cupped fingers can lift one. Carry it to the set point, turning the
    // hand under it and then round until the fingers point back.
    async function fetch(face) {
      hand.poseId = 'cup'
      const next = game.balls.find((b) => b.racked)
      const above = [next.p.x - game.player.x, next.p.y + 0.125, next.p.z - game.player.z]
      await run(0.3, (t, k) => put(hand, palm, lerp([above[0] - 0.25, above[1] + 0.2, above[2]], above, smooth(k)), level))
      await run(0.7, (t, k) => put(hand, palm, lerp(above, clear, smooth(k)), level))
      const lifted = data().holding
      await window.picture('carried-' + face)
      await run(0.9, (t, k) => {
        put(hand, palm, lerp(clear, set, smooth(k)), axis(0, 0, 1, Math.PI * smooth(k)))
        if (k > 0.75) hand.poseId = 'default'
      })
      await run(0.9, (t, k) => put(hand, palm, set, mul(axis(0, 1, 0, Math.PI * smooth(k)), under)))
      await run(0.4, (t, k) => put(hand, palm, set, tilted(-dip + (face + dip) * smooth(k))))
      await window.picture('set-' + face)
      // From here the hand is driven by its wrist, as an arm drives it.
      const q = tilted(face),
        a = rot(q, palm),
        b = rot(q, wrist)
      return { lifted, racked: next.racked, wrist: [set[0] - a[0] + b[0], set[1] - a[1] + b[1], set[2] - a[2] + b[2]] }
    }
    // Push the wrist along a line `climb` degrees above level, turning the
    // hand over by `snap` degrees about the wrist near the top.
    async function push({ from, peak, climb, face, snap }) {
      const rise = 0.24,
        fall = 0.11,
        along = stroke(peak, rise, fall)
      const up = Math.sin((climb * Math.PI) / 180),
        out = -Math.cos((climb * Math.PI) / 180)
      const before = releases.length
      await run(0.6, (t) => {
        const u = Math.min(t, rise + fall),
          s = along(u)
        // A wrist flexes through its snap in about a tenth of a second.
        const k = smooth(Math.max(0, Math.min(1, (u - rise + 0.07) / 0.13)))
        put(hand, wrist, [from[0], from[1] + up * s, from[2] + out * s], tilted(face + snap * k))
      })
      const holding = data().holding
      while (releases.length === before) await frame()
      const count = +data().settled
      while (+data().settled === count) await frame()
      return { holding, ...releases[before], result: data().last }
    }

    // A stiff wrist first. The ball rides the hand until the hand slows
    // faster than gravity can keep the two together, and leaves with the
    // hand's own velocity at that moment: 7.3 m/s peak, pushed at 55°.
    const one = await fetch(35)
    seen.cupLift = one.lifted
    seen.set = data().holding
    seen.racked = one.racked
    seen.stiff = await push({ from: one.wrist, peak: 7.3, climb: 55, face: 35, snap: 0 })
    // Then the same arm with the wrist snapping 60° through the top.
    const two = await fetch(10)
    seen.again = data().holding
    seen.snap = await push({ from: two.wrist, peak: 6.2, climb: 62, face: 10, snap: 60 })
    game.shoot = shoot
    seen.hz = hold.tracking.hz[0]
    return seen
  })
  if (process.env.PARKSIDE_TRACE) console.log(log)
  const { stiff, snap, hz, dip, ...held } = log
  assert.ok(hz > 40 && hz < 130, 'the stand can say how fast the hands are tracked: ' + hz)
  assert.deepEqual(held, { touched: 'true', openLift: 'false', cupLift: 'true', set: 'true', racked: false, again: 'true' })
  // What the stiff push must give, worked out here from the stroke alone:
  // the ball leaves when the hand's pull-back along the palm's normal
  // passes gravity's share of it.
  const want = (() => {
    const peak = 7.3,
      fall = 0.11,
      lean = (35 * Math.PI) / 180
    const phase = Math.asin(Math.min(1, (9.81 * Math.cos(lean)) / ((peak * Math.PI) / (2 * fall))))
    return peak * (0.5 + 0.5 * Math.cos(phase))
  })()
  assert.equal(stiff.holding, 'false')
  assert.equal(stiff.reason, 'rolled', 'the ball left the hand on its own')
  assert.ok(Math.abs(stiff.speed / want - 1) < 0.03, `stiff release ${stiff.speed.toFixed(2)} m/s, expected ${want.toFixed(2)}`)
  assert.ok(Math.abs(stiff.angle - 55) < 2, 'stiff release angle ' + stiff.angle.toFixed(1))
  assert.ok(Math.abs(stiff.spin) < 0.8, 'a stiff wrist gives next to no backspin: ' + stiff.spin.toFixed(2))
  assert.notEqual(stiff.result, 'air', 'it reaches the basket: ' + stiff.result)
  assert.equal(snap.holding, 'false')
  assert.equal(snap.reason, 'rolled')
  assert.equal(snap.measured, true, 'backspin is read from the hand')
  // The snap adds the fingers' own speed to the arm's 6.2 m/s, and sends
  // the ball out flatter than the 62° the arm was climbing at.
  assert.ok(snap.speed > 6.5 && snap.speed < 8.6, 'snap release speed ' + snap.speed.toFixed(2))
  assert.ok(snap.angle > 42 && snap.angle < 60, 'snap release angle ' + snap.angle.toFixed(1))
  assert.ok(snap.spin > 0.8 && snap.spin < 3.5, 'wrist snap gives a shooter’s backspin: ' + snap.spin.toFixed(2))
  let now = await state(page)

  // Press a switch on the stand with a fingertip.
  await page.evaluate(async () => {
    const { offset, put, run, lerp } = window.tools
    const { game, hold, panel } = window.parkside
    const hand = window.device.hands.right
    hand.poseId = 'point'
    const tip = await offset(hand, () => hold.hands[0].tips[1])
    const face = panel.station.children[0]
    const V = face.position.constructor
    const local = (z) => {
      const p = face.localToWorld(new V(0.243, -0.026, z))
      return [p.x - game.player.x, p.y, p.z - game.player.z]
    }
    await run(0.5, (t, k) => put(hand, tip, lerp(local(0.12), local(-0.01), k), [0, 0, 0, 1]))
    await run(0.2, (t, k) => put(hand, tip, lerp(local(-0.01), local(0.12), k), [0, 0, 0, 1]))
  })
  await until(page, { spot: 'elbowL' })
  now = await state(page)
  assert.equal(now.holding, 'false')
  await page.evaluate(() => window.session.end())
  await page.waitForSelector('#hud', { state: 'visible' })
  await until(page, { mode: 'flat', menu: 'menu' })
  await page.close()
  console.log('Emulated Quest 3 hand tracking: open palm cannot lift, cupped hand carries, stiff and snapped releases measured, fingertip switch passed')
}

async function controllers() {
  const page = await start({ viewport: { width: 1600, height: 800 } }, emulate('controller'), '?debug')
  await enter(page)
  await until(page, { input: 'controllers', holding: 'false' })
  const log = await page.evaluate(async () => {
    const { lerp, smooth, offset, put, run, stroke } = window.tools
    const { game, hold } = window.parkside
    const pad = window.device.controllers.right
    const data = () => document.getElementById('court').dataset
    const seen = {}
    const palm = await offset(pad, () => hold.hands[0].palm)
    const ball = game.balls[2]
    const beside = [ball.p.x - game.player.x - 0.14, ball.p.y, ball.p.z - game.player.z]
    const level = [0, 0, 0, 1]
    await run(0.3, (t, k) => put(pad, palm, lerp([beside[0] - 0.2, beside[1] + 0.1, beside[2]], beside, smooth(k)), level))
    seen.reached = data().holding
    pad.updateButtonValue('squeeze', 1)
    const set = [0.2, 1.4, -0.2]
    await run(0.7, (t, k) => put(pad, palm, lerp(beside, set, smooth(k)), level))
    seen.carried = data().holding
    const rise = 0.24,
      along = stroke(7.4, rise, 0.11)
    const up = Math.sin((52 * Math.PI) / 180),
      out = -Math.cos((52 * Math.PI) / 180)
    await run(0.5, (t) => {
      const s = along(Math.min(t, rise + 0.11))
      put(pad, palm, [set[0], set[1] + up * s, set[2] + out * s], level)
      // Let go at the top of the stroke.
      if (t >= rise) pad.updateButtonValue('squeeze', 0)
    })
    seen.thrown = data().holding
    return seen
  })
  assert.deepEqual(log, { reached: 'false', carried: 'true', thrown: 'false' })
  await until(page, { settled: 1 })
  let now = await state(page)
  if (process.env.PARKSIDE_TRACE) console.log(now)
  assert.equal(now.measured, 'false')
  assert.ok(+now.speed > 6.6 && +now.speed < 7.8, 'release speed ' + now.speed)
  assert.ok(+now.angle > 49 && +now.angle < 55, 'release angle ' + now.angle)
  // A flick of the stick moves to the next spot, rack and all.
  await page.evaluate(async () => {
    window.device.controllers.left.updateAxes('thumbstick', 1, 0)
    for (let i = 0; i < 3; i++) await window.tools.frame()
    window.device.controllers.left.updateAxes('thumbstick', 0, 0)
  })
  await until(page, { spot: 'elbowL' })
  await page.evaluate(() => window.session.end())
  await until(page, { mode: 'flat' })
  await page.close()
  console.log('Emulated Quest 3 controllers: squeeze, carry, release at the peak and stick travel passed')
}

try {
  browser = await chromium.launch()
  if (!process.env.PARKSIDE_ONLY_XR) await desktop()
  if (!process.env.PARKSIDE_ONLY_XR) await touch()
  await hands()
  await controllers()
  assert.deepEqual(errors, [])
} finally {
  try {
    await browser?.close()
  } finally {
    server.close()
  }
}
