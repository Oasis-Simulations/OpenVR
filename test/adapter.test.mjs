import assert from 'node:assert/strict'
import { join } from 'node:path'
import test from 'node:test'
import { build } from 'esbuild'

// Compile in memory. Other work shares dist/.
const load = async name => {
  const { outputFiles } = await build({
    entryPoints: [join(import.meta.dirname, '../src', name)], bundle: true, write: false, format: 'esm', target: 'es2022',
  })
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))
}
const { createLookServo, wrap } = await load('adapter-look.ts')
const { keyInfo, moveActions, readControllers, resolveKeys } = await load('adapter-input.ts')
const { createFramePump } = await load('adapter-loop.ts')

/** A game camera that only responds to mouse movement. */
function camera({ sensitivity = 0.002, invert = 1, smoothing = 1, late = false, listening = () => true } = {}) {
  const goal = { yaw: 0, pitch: 0 }, shown = { yaw: 0, pitch: 0 }
  let queue = [0, 0]
  return {
    goal, shown,
    set sensitivity(value) { sensitivity = value },
    update(dx, dy) {
      const [x, y] = late ? queue : [dx, dy]
      queue = [dx, dy]
      if (listening()) {
        goal.yaw -= x * sensitivity
        goal.pitch = Math.max(-1.4, Math.min(1.4, goal.pitch - y * sensitivity * invert))
      }
      shown.yaw += (goal.yaw - shown.yaw) * smoothing
      shown.pitch += (goal.pitch - shown.pitch) * smoothing
      return { yaw: wrap(shown.yaw), pitch: shown.pitch }
    },
  }
}
function follow(servo, game, target, frames) {
  let now = { yaw: wrap(game.shown.yaw), pitch: game.shown.pitch }, peak = 0, least = Infinity, jumps = 0
  for (let i = 0; i < frames; i++) {
    const { dx, dy, jump } = servo.step(now, target)
    if (jump) jumps++
    now = game.update(dx, dy)
    peak = Math.max(peak, Math.abs(wrap(now.yaw)))
    least = Math.min(least, Math.abs(wrap(now.yaw)))
  }
  return { now, peak, least, jumps }
}

for (const [name, options, tolerance] of [
  ['immediate', {}, 0.002], ['very slow', { sensitivity: 0.0003 }, 0.002], ['very fast', { sensitivity: 0.01 }, 0.006],
  ['inverted pitch', { invert: -1 }, 0.002], ['smoothed', { smoothing: 0.15 }, 0.004], ['one frame late', { late: true }, 0.004],
]) {
  test('mouse servo reaches the target: ' + name, () => {
    const servo = createLookServo(), game = camera(options)
    follow(servo, game, { yaw: 0, pitch: 0 }, 60)
    const { now, peak, jumps } = follow(servo, game, { yaw: 1.2, pitch: -0.4 }, 180)
    assert.ok(Math.abs(now.yaw - 1.2) < tolerance, 'yaw ' + now.yaw)
    assert.ok(Math.abs(now.pitch + 0.4) < tolerance, 'pitch ' + now.pitch)
    assert.ok(peak < 1.2 * 1.05, 'overshoot ' + peak)
    assert.equal(jumps, 0)
  })
}

test('mouse servo takes the short way round and adapts when zoom changes sensitivity', () => {
  const servo = createLookServo(), game = camera()
  follow(servo, game, { yaw: 3, pitch: 0 }, 120)
  const { now, least } = follow(servo, game, { yaw: -3, pitch: 0 }, 60)
  assert.ok(Math.abs(wrap(now.yaw + 3)) < 0.003)
  assert.ok(least > 2.9, 'must cross the back rather than turn through zero')
  for (const sensitivity of [0.0008, 0.0035]) {
    game.sensitivity = sensitivity
    const result = follow(servo, game, { yaw: -2.5, pitch: 0.2 }, 90).now
    follow(servo, game, { yaw: -3, pitch: 0 }, 90)
    assert.ok(Math.abs(result.yaw + 2.5) < 0.004, sensitivity + ': ' + result.yaw)
  }
})

test('mouse servo reports silence, sends little while nobody listens, and recovers', () => {
  let on = false
  const servo = createLookServo(), game = camera({ listening: () => on })
  let sent = 0
  for (let i = 0; i < 200; i++) {
    const { dx, dy } = servo.step({ yaw: 0, pitch: 0 }, { yaw: 1, pitch: 0 })
    sent += Math.abs(dx) + Math.abs(dy)
    game.update(dx, dy)
  }
  assert.ok(servo.silent >= 2 && !servo.ready)
  assert.ok(sent < 400, 'sent ' + sent)
  on = true
  assert.ok(Math.abs(follow(servo, game, { yaw: 1, pitch: 0 }, 120).now.yaw - 1) < 0.002)
})

