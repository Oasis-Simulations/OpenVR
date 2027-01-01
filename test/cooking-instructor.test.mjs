import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { Box3, Group, Quaternion, Vector3 } from 'three'
import { Kitchen } from '../games/cooking/game.js'
import { mounts } from '../games/cooking/layout.js'
import { RECIPES } from '../games/cooking/recipes.js'
import { kitchenRig } from '../games/cooking/xr-tracking.js'

// Exercise the actual batched model. Only the name tag needs a canvas.
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('../games/cooking/instructor.js', import.meta.url))],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  loader: { '.webp': 'empty' },
  banner: { js: 'const document = { createElement: () => ({ getContext: () => ({ fillText() {} }) }) }' },
})
const { createChef } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)

function scene() {
  const g = new Kitchen()
  const chef = createChef(new Group())
  const [, head, left, right] = chef.body.children
  const eyes = head.children[1],
    pupils = eyes.children[1]
  const player = { x: 2.17, y: 1.55, z: 1.05 }
  let time = 0
  function advance(seconds, hz = 60) {
    for (let i = 0; i < Math.round(seconds * hz); i++) {
      time += 1 / hz
      chef.update(time, 1 / hz, player, g)
    }
  }
  function pose() {
    return [head, eyes, pupils, left, left.children[1], right, right.children[1]].flatMap((part) => [
      ...part.position,
      ...part.quaternion,
      ...part.scale,
    ])
  }
  return { chef, g, head, left, right, eyes, pupils, player, advance, pose }
}

function present(g) {
  g.items.plate.place = 'pass'
  const c = g.cook
  if (g.id === 'caprese') {
    c.plate.tomato = c.plate.mozzarella = 4
    g.items.basil.place = 'plate'
    c.oil = c.salt = 1
  } else if (g.id === 'soup') {
    c.plate.soup = 2
    c.simmerStirs = 3
  } else if (g.id === 'eggs') {
    c.eggPeak = 72
    c.plate.main = true
    g.items.chives.place = 'plate'
  } else {
    c.check = 64
    c.plate.main = true
    if (g.id === 'steak') c.rest = 190
    else c.ovenTime = true
  }
  assert.ok(g.canServe)
}

test('Lucia looks at the dish once, then waits for the bell without waving or nodding', () => {
  const { chef, g, head, pupils, left, advance } = scene()
  assert.deepEqual(chef.body.position.toArray(), [4.166, 1.025, 0.448])
  let draws = 0,
    vertices = 0,
    corners = 0
  chef.body.traverse((part) => {
    if (part.isMesh) {
      draws++
      const n = part.geometry.attributes.position.count
      vertices += n
      corners += part.geometry.index?.count ?? n
    }
  })
  assert.equal(draws, 14)
  assert.ok(vertices < corners * 0.3, 'shared vertices keep the animated model compact')
  advance(2)
  const idle = head.rotation.clone()
  const rest = left.children[1].quaternion.clone()
  present(g)
  advance(0.1)
  assert.ok(pupils.position.y < -0.001 && head.rotation.x < 0.16, 'eyes move first')
  advance(0.5)
  assert.ok(head.rotation.x > 0.29 && head.rotation.x < 0.36 && Math.abs(head.rotation.y) < 0.03)
  advance(1)
  for (let i = 0; i < 720; i++) {
    advance(1 / 60)
    assert.ok(Math.abs(head.rotation.x - idle.x) < 0.002)
    assert.ok(Math.abs(head.rotation.y - idle.y) < 0.002)
    assert.ok(left.children[1].quaternion.equals(rest))
  }
  assert.ok(g.use('bell'))
  chef.approve()
  advance(0.6)
  assert.ok(head.rotation.x > 0.29, 'a late bell gets a fresh look')
  advance(0.65)
  assert.ok(Math.abs(head.rotation.x - idle.x) < 0.01)
  advance(0.25)
  assert.ok(head.rotation.x > idle.x + 0.1)
})

test('all five dishes use their actual result, with one measured reply and hands clear of the pass', () => {
  const { chef, g, head, left, right, advance } = scene()
  const bounds = new Box3()
  const palm = new Vector3()
  function clearance() {
    chef.body.updateMatrixWorld(true)
    for (const arm of [left, right]) {
      bounds.setFromObject(arm, true)
      assert.ok(bounds.min.y > mounts.counter.y, 'counter penetration at ' + bounds.min.y)
      assert.ok(bounds.max.y < 1.5, 'hand raised above shoulder')
    }
    return palm.set(0, -0.226, 0.008).applyMatrix4(left.children[1].matrixWorld).y
  }
  const rest = clearance()
  const nod = [],
    lift = []
  for (const [index, recipe] of RECIPES.entries()) {
    g.start(index)
    advance(1)
    const idle = head.rotation.x
    const arm = left.rotation.z
    present(g)
    g.fault('technique', 'Technique', [0, 15, 35, 60, 0][index])
    assert.ok(g.use('bell'), recipe.id)
    assert.ok(g.paused && g.menu === 'result')
    chef.approve()
    const { stars } = g.completed
    let peak = 0,
      height = 0,
      dips = 0,
      dipping = false
    for (let i = 0; i < 180; i++) {
      advance(1 / 60)
      if (i < 74) {
        assert.equal(left.rotation.z, arm, 'no reward during the inspection')
        continue
      }
      const hand = clearance()
      const angle = head.rotation.x - idle
      if (angle > 0.025 && !dipping) dips++
      dipping = angle > 0.025
      peak = Math.max(peak, angle)
      height = Math.max(height, hand - rest)
    }
    assert.equal(dips, stars ? 1 : 0)
    nod[stars] = peak
    lift[stars] = height
    assert.equal(left.rotation.z, arm)
    chef.approve()
    advance(1.5)
    assert.ok(Math.abs(head.rotation.x - idle) < 0.001, 'duplicate event must not replay a nod')
  }
  assert.ok(nod[3] > nod[2] && nod[2] > nod[1] && nod[1] > nod[0])
  assert.ok(lift[3] > lift[2] && lift[2] > lift[1] && lift[0] === 0)
})

