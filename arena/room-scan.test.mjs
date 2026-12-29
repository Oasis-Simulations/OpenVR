import assert from 'node:assert/strict'
import test from 'node:test'
import { BoxGeometry, Matrix4, Raycaster, Scene, Vector3 as V } from 'three'
import { createRoomScan } from './room-scan.js'

const player = new V(0, 1.64, 0)
function plane(label, width, depth, matrix = new Matrix4()) {
  const x = width / 2, z = depth / 2
  return {
    semanticLabel: label, planeSpace: { matrix: matrix.elements }, lastChangedTime: 1,
    polygon: [[-x, -z], [-x, z], [x, z], [x, -z], [-x, -z]].map(([x, z]) => ({ x, y: 0, z })),
  }
}
function mesh(parts, matrix = new Matrix4()) {
  const vertices = [], indices = []
  for (const [w, h, d, x, y, z] of parts) {
    const box = new BoxGeometry(w, h, d).translate(x, y, z)
    for (const index of box.index.array) indices.push(vertices.length / 3 + index)
    vertices.push(...box.attributes.position.array)
    box.dispose()
  }
  return { meshSpace: { matrix: matrix.elements }, lastChangedTime: 1,
    vertices: new Float32Array(vertices), indices: new Uint32Array(indices) }
}
function fixture() {
  const scene = new Scene(), scan = createRoomScan(scene)
  const reference = {}
  const frame = {
    detectedPlanes: new Set(), detectedMeshes: new Set(),
    getPose(space, ref) {
      assert.equal(ref, reference)
      return space?.matrix ? { transform: space } : null
    },
  }
  let time = 0
  const sample = (elapsed = 500) => scan.update(frame, reference, time += elapsed, player)
  return { scene, scan, frame, sample }
}

test('absent and denied features keep manual mode available', () => {
  const { scene, scan, frame, sample } = fixture()
  delete frame.detectedPlanes
  Object.defineProperty(frame, 'detectedMeshes', { get() { throw Error('not enabled') } })
  assert.equal(sample(), null)
  assert.equal(scan.current.surfaces, 0)
  assert.deepEqual(scene.children, [])
  assert.equal(scan.current.contains(new V(2, 0, -1)), true)
  assert.equal(scan.current.floorY(0, 0), 0)
  scan.dispose()
})

test('planes respect concave boundaries, orient vertical walls and provide invisible couch occlusion', () => {
  const { scene, scan, frame, sample } = fixture()
  const floor = plane('floor', 8, 8)
  floor.polygon = [[-4,-4],[4,-4],[4,1],[1,1],[1,4],[-4,4]].map(([x,z]) => ({ x, y:0, z }))
  const couch = plane('couch', 2, .86, new Matrix4().makeTranslation(0, .95, -2))
  const wall = plane('wall', 4, 2.5, new Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 1.25, 2))
  frame.detectedPlanes = new Set([floor, couch, wall])
  const result = sample()
  assert.ok(result.floor)
  assert.ok(result.contains(new V(0, 0, 0), .35))
  assert.ok(!result.contains(new V(2, 0, 2.6)))
  assert.ok(!result.contains(new V(0, 0, -2)))
  assert.ok(!result.contains(new V(0, 0, 2)))
  assert.ok(!result.contains(new V(3.85, 0, -1), .35))
  assert.ok(result.covers.some(p => p.z < -2.5 && Math.abs(p.x) < 1))
  assert.ok(result.spawns.length >= 5)
  for (const p of [...result.spawns, ...result.covers]) assert.ok(result.contains(p, .35))
  for (const m of scene.children) {
    assert.equal(m.material.colorWrite, false)
    assert.equal(m.material.depthWrite, true)
    assert.ok(m.renderOrder < 0)
  }
  scan.openFloor(true)
  assert.equal(scene.children.filter(m => m.visible).length, 2)
  scan.openFloor(false)
  assert.equal(scene.children.filter(m => m.visible).length, 3)
  const behind = new Raycaster(new V(0, .5, 0), new V(0, 0, -1))
  assert.ok(behind.intersectObjects(scene.children)[0].distance < 1.6)
})

test('one room-sized mesh yields separate wall and furniture colliders, including rotated footprints', () => {
  const { frame, sample } = fixture()
  const turn = new Matrix4().makeRotationY(.67)
  frame.detectedMeshes.add(mesh([
    [8, .06, 8, 0, -.03, 0], [8, 2.55, .1, 0, 1.275, 3.8], [2.6, .91, .78, 0, .455, -1.95],
  ], turn))
  const result = sample()
  assert.equal(result.surfaces, 1)
  assert.ok(result.floor)
  for (const [x, z, clear] of [[0,0,true], [0,3.8,false], [0,-1.95,false], [1.64,-1.9,true], [1.17,-.94,true]]) {
    assert.equal(result.contains(new V(x, 0, z).applyMatrix4(turn)), clear)
  }
  assert.ok(result.covers.length)
  assert.ok(result.boxes.every(b => (b.maxX - b.minX) * (b.maxZ - b.minZ) < 3))
})

