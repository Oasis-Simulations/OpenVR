import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { Euler, Quaternion, Vector3 } from 'three'
import { knifeContacts } from '../games/cooking/blade.js'
import { Kitchen } from '../games/cooking/game.js'
import { handActions, heldPose, poseGrip } from '../games/cooking/hands.js'
import { BOARD } from '../games/cooking/layout.js'
import { Blade } from '../games/cooking/motion.js'
import { RECIPES } from '../games/cooking/recipes.js'
import { cutPoint, targets } from '../games/cooking/targets.js'

const up = new Vector3(0, 1, 0)
const middle = new Vector3(0, -0.022, -0.094)
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' should be close to ' + b)

// Read the profile from the actual mesh. Leave only its texture files out
// of this Node run so it needs no renderer, canvas or image decoder.
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('../games/cooking/equipment.js', import.meta.url))],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  loader: { '.webp': 'empty' },
})
const { knife: knifeModel } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)
const steel = knifeModel().children[0]
steel.updateWorldMatrix(true, false)
const edge = steel.geometry.parameters.shapes
  .getPoints()
  .slice(0, 4)
  .map(({ x, y }) => new Vector3(x, y, 0).applyMatrix4(steel.matrixWorld))

function board(lesson = 'caprese', id = 'tomato', yaw = 0, slot = 0) {
  const g = new Kitchen(
    {},
    RECIPES.findIndex((r) => r.id === lesson),
  )
  const food = g.items[id]
  Object.assign(food, { place: 'board', slot, clean: true, yaw })
  assert.ok(g.grab('knife'))
  const volumes = targets(g)
  const pose = heldPose()
  const knife = knifeContacts(g, volumes, pose)
  // Position a vertex of the knife model (equipment.js) relative to the
  // ingredient, then work back to the controller and let poseGrip drive it.
  function at(height, x = 0, z = 0) {
    return new Vector3(x, 0, z)
      .applyAxisAngle(up, food.yaw)
      .add(cutPoint(g, id))
      .setY(BOARD + height)
  }
  function place(height, { vertex = middle, pitch = 0, skew = 0, roll = 0, x, z } = {}) {
    const q = new Quaternion().setFromEuler(new Euler(pitch, food.yaw + skew, roll, 'YXZ'))
    poseGrip(pose, 'knife', new Vector3(), q, 0)
    const gripToEdge = vertex.clone().applyQuaternion(q).add(pose.position)
    poseGrip(pose, 'knife', at(height, x, z).sub(gripToEdge), q, 0)
  }
  function sample(t, height, options) {
    place(height, options)
    return knife.sample(t)
  }
  return { g, food, pose, knife, at, sample, place, volumes }
}

test('heel, bevel and tip cross exactly where the visible edge touches a turned guide', () => {
  const points = edge.slice(1).map((end, i) => edge[i].clone().lerp(end, 0.5))
  for (const vertex of [...edge, ...points])
    for (const [pitch, skew, roll] of [
      [0, 0, 0],
      [-0.51, 0.31, 0.45],
      [0.53, -0.27, -0.32],
    ]) {
      const { at, sample } = board('caprese', 'mozzarella', 1.16)
      const stroke = { vertex, pitch, skew, roll }
      assert.equal(sample(0, 0.115, stroke), undefined)
      assert.equal(sample(0.12, 0.0194, stroke), undefined)
      const hit = sample(0.135, 0.0185, stroke)
      assert.equal(hit?.id, 'mozzarella')
      close(hit.cutPoint.distanceTo(at(0.019)), 0)
      close(hit.offset, 0)
      close(hit.draw, 0)
    }
})

