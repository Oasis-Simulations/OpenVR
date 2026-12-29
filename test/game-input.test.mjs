import assert from 'node:assert/strict'
import test from 'node:test'
import { createGameInput } from '../dist/game-input.js'

function controller(handedness, x = 0, y = 0, pressed = []) {
  const buttons = Array.from({ length: 6 }, (_, i) => ({ pressed: pressed.includes(i) }))
  return { handedness, gamepad: { axes: [0, 0, x, y], buttons } }
}

test('movement sticks hold diagonals, tolerate jitter and release before reversal', () => {
  const events = []
  const input = createGameInput(event => events.push(event))
  for (const [x, y] of [[0.32, -0.25], [0.7, -0.7], [0.35, -0.4], [-0.7, 0.7], [0, 0]]) {
    input.update([controller('left', x, y)], 1 / 72)
  }
  assert.deepEqual(events.map(e => [e.code, e.down]), [
    ['KeyW', true], ['KeyD', true], ['KeyW', false], ['KeyD', false],
    ['KeyS', true], ['KeyA', true], ['KeyS', false], ['KeyA', false],
  ])
})

test('Quest triggers, grips and face buttons send one down/up pair across removal and reset', () => {
  const events = []
  const input = createGameInput(event => events.push(event))
  const left = controller('left', 0, 0, [0, 1, 4, 5])
  const right = controller('right', 0, 0, [0, 1, 4, 5])
  const expected = [
    { type: 'button', button: 2, down: true },
    { type: 'key', code: 'ShiftLeft', down: true },
    { type: 'key', code: 'KeyR', down: true },
    { type: 'key', code: 'Escape', down: true },
    { type: 'button', button: 0, down: true },
    { type: 'key', code: 'KeyE', down: true },
    { type: 'key', code: 'Space', down: true },
    { type: 'key', code: 'KeyC', down: true },
  ]
  input.update([left, right], 0)
  input.update([left, right], 1 / 90)
  assert.deepEqual(events.splice(0), expected)
  input.update([right, { ...left, hand: {} }, controller('none', 1, 1, [0])], 1 / 90)
  const release = expected.map(e => ({ ...e, down: false }))
  assert.deepEqual(events.splice(0), release.slice(0, 4))
  input.reset()
  input.reset()
  assert.deepEqual(events, release.slice(4))
})

test('right stick respects the deadzone, bounds pauses and accumulates fine aim across frame rates', () => {
  const events = []
  const input = createGameInput(event => events.push(event))
  for (const dt of [0, NaN, -1]) input.update([controller('right', 1)], dt)
  input.update([controller('right', 0.1, -0.1)], 1 / 72)
  assert.deepEqual(events, [])
  input.update([controller('right', 1, -1)], 5)
  assert.deepEqual(events.pop(), { type: 'look', dx: 42, dy: -42 })
  for (const fps of [72, 90, 120]) {
    input.reset()
    for (let i = 0; i < fps; i++) input.update([controller('right', 0, -0.244)], 1 / fps)
    assert.equal(events.splice(0).reduce((sum, e) => sum + e.dy, 0), -12)
  }
})