for (const [description, yaw, sign] of [['plane ascent', .53, 1], ['mesh ascent from below', -.68, -1]]) {
  test('direction and grounding of rotated stairs, ' + description, () => {
    const { scene, frame, sample } = fixture()
    frame.detectedPlanes.add(plane('floor', 7, 7))
    const turn = new Matrix4().makeRotationY(yaw)
    const levels = [1,2,3,4,5,6].map(i => [i * sign * .175, -.75 - .29 * i])
    if (sign > 0) {
      for (const [height, z] of levels) {
        frame.detectedPlanes.add(plane(null, .98, .29, turn.clone().multiply(new Matrix4().makeTranslation(0, height, z))))
      }
    } else {
      frame.detectedMeshes.add(mesh(levels.map(([height, z]) => [.98, .05, .29, 0, height - .025, z]), turn))
    }
    const result = sample()
    assert.equal(result.stairs.length, 1)
    const path = result.stairs[0]
    assert.equal(path.length, levels.length + 1)
    assert.equal(path[sign > 0 ? 0 : path.length - 1].y, 0)
    for (const [i, p] of path.entries()) {
      assert.ok(Math.abs(result.floorY(p.x, p.z) - p.y) < .012)
      if (!i) continue
      const step = p.clone().sub(path[i - 1])
      assert.ok(Math.abs(step.y - .175) < .01)
      assert.ok(Math.abs(Math.hypot(step.x, step.z) - .29) < .061)
      assert.ok(result.contains(p))
    }
    if (sign < 0) assert.equal(scene.children.filter(m => m.visible).length, 1)
  })
}

test('isolated shelves and irregular heights never create fake stair entrances', () => {
  const { frame, sample } = fixture()
  for (const [h, z] of [[.14, -1], [.32, -1.29], [.73, -1.59], [.91, -1.88]]) {
    frame.detectedPlanes.add(plane('shelf', 1.5, .29, new Matrix4().makeTranslation(0, h, z)))
  }
  const result = sample()
  assert.deepEqual(result.stairs, [])
  assert.ok(!result.floor)
  assert.ok(!result.contains(new V(0, 0, -1.59)))
})

test('pose-only shifts, refreshed meshes, unavailable poses and teardown release stale geometry', () => {
  const { scene, scan, frame, sample } = fixture()
  const couch = mesh([[2, .92, .84, 0, .46, -2]])
  frame.detectedMeshes.add(couch)
  assert.ok(!sample().contains(new V(0, 0, -2)))
  assert.equal(sample(), null)
  let disposed = 0
  scene.children[0].geometry.addEventListener('dispose', () => disposed++)
  couch.meshSpace.matrix[12] = 2.5
  assert.equal(sample(100), null)
  assert.ok(sample().contains(new V(0, 0, -2)))
  assert.equal(disposed, 1)
  couch.lastChangedTime++
  assert.ok(sample().surfaces)
  const previous = couch.meshSpace.matrix
  couch.meshSpace.matrix = null
  assert.equal(sample().surfaces, 0)
  assert.equal(scene.children.length, 0)
  couch.meshSpace.matrix = previous
  assert.equal(sample().surfaces, 1)
  frame.detectedMeshes.clear()
  assert.equal(sample().surfaces, 0)
  frame.detectedMeshes.add(couch)
  sample()
  scene.children[0].material.addEventListener('dispose', () => disposed++)
  scan.dispose()
  assert.equal(disposed, 2)
  assert.equal(scene.children.length, 0)
  assert.equal(scan.current.surfaces, 0)
})

test('floor calibration drift and a tall ceiling do not block the room interior', () => {
  const { frame, sample } = fixture()
  frame.detectedPlanes.add(plane('floor', 6, 6, new Matrix4().makeTranslation(0, .16, 0)))
  frame.detectedPlanes.add(plane('ceiling', 6, 6, new Matrix4().makeTranslation(0, 4, 0)))
  frame.detectedPlanes.add(plane('wall', 6, 4, new Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 2, -3)))
  const result = sample()
  assert.ok(result.floor)
  assert.ok(result.contains(new V(0, 0, 0), .35))
  assert.ok(result.boxes.some(b => b.minX < -2.95 && b.maxX > 2.95 && b.height > 2))
  assert.ok(result.spawns.length)
})