test('every guided slice can be cut at a rotated board slot and the finished pile stops reacting', () => {
  for (const [lesson, id] of [
    ['caprese', 'tomato'],
    ['caprese', 'mozzarella'],
    ['eggs', 'chives'],
    ['soup', 'tomato'],
    ['soup', 'onion'],
    ['soup', 'garlic'],
    ['salmon', 'asparagus'],
    ['salmon', 'lemon'],
  ])
    for (const [slot, yaw] of [
      [0, 0.28],
      [1, -Math.PI / 2],
      [2, 2.46],
    ]) {
      const { g, sample } = board(lesson, id, yaw, slot)
      const n = g.cutsNeeded(id)
      for (let i = 0; i <= n; i++) {
        assert.equal(sample(i * 0.2, 0.118), undefined)
        const hit = sample(i * 0.2 + 0.1, 0.008)
        if (i === n) {
          assert.equal(hit, undefined)
          break
        }
        assert.equal(hit?.id, id, [lesson, id, slot, i].join('/'))
        assert.equal(hit.accuracy, 1)
        assert.ok(g.use(id, 0, { physical: true, ...hit }))
      }
      assert.ok(g.chopped(id))
      assert.equal(g.faults.cut, undefined)
    }
})

test('push and pull slices travel along the blade, dragging on the board never repeats a cut', () => {
  for (const direction of [-1, 1]) {
    const { sample } = board('caprese', 'tomato', 2.8)
    const a = direction === 1 ? -0.09 : 0.025
    const b = direction === 1 ? 0.025 : -0.09
    sample(0, 0.043, { z: a })
    const hit = sample(0.18, 0.003, { z: b })
    assert.equal(hit?.id, 'tomato')
    close(hit.draw, 0.069)
    close(hit.speed, Math.hypot(0.04, 0.115) / 0.18)
    for (let i = 1; i <= 15; i++) assert.equal(sample(0.18 + i / 60, 0.006, { z: i % 2 ? a : b }), undefined)
  }
  const { sample } = board()
  sample(0, 0.043)
  assert.equal(sample(0.1, 0.003, { z: 0.006 }), undefined)
})

test('a draw from the belly to the point measures the length of both bevel segments', () => {
  const { sample } = board('salmon', 'lemon', 1.78)
  sample(0, 0.063, { vertex: edge[1] })
  sample(0.07, 0.036, { vertex: edge[2] })
  const hit = sample(0.13, 0.019, { vertex: edge[3] })
  close(hit.draw, edge[1].distanceTo(edge[2]) + edge[2].distanceTo(edge[3]))
})

test('rocking on a planted tip lets the belly descend through food without lifting the point', () => {
  const { sample } = board('soup', 'onion', -0.63)
  const rock = (t, pitch) => sample(t, 0.002, { vertex: edge.at(-1), z: -0.117, pitch })
  for (const t of [0, 0.3]) {
    assert.equal(rock(t, -0.49), undefined)
    const hit = rock(t + 0.13, -0.18)
    assert.equal(hit?.id, 'onion')
    assert.equal(hit.accuracy, 1)
    assert.ok(hit.draw < 0.01)
    assert.equal(rock(t + 0.17, -0.19), undefined)
  }
})

test('reversing a draw still slices but a trembling edge gains no extra travel', () => {
  for (const distance of [0.057, 0.002]) {
    const { sample } = board()
    sample(0, 0.048)
    for (let i = 1; i <= 15; i++) {
      const z = distance === 0.057 ? -distance * Math.sin((Math.PI * i) / 16) : distance * (i % 2)
      assert.equal(sample(i / 72, 0.048 - 0.0018 * i, { z }), undefined)
    }
    const hit = sample(16 / 72, 0.017)
    if (distance === 0.057) close(hit.draw, distance)
    else assert.equal(hit, undefined)
  }
})

