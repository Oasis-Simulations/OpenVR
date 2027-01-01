import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { Box3, Matrix4, Raycaster, Vector3 } from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { Kitchen } from '../games/cooking/game.js'
import { RECIPES } from '../games/cooking/recipes.js'
import { cutPoint, positionOf } from '../games/cooking/targets.js'
import { footprint } from '../games/cooking/worktop.js'

// Bundle the actual food, dish and presentation helpers without decoding
// the kitchen's image assets or starting a renderer.
const { outputFiles } = await build({
  stdin: {
    contents: `export { slicing } from './slicing.js'
      export { itemModel } from './dishes.js'
      export { group, textures } from './geometry.js'`,
    resolveDir: fileURLToPath(new URL('../games/cooking/', import.meta.url)),
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  loader: { '.webp': 'empty' },
  plugins: [
    {
      name: 'shared-three',
      setup(builder) {
        builder.onResolve({ filter: /^three(\/|$)/ }, ({ path }) => ({
          path: import.meta.resolve(path),
          external: true,
        }))
      },
    },
  ],
})
const { slicing, itemModel, group, textures } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)
textures.shadow = null

const ids = ['tomato', 'mozzarella', 'lemon']
const near = (a, b, tolerance = 1e-7) => assert.ok(Math.abs(a - b) < tolerance, a + ' vs ' + b)
function setup(id, lesson = id === 'lemon' ? 'salmon' : 'caprese') {
  const g = new Kitchen(
    {},
    RECIPES.findIndex((r) => r.id === lesson),
  )
  const item = g.items[id]
  Object.assign(item, { place: 'board', clean: true, slot: 0 })
  const root = group(),
    base = group(root),
    content = group(root)
  const rounds = slicing(g, { [id]: base }, { [id]: content })
  const refresh = () => base.clear().add(itemModel(g, id))
  refresh()
  function cut(physical = true, speed = 0) {
    const point = cutPoint(g, id)
    assert.ok(g.cut(id, 0, 1, { cutPoint: point, speed }))
    rounds.action({ ...g.events.findLast((e) => e.type === 'cut'), physical })
    refresh()
    rounds.update(0)
    return content.children[0]
  }
  return { g, item, root, base, content, cut, update: rounds.update, action: rounds.action }
}

function opaqueBounds(obj) {
  const box = new Box3()
  obj.updateWorldMatrix(true, true)
  obj.traverseVisible((node) => {
    if (node.isMesh && !node.material.transparent) box.expandByObject(node, true)
  })
  return box
}

// Recover the triangle stream by finish even when a transient part and
// the final batch use different vertex indices and different transforms.
function triangles(obj) {
  const result = {}
  const point = new Vector3()
  obj.updateWorldMatrix(true, true)
  obj.traverseVisible((m) => {
    if (!m.isMesh || m.material.transparent) return
    const values = (result[m.material.userData.finish] ??= [])
    const {
      attributes: { position },
      index,
    } = m.geometry
    for (let i = 0; i < (index || position).count; i++) {
      point.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(m.matrixWorld)
      values.push(point.x, point.y, point.z)
    }
  })
  return result
}
function sameFood(a, b) {
  assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort())
  for (const [key, values] of Object.entries(a)) {
    assert.equal(values.length, b[key].length)
    assert.ok(
      values.every((v, i) => Math.abs(v - b[key][i]) < 1e-7),
      key,
    )
  }
}

