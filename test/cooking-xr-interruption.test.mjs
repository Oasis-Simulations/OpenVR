import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { Group, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { controls } from '../games/cooking/controls.js'
import { Kitchen } from '../games/cooking/game.js'
import { spoutHeight } from '../games/cooking/hands.js'
import { BOARD, mounts } from '../games/cooking/layout.js'
import { targets } from '../games/cooking/targets.js'

// Exercise the real XR frame loop and spatial labels without a renderer.
// Confine the canvas and session stubs to the bundle, away from Node's globals.
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('../games/cooking/xr.js', import.meta.url))],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  loader: { '.webp': 'empty' },
  banner: { js: 'const navigator = {}, document = {}, Image = class {}' },
  footer: { js: 'export { navigator, document }' },
})
const { createXR, navigator, document } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)
const v = (...args) => new Vector3(...args)
const pose = (position = v()) => ({ transform: { position, orientation: new Quaternion() } })

async function kitchen(station = 'prep', emulated = false) {
  const g = new Kitchen()
  const volumes = targets(g)
  const app = controls(g, volumes)
  app.input = { station: () => station, cancel() {} }
  const labels = []
  const context = new Proxy(
    { measureText: (s) => ({ width: s.length * 8 }), fillText: (text) => labels.push(text) },
    { get: (ctx, name) => ctx[name] ?? (() => {}) },
  )
  document.createElement = () => ({ getContext: () => context })
  document.getElementById = () => ({})
  const sources = ['right', 'left'].map((handedness) => {
    const palm = { ...pose(v(0, 1.3, -0.3)), emulatedPosition: emulated }
    return {
      handedness,
      targetRayMode: 'tracked-pointer',
      gripSpace: palm,
      targetRaySpace: palm,
      gamepad: { buttons: [{ pressed: false }, { pressed: false }] },
    }
  })
  const session = Object.assign(new EventTarget(), { visibilityState: 'visible', inputSources: sources })
  navigator.xr = { isSessionSupported: async () => true, requestSession: async () => session }
  const space = new EventTarget()
  const xr = {
    getSession() {},
    setReferenceSpaceType() {},
    setSession() {},
    setFoveation() {},
    getReferenceSpace: () => space,
  }
  const player = new Group()
  const view = { player, scene: new Group(), camera: new PerspectiveCamera(), renderer: { xr } }
  const visuals = { grip: [], placements: [null, null] }
  const vr = (app.vr = createXR(app, view, g, volumes, visuals))
  await vr.enter()
  assert.ok(vr.active, vr.error)
  const viewer = pose(v(0, 1.62, 0))
  const frame = { getViewerPose: () => viewer, getPose: (s) => s }
  const dt = 1 / 90
  let time = 0
  function tick(count = 1) {
    for (let i = 0; i < count; i++) {
      g.tick(dt)
      if (!g.paused) time += dt
      vr.frame(frame, dt, time)
      for (const event of g.events) vr.action(event)
      g.events.length = 0
    }
  }
  function move(h, world, rotation = new Quaternion()) {
    const { position, orientation } = sources[h].gripSpace.transform
    const inverse = player.quaternion.clone().invert()
    const to = world.clone().sub(player.position).applyQuaternion(inverse)
    const q = inverse.multiply(rotation)
    for (let n = Math.max(1, Math.ceil(position.distanceTo(to) / 0.2)); n > 0; n--) {
      position.lerp(to, 1 / n)
      orientation.slerp(q, 1 / n)
      tick()
    }
  }
  function point(h, world, id) {
    const aim = volumes.get(id).center.clone().sub(world).normalize()
    move(h, world, new Quaternion().setFromUnitVectors(v(0, 0, -1), aim))
    assert.equal(vr.activeTarget?.id, id)
  }
  function button(h, index, down, ...events) {
    const inputSource = sources[h]
    inputSource.gamepad.buttons[index].pressed = down
    for (const type of events) session.dispatchEvent(Object.assign(new Event(type), { inputSource }))
  }
  function grab(h, id) {
    move(h, volumes.get(id).center)
    button(h, 1, true, 'squeezestart')
    tick()
    assert.equal(g.hands[h], id)
  }
  tick(2)
  return {
    g,
    app,
    volumes,
    visuals,
    vr,
    viewer,
    player,
    sources,
    space,
    labels,
    button,
    grab,
    move,
    point,
    tick,
  }
}

