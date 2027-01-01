import test from 'node:test'
import assert from 'node:assert/strict'
import { Euler, Group, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { EGG_HALF, EGG_WIDTH, EggTap, RIM_HEIGHT, RIM_RADIUS, rimPoint } from '../games/cooking/eggs.js'
import { Kitchen } from '../games/cooking/game.js'
import { handActions, heldPose, poseGrip } from '../games/cooking/hands.js'
import { pointerWork } from '../games/cooking/manipulation.js'
import { RECIPES } from '../games/cooking/recipes.js'
import { projectedLip, rimPin } from '../games/cooking/rim.js'

const tau = 2 * Math.PI
const point = (angle) => new Vector3().copy(rimPoint(angle))
const vertical = new Vector3(0, 1, 0)
const distance = (a, b) => new Vector3().copy(a).distanceTo(b)

function holdEggAndBowl(hand) {
  const game = new Kitchen(
    {},
    RECIPES.findIndex((recipe) => recipe.id === 'eggs'),
  )
  game.door('fridge', true)
  assert.ok(game.grab('eggs', hand))
  game.door('fridge', false)
  assert.ok(game.grab('mix', 1 - hand))
  return game
}

test('an oblique strike finds the first shell contact, even between controller frames', () => {
  for (let i = 0; i < 24; i++) {
    const angle = (tau * (i + 0.37)) / 24
    const edge = point(angle)
    const normal = edge.clone().setY(0).normalize()
    const tangent = normal.clone().cross(vertical)
    // Both endpoints miss the ceramic. The egg is still outside the lip
    // when its lowest point reaches rim height, then clips it on the way in.
    const from = edge.clone().addScaledVector(normal, 0.16).addScaledVector(tangent, -0.06)
    const to = edge.clone().addScaledVector(normal, -0.05).addScaledVector(tangent, 0.04)
    from.y += 0.073
    to.y += 0.005
    let reference
    for (const hz of [144, 120, 90, 72, 60, 30, 15]) {
      const detector = new EggTap()
      const hits = []
      const frames = Math.ceil(hz / 15)
      for (let j = 0; j <= frames; j++) {
        const center = from.clone().lerp(to, j / frames)
        const hit = detector.sample(center, 1, j / hz)
        if (hit) hits.push(hit)
      }
      assert.equal(hits.length, 1, `angle ${angle} at ${hz} Hz`)
      const [hit] = hits
      assert.equal(hit.y, RIM_HEIGHT)
      assert.ok(Math.abs(Math.hypot(hit.x, hit.z) - RIM_RADIUS) < 1e-10)
      reference ??= hit
      assert.ok(distance(hit, reference) < 0.0005, 'the crack should stay on the same spot')
    }
  }
})

test('a grazing stroke clips the shell on the way past, but a wider swing stays clear', () => {
  for (const frames of [1, 3, 7, 12]) {
    for (const offset of [0.0235, 0.025]) {
      const tap = new EggTap()
      const hits = []
      for (let i = 0; i <= frames; i++) {
        const f = i / frames
        const center = { x: RIM_RADIUS + offset, y: RIM_HEIGHT + 0.062 - f * 0.057, z: -0.12 + f * 0.2 }
        const hit = tap.sample(center, 1, f * 0.1)
        if (hit) hits.push(hit)
      }
      assert.equal(hits.length, Number(offset === 0.0235))
      if (hits.length) assert.ok(hits[0].z > 0.011 && hits[0].z < 0.012)
    }
  }
})

test('air beside the curved shell, hovering, tracking gaps and low sideways drags miss', () => {
  const detector = new EggTap()
  const at = (offset, gap, t) => {
    const center = { x: RIM_RADIUS + offset, y: RIM_HEIGHT + EGG_HALF + gap, z: 0 }
    return detector.sample(center, 1, t)
  }
  for (const offset of [-0.029, 0.029]) {
    assert.equal(at(offset, 0.04, 0), undefined)
    assert.equal(at(offset, 0.003, 0.05), undefined)
    assert.equal(at(offset, 0.003, 0.06), undefined)
    assert.equal(at(0, 0.003, 0.07), undefined)
  }
  assert.equal(at(-RIM_RADIUS, 0.03, 0.08), undefined)
  assert.equal(at(-RIM_RADIUS, 0, 0.09), undefined)
  assert.equal(at(0, -0.001, 0.1), undefined)
  for (const t of [0.01, 0, 0.28, NaN]) {
    assert.equal(at(0, 0.041, 0.01), undefined)
    assert.equal(at(0, 0, t), undefined)
    assert.equal(at(0, -0.01, 0.33), undefined)
  }
  assert.equal(at(0, 0.021, 0.4), undefined)
  assert.ok(at(0, 0, 0.42))
  for (let i = 0; i < 16; i++) assert.equal(at(0, i % 2 ? 0.009 : 0, 0.44 + i / 90), undefined)
})

test('either hand can tap with a tilted egg as the support hand moves and turns the bowl', () => {
  for (const hand of [0, 1]) {
    const poses = [heldPose(), heldPose()]
    const bowl = poses[1 - hand]
    const game = holdEggAndBowl(hand)
    const hits = []
    const app = {
      use(id, h, options) {
        assert.equal(id, 'mix')
        assert.equal(h, hand)
        assert.ok(options.physical)
        hits.push(options.crackPoint)
      },
    }
    const controller = handActions(hand, app, game, {}, poses)
    for (let i = 0; i < 32; i++) {
      const angle = (tau * (i + 0.21)) / 32
      const edge = point(angle)
      const wrist = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), angle)
      const extent = Math.hypot(EGG_HALF * Math.cos(angle), EGG_WIDTH * Math.sin(angle))
      for (let j = 0; j < 6; j++) {
        const t = (i * 6 + j) / 72
        bowl.position.set(-0.16 + 0.1 * t, 1 + 0.12 * Math.cos(5 * t), -0.3 * t)
        bowl.orientation.setFromEuler(new Euler(0.43, 2 * t, 0.51 * Math.sin(t), 'YXZ'))
        const rotation = bowl.orientation.clone().multiply(wrist)
        // Finish exactly on the contact threshold after the smallest valid lift.
        const center = edge.clone().addScaledVector(vertical, extent + 0.018 - 0.0024 * j)
        center.applyQuaternion(bowl.orientation).add(bowl.position)
        const pose = poses[hand]
        poseGrip(pose, 'eggs', new Vector3(), rotation, hand)
        const grip = center.sub(pose.tip).addScaledVector(pose.up, -EGG_HALF)
        poseGrip(pose, 'eggs', grip, rotation, hand)
        controller.sample(t)
      }
      assert.equal(hits.length, i + 1)
      assert.ok(distance(hits[i], edge) < 1e-6)
    }
  }
})