test('the exposed face follows each rotated knife plane and the far end stays put', () => {
  for (const id of ids) {
    const { g, item, root, cut, update } = setup(id)
    item.yaw = id === 'mozzarella' ? -2.37 : 0.94
    root.rotation.y = item.yaw
    root.position.copy(positionOf(g, id))
    const axis = new Vector3(Math.cos(item.yaw), 0, -Math.sin(item.yaw))
    let back
    for (let n = 0; n < 2; n++) {
      const aim = cutPoint(g, id)
      cut()
      update(1)
      root.updateMatrixWorld(true)
      const at = new Vector3(aim.x, root.position.y + 0.041, aim.z)
      const hit = new Raycaster(at.clone().addScaledVector(axis, -0.01), axis).intersectObject(root)[0]
      assert.ok(hit)
      near(hit.distance, 0.01, 0.0007)
      const origin = root.position.clone().addScaledVector(axis, 0.12)
      origin.y = at.y
      const end = new Raycaster(origin, axis.clone().negate()).intersectObject(root)[0]
      assert.ok(end)
      if (back) near(end.distance, back)
      back = end.distance
    }
  }
})

test('the first cut keeps its outer skin and rolls on the board even between contact and landing', () => {
  for (const id of ids) {
    const { cut, update } = setup(id)
    const rig = cut()
    const end = rig.children.find((c) => c.visible && c.isGroup)
    rig.updateMatrixWorld(true)
    const outside = new Raycaster(new Vector3(-0.12, 0.04, 0), new Vector3(1, 0, 0))
    const finish = { tomato: 'skin', mozzarella: 'fibres', lemon: 'rind' }
    assert.equal(outside.intersectObject(end)[0].object.material.userData.finish, finish[id])
    for (let i = 0; i < 32; i++) {
      update(0.01)
      near(opaqueBounds(end).min.y, 0, 0.0003)
    }
  }
})

test('each fall stays inside the reserved wood, leaves earlier rounds still and lands in the dish batch', () => {
  for (const id of ids) {
    const { g, base, content, cut, update } = setup(id)
    let settled = []
    for (let n = 0; n < 3; n++) {
      const before = footprint(id, n, g)
      const rig = cut()
      const after = footprint(id, n + 1, g)
      const parts = rig.children.filter((c) => c.visible && c.isGroup)
      assert.equal(parts.length, n + 2)
      assert.equal(base.visible, false)
      const fresh = parts[n]
      near(fresh.rotation.z, -Math.PI / 2)
      for (let i = 0; i < n; i++) sameFood(triangles(parts[i]), settled[i])
      for (let frame = 0; frame < 48 && rig.parent; frame++) {
        const box = opaqueBounds(rig)
        const left = (p) => (p.shift || 0) - p.w / 2
        const right = (p) => (p.shift || 0) + p.w / 2
        assert.ok(box.min.x >= Math.min(left(before), left(after)) - 1e-6, id)
        assert.ok(box.max.x <= Math.max(right(before), right(after)) + 1e-6, id)
        assert.ok(Math.max(-box.min.z, box.max.z) <= Math.max(before.d, after.d) / 2, id)
        assert.ok(box.min.y >= -1e-6 && box.max.y < 0.11, id)
        if (frame === 12) {
          assert.ok(fresh.rotation.z > -1.5 && fresh.rotation.z < -0.4)
          if (n === 2) assert.ok(parts[3].rotation.z < fresh.rotation.z)
        }
        update(1 / 120)
      }
      assert.equal(content.children.length, 0)
      assert.equal(base.visible, true)
      assert.equal(update(1 / 60), false)
      assert.ok(base.children[0].children.every((m) => m.isMesh))
      for (let i = 0; i < n; i++) sameFood(triangles(parts[i]), settled[i])
      settled = parts.map(triangles)
      sameFood(triangles(rig), triangles(base))
    }
  }
})

const trees = new WeakMap()
function separation(a, b, contact = false) {
  let touching = false
  for (const first of a.children) {
    if (!trees.has(first)) trees.set(first, new MeshBVH(first.geometry, { indirect: true }))
    const tree = trees.get(first)
    const inverse = new Matrix4().copy(first.matrixWorld).invert()
    for (const second of b.children) {
      const relative = new Matrix4().multiplyMatrices(inverse, second.matrixWorld)
      assert.ok(!tree.intersectsGeometry(second.geometry, relative), 'the surfaces cross')
      if (contact && !touching)
        touching = !!tree.closestPointToGeometry(second.geometry, relative, {}, null, 0.001, 0.001)
    }
  }
  if (contact) assert.ok(touching, 'unsupported slice')
}

