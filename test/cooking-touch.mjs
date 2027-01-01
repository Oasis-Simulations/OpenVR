import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { stations, mounts } from '../games/cooking/layout.js'

function project(p, station, id, dx = 0, dy = 0, dz = 0) {
  const { width, height } = p.viewportSize()
  const aspect = width / height
  const cam = new PerspectiveCamera(Math.min(85, 63 + Math.max(0, 1.22 - aspect) * 24), aspect, 0.022, 42)
  const s = stations[station]
  cam.position.set(s.x, s.eye, s.z)
  cam.rotation.set(s.pitch, s.yaw, 0, 'YXZ')
  cam.updateMatrixWorld()
  const o = mounts[id]
  const v = new Vector3(o.x + dx, o.y + dy, o.z + dz).project(cam)
  return [(v.x + 1) * width * 0.5, (1 - v.y) * height * 0.5]
}

// Capture requests only. Motor strength and timing are device dependent.
async function recordPulses(p) {
  await p.evaluate(() => {
    window.pulses = []
    Object.defineProperty(navigator, 'vibrate', {
      value: (ms) => {
        window.pulses.push(ms)
        return true
      },
    })
  })
}

// Exercise the real browser's pointer capture, hit tests and gesture
// routing. Dispatch through Chromium's touch input, never through game APIs.
export async function touchMotions({ open, frame, state, dot }) {
  const p = await open({
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
    viewport: { width: 390, height: 844 },
  })
  const cdp = await p.context().newCDPSession(p)
  const send = async (type, ...pts) => {
    const touchPoints = pts.map(([x, y, id = 1]) => ({ x, y, id, radiusX: 4, radiusY: 4, force: 1 }))
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  }
  const start = (...points) => send('touchStart', ...points)
  const move = (...points) => send('touchMove', ...points)
  const release = async (...points) => {
    await send('touchEnd', ...points)
    await frame(p)
  }
  const cancel = async () => {
    await send('touchCancel')
    await frame(p)
  }
  const tap = async (pt) => {
    await p.touchscreen.tap(...pt)
    await frame(p)
  }
  const command = async (action) => {
    await p
      .locator('button[data-do="' + action + '"]:visible')
      .first()
      .tap()
    await frame(p)
  }
  const travel = async (place) => {
    await command('stations')
    await check({ menu: 'stations' })
    await command('go:' + place)
    await check({ menu: '', station: place })
  }
  const snap = async (label) => {
    if (process.env.COOKING_CAPTURES)
      await p.screenshot({ path: process.env.COOKING_CAPTURES + '/' + label + '.png' })
  }
  const check = async (obj) => {
    const actual = await state(p)
    for (const [key, value] of Object.entries(obj)) assert.equal(actual[key], value, JSON.stringify(actual))
  }
  const path = async (from, to, n = 6) => {
    for (let j = 1; j <= n; j++)
      await move([from[0] + ((to[0] - from[0]) * j) / n, from[1] + ((to[1] - from[1]) * j) / n])
  }
  const turn = async ([x, y], delta, r = 21) => {
    const pair = (t) => [
      [x - r * Math.cos(t), y - r * Math.sin(t), 1],
      [x + r * Math.cos(t), y + r * Math.sin(t), 2],
    ]
    await start(...pair(0))
    for (let n = 1; n <= 12; n++) await move(...pair((delta * n) / 12))
    await release()
  }
  try {
    // The action label moves with the lesson. A finger still pressing the
    // tomato must not rinse it when another input advances to the sink.
    const tag = p.locator('#tag')
    await check({ object: 'tomato' })
    const box = await tag.boundingBox()
    await start([box.x + box.width / 2, box.y + box.height / 2])
    await frame(p)
    assert.deepEqual(await tag.boundingBox(), box, 'The action target stays full size under the finger')
    await p.keyboard.press('e')
    await p.keyboard.press('2')
    await frame(p)
    await check({ object: 'sink', right: 'tomato' })
    await release()
    await check({ task: 'sink', right: 'tomato' })
    await p.keyboard.press('q')
    await p.keyboard.press('1')
    await frame(p)
    await check({ object: 'tomato', right: '' })
    // A cancelled grab restores the original slot, even if a joystick
    // finger is down or an unrelated pointer loses capture.
    const tomato = await dot(p, 'tomato')
    const stick = await p.locator('#stick').boundingBox()
    const thumb = [stick.x + 0.76 * stick.width, stick.y + stick.height / 2, 2]
    await start(tomato)
    await move([tomato[0] + 21, tomato[1] + 3])
    await frame(p)
    await check({ right: 'tomato' })
    // Turn a dragged ingredient around the first finger without
    // releasing it or moving the camera. Then move the thumbstick.
    const px = tomato[0] + 21,
      py = tomato[1] + 3
    await start([px + 31, py, 3])
    for (let i = 1; i <= 8; i++)
      await move(
        [px, py, 1],
        [px + 31 * Math.cos((Math.PI * i) / 16), py + 31 * Math.sin((Math.PI * i) / 16), 3],
      )
    await frame(p)
    await check({ right: 'tomato' })
    assert.ok(Math.abs(+(await state(p)).handAngle + 90) < 3, JSON.stringify(await state(p)))
    for (let i = 7; i >= 0; i--)
      await move(
        [px, py, 1],
        [px + 31 * Math.cos((Math.PI * i) / 16), py + 31 * Math.sin((Math.PI * i) / 16), 3],
      )
    await release([px + 31, py, 3])
    await check({ right: 'tomato' })
    await start(thumb)
    await p.evaluate(() =>
      document.getElementById('kitchen').dispatchEvent(new PointerEvent('pointercancel', { pointerId: 999 })),
    )
    await frame(p)
    await check({ right: 'tomato' })
    assert.ok(await p.locator('#stick b').evaluate((el) => !!el.style.transform))
    await cancel()
    await check({ right: '' })
    await travel('prep')
    await tap(await dot(p, 'tomato'))
    await command('hint')
    await tap(await dot(p, 'sink'))
    await command('hint')
    await check({ right: 'tomato', placement: 'board' })
    await snap('green-board')
    await tap(await dot(p, 'board'))
    await check({ task: 'knife', placement: '' })
    const knife = await dot(p, 'knife')
    // A slightly shaky grab over the board must not swing the blade.
    await start(knife)
    await path(knife, [knife[0] + 13, knife[1] + 4], 2)
    await release()
    await check({ right: 'knife', task: 'tomato' })
    assert.equal(await p.locator('#meter b').textContent(), '0 / 3')
    const [x, y] = await dot(p, 'tomato')
    const before = (await state(p)).progress
    await recordPulses(p)
    const pulses = () => p.evaluate(() => window.pulses)
    await tap([x + 136, y + 10])
    await start([x + 135, y])
    await move([x + 135, y + 35])
    await move([x, y + 35])
    await release()
    await check({ progress: before })
    await start([x, y])
    await move([x, y + 10])
    await frame(p)
    await check({ gesture: 'cut', progress: before })
    await snap('knife-partial')
    await release()
    await check({ progress: before })
    assert.deepEqual(await pulses(), [])
    await start([x, y])
    await path([x, y], [x, y + 35])
    await frame(p)
    await check({ progress: String(+before + 1) })
    await snap('knife-contact')
    await move([x, y + 41])
    await move([x, y + 38])
    await frame(p)
    await check({ progress: String(+before + 1) })
    for (let j = 0; j < 2; j++) {
      await path([x, y + 38], [x, y - 16])
      await path([x, y - 16], [x, y + 35])
    }
    await release()
    await check({ task: 'fridge', right: 'knife' })
    assert.deepEqual(await pulses(), [23, 23, 23])
    await command('return')
    // Repeat with separate finger lifts. Start above the food, cut in
    // one coarse sample, then use the same short stroke after slicing.
    await command('pause')
    await command('settings')
    await command('toggle:haptics')
    await command('back')
    await command('confirm')
    await command('retry')
    const muted = await pulses()
    await check({ handsOn: 'true' })
    await tap(await dot(p, 'tomato'))
    await command('hint')
    await tap(await dot(p, 'sink'))
    await command('hint')
    await tap(await dot(p, 'board'))
    await tap(await dot(p, 'knife'))
    // Holding a knife must leave a horizontal camera pan available over
    // bare wood. Recenter for the next stroke without returning the knife.
    await p.setViewportSize({ width: 360, height: 640 })
    await frame(p)
    await travel('prep')
    const [beforePan] = await dot(p, 'tomato')
    await start([260, 415])
    await path([260, 415], [160, 415], 8)
    await release()
    const [afterPan] = await dot(p, 'tomato')
    assert.ok(Math.abs(beforePan - afterPan) > 30)
    await check({ right: 'knife', task: 'tomato' })
    await p.setViewportSize({ width: 390, height: 844 })
    await frame(p)
    await travel('prep')
    const [cx, cy] = await dot(p, 'tomato')
    await tap([cx, cy])
    assert.equal(await p.locator('#meter b').textContent(), '0 / 3')
    for (const [i, from, to] of [
      [1, -55, 45],
      [2, 0, 24],
      [3, 0, 24],
    ]) {
      await start([cx, cy + from])
      await move([cx, cy + to])
      await release()
      if (i < 3) assert.equal(await p.locator('#meter b').textContent(), i + ' / 3')
    }
    await check({ task: 'fridge', right: 'knife' })
    assert.deepEqual(await pulses(), muted)
    await command('return')
    await p.setViewportSize({ width: 844, height: 390 })
    await frame(p)
    await travel('prep')
    const plate = project(p, 'prep', 'plate', 0, 0.032)
    // An occupied support hand keeps a dish when the other grabs food.
    await tap(plate)
    await check({ right: 'plate' })
    await tap(project(p, 'prep', 'onion', 0, 0.045))
    await check({ right: 'onion', left: 'plate' })
    await snap('held-pair')
    await command('return:1')
    await command('return')
    await check({ right: '', left: '' })
    await turn(plate, Math.PI * 0.5)
    await check({ right: '' })
    assert.ok(Math.abs(+(await state(p)).angle + 90) < 4, JSON.stringify(await state(p)))
    await tap(plate)
    await check({ right: 'plate' })
    await turn([424, 214], -Math.PI * 0.5, 38)
    await check({ right: 'plate' })
    assert.ok(Math.abs(+(await state(p)).angle) < 4)
    await snap('plate-held')
    await command('return')
    // Start with a two-finger lift, move by its centroid and hand off
    // ownership before lifting the final finger.
    const [a, b] = plate
    await start([a - 12, b, 1], [a + 12, b, 2])
    for (let i = 1; i <= 6; i++) await move([a - 12 + i * 5, b, 1], [a + 12 + i * 5, b, 2])
    await frame(p)
    await check({ right: 'plate' })
    await release([a + 18, b, 1])
    await move([a + 62, b, 2])
    await frame(p)
    await check({ right: 'plate' })
    await cancel()
    await check({ right: '' })
    // Transfer the movement stick without letting a stale lost capture
    // zero the new contact.
    const pad = await p.locator('#stick').boundingBox()
    const sx = pad.x + pad.width * 0.5,
      sy = pad.y + pad.height * 0.5
    await start([sx + 17, sy, 1])
    await start([sx - 12, sy, 2])
    await release([sx + 17, sy, 1])
    await move([sx - 19, sy, 2])
    await frame(p)
    assert.match(await p.locator('#stick b').evaluate((el) => el.style.transform), /translate\(-/)
    await release()
    await travel('stove')
    const left = project(p, 'stove', 'left')
    await start(left)
    await path(left, [left[0] + 51, left[1]])
    await release()
    await check({ heat: '2,0,0' })
    await start(left)
    await path(left, [left[0] - 51, left[1]])
    await release()
    await check({ heat: '0,0,0' })
    await turn(left, 0.77, 13)
    await check({ heat: '1,0,0' })
    await turn(left, -0.77, 13)
    await check({ heat: '0,0,0' })
    await travel('oven')
    const oven = project(p, 'oven', 'oven')
    await start(oven)
    await path(oven, [oven[0], oven[1] + 58])
    await release()
    await check({ doors: 'oven' })
    await snap('oven-open')
    await travel('fridge')
    const fridge = project(p, 'fridge', 'fridge')
    await start(fridge)
    await path(fridge, [fridge[0] - 74, fridge[1]])
    await release()
    await check({ doors: 'fridge,oven' })
    // Even the bottom of a digital display opens the editor. A tap
    // directly on the smaller play switch below must still start it.
    await p.setViewportSize({ width: 667, height: 375 })
    await frame(p)
    for (const [station, display, dy] of [
      ['prep', 'timer', 8],
      ['oven', 'ovenTimer', 12],
    ]) {
      await travel(station)
      const [x, y] = project(p, station, display, 0, display === 'timer' ? 0.06 : 0)
      await tap([x, y + dy])
      await check({ menu: 'timer' })
      await command('back')
      assert.equal(await p.locator('#clock').textContent(), '00:00')
    }
    await tap(project(p, 'oven', 'ovenPlay'))
    await check({ menu: '' })
    assert.notEqual(await p.locator('#clock').textContent(), '00:00')
    await command('timer')
    await snap('small-timer')
    assert.ok(await p.locator('#dialog.timer').evaluate((el) => el.scrollHeight <= el.clientHeight + 1))
    await command('run')
    assert.ok((await p.locator('#clock').textContent()) !== '00:00')
    await p.setViewportSize({ width: 390, height: 844 })
    await travel('prep')
    // Drag the knife to the narrow strip of marble in front of the
    // board. It should lie down flat and still be reachable by touch.
    const knifeHome = project(p, 'prep', 'knife')
    const front = project(p, 'prep', 'board', 0.07, -0.044, 0.255)
    await start(knifeHome)
    await path(knifeHome, front)
    await frame(p)
    await check({ right: 'knife', placement: 'surface' })
    await snap('knife-landing')
    await release()
    await check({ right: '', placement: '' })
    await p.waitForTimeout(250)
    await snap('knife-set-down')
    await tap(front)
    await check({ right: 'knife' })
    console.log(
      'Touch knife strokes, release handoff, two-finger turns, joystick isolation and appliance drags passed',
    )
  } catch (error) {
    await snap('touch-failure')
    throw error
  } finally {
    await p.close()
  }
}

// Complete the real touch UI with tap substitutes disabled. The test only
// reads public HUD cues and sends input through the browser.
export async function touchLessons({ open, frame, state, dot }) {
  const landscape = process.env.COOKING_LANDSCAPE
  const compact = process.env.COOKING_COMPACT
  const portrait = compact ? { width: 360, height: 640 } : { width: 390, height: 844 }
  const wide = compact ? { width: 667, height: 375 } : { width: 844, height: 390 }
  const p = await open({
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 1,
    viewport: landscape ? wide : portrait,
  })
  const cdp = await p.context().newCDPSession(p)
  const input = async (type, x, y) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: x === undefined ? [] : [{ id: 1, x, y, force: 1, radiusX: 4, radiusY: 4 }],
    })
  const press = (x, y) => input('touchStart', x, y)
  const move = (x, y) => input('touchMove', x, y)
  const tap = async (selector) => {
    await p.locator(selector).first().tap({ timeout: 3500 })
    await frame(p)
  }
  const cmd = (action) => tap('button[data-do="' + action + '"]:visible')
  const snap = async (label) => {
    if (process.env.COOKING_CAPTURES)
      await p.screenshot({ path: process.env.COOKING_CAPTURES + '/' + label + '.png' })
  }
  async function twirl([x, y], radius) {
    const send = (type, t) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: [-1, 1].map((k, i) => ({
          x: x + k * radius * Math.cos(t),
          y: y + k * radius * Math.sin(t),
          id: i + 1,
          force: 1,
          radiusX: 3,
          radiusY: 3,
        })),
      })
    const previous = await state(p)
    await send('touchStart', 0)
    for (let i = 1; i <= 9; i++) await send('touchMove', (Math.PI * i) / 18)
    await input('touchEnd')
    await frame(p)
    const after = await state(p)
    const change = ((+after.angle - +previous.angle + 540) % 360) - 180
    assert.ok(
      Math.abs(change + 90) < 3,
      'Plate should turn in place ' + JSON.stringify({ previous, after, x, y, radius }),
    )
    assert.equal(after.right, previous.right)
    assert.equal(after.left, previous.left)
    assert.equal(after.task, previous.task)
  }
  const seen = new Set()
  const swipe = async (s, kind, r) => {
    const [x, y] = await dot(p, s.task)
    if (kind === 'crack') {
      const cracked = Number(s.cracked)
      assert.match(s.goal, /gold rim/i)
      assert.equal(await p.locator('#meter b').textContent(), cracked + '/3 eggs cracked')
      const pulses = () => p.evaluate(() => window.pulses.filter((ms) => ms === 34).length)
      const before = await pulses()
      if (s.left === 'mix') {
        // Rotate the phone while holding the bowl. These fingertip
        // positions cover the upper right, far left and near edge of
        // the visible ceramic, independently of the floating cue.
        const [width, height, sx, sy] = [
          [844, 390, 385, 227],
          [390, 844, 59, 451],
          [360, 640, 128, 366],
        ][cracked]
        await p.setViewportSize({ width, height })
        await cmd('hint')
        await frame(p)
        assert.equal(await p.evaluate(([x, y]) => document.elementFromPoint(x, y)?.id, [sx, sy]), 'kitchen')
        await snap('held-bowl-' + width)
        await p.touchscreen.tap(sx, sy)
      } else if (!cracked) {
        await snap('eggs-rim')
        await press(x, y)
        await input('touchCancel')
        await frame(p)
        assert.equal((await state(p)).cracked, '0')
        assert.equal(await pulses(), before)
        await p.touchscreen.tap(x, y)
      } else if (landscape) {
        // Check the actual ceramic away from the arrow, from an oblique
        // view where the bowl is at the far right of the screen.
        await cmd('stations')
        await cmd('go:prep')
        const [sx, sy] =
          cracked === 1
            ? project(p, 'prep', 'mix', -0.122, 0.127)
            : project(p, 'prep', 'mix', 0, 0.127, 0.122)
        await press(sx, sy)
        if (cracked === 1) await move(sx + 11, sy - 3)
        else await move(sx, sy + 36)
        await input('touchEnd')
      } else {
        // A short swipe and a one-sample approach from above the lip.
        await press(x, y - (cracked === 2 ? 32 : 0))
        await move(x, y + 17)
        await input('touchEnd')
      }
      await frame(p)
      assert.equal((await state(p)).cracked, String(cracked + 1))
      assert.equal(await pulses(), before + 1)
      if (s.left === 'mix' && cracked === 2) {
        await p.setViewportSize(landscape ? wide : portrait)
        await frame(p)
        assert.equal((await state(p)).task, 'soap')
      }
      if (!cracked && s.left !== 'mix') {
        await snap('eggs-split')
        await p.waitForTimeout(595)
        await snap('eggs-one')
      }
      return
    }
    const X = r * (s.task === 'mix' ? 0.57 : 0.48),
      Y = X * 0.43
    if (kind === 'stir') {
      await press(x + X, y)
      for (let i = 1; i <= 15; i++) {
        const a = i * 0.28
        await move(x + X * Math.cos(a), y + Y * Math.sin(a))
      }
    } else if (kind === 'baste') {
      await press(x + r * 0.63, y)
      for (let i = 5; i >= 0; i--) await move(x + r * 0.105 * i, y)
    } else {
      await press(x, y)
      if (kind === 'pour') {
        if (process.env.COOKING_CAPTURES && !seen.has('stream-' + s.right)) {
          seen.add('stream-' + s.right)
          await p.waitForTimeout(416)
          await snap('stream-' + s.right)
          await p.waitForTimeout(215)
        } else await p.waitForTimeout(695)
      } else {
        const dy = kind === 'flip' ? -Math.max(29, r * 0.83) : kind === 'cut' ? 36 : Math.max(15, r * 0.49)
        for (let i = 1; i <= 4; i++) await move(x, y + (dy * i) / 4)
      }
    }
    if (process.env.COOKING_CAPTURES && !seen.has(kind)) {
      seen.add(kind)
      await frame(p)
      await snap('motion-' + kind)
    }
    await input('touchEnd')
    await frame(p)
  }
  try {
    await recordPulses(p)
    await cmd('pause')
    await cmd('toggle:handsOn')
    assert.equal((await state(p)).handsOn, 'false')
    await cmd('settings')
    await cmd('toggle:handsOn')
    await cmd('back')
    await cmd('resume')
    const selected = process.env.COOKING_TOUCH_LESSONS?.split(',').map(Number) || [0, 1, 2, 3, 4, -1]
    for (const choice of selected) {
      const j = choice === -1 ? 1 : choice
      if (j !== 0 || (await state(p)).menu === 'result') {
        await tap((await state(p)).menu === 'result' ? '#dialog [data-do=book]' : '#lesson')
        await cmd('select:' + j)
        await cmd('start')
      }
      let last = '',
        repeats = 0
      for (let step = 0; step < 205; step++) {
        const s = await state(p)
        assert.equal(s.handsOn, 'true')
        if (s.menu === 'result') break
        if (choice === -1 && s.task === 'eggs' && s.right !== 'mix') {
          // Repeat the lesson with the mixing bowl in the support hand.
          if (s.right) await cmd('return')
          await p.setViewportSize({ width: 844, height: 390 })
          await cmd('stations')
          await cmd('go:prep')
          await p.touchscreen.tap(...project(p, 'prep', 'mix', 0, 0.065))
          await frame(p)
          assert.equal((await state(p)).right, 'mix')
          await cmd('hint')
          await p.touchscreen.tap(...(await dot(p, 'eggs')))
          await frame(p)
          assert.equal((await state(p)).left, 'mix')
          assert.equal((await state(p)).right, 'eggs')
          continue
        }
        if (choice === -1 && s.task === 'spatula') {
          await cmd('stations')
          await cmd('go:stove')
          await cmd('return')
          const knob = project(p, 'stove', 'left')
          await snap('eggs-fresh')
          // Tapping an active cooking prompt now sets the recommended
          // heat. Deliberately turn past it to exercise a genuine burn.
          await press(...knob)
          await move(knob[0] + 25, knob[1])
          await frame(p)
          assert.equal((await state(p)).heat, '2,0,0')
          await move(knob[0] + 50, knob[1])
          await input('touchEnd')
          await frame(p)
          assert.equal((await state(p)).heat, '3,0,0')
          for (const [damage, label] of [
            [10, 'eggs-browning'],
            [62, 'eggs-smoking'],
            [100, 'eggs-burnt'],
          ]) {
            await p.waitForFunction(
              (n) => Number(document.getElementById('kitchen').dataset.damage) >= n,
              damage,
            )
            await snap(label)
          }
          await p.waitForFunction(() => document.getElementById('kitchen').dataset.danger === '3')
          assert.equal((await state(p)).task, 'left')
          await tap('#tag')
          assert.equal((await state(p)).heat, '0,0,0')
          assert.equal((await state(p)).task, 'pan')
          await tap('#tag')
          break
        }
        if (s.menu === 'timer') {
          await cmd('run')
          continue
        }
        const key = [s.task, s.progress, s.station, s.heat, s.phase, s.goal].join('/')
        repeats = last === key ? repeats + 1 : 0
        last = key
        assert.ok(repeats < 4, 'No progress ' + JSON.stringify(s))
        if (s.phase === 'wait') {
          if (!s.hurrying) await tap('#shortcut button')
          await p.waitForFunction(
            () => document.getElementById('kitchen').dataset.phase !== 'wait',
            undefined,
            { timeout: 36000 },
          )
          continue
        }
        if (s.away) {
          await tap('#travel')
          continue
        }
        assert.equal(s.object, s.task, JSON.stringify(s))
        const [kind, radius] = await p
          .locator('#target')
          .evaluate((el) => [el.dataset.technique, parseFloat(el.style.getPropertyValue('--radius'))])
        if (process.env.COOKING_TRACE)
          console.log(step, s.lesson, s.task, s.right, kind, radius, s.note.slice(0, 60))
        if (choice === 0 && s.task === 'plate' && s.right === 'oil' && !seen.has('garnished')) {
          seen.add('garnished')
          await twirl(await dot(p, 'plate'), Math.min(25, radius * 0.6))
          await snap('garnished')
        }
        if (choice === 0 && s.task === 'bell' && !seen.has('served')) {
          seen.add('served')
          await cmd('stations')
          await cmd('go:pass')
          await twirl(project(p, 'pass', 'counter', -0.006, 0.036, -0.013), 19)
          await snap('served')
          // The station change may put the bell off-screen in portrait.
          continue
        }
        if (kind) await swipe(s, kind, radius)
        else {
          const [x, y] = await dot(p, s.task)
          const hit = await p.evaluate(([x, y]) => document.elementFromPoint(x, y)?.id, [x, y])
          assert.equal(hit, 'kitchen', 'The HUD covers ' + s.task + ' at ' + [x, y])
          await p.touchscreen.tap(x, y)
          await frame(p)
        }
      }
      const result = await state(p)
      assert.equal(result.menu, 'result', JSON.stringify(result))
      if (choice === -1) {
        assert.equal(result.score, '0')
        assert.match(await p.locator('h2').innerText(), /discarded/)
        await snap('failed-result')
        await cmd('retry')
        const fresh = await state(p)
        assert.equal(fresh.damage, '0')
        assert.equal(fresh.task, 'fridge')
        console.log('Deliberately scorched eggs rejected, stove shut down and fresh retry verified')
        continue
      }
      assert.ok(+result.score >= 73, JSON.stringify(result))
      if (choice === 0) {
        await p.waitForSelector('.plateButton canvas')
        await cmd('inspect')
        const photo = p.locator('#dialog.inspect canvas')
        const box = await photo.boundingBox()
        const data = async () => photo.evaluate((el) => el.toDataURL())
        const first = await data()
        const drawn = async () => {
          await p.waitForFunction(
            () =>
              document.querySelector('#dialog.inspect canvas').dataset.angle ===
              document.getElementById('kitchen').dataset.angle,
          )
        }
        await drawn()
        const x = box.x + box.width * 0.5,
          y = box.y + box.height * 0.5
        await twirl([x, y], box.width * 0.21)
        await drawn()
        assert.ok((await data()) !== first, 'Twisting must change the rendered plate')
        await snap('twirl-review')
        const turn = +(await state(p)).angle
        await press(x, y)
        await move(x + box.width * 0.3, y)
        await input('touchEnd')
        await frame(p)
        await drawn()
        assert.notEqual(+(await state(p)).angle, turn)
        await cmd('back')
        assert.equal((await state(p)).menu, 'result')
      }
      console.log('Hands-on touch served ' + result.lesson + ' with a score of ' + result.score)
    }
  } catch (error) {
    console.error(await state(p))
    await snap('gesture-failure')
    throw error
  } finally {
    await p.close()
  }
}
