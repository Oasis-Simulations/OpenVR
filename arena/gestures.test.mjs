import assert from 'node:assert/strict'
import test from 'node:test'
import { Matrix4, Quaternion, Vector3 as V } from 'three'
import { libraryHandPoses } from 'iwer/lib/device/configs/hand/library.js'
import { createGestures } from './gestures.js'

// Use IWER's articulated hand skeletons in a minimal frame, so every
// recognition test exercises joint decoding as well as the temporal rules.
const forward = new V(0, 0, -1)
const head = new V(0, 1.6, 0)
const referenceSpace = {}
const pose = (position, orientation = new Quaternion()) => ({ transform: { position, orientation } })
function hand(handedness = 'left') {
  const src = { hand: new Map(), handedness, targetRaySpace: pose(new V(.17, 1.35, -.34)) }
  function set(name, z = -.45, x = -.17, back = false) {
    const skeleton = libraryHandPoses[name].jointTransforms
    // Wrist -Z points along extended fingers and -Y out through the palm.
    const root = new Matrix4().makeRotationX(Math.PI / 2)
    if (back) root.premultiply(new Matrix4().makeRotationY(Math.PI))
    root.setPosition(x, 1.3, z)
    root.multiply(new Matrix4().fromArray(skeleton.wrist.offsetMatrix).invert())
    for (const [key, joint] of Object.entries(skeleton)) {
      const point = new V().fromArray(joint.offsetMatrix, 12).applyMatrix4(root)
      src.hand.set(key, pose(point))
    }
  }
  set('open')
  return { src, set }
}

function game(...sources) {
  const gestures = createGestures()
  const frame = { session: { inputSources: sources }, getPose: s => s, getJointPose: s => s }
  const rig = new Matrix4()
  function step(t, enabled = true) {
    return gestures.update(frame, referenceSpace, rig, head.clone().applyMatrix4(rig),
      forward.clone().transformDirection(rig), t, enabled)
  }
  return { gestures, step, rig, frame }
}

function controller() {
  const buttons = [{ pressed: false }, { pressed: false }]
  const p = new V(-.18, 1.35, -.25)
  const src = { handedness: 'left', gamepad: { buttons }, targetRaySpace: pose(p), gripSpace: pose(p) }
  return { src, p, buttons }
}

test('outward palm charges once at arm length and must be lowered to recharge', () => {
  const { src, set } = hand()
  const { step } = game(src)
  assert.equal(step(0).leftHand, true)
  for (let t = 20; t <= 400; t += 20) {
    const out = step(t)
    assert.equal(out.cast, null)
    assert.ok(out.charge > 0 && out.charge < 1)
  }
  const cast = step(420).cast
  assert.equal(cast.type, 'eye')
  assert.ok(cast.dir.dot(forward) > .96)
  for (let t = 440; t <= 1000; t += 20) assert.equal(step(t).cast, null)
  set('fist')
  for (let t = 1020; t <= 1160; t += 20) step(t)
  set('flat')
  for (let t = 1180; t < 1600; t += 20) assert.equal(step(t).cast, null)
  assert.equal(step(1600).cast.type, 'eye')
})

test('fist, bent fingers, palm towards face, short reach and brief waves do not trigger an eye', () => {
  const { src, set } = hand()
  const { step } = game(src)
  for (const args of [['fist'], ['peace'], ['cup'], ['claw'], ['pinch-middle'], ['open', -.48, -.14, true], ['open', -.1]]) {
    set(...args)
    for (let t = 0; t <= 600; t += 30) assert.equal(step(t).cast, null)
  }
  set('open')
  for (let t = 0; t <= 320; t += 20) assert.equal(step(t).cast, null)
  set('fist')
  assert.equal(step(340).charge, 0)
})

test('snap then throw casts exactly one curved flash in world space and suppresses the follow-through palm', () => {
  const { src, set } = hand()
  const { step, rig } = game(src)
  rig.makeRotationY(Math.PI / 2).setPosition(2, 0, -3)
  set('pinch-middle', -.23)
  assert.ok(step(0).primed)
  set('open', -.23)
  assert.ok(step(35).primed)
  set('open', -.28)
  assert.equal(step(68).cast, null)
  set('open', -.37)
  const { cast, left, primed } = step(100)
  assert.equal(cast.type, 'flash')
  assert.equal(cast.left, true)
  assert.ok(cast.dir.x < -.98)
  assert.ok(left.x < 1.7 && left.z < -2.7)
  assert.ok(cast.origin.equals(left))
  assert.equal(primed, false)
  for (let t = 120; t <= 1300; t += 20) assert.equal(step(t).cast, null)
})