test('a trigger-held bottle stays latched through a pause and reference reset until upright', async () => {
  for (const h of [0, 1]) {
    const { g, app, volumes, visuals, viewer, sources, space, button, move, point, tick } = await kitchen()
    g.cook.plate.sequence = Array.from({ length: 8 }, (_, i) => (i % 2 ? 'mozzarella' : 'tomato'))
    point(
      h,
      volumes
        .get('oil')
        .center.clone()
        .add(v(0, 0.19, 0.26)),
      'oil',
    )
    button(h, 0, true, 'selectstart')
    tick()
    button(h, 0, false, 'select', 'selectend')
    tick()
    assert.equal(g.hands[h], 'oil')
    const roll = new Quaternion().setFromAxisAngle(v(0, 0, 1), h ? -1.78 : 1.78)
    const mouth = v()
      .copy(mounts.plate)
      .add(v(0, 0.179, 0))
    const palm = mouth.sub(v(0, spoutHeight.oil * 0.55, 0).applyQuaternion(roll))
    move(h, palm, roll)
    tick(25)
    app.open('pause')
    tick()
    app.open('')
    tick(25)
    assert.equal(g.cook.oil, 0, 'a partial pour must restart after a pause')
    tick(23)
    assert.equal(g.cook.oil, 1)
    app.open('pause')
    tick(2)
    app.open('')
    tick(48)
    assert.equal(g.cook.oil, 1)
    const before = visuals.grip[h].tip.clone()
    for (const p of [viewer, ...sources.map((s) => s.gripSpace)]) p.transform.position.add(v(1, 0.03, -0.7))
    space.dispatchEvent(new Event('reset'))
    tick(48)
    assert.ok(before.distanceTo(visuals.grip[h].tip) < 1e-6)
    assert.equal(g.cook.oil, 1)
    move(h, palm)
    move(h, palm, roll)
    tick(48)
    assert.equal(g.cook.oil, 2)
  }
})

async function plating(h) {
  const rig = await kitchen()
  const { g, grab, move, visuals } = rig
  for (const id of ['tomato', 'mozzarella']) Object.assign(g.items[id], { clean: true, cuts: 3 })
  grab(h, 'tomato')
  grab(1 - h, 'plate')
  move(1 - h, v(0.41 + (h ? 0.113 : -0.113), 1.095, 0.32))
  move(h, v(0.41, 1.31, 0.37))
  assert.equal(visuals.placements[h]?.target, 'plate')
  assert.equal(visuals.placements[1 - h]?.target, 'surface')
  return rig
}

test('simultaneous releases plate the slice before setting down the dish in either hand', async () => {
  for (const h of [0, 1]) {
    const { g, button, tick } = await plating(h)
    for (const hand of [0, 1]) button(hand, 1, false, 'squeeze', 'squeezeend')
    tick()
    assert.deepEqual(g.cook.plate.sequence, ['tomato'])
    assert.equal(g.loc('plate'), 'loose')
    assert.deepEqual(g.hands, [null, null])
  }
})

test('an early pad release waits for squeeze completion and never plates a cancelled slice', async () => {
  for (const result of ['complete', 'cancel', 'missing']) {
    const { g, button, tick } = await plating(0)
    button(0, 1, false)
    tick()
    assert.deepEqual(g.hands, ['tomato', 'plate'])
    assert.deepEqual(g.cook.plate.sequence, [])
    if (result === 'complete') button(0, 1, false, 'squeeze')
    if (result !== 'missing') button(0, 1, false, 'squeezeend')
    tick()
    assert.deepEqual(g.hands, [null, 'plate'])
    assert.deepEqual(g.cook.plate.sequence, result === 'complete' ? ['tomato'] : [])
  }
})

test('an emulated gamepad-only controller can still release a knife on the first frame', async () => {
  const { g, button, volumes, visuals, tick, move } = await kitchen('prep', true)
  move(1, volumes.get('knife').center)
  button(1, 1, true)
  tick()
  move(1, v(0.07, BOARD + 0.047, 0.566))
  assert.equal(visuals.placements[1]?.target, 'surface')
  button(1, 1, false)
  tick()
  assert.equal(g.loc('knife'), 'loose')
})

test('assisted pickup follows the displayed head distance even with a long or short ray', async () => {
  for (const h of [0, 1]) {
    const { g, vr, player, viewer, labels, point, button, tick } = await kitchen('sink')
    const head = () => viewer.transform.position.clone().add(player.position)
    point(h, head().add(v(0.62, -0.25, -0.12)), 'mix')
    assert.ok(vr.activeTarget.distance < 1.5)
    const bowlLabel = () => labels.findLast((s) => s.startsWith('Mixing bowl'))
    assert.match(bowlLabel(), /Go closer/)
    button(h, 1, true, 'squeezestart')
    tick()
    assert.equal(g.hands[h], null)
    button(h, 1, false, 'squeeze', 'squeezeend')
    tick()
    viewer.transform.position.x += 0.26
    point(h, head().add(v(0.1, -0.25, -0.12)), 'mix')
    assert.ok(vr.activeTarget.distance > 1.5)
    assert.match(bowlLabel(), /Pick up/)
    button(h, 1, true, 'squeezestart')
    tick()
    assert.equal(g.hands[h], 'mix')
  }
})
