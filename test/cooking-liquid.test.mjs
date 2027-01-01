import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CircleGeometry,
  CylinderGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from 'three'
import { bowlSurface, drops, stirredContents } from '../games/cooking/liquid.js'
import { COUNTER } from '../games/cooking/layout.js'

const dt = 1 / 72
const near = (a, b, tolerance = 1e-6) => assert.ok(Math.abs(a - b) < tolerance, `${a} vs ${b}`)
const normal = (liquid) => new Vector3(0, 1, 0).applyQuaternion(liquid.quaternion)

function stir(hz, drag, immersion = 1, radius = 0.72) {
  const contents = new Group(),
    flow = stirredContents(contents, drag)
  for (let n = 0; n <= hz; n++) {
    const a = (2 * Math.PI * n) / hz
    flow.touch(radius * Math.sin(a), radius * Math.cos(a), immersion)
    flow.step(1 / hz)
  }
  const angle = contents.rotation.y
  for (let i = 0; i < hz / 2; i++) flow.step(1 / hz)
  return { angle, coast: contents.rotation.y - angle }
}

test('torque tracks contact, lever arm and viscosity consistently across display rates', () => {
  const soup = stir(90, 3.4),
    eggs = stir(90, 11)
  assert.ok(soup.angle > 2 && soup.coast > 0.5)
  assert.ok(eggs.angle < soup.angle && eggs.coast < soup.coast / 3)
  assert.ok(stir(90, 3.4, 0.12).angle < soup.angle / 2)
  assert.ok(stir(90, 3.4, 1, 0.36).angle < soup.angle / 3)
  assert.equal(stir(90, 3.4, 0).angle, 0)
  for (const hz of [30, 60, 72, 120]) {
    const other = stir(hz, 3.4)
    near(other.angle, soup.angle, 0.02)
    near(other.coast, soup.coast, 0.006)
  }
})

test('lost contact, interrupted tracking and pauses never bridge two unrelated stir samples', () => {
  const contents = new Group()
  const flow = stirredContents(contents, 3.4)
  for (const gap of [0, -1, NaN, Infinity, 0.4]) {
    flow.touch(0.3, 0)
    flow.step(dt)
    flow.touch(0.3, 0.1)
    flow.step(gap)
    flow.touch(0.3, 0.2)
    flow.step(dt)
    assert.equal(contents.rotation.y, 0)
    flow.reset()
  }
  for (const bad of [NaN, Infinity, 1.3]) {
    flow.touch(0, 0.6)
    flow.step(dt)
    flow.touch(bad, 0.6)
    flow.step(dt)
    flow.touch(0.25, 0.6)
    flow.step(dt)
    assert.equal(contents.rotation.y, 0)
    flow.reset()
  }
})

// A flat fan at the centre of a shaped pool, with the same triangle
// order as the cooking meshes. Exercise unindexed batched cylinders too.
function liquidModel(shaped) {
  const geometry = shaped
    ? new CircleGeometry(0.11, 36).rotateX(-Math.PI / 2).translate(0, 0.1, 0)
    : new CylinderGeometry(0.131, 0.131, 0.016, 48).translate(0, 0.092, 0).toNonIndexed()
  if (shaped) {
    const ids = geometry.index.array
    for (let i = 0; i < ids.length; i += 3) {
      const [a, b, c] = ids.subarray(i, i + 3)
      ids.set([c, a, b], i)
    }
  }
  const material = new MeshStandardMaterial()
  material.userData.finish = 'broth'
  return new Group().add(new Mesh(geometry, material))
}