test('unready, unsafe and discarded plates never earn an approving gesture', () => {
  const { chef, g, head, left, advance } = scene()
  advance(2)
  const idle = head.rotation.x
  const arm = left.children[1].quaternion.clone()
  g.items.plate.place = 'pass'
  for (const state of ['incomplete', 'dirty', 'discarded']) {
    if (state === 'dirty') {
      present(g)
      g.dirty = true
    }
    if (state === 'discarded') {
      g.dirty = false
      g.cook.expired = true
      assert.ok(g.discard())
    }
    assert.equal(g.canServe, false)
    chef.approve()
    for (let i = 0; i < 180; i++) {
      advance(1 / 60)
      assert.ok(Math.abs(head.rotation.x - idle) < 0.001 && !head.rotation.z)
      assert.ok(left.children[1].quaternion.equals(arm))
    }
  }
})

test('pause and photo review freeze the pose, and a same-recipe restart clears the response', () => {
  const { chef, g, left, player, advance, pose } = scene()
  const initial = pose()
  present(g)
  advance(0.3)
  g.menu = 'pause'
  const looking = pose()
  player.z = -1.2
  advance(6)
  assert.deepEqual(pose(), looking)
  g.menu = ''
  assert.ok(g.use('bell'))
  chef.approve()
  advance(1.55)
  assert.ok(left.rotation.z > 0.19)
  g.menu = 'inspect'
  const reply = pose()
  advance(6)
  assert.deepEqual(pose(), reply)
  g.menu = 'result'
  advance(0.1)
  assert.notDeepEqual(pose(), reply)
  g.start(g.index)
  chef.update(200, 0, player, g)
  assert.deepEqual(pose(), initial)
})

test('reduced motion stays still and re-enabling it does not queue an old reply', () => {
  const { chef, g, head, left, advance, pose } = scene()
  g.motion = false
  advance(0.2)
  const initial = pose()
  present(g)
  assert.ok(g.use('bell'))
  chef.approve()
  for (let i = 0; i < 40; i++) {
    advance(0.2)
    assert.deepEqual(pose(), initial)
  }
  const rest = left.children[1].quaternion.clone()
  g.motion = true
  for (let i = 0; i < 180; i++) {
    advance(1 / 60)
    assert.ok(head.rotation.x < 0.07 && !head.rotation.z)
    assert.ok(left.children[1].quaternion.equals(rest))
  }
})

test('Lucia follows the tracked head through a crouch and a room-scale lean at the pass', () => {
  const { head, player, advance } = scene()
  const origin = new Group()
  const rig = kitchenRig(origin)
  const viewer = { position: new Vector3(1.2, 1.76, -0.4), orientation: new Quaternion() }
  function look() {
    rig.update(viewer, [{}, {}], 1 / 90, false, false)
    Object.assign(player, rig.head)
    advance(0.8, 90)
    return head.rotation.clone()
  }
  rig.go('pass')
  const upright = look()
  const floor = origin.position.clone()
  viewer.position.set(1.5, 0.93, -0.4)
  const bent = look()
  assert.ok(origin.position.equals(floor))
  assert.ok(bent.x - upright.x > 0.15)
  assert.ok(Math.abs(bent.y - upright.y) > 0.1)
  viewer.position.set(1.2, 1.76, -0.4)
  const again = look()
  assert.ok(Math.abs(again.x - upright.x) < 0.002)
  assert.ok(Math.abs(again.y - upright.y) < 0.002)
})

test('brief irregular blinks and bounded turns keep the XR floor offset out of her gaze', () => {
  const { eyes, head, player, advance } = scene()
  Object.assign(player, { x: 2.75, y: 0, z: 3 })
  const starts = []
  let closed = 0
  for (let i = 0; i < 20 * 90; i++) {
    if (i === 900) player.z = -3
    const yaw = head.rotation.y
    advance(1 / 90, 90)
    assert.ok(Math.abs(head.rotation.y - yaw) < 2.1 / 90)
    assert.ok(Math.abs(head.rotation.y) < 0.5 && head.rotation.x < 0.1)
    if (eyes.scale.y < 0.95) {
      if (!closed) starts.push(i)
      closed++
    } else if (closed) {
      assert.ok(closed >= 10 && closed <= 19)
      closed = 0
    }
  }
  assert.ok(head.rotation.y < -0.4)
  assert.ok(starts.length >= 3 && starts.length <= 7)
  assert.notEqual(starts[2] - starts[1], starts[1] - starts[0])
})