test('a diagonal slicing stroke has the same signed error, contact and speed at different frame rates', () => {
  for (const frames of [1, 3, 6, 9, 14, 24]) {
    const { sample, at } = board('caprese', 'tomato', -1.82)
    const hits = []
    for (let i = 0; i <= frames; i++) {
      const k = i / frames
      const hit = sample(k * 0.16, 0.114 - 0.136 * k, { x: -0.016 - k * 0.021, z: -0.04 + 0.056 * k })
      if (hit) hits.push(hit)
    }
    assert.equal(hits.length, 1)
    const [hit] = hits
    const f = (0.114 - 0.019) / 0.136
    close(hit.offset, -0.016 - 0.021 * f)
    close(hit.draw, 0.056 * f)
    close(hit.speed, Math.hypot(0.136, 0.056) / 0.16)
    close(hit.cutPoint.distanceTo(at(0.019, hit.offset)), 0)
    assert.ok(hit.accuracy > 0.39 && hit.accuracy < 0.75)
  }
})

test('yaw and roll affect accuracy while a centered reverse grip stays precise', () => {
  for (const yaw of [0, Math.PI / 2, -2.8]) {
    const score = (options) => {
      const { sample } = board('caprese', 'tomato', yaw)
      sample(0, 0.11, options)
      return sample(0.12, 0.006, options)?.accuracy
    }
    assert.equal(score({ skew: Math.PI }), 1)
    for (const options of [{ roll: 0.43 }, { skew: 0.75, pitch: -0.71 }, { x: -0.016 }]) {
      const accuracy = score(options)
      assert.ok(accuracy > 0.39 && accuracy < 1)
    }
    assert.ok(score({ x: 0.054 }) < 0.39)
  }
})

test('short herb chops re-arm after lifting clear, millimetre jitter and stale hovers do not', () => {
  const { sample } = board('eggs', 'chives')
  for (const t of [0, 1]) {
    sample(t, 0.023)
    assert.equal(sample(t + 0.09, 0.008)?.id, 'chives')
    for (let i = 0; i < 25; i++)
      assert.equal(sample(t + 0.11 + i / 72, 0.012 + (i % 2 ? 0.002 : -0.002)), undefined)
    sample(t + 0.5, 0.054)
    for (let i = 0; i < 24; i++) assert.equal(sample(t + 0.56 + i / 72, 0.0135), undefined)
    assert.equal(sample(t + 0.93, 0.011), undefined)
  }
})

test('exact lift and contact heights remain inclusive after transforming a grip into board space', () => {
  for (const [lesson, id, lift, contact, roll] of [
    ['caprese', 'tomato', 0.064, 0.019, 0],
    ['eggs', 'chives', 0.022, 0.012, 0],
    ['steak', 'garlic', 0.018, 0.013, Math.PI / 2],
  ]) {
    const { sample } = board(lesson, id, 1.35)
    sample(0, lift, { roll })
    assert.equal(sample(0.08, contact, { roll })?.id, id)
  }
})

test('either face can press a clove under the broad blade while the tapered tip misses it', () => {
  for (const face of [-1, 1]) {
    const { sample } = board('steak', 'garlic', 0.49)
    const press = { roll: (face * Math.PI) / 2, x: 0.012 + face * 0.057 }
    sample(0, 0.026, { ...press, z: 0.1 })
    assert.equal(sample(0.12, 0.008, { ...press, z: 0.1 }), undefined)
    sample(0.2, 0.026, press)
    const hit = sample(0.4, 0.008, press)
    assert.equal(hit?.id, 'garlic')
    close(hit.cutPoint.y, BOARD + 0.013)
    close(hit.draw, 0)
    close(hit.speed, 0.09)
  }
})