test('the moving surface follows the tool in vessel space and never alters a cached dish', () => {
  for (const shaped of [true, false]) {
    const vessel = new Group(),
      contents = new Group(),
      stage = liquidModel(shaped)
    vessel.name = 'pot'
    vessel.add(contents)
    contents.add(stage)
    const original = stage.clone().children[0].geometry
    const cached = original.attributes.position.array.slice()
    const flow = stirredContents(contents, 3.4)
    flow.step(dt)
    const surface = stage.children[0].geometry
    assert.notEqual(surface, original)
    const { position, normal } = surface.attributes
    const flat = position.array.slice()
    const count = position.count - original.attributes.position.count
    assert.ok(count > 100 && count < 400)
    contents.rotation.y = Math.PI / 2
    flow.touch(0.4, 0)
    flow.step(dt)
    // Looking down on the pot, local +Z has turned to vessel +X.
    let low = 0
    for (let i = 1; i < count; i++) if (position.getY(i) < position.getY(low)) low = i
    near(position.getZ(low), 0.4 * 0.136, 0.01)
    near(position.getX(low), 0, 0.005)
    assert.ok(position.getY(low) < 0.099)
    for (let i = 0; i < 90; i++) {
      flow.touch(0.7 * Math.sin(i * 0.12), 0.7 * Math.cos(i * 0.12))
      flow.step(dt)
    }
    assert.ok(position.getY(0) < 0.099)
    for (let i = 0; i < count; i++) {
      near(new Vector3().fromBufferAttribute(normal, i).length(), 1)
      assert.ok(normal.getY(i) > 0.85)
      assert.ok(Math.abs(position.getY(i) - 0.1) < 0.008)
    }
    assert.deepEqual(original.attributes.position.array, cached)
    assert.deepEqual(position.array.slice(count * 3), cached)
    assert.equal(position.updateRanges.length, 1)
    assert.equal(position.updateRanges[0].count, count * 3)
    flow.reset()
    assert.deepEqual(position.array, flat)
    assert.equal(contents.rotation.y, 0)
    const version = position.version
    for (let i = 0; i < 50; i++) flow.step(dt)
    assert.equal(position.version, version, 'idle surface should not upload')
    let disposed = false
    surface.addEventListener('dispose', () => (disposed = true))
    contents.clear().add(new Group())
    flow.step(dt)
    assert.ok(disposed)
  }
})

test('a tilted pot levels around its actual fill height, even during a stir', () => {
  const pot = new Group(),
    contents = new Group(),
    stage = liquidModel(true)
  pot.name = 'pot'
  pot.add(contents)
  contents.add(stage)
  pot.rotation.set(0.12, -0.8, 0.09)
  const flow = stirredContents(contents, 3.4)
  for (let i = 0; i < 60; i++) {
    flow.touch(0.57 * Math.sin(i * 0.1), 0.57 * Math.cos(i * 0.1))
    flow.step(dt)
  }
  const world = normal(stage).applyQuaternion(contents.quaternion).applyQuaternion(pot.quaternion)
  near(world.y, 1, 0.001)
  const pivot = new Vector3(0, 0.1, 0).applyQuaternion(stage.quaternion).add(stage.position)
  near(pivot.distanceTo(new Vector3(0, 0.1, 0)), 0)
  for (let i = 0; i < 180; i++) flow.step(dt)
  near(normal(stage).applyQuaternion(contents.quaternion).applyQuaternion(pot.quaternion).y, 1)
})

test('a straight fold raises a small returning wave without rotating the dish', () => {
  for (const hz of [32, 72, 120]) {
    const pot = new Group(),
      contents = new Group(),
      stage = liquidModel(true)
    pot.name = 'pot'
    pot.add(contents)
    contents.add(stage)
    const flow = stirredContents(contents, 3.4)
    for (let i = 0; i <= hz / 4; i++) {
      flow.touch(1.44 * ((4 * i) / hz - 0.5), 0)
      flow.step(1 / hz)
    }
    assert.equal(contents.rotation.y, 0)
    near(normal(stage).x, -0.025, 0.005)
    for (let i = 0; i < (3 * hz) / 8; i++) flow.step(1 / hz)
    assert.ok(normal(stage).x > 0.003)
    for (let i = 0; i < 2 * hz; i++) flow.step(1 / hz)
    near(normal(stage).x, 0, 0.00001)
  }
})

function carry(hz) {
  const bowl = new Group(),
    broth = new Group(),
    update = bowlSurface()
  const samples = []
  for (let i = 0; i <= 4 * hz; i++) {
    bowl.position.x = Math.min(1, i / hz) * 0.25
    update(bowl, broth, 2, true, 1 / hz)
    if (i % (hz / 6) === 0) samples.push(normal(broth).x)
  }
  return samples
}

test('soup lags a push, rebounds under braking and settles at headset and phone rates', () => {
  const reference = carry(90)
  assert.ok(reference[1] > 0.08 && reference[7] < -0.08)
  assert.ok(reference[10] > 0.02)
  near(reference.at(-1), 0, 0.0001)
  for (const hz of [30, 60, 72, 120]) {
    carry(hz).forEach((x, i) => near(x, reference[i], 0.002))
  }
})

