import test from 'node:test'
import assert from 'node:assert/strict'
import { Euler, Group, Quaternion, Vector3 } from 'three'
import {
  Controller,
  controllerSources,
  kitchenRig,
  resolveGrips,
  trackedTransform,
} from '../games/cooking/xr-tracking.js'
import { handActions, heldPose, poseGrip } from '../games/cooking/hands.js'
import { BOARD, mounts, stationOrder, stationPose } from '../games/cooking/layout.js'
import { Kitchen } from '../games/cooking/game.js'
import { controls } from '../games/cooking/controls.js'
import { targets } from '../games/cooking/targets.js'

const orientation = (yaw = 0, pitch = 0, roll = 0) =>
  new Quaternion().setFromEuler(new Euler(pitch, yaw, roll, 'YXZ'))
const transform = (x = 0, y = 1.62, z = 0, q = orientation()) => ({
  position: new Vector3(x, y, z),
  orientation: q,
})
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} differs from ${b}`)
const same = (a, b) => close(a.distanceTo(b), 0)

// Sample the live button array and the two independent poses without a renderer.
function source(handedness = 'right') {
  return {
    handedness,
    targetRayMode: 'tracked-pointer',
    targetRaySpace: { transform: transform(0.2, 1.1, -0.37) },
    gripSpace: { transform: transform(0.204, 1.084, -0.32, orientation(-0.12, Math.PI / 4)) },
    gamepad: { axes: [0, 0, 0, 0], buttons: Array.from({ length: 6 }, () => ({ pressed: false })) },
  }
}
const poses = { getPose: (s) => s }
function controller(device = source()) {
  const hand = new Controller()
  hand.bind(device)
  hand.read(poses)
  return hand
}
function read(hand, ...events) {
  for (const event of events) hand.event(event)
  hand.read(poses)
  return hand.press
}

test('source order, unhanded pointers, hand tracking and gaze cannot displace a controller', () => {
  const hands = [controller(), controller(source('left'))]
  function expect(sources, right, left) {
    const selected = controllerSources(sources, hands)
    assert.equal(selected[0], right)
    assert.equal(selected[1], left)
  }
  const [right, left] = hands.map((h) => h.source)
  const gaze = { targetRayMode: 'gaze', handedness: 'none' }
  const trackedHand = { ...source(), hand: {} }
  const other = source('none')
  const mixed = [gaze, other, trackedHand, source(), left, right]
  expect(mixed, right, left)
  expect(mixed.reverse(), right, left)
  expect([gaze, other, right], right, other)
  expect([gaze], null, null)
  const second = source('none')
  hands[1].bind(other)
  expect([other, second], second, other)
})

test('grip follows the palm and wrist while the independently stabilised pointing ray stays still', () => {
  const hand = controller()
  const { gripSpace, targetRaySpace } = hand.source
  const player = new Group()
  player.position.set(1.2, 0.18, -0.45)
  player.rotation.y = -Math.PI / 2
  hand.project(player)
  const initialRay = hand.ray.clone()
  same(
    hand.position,
    gripSpace.transform.position.clone().applyQuaternion(player.quaternion).add(player.position),
  )
  same(
    initialRay.origin,
    targetRaySpace.transform.position.clone().applyQuaternion(player.quaternion).add(player.position),
  )
  same(initialRay.direction, new Vector3(1, 0, 0))
  close(hand.orientation.angleTo(player.quaternion), 0)
  const wrist = orientation(0, 0, Math.PI / 2)
  gripSpace.transform.orientation.premultiply(wrist)
  read(hand)
  hand.project(player)
  same(hand.ray.direction, initialRay.direction)
  close(hand.orientation.angleTo(player.quaternion.clone().multiply(wrist)), 0)
  targetRaySpace.transform = null
  gripSpace.transform.position.y += 0.07
  read(hand)
  assert.equal(hand.aim, null)
  assert.equal(hand.continuous, true)
  hand.project(player)
  close(hand.position.y, 1.334)
})

test('trigger and grip edges occur once even when events and pad readings straddle frames', () => {
  const hand = controller()
  const buttons = hand.pad.buttons
  assert.equal(read(hand, 'selectstart').select, true)
  buttons[0].pressed = true
  assert.equal(read(hand).select, false)
  assert.equal(read(hand, 'select', 'selectend').trigger, false)
  assert.equal(read(hand).select, false)
  buttons[0].pressed = false
  buttons[1].pressed = true
  assert.equal(read(hand).squeeze, true)
  assert.equal(read(hand, 'squeezestart').squeeze, false)
  const release = read(hand, 'squeeze', 'squeezeend')
  assert.equal(release.released, true)
  assert.equal(release.cancelled, false)
  assert.equal(read(hand).grip, false)
  buttons[1].pressed = false
  assert.equal(read(hand).released, false)
  buttons[1].pressed = true
  assert.equal(read(hand).squeeze, true)
  buttons[1].pressed = false
  assert.equal(read(hand).released, true)
})

test('between-frame taps, cancellation, and simultaneous trigger and grip edges stay distinct', () => {
  const hand = controller({ ...source(), gamepad: null })
  assert.equal(read(hand, 'selectstart', 'select', 'selectend').select, true)
  assert.equal(read(hand).select, false)
  assert.equal(read(hand, 'selectstart', 'selectend').select, false)
  const grip = read(hand, 'squeezestart', 'selectstart')
  assert.equal(grip.squeeze, true)
  assert.equal(grip.select, false)
  read(hand, 'select', 'selectend')
  const cancel = read(hand, 'squeezeend', 'selectstart')
  assert.equal(cancel.released, true)
  assert.equal(cancel.cancelled, true)
  assert.equal(cancel.select, false)
  read(hand, 'squeezestart')
  const regrip = read(hand, 'squeeze', 'squeezeend', 'squeezestart')
  assert.equal(regrip.released, true)
  assert.equal(regrip.cancelled, true)
  assert.equal(regrip.squeeze, false)
})

test('loss of the viewer, estimated palms and bad transforms break gesture history and unsafe releases', () => {
  assert.equal(trackedTransform(null), null)
  assert.equal(trackedTransform({ transform: transform(NaN) }), null)
  assert.equal(trackedTransform({ transform: transform(0, 0, 0, new Quaternion(0, 0, 0, 0)) }), null)
  const hand = controller()
  const palm = hand.source.gripSpace
  read(hand, 'squeezestart')
  palm.emulatedPosition = true
  read(hand)
  assert.equal(hand.seen, false)
  assert.equal(hand.pad, null)
  palm.emulatedPosition = false
  const released = read(hand, 'squeeze', 'squeezeend')
  assert.equal(released.released, true)
  assert.equal(released.cancelled, true)
  assert.equal(read(hand, 'squeezestart').squeeze, true)
  hand.read(null)
  assert.equal(hand.seen, false)
  assert.equal(read(hand).grip, true)
  assert.equal(hand.continuous, false)
  read(hand)
  assert.equal(hand.continuous, true)
  palm.transform.position.x += 0.63
  assert.equal(read(hand, 'squeeze', 'squeezeend').cancelled, true)
})

test('an estimated-only device can operate until genuine tracking takes over', () => {
  const input = source()
  const { gripSpace: palm, targetRaySpace: ray } = input
  palm.emulatedPosition = ray.emulatedPosition = true
  const hand = controller(input)
  assert.equal(read(hand, 'squeezestart').squeeze, true)
  assert.equal(read(hand, 'squeeze', 'squeezeend').cancelled, false)
  palm.emulatedPosition = ray.emulatedPosition = false
  palm.transform.orientation.identity()
  read(hand)
  assert.equal(hand.continuous, false)
  hand.project(new Group())
  close(hand.orientation.angleTo(ray.transform.orientation), 0)
  assert.equal(read(hand, 'squeezestart').squeeze, true)
  palm.emulatedPosition = ray.emulatedPosition = true
  assert.equal(read(hand, 'squeeze', 'squeezeend').cancelled, true)
  assert.equal(hand.seen, false)
})

test('a replacement controller starts with no inherited edges, even with buttons already held', () => {
  const hand = controller()
  read(hand, 'squeezestart')
  const replacement = source()
  for (const b of replacement.gamepad.buttons) b.pressed = true
  hand.bind(replacement)
  for (let i = 0; i < 2; i++) {
    const p = read(hand)
    for (const key of ['a', 'b', 'select', 'squeeze', 'released']) assert.equal(p[key], false)
  }
  for (const b of replacement.gamepad.buttons) b.pressed = false
  read(hand)
  replacement.gamepad.buttons[4].pressed = true
  assert.equal(read(hand).a, true)
  assert.equal(read(hand).a, false)
  replacement.gamepad.buttons[5].pressed = true
  assert.equal(read(hand).b, true)
})

function withKnife(h) {
  const game = new Kitchen()
  const volumes = targets(game)
  const app = controls(game, volumes)
  const held = [heldPose(), heldPose()]
  const player = new Group()
  const hands = ['right', 'left'].map((side, i) => {
    const input = source(side)
    input.gripSpace.transform.position.copy(volumes.get('knife').center)
    const hand = controller(input)
    hand.events = handActions(i, app, game, volumes, held)
    return hand
  })
  function sample(interrupted = false) {
    for (const [i, hand] of hands.entries()) {
      read(hand)
      held[i].tracked = hand.continuous && !interrupted
      if (!hand.seen) continue
      hand.project(player)
      const id = game.hands[i]
      poseGrip(held[i], id, hand.position, hand.orientation, i, game.items[id])
    }
    resolveGrips(hands, interrupted)
  }
  hands[h].event('squeezestart')
  sample()
  assert.equal(game.hands[h], 'knife')
  return { game, held, hands, sample }
}

test('a same-frame handoff keeps the blade at its handle in either direction', () => {
  for (const h of [0, 1]) {
    const { game, held, hands, sample } = withKnife(h)
    const tip = held[h].tip.clone()
    hands[1 - h].grip.position.z += 0.04
    hands[h].event('squeeze')
    hands[h].event('squeezeend')
    hands[1 - h].event('squeezestart')
    sample()
    assert.equal(game.hands[h], null)
    assert.equal(game.hands[1 - h], 'knife')
    same(held[1 - h].tip, tip)
    assert.ok(!game.events.some((event) => event.type === 'place'))
  }
})

test('only a tracked, completed release lands on the previewed worktop', () => {
  for (const reason of ['normal', 'jump', 'cancel', 'lost', 'recovered']) {
    const {
      game,
      hands: [hand],
      sample,
    } = withKnife(0)
    // The palm sits 91 mm behind the knife origin over the strip of marble.
    hand.grip.position.set(0.07, BOARD + 0.047, 0.475 + 0.091)
    sample()
    const preview = hand.events.preview()
    assert.equal(preview?.target, 'surface')
    const palm = hand.source.gripSpace
    if (reason === 'recovered') {
      palm.emulatedPosition = true
      sample()
      palm.emulatedPosition = false
    }
    if (reason === 'lost') palm.emulatedPosition = true
    if (reason !== 'cancel') hand.event('squeeze')
    hand.event('squeezeend')
    sample(reason === 'jump')
    assert.equal(game.hands[0], null)
    assert.equal(game.loc('knife'), reason === 'normal' ? 'loose' : 'home', reason)
    if (reason === 'normal') assert.deepEqual(game.items.knife.loose, preview.point)
  }
})

function kitchen() {
  const player = new Group()
  const rig = kitchenRig(player)
  const hands = [controller(), controller(source('left'))]
  const viewer = transform(0.47, 1.62, -0.53, orientation(0.7, -0.48))
  const update = (paused = false, seated = false) => {
    for (const hand of hands) read(hand)
    const jumped = rig.update(viewer, hands, 1 / 90, paused, seated)
    for (const hand of hands) if (hand.seen) hand.project(player)
    return jumped
  }
  return { hands, viewer, rig, player, update }
}

test('all six stations preserve physical eye-to-palm offsets and tool length at nonzero room origins', () => {
  const { hands, viewer, rig, player, update } = kitchen()
  for (const id of stationOrder) {
    rig.go(id)
    assert.equal(update(), true)
    const expected = stationPose(id, undefined, true)
    same(rig.head, new Vector3(expected.x, 1.62, expected.z))
    close(rig.heading(), expected.yaw)
    assert.equal(rig.station(), id)
    for (const hand of hands) {
      const offset = hand.grip.position.clone().sub(viewer.position).applyQuaternion(player.quaternion)
      same(hand.position.clone().sub(rig.head), offset)
      const knife = heldPose()
      poseGrip(knife, 'knife', hand.position, hand.orientation, 0)
      close(knife.tip.distanceTo(hand.position), Math.hypot(0.185, 0.022))
    }
  }
})

test('seated travel preserves a lean and recenter keeps the far prep rail within reach', () => {
  const { viewer, rig, update } = kitchen()
  viewer.position.y = 1.16
  rig.go('sink')
  update(false, true)
  close(rig.head.y, 1.477)
  viewer.position.y -= 0.13
  rig.go('prep', mounts.tomato)
  update(false, true)
  close(rig.head.y, 1.347)
  const expected = stationPose('prep', mounts.tomato, true)
  viewer.position.x += 0.17
  update(false, true)
  rig.recenter()
  update(false, true)
  same(rig.head, new Vector3(expected.x, 1.477, expected.z))
  close(rig.heading(), Math.PI)
  assert.equal(rig.station(), 'prep')
})

test('a reference-space reset preserves world position, heading and hand reach', () => {
  const { hands, viewer, rig, update } = kitchen()
  rig.go('pass')
  update()
  const head = rig.head.clone(),
    heading = rig.heading(),
    palm = hands[0].position.clone()
  const delta = orientation(0.44)
  const offset = new Vector3(1, 0.07, -0.44)
  for (const pose of [viewer, hands[0].grip, hands[0].aim]) {
    pose.position.applyQuaternion(delta).add(offset)
    pose.orientation.premultiply(delta)
  }
  rig.originChanged()
  assert.equal(update(), true)
  same(rig.head, head)
  close(rig.heading(), heading)
  same(hands[0].position, palm)
  assert.equal(update(), false)
})

test('looking straight down and snap turning keep a stable heading and rotate about the eyes', () => {
  const { viewer, rig, hands, update } = kitchen()
  rig.go('prep')
  update()
  const head = rig.head.clone()
  for (const pitch of [-1.2, -1.49, -Math.PI / 2, -1.62, -1.8]) {
    viewer.orientation.copy(orientation(0.7, pitch))
    update()
    close(rig.heading(), 0)
  }
  const right = hands[0].pad.axes
  right[2] = 1
  assert.equal(update(), true)
  same(rig.head, head)
  close(rig.heading(), -Math.PI / 6)
  assert.equal(update(), false)
  rig.go('prep')
  update()
  update()
  close(rig.heading(), 0)
  right[2] = 0
  update()
  right[2] = -1
  update()
  close(rig.heading(), Math.PI / 6)
})

test('sticks must neutralise after tracking loss or pause and diagonal speed stays bounded', () => {
  const { hands, rig, update } = kitchen()
  rig.go('prep')
  update()
  const head = rig.head.clone()
  const left = hands[1].pad.axes,
    right = hands[0].pad.axes
  left[2] = left[3] = 0.12
  update()
  same(rig.head, head)
  left[2] = left[3] = right[2] = 1
  update(true)
  update()
  same(rig.head, head)
  close(rig.heading(), 0)
  left[2] = left[3] = right[2] = 0
  update()
  hands[1].source.gripSpace.emulatedPosition = true
  left[2] = left[3] = 1
  update()
  hands[1].source.gripSpace.emulatedPosition = false
  update()
  update()
  same(rig.head, head)
  left[2] = left[3] = 0
  update()
  left[2] = left[3] = 1
  update()
  close(head.distanceTo(rig.head), 1.29 / 90)
})

test('estimated controllers can be used from startup but cannot replace a lost tracked grip', () => {
  const device = source()
  for (const pose of [device.targetRaySpace, device.gripSpace]) pose.emulatedPosition = true
  const hand = controller(device)
  assert.equal(hand.seen, true)
  assert.equal(read(hand, 'squeezestart').squeeze, true)
  assert.equal(hand.continuous, true)
  for (const pose of [device.targetRaySpace, device.gripSpace]) pose.emulatedPosition = false
  read(hand)
  assert.equal(hand.seen, true)
  assert.equal(hand.continuous, false)
  read(hand)
  assert.equal(hand.continuous, true)
  for (const pose of [device.targetRaySpace, device.gripSpace]) pose.emulatedPosition = true
  const release = read(hand, 'squeeze', 'squeezeend')
  assert.equal(hand.seen, false)
  assert.equal(release.released, true)
  assert.equal(release.cancelled, true)
})