test('mouse servo reports a respawn once instead of undoing it', () => {
  const servo = createLookServo(), game = camera()
  follow(servo, game, { yaw: 0.2, pitch: 0 }, 60)
  game.goal.yaw = game.shown.yaw = 2.5
  const { jump } = servo.step({ yaw: 2.5, pitch: 0 }, { yaw: 0.2, pitch: 0 })
  assert.ok(Math.abs(jump - 2.3) < 0.01, 'jump ' + jump)
  assert.equal(servo.step({ yaw: 2.5, pitch: 0 }, { yaw: 2.5, pitch: 0 }).jump, 0)
})

test('movement keeps diagonals, resists chatter and ignores drift', () => {
  const none = new Set()
  assert.deepEqual(moveActions(0.1, -0.1, none), [])
  assert.deepEqual(moveActions(0.71, 0.71, none), ['moveForward', 'moveLeft'])
  assert.deepEqual(moveActions(-1, 0, none), ['moveBack'])
  assert.deepEqual(moveActions(0.35, 0, none), [])
  assert.deepEqual(moveActions(0.35, 0, new Set(['moveForward'])), ['moveForward'])
})

test('controllers: missing, hand and malformed sources read as idle', () => {
  const buttons = Array.from({ length: 6 }, (_, i) => ({ pressed: i === 4 }))
  const { left, right } = readControllers([
    { handedness: 'left', gamepad: { axes: [0, 0, 0.5, -1], buttons } },
    { handedness: 'right', hand: {}, gamepad: { axes: [0, 0, 1, 1], buttons } },
    { handedness: 'none', gamepad: { axes: [], buttons: [] } },
  ])
  assert.deepEqual([left.x, left.y, left.lower, left.trigger], [0.5, -1, true, false])
  assert.deepEqual([right.x, right.lower, right.source], [0, false, undefined])
  assert.equal(readControllers([{ handedness: 'left', gamepad: { axes: [], buttons: [] } }]).left.x, 0)
})

test('key overrides are checked and legacy key codes match a keyboard', () => {
  assert.equal(resolveKeys({ fire: 'KeyF' }).fire, 'KeyF')
  assert.equal(resolveKeys({ reload: null }).reload, null)
  assert.equal(resolveKeys({ jump: undefined }).jump, 'Space')
  assert.throws(() => resolveKeys({ shoot: 'KeyF' }), /unknown action/)
  assert.throws(() => resolveKeys({ fire: ' ' }), /KeyboardEvent.code/)
  assert.deepEqual(['KeyW', 'Digit3', 'Space', 'ArrowUp', 'F5', 'Numpad2'].map(keyInfo),
    [['w', 87], ['3', 51], [' ', 32], ['ArrowUp', 38], ['F5', 116], ['2', 98]])
})

test('frame pump moves only the game loop, adopts stranded requests and restores the window', () => {
  let id = 0
  const pending = new Map()
  const request = callback => { pending.set(++id, callback); return id }
  const cancel = key => pending.delete(key)
  const tick = time => { const due = [...pending]; pending.clear(); for (const [, callback] of due) callback(time) }
  globalThis.window = { requestAnimationFrame: request, cancelAnimationFrame: cancel }
  try {
    const pump = createFramePump()
    const log = []
    const loop = time => { log.push(['game', time]); window.requestAnimationFrame(loop) }
    window.requestAnimationFrame(loop)
    tick(1)
    pump.prepare()
    // An emulator starts its own clock while the session opens.
    const clock = time => { log.push(['clock', time]); window.requestAnimationFrame(clock) }
    window.requestAnimationFrame(clock)
    tick(2)
    pump.present()
    log.length = 0
    tick(3)
    assert.deepEqual(log, [['clock', 3]], 'the game must not run outside a headset frame')
    pump.flush(3.5)
    pump.flush(3.6)
    assert.deepEqual(log.slice(1), [['game', 3.5], ['game', 3.6]])
    // A click handler asked for a frame, but the headset browser suspended the window.
    const start = performance.now()
    window.requestAnimationFrame(() => log.push(['late']))
    pump.flush(start + 10)
    assert.ok(!log.some(([name]) => name === 'late'))
    pump.flush(start + 1000)
    assert.ok(log.some(([name]) => name === 'late'))
    // Work the adapter starts for the game joins at once, and cancel still works.
    let ran = false, cancelled = false
    pump.asGame(() => {
      window.requestAnimationFrame(() => { ran = true })
      window.cancelAnimationFrame(window.requestAnimationFrame(() => { cancelled = true }))
    })
    pump.flush(start + 1001)
    assert.deepEqual([ran, cancelled], [true, false])
    pump.release()
    log.length = 0
    tick(9)
    assert.ok(log.some(([name, time]) => name === 'game' && time === 9), 'the window loop continues after exit')
    pump.dispose()
    assert.deepEqual([window.requestAnimationFrame, window.cancelAnimationFrame], [request, cancel])
  } finally { delete globalThis.window }
})