test('the blade opens a seam, and rounds rest on the wood or a neighbor without cutting through it', () => {
  for (const id of ids) {
    const { cut, update } = setup(id)
    for (let n = 0; n < 3; n++) {
      const rig = cut()
      const parts = rig.children.filter((c) => c.visible && c.isGroup)
      for (const dt of [0, 0.075, 0.065, 0.05]) {
        update(dt)
        rig.updateMatrixWorld(true)
        separation(parts[n], parts[n + 1])
        if (n) separation(parts[n - 1], parts[n])
      }
      update(1)
      rig.updateMatrixWorld(true)
      assert.ok(opaqueBounds(parts[0]).min.y < 0.0003)
      if (n === 2) for (let i = 1; i < parts.length; i++) separation(parts[i - 1], parts[i], true)
    }
  }
})

test('automatic strokes wait for the blade, pause freezes motion and repeated cuts reuse the moving parts', () => {
  const { g, base, content, cut, update } = setup('tomato')
  const whole = triangles(base)
  const rig = cut(false)
  update(0.11)
  sameFood(triangles(rig), whole)
  update(0.06)
  const first = rig.children.find((c) => c.isGroup && c.visible)
  const at = first.rotation.z
  g.menu = 'pause'
  assert.equal(update(2), false)
  near(first.rotation.z, at)
  g.menu = ''
  assert.ok(update(0.04))
  assert.ok(first.rotation.z > at)
  const shapes = []
  rig.traverse((m) => {
    if (m.isMesh) shapes.push([m, m.geometry, m.material, m.geometry.attributes.position.version])
  })
  const continued = first.rotation.z
  assert.equal(cut(true, 1.4), rig)
  near(first.rotation.z, continued)
  update(0.08)
  assert.equal(cut(true, 1.7), rig)
  update(0.12)
  assert.ok(first.rotation.z > continued)
  for (const [m, geometry, material, version] of shapes) {
    assert.equal(m.geometry, geometry)
    assert.equal(m.material, material)
    assert.equal(m.geometry.attributes.position.version, version)
  }
  g.motion = false
  assert.ok(update(0))
  assert.equal(content.children.length, 0)
  assert.equal(base.visible, true)
  assert.equal(update(1), false)
})

test('a harder stroke tips the round sooner at the same elapsed time, independently of frame rate', () => {
  function sample(speed, frames) {
    const { cut, update } = setup('tomato')
    const rig = cut(true, speed)
    for (let i = 0; i < frames; i++) update(0.12 / frames)
    const end = rig.children.find((c) => c.visible && c.isGroup)
    return { angle: end.rotation.z, food: triangles(rig) }
  }
  const fast = sample(2.2, 12)
  sameFood(fast.food, sample(2.2, 4).food)
  assert.ok(fast.angle > sample(0.14, 12).angle)
})

test('picking up a portion, restarting, reduced motion and soup leave no transient food or shadows', () => {
  for (const id of ids) {
    const { g, action, base, content, cut, update } = setup(id)
    cut()
    update(0.085)
    action({ type: 'start' })
    assert.equal(content.children.length, 0)
    assert.equal(base.visible, true)
    g.motion = false
    assert.equal(cut(), undefined)
    g.motion = true
    cut()
    update(0.065)
    assert.ok(g.grab(id))
    base.clear().add(itemModel(g, id))
    update(0)
    assert.equal(content.children.length, 0)
    assert.equal(base.visible, true)
    assert.ok(base.children[0].children.every((m) => !m.material.transparent))
  }
  const soup = setup('tomato', 'soup')
  assert.equal(soup.cut(), undefined)
  assert.equal(soup.update(0.08), false)
  assert.equal(soup.base.visible, true)
})