test('snap with no throw times out, slow separation and waving alone are ignored', () => {
  const { src, set } = hand()
  const { step } = game(src)
  set('pinch-middle', -.21)
  step(0)
  set('fist', -.21)
  assert.ok(step(30).primed)
  for (let t = 50; t <= 1200; t += 20) {
    set('fist', -.21 + Math.sin(t) * .006)
    assert.equal(step(t).cast, null)
  }
  set('fist', -.44)
  assert.equal(step(1230).cast, null)
  set('pinch-middle', -.21)
  step(1280)
  const thumb = src.hand.get('thumb-tip').transform.position
  thumb.copy(src.hand.get('middle-finger-tip').transform.position).add(new V(.032, 0, 0))
  for (let t = 1300; t <= 1480; t += 20) step(t)
  set('open', -.38)
  assert.equal(step(1520).cast, null)
  assert.equal(step(1540).primed, false)
})

test('missing hand data cancels a stale snap, while one missing frame is tolerated', () => {
  const { src, set } = hand()
  const { step } = game(src)
  set('pinch-middle', -.23)
  step(0)
  src.hand.delete('thumb-tip')
  assert.equal(step(20).left, null)
  set('fist', -.23)
  assert.ok(step(40).primed)
  src.hand.delete('wrist')
  assert.equal(step(160).cast, null)
  set('open', -.47)
  assert.equal(step(190).cast, null)
  assert.equal(step(220).primed, false)
})

test('a resumed tracking stream cannot retrigger an eye until the player lowers their hand', () => {
  const { src, set } = hand()
  const { step, frame } = game(src)
  for (let t = 0; t < 420; t += 20) step(t)
  assert.equal(step(420).cast.type, 'eye')
  frame.session.inputSources = []
  assert.equal(step(740).left, null)
  frame.session.inputSources = [src]
  for (let t = 760; t < 1440; t += 40) assert.equal(step(t).cast, null)
  set('open', -.15)
  for (let t = 1440; t <= 1560; t += 40) step(t)
  set('open', -.45)
  for (let t = 1600; t < 2020; t += 20) step(t)
  assert.equal(step(2020).cast.type, 'eye')
})

test('controller trigger throw needs forward motion and release, with signed curve', () => {
  const { src, p, buttons } = controller()
  const { step } = game(src)
  buttons[0].pressed = true
  assert.ok(step(0).primed)
  p.set(-.12, 1.36, -.34)
  assert.equal(step(50).cast, null)
  p.set(-.02, 1.4, -.48)
  assert.equal(step(100).cast, null)
  buttons[0].pressed = false
  const { cast } = step(140)
  assert.equal(cast.type, 'flash')
  assert.equal(cast.left, false)
  assert.ok(cast.dir.x > .2)
  assert.equal(step(170).cast, null)
})

test('moving the rig, releasing a static trigger or tapping grip does not cast, holding extended grip does', () => {
  const { src, p, buttons } = controller()
  const { rig, step } = game(src)
  buttons[0].pressed = true
  step(0)
  rig.setPosition(0, 0, -4)
  buttons[0].pressed = false
  assert.equal(step(60).cast, null)
  p.z = -.53
  buttons[1].pressed = true
  for (let t = 90; t <= 330; t += 30) assert.equal(step(t).cast, null)
  buttons[1].pressed = false
  assert.equal(step(360).charge, 0)
  buttons[1].pressed = true
  for (let t = 390; t < 810; t += 30) assert.equal(step(t).cast, null)
  const { cast } = step(810)
  assert.equal(cast.type, 'eye')
  assert.equal(cast.origin.z, -4.53)
})

test('menu keeps a local right hand ray with pinch hysteresis and independently inhibits spells', () => {
  const left = hand()
  const { src } = hand('right')
  const { step, rig, gestures } = game(left.src, src)
  rig.setPosition(5, 0, 0)
  const index = src.hand.get('index-finger-tip').transform.position
  const thumb = src.hand.get('thumb-tip').transform.position
  assert.equal(step(0, false).right.pressed, false)
  thumb.copy(index).add(new V(.01, 0, 0))
  assert.equal(step(20, false).right.pressed, true)
  thumb.x = index.x + .024
  assert.equal(step(40, false).right.pressed, true)
  const ray = src.targetRaySpace
  src.targetRaySpace = null
  assert.equal(step(60, false).right, null)
  src.targetRaySpace = ray
  thumb.x = index.x + .008
  assert.equal(step(80, false).right.pressed, false)
  thumb.x = index.x + .042
  for (let t = 100; t < 700; t += 20) {
    const out = step(t, false)
    assert.equal(out.cast, null)
    assert.equal(out.charge, 0)
    assert.equal(out.right.position.x, .17)
  }
  gestures.reset()
  thumb.x = index.x + .01
  assert.equal(step(0).right.pressed, true)
})