function view(width, height, elevation, tilt, roll = 0) {
  const bowl = new Group()
  bowl.position.set(-0.31, 1.08, 0.22)
  bowl.rotation.set(tilt, 1.04, -0.22, 'YXZ')
  const world = (local) => new Vector3().copy(local).applyQuaternion(bowl.quaternion).add(bowl.position)
  const center = world(new Vector3(0, RIM_HEIGHT, 0))
  const camera = new PerspectiveCamera(62, width / height, 0.01, 12)
  camera.position.copy(center).add(new Vector3(0.33, elevation, 0.48))
  camera.lookAt(center)
  camera.rotateZ(roll)
  camera.updateMatrixWorld()
  const project = ({ center }) => {
    const ndc = center.clone().project(camera)
    const distance = center.distanceTo(camera.position)
    const radius = (RIM_RADIUS * height) / (2 * Math.tan((Math.PI * camera.fov) / 360) * distance)
    return { x: ((1 + ndc.x) * width) / 2, y: ((1 - ndc.y) * height) / 2, distance, radius }
  }
  return { bowl, center, camera, project, world }
}

test('mouse and fingertip contacts resolve to the visible arc across screen sizes and perspectives', () => {
  for (const config of [
    [360, 640, 0.21, 0.12],
    [844, 390, 0.18, -0.07],
    [844, 390, 0.51, -0.12],
    [1440, 900, 0.83, 0.46, -0.34],
    [3840, 2160, 0.33, 0.22, 0.3],
  ]) {
    const { bowl, center, project, world } = view(...config)
    for (const touch of [true, false]) {
      for (let i = 0; i < 64; i++) {
        const local = point((tau * (i + 0.5)) / 64)
        const { x, y } = project({ center: world(local) })
        const hit = projectedLip(bowl, project, x, y, touch, 2.17)
        assert.ok(hit?.tap, `gap on ${config[0]}px screen at ${i}`)
        assert.ok(distance(hit.local, local) < 0.0005)
        assert.ok(Math.hypot(hit.screen.x - x, hit.screen.y - y) < 0.25)
        assert.deepEqual(hit.screen, project({ center: world(hit.local) }))
        assert.equal(projectedLip(bowl, project, x, y, touch, 0.1), undefined)
      }
      const { x, y } = project({ center })
      assert.ok(!projectedLip(bowl, project, x, y, touch, 2.17)?.tap)
      assert.equal(projectedLip(bowl, project, x + 1000, y, touch, 2.17), undefined)
    }
  }
})