test('setting the bowl down lets the remaining wave run out, while emptying it clears all motion', () => {
  const bowl = new Group(),
    broth = new Group(),
    update = bowlSurface()
  for (let i = 0; i < 14; i++) {
    bowl.position.x += 0.003
    update(bowl, broth, 2, true, dt)
  }
  const wave = normal(broth).x
  assert.ok(wave > 0.07)
  update(bowl, broth, 2, false, dt)
  near(normal(broth).x, wave, 0.01)
  for (let i = 0; i < 20; i++) update(bowl, broth, 2, false, dt)
  assert.ok(normal(broth).x < -0.05)
  for (let i = 0; i < 350; i++) update(bowl, broth, 2, false, dt)
  assert.ok(broth.quaternion.equals(new Quaternion()))
  bowl.position.x += 0.3
  update(bowl, broth, 2, true, dt)
  near(normal(broth).x, 0)
  bowl.position.x += 0.01
  update(bowl, broth, 2, true, dt)
  update(bowl, broth, 0, true, dt)
  update(bowl, broth, 1, true, dt)
  near(normal(broth).x, 0)
})

test('tilt levels against gravity, respects fill and ignores vertical motion and station jumps', () => {
  const bowl = new Group(),
    broth = new Group(),
    update = bowlSurface()
  bowl.rotation.set(0.06, 1.2, -0.08, 'YXZ')
  update(bowl, broth, 2, true, dt)
  near(normal(broth).applyQuaternion(bowl.quaternion).y, 1)
  bowl.rotation.set(0, 0, 0.8)
  update(bowl, broth, 2, true, 0.4)
  const full = normal(broth).x
  assert.ok(full > 0.14 && 0.062 + 0.134 * full < 0.086)
  update(bowl, broth, 1, true, 0.4)
  assert.ok(normal(broth).x > full)
  const held = broth.quaternion.clone()
  bowl.quaternion.identity()
  update(bowl, broth, 1, true, 0)
  assert.ok(held.equals(broth.quaternion))
  for (let n = 0; n < 100; n++) {
    bowl.position.y += 0.004
    bowl.rotation.y = n * 0.09
    update(bowl, broth, 1, true, dt)
    near(normal(broth).y, 1)
  }
  bowl.position.x += 3
  update(bowl, broth, 1, true, dt)
  near(normal(broth).y, 1)
  bowl.position.x = NaN
  update(bowl, broth, 1, true, dt)
  bowl.position.x = 0
  update(bowl, broth, 1, true, dt)
  near(normal(broth).y, 1)
  update(bowl, broth, 0, false, dt)
  assert.ok(broth.quaternion.equals(new Quaternion()))
  assert.equal(broth.position.length(), 0)
})

function bead(mesh, i = 0) {
  const m = new Matrix4(),
    p = new Vector3(),
    scale = new Vector3()
  mesh.getMatrixAt(i, m)
  m.decompose(p, new Quaternion(), scale)
  return { p, scale, volume: scale.x * scale.y * scale.z }
}

test('cohesive beads detach under gravity, retain volume, overlap spills and pool at the counter', () => {
  const root = new Group(),
    spill = drops(root),
    mesh = root.children[0]
  spill.splash({ x: NaN, y: 1, z: 0 })
  spill.update(dt)
  assert.equal(mesh.visible, false)
  const point = new Vector3(0.71, COUNTER + 0.3, 0.28)
  spill.splash(point, new Vector3(0.2, 0, 0))
  point.y = 0
  spill.update(0.04)
  const start = bead(mesh)
  near(start.p.y, COUNTER + 0.3 - 0.28 * 0.04 - 4.905 * 0.04 ** 2)
  assert.ok(start.p.x > 0.717 && start.scale.y > start.scale.x * 2)
  for (const gap of [0, -1, NaN]) spill.update(gap)
  assert.ok(bead(mesh).p.equals(start.p))
  spill.update(0.08)
  const middle = bead(mesh)
  near(middle.volume, start.volume, 1e-12)
  assert.ok(middle.scale.y < start.scale.y && middle.p.y < start.p.y)
  spill.splash({ x: -0.3, y: 1.35, z: 0.27 })
  spill.update(0.12)
  assert.equal(root.children.length, 1)
  assert.ok(mesh.count > 16 && mesh.count <= mesh.instanceMatrix.count)
  near(bead(mesh).p.y, COUNTER, 0.001)
  assert.ok(bead(mesh).scale.y < bead(mesh).scale.x)
  assert.ok(bead(mesh, mesh.count - 1).p.x < 0)
  for (let i = 0; i < mesh.count; i++) assert.ok(bead(mesh, i).p.y >= COUNTER)
  spill.update(2)
  assert.equal(mesh.visible, false)
  spill.splash(point.set(1.63, COUNTER + 0.3, 0.28), new Vector3(0.9, 0, 0))
  spill.update(0.26)
  assert.ok(bead(mesh).p.y < COUNTER - 0.05, 'outward spray clears the counter edge')
  spill.splash(point.set(0, 1.5, -1))
  spill.update(dt)
  spill.reset()
  spill.update(dt)
  assert.equal(mesh.visible, false)
  assert.equal(mesh.count, 0)
})