test('either hand forwards an independent contact point and draw to the cut event', () => {
  for (const h of [0, 1]) {
    const { g, pose, at, place, volumes } = board('caprese', 'tomato', -0.47)
    if (h) {
      g.putBack(0)
      assert.ok(g.grab('knife', h))
    }
    const poses = [heldPose(), heldPose()]
    poses[h] = pose
    const hand = handActions(h, g, g, volumes, poses)
    const expected = at(0.019, 0.014)
    place(0.079, { x: 0.014, z: -0.068 })
    hand.sample(0)
    place(0.004, { x: 0.014, z: 0.012 })
    hand.sample(0.15)
    const events = g.events.filter((event) => event.type === 'cut')
    assert.equal(events.length, 1)
    const [hit] = events
    assert.equal(hit.hand, h)
    assert.equal(hit.id, 'tomato')
    assert.ok(hit.accuracy < 1 && hit.accuracy > 0.39)
    close(hit.offset, 0.014)
    close(hit.draw, 0.064)
    close(hit.speed, Math.hypot(0.075, 0.08) / 0.15)
    place(0.108)
    hand.sample(0.29)
    close(hit.cutPoint.distanceTo(expected), 0)
  }
})

test('the handle, air beyond the food and already separated rounds are outside the cutting area', () => {
  for (const [cuts, x, z] of [
    [0, 0, -0.152],
    [0, -0.056, 0],
    [2, -0.06, 0],
    [2, 0.06, 0],
  ]) {
    const { food, sample } = board('caprese', 'tomato', 0.8)
    food.cuts = cuts
    sample(0, 0.11, { x, z })
    assert.equal(sample(0.12, 0.002, { x, z }), undefined)
  }
})

test('the same downstroke cannot carry over to a different cut, board slot or food angle', () => {
  for (const change of [
    { cuts: 1 },
    { slot: 1 },
    { yaw: 0.25 },
    { anchor: { place: 'board', slot: 0, x: -0.146, z: 0.16 } },
  ]) {
    const { sample, food } = board()
    sample(0, 0.12)
    Object.assign(food, change)
    assert.equal(sample(0.08, 0.006), undefined)
    sample(0.21, 0.11)
    assert.ok(sample(0.32, 0.007))
  }
})

test('tracking loss, bad transforms and repeated timestamps break a stroke', () => {
  for (const interrupt of [
    ({ pose }) => {
      pose.tracked = false
    },
    ({ pose }) => {
      pose.tip.y = NaN
    },
    ({ pose }) => {
      pose.up.z = Infinity
    },
    ({ pose }) => {
      pose.orientation.set(0, 0, 0, 0)
    },
    ({ pose }) => {
      pose.orientation.w = NaN
    },
  ]) {
    const rig = board()
    rig.sample(0, 0.12)
    interrupt(rig)
    assert.equal(rig.knife.sample(0.03), undefined)
    rig.pose.tracked = true
    assert.equal(rig.sample(0.08, 0.006), undefined)
    rig.sample(0.21, 0.11)
    assert.ok(rig.sample(0.32, 0.007))
  }
  for (const t of [0.8, 1, 1.001, 1.28, NaN, null]) {
    const edge = new Blade()
    const center = new Vector3(0.24, BOARD, -0.15)
    edge.sample(center.clone().setY(BOARD + 0.113), 1, center)
    assert.equal(edge.sample(center.clone().setY(BOARD + 0.003), t, center), undefined)
  }
  const { sample } = board()
  sample(0, 0.32)
  assert.equal(sample(1 / 90, 0.002), undefined)
  sample(0.2, 0.11)
  assert.ok(sample(0.3, 0.006))
})

test('the knife catches the new exposed face but misses an earlier fallen round', () => {
  for (const [recipe, id] of [
    ['caprese', 'tomato'],
    ['caprese', 'mozzarella'],
    ['salmon', 'lemon'],
  ]) {
    for (const yaw of [0, 1.17, -2.28]) {
      for (const [x, valid] of [
        [-0.012, true],
        [0.03, id === 'lemon'],
        [0.037, false],
        [-0.042, false],
      ]) {
        const { food, sample } = board(recipe, id, yaw)
        food.cuts = 2
        sample(0, 0.122, { x })
        const cut = sample(0.146, 0.007, { x })
        assert.equal(!!cut, valid, [id, yaw, x].join('/'))
      }
    }
  }
})