test('a swipe from above meets the first visible arc once and follows the bowl while it moves', () => {
  const { bowl, center, project, world } = view(1200, 950, 0.75, 0.27)
  const game = holdEggAndBowl(0)
  const app = { use: (...args) => game.use(...args) }
  const scene = { pose: { yaw: 0 }, items: { mix: bowl } }
  const visuals = { gestures: [] }
  const target = () => ({ id: 'mix', center })
  const work = pointerWork(app, scene, game, {}, visuals, project, null, target)
  const { x, y } = project({ center })
  assert.equal(work.eggTarget(null, x, y - 240, true, 2.17), null)
  const occluder = { id: 'knife', distance: 0.1 }
  assert.equal(work.eggTarget(occluder, x, y - 128, true, 2.17), occluder)
  for (const [i, offset] of [-47, 0, 53].entries()) {
    const approach = { x: x + offset, y: y - 128 }
    const hit = work.eggTarget(null, approach.x, approach.y, true, 2.17)
    assert.equal(hit?.lip?.tap, false)
    assert.ok(Math.abs(hit.lip.screen.x - approach.x) < 0.1)
    assert.ok(hit.lip.screen.y < y)
    work.begin(approach, hit)
    assert.equal(game.cook.cracked, i)
    bowl.position.x += 0.006
    bowl.rotateZ(-0.019)
    approach.y = hit.lip.screen.y + 2
    work.track(approach)
    work.track(approach)
    assert.equal(game.cook.cracked, i + 1)
    const crack = game.events.filter((e) => e.type === 'crack')[i]
    assert.deepEqual(crack.crackPoint, hit.lip.local)
    if (i < 2) assert.ok(distance(visuals.gestures[0].position, world(crack.crackPoint)) < 1e-6)
  }
  assert.equal(game.hands[0], null)
})

test('the guide stays on the upper-right arc with a tilted bowl and a rolled or overhead camera', () => {
  for (const roll of [0, 0.46, -0.87, 1.72]) {
    for (const elevation of [0.16, 0.65, 1.8]) {
      const { bowl, camera, center, project } = view(1024, 768, elevation, 0.31, roll)
      camera.rotateY(0.23)
      camera.updateMatrixWorld()
      const arrow = rimPin(bowl, camera)
      const pin = project({ center: arrow })
      const middle = project({ center })
      assert.ok(pin.x > middle.x && pin.y < middle.y)
      assert.ok(Math.abs(arrow.distanceTo(center) - RIM_RADIUS) < 1e-9)
      assert.ok(projectedLip(bowl, project, pin.x, pin.y, true, 2.17)?.tap)
    }
  }
})

test('a view level with the lip keeps the guide on the ceramic and respects reach', () => {
  const { bowl, camera, world, project } = view(844, 390, 0.4, 0.36)
  camera.position.copy(world({ x: 0, y: RIM_HEIGHT, z: 1 }))
  camera.quaternion.copy(bowl.quaternion)
  camera.updateMatrixWorld()
  const pin = rimPin(bowl, camera)
  assert.ok(distance(pin, world(point(0))) < 1e-6)
  // Looking along the rim plane puts both edges at the same pixel.
  const front = point(Math.PI / 2)
  const { x, y } = project({ center: world(point(-Math.PI / 2)) })
  const reach = camera.position.distanceTo(world(front))
  const hit = projectedLip(bowl, project, x, y, true, reach + 0.001)
  assert.ok(hit?.tap)
  assert.ok(distance(hit.local, front) < 1e-6)
  assert.ok(!projectedLip(bowl, project, x, y, true, reach - 0.02)?.tap)
  assert.equal(projectedLip(bowl, project, NaN, y, true, reach), undefined)
  assert.equal(
    projectedLip(bowl, () => undefined, x, y, true, reach),
    undefined,
  )
})
