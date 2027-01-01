import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { Box3, Raycaster, Texture, Vector3 } from 'three'
import { EGG_HALF, EGG_WIDTH } from '../games/cooking/eggs.js'
import { widths } from '../games/cooking/worktop.js'

// Exercise the real Three.js geometry and batching code without a DOM or
// image decoder. Supply stand-ins for the game's local texture imports.
const { outputFiles } = await build({
  stdin: {
    contents: `export * from './food.js'
      export { group, batch, textures } from './geometry.js'`,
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
const { food, group, batch, slice, diced, textures } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)
for (const name of ['tomato', 'lemon', 'beef', 'crust', 'fillet', 'roast', 'curds', 'fleck'])
  textures[name] = new Texture()

const triangles = (g) => (g.index ?? g.attributes.position).count / 3
const bounds = (p) => new Box3().setFromObject(p)
function hit(p, side = 1, x = 0.003, z = 0.002) {
  p.updateMatrixWorld(true)
  const ray = new Raycaster(new Vector3(x, 0.15 * side, z), new Vector3(0, -side, 0))
  const first = ray.intersectObject(p, true)[0]
  assert.ok(first, 'expected an opaque surface')
  return first
}

// Compare positions across material and UV seams. Each edge must be used by
// exactly two triangles with opposite winding, even on the flipped steak.
function closed(p) {
  const edges = new Map()
  for (const { geometry: g } of p.children) {
    const pos = g.attributes.position
    const keys = Array.from({ length: pos.count }, (_, i) =>
      [pos.getX(i), pos.getY(i), pos.getZ(i)].map((v) => Math.round(v * 1e7)).join(','),
    )
    const vertex = (i) => keys[g.index ? g.index.getX(i) : i]
    for (let i = 0; i < triangles(g) * 3; i += 3)
      for (let j = 0; j < 3; j++) {
        const a = vertex(i + j),
          b = vertex(i + ((j + 1) % 3))
        assert.notEqual(a, b)
        const key = a < b ? a + '/' + b : b + '/' + a
        const edge = edges.get(key) ?? { count: 0, winding: 0 }
        edge.count++
        edge.winding += a < b ? 1 : -1
        edges.set(key, edge)
      }
  }
  for (const [key, edge] of edges) assert.ok(edge.count === 2 && !edge.winding, key)
}

test('produce in the existing room bake retains the same ordered finish and triangle counts', () => {
  const stock = {
    tomato: { skin: 1216, leaf: 192, plain: 28 },
    lemon: { rind: 952, plain: 64 },
    onion: { skin: 896, plain: 32 },
    garlic: { rind: 1152, plain: 48 },
    basil: { leaf: 384, plain: 1248 },
  }
  for (const [id, expected] of Object.entries(stock))
    for (let variant = 0; variant < 4; variant++) {
      const p = food(id, { variant })
      const layout = p.children.map((m) => [m.material.userData.finish, triangles(m.geometry)])
      assert.deepEqual(layout, Object.entries(expected), id)
    }
})

test('whole and cut portions stay compact, batchable and inside their pickup envelopes', () => {
  const cuts = { tomato: 3, lemon: 3, mozzarella: 3, asparagus: 1, garlic: 3, chives: 5, onion: 4 }
  for (const id of [...Object.keys(widths), 'cloves', 'scramble']) {
    for (let i = 0; i <= (cuts[id] || 0); i++) {
      const p = food(id, { cuts: i, total: cuts[id] })
      const box = bounds(p)
      if (!i && widths[id]) assert.ok(box.max.x - box.min.x < widths[id] + 0.012, id)
      assert.ok(box.min.y >= -0.005 && box.max.y < 0.12, id)
      assert.ok(p.children.length > 0 && p.children.length <= 4, id)
      let count = 0
      for (const { material, geometry: g } of p.children) {
        count += triangles(g)
        assert.ok(material.isMeshStandardMaterial && material.vertexColors && !material.transparent)
        const { position, normal } = g.attributes
        assert.deepEqual(Object.keys(g.attributes).sort(), ['color', 'normal', 'position', 'uv'])
        for (const attr of Object.values(g.attributes))
          assert.ok(attr.count === position.count && attr.array.every(Number.isFinite), id)
        for (let k = 0; k < normal.count; k++)
          assert.ok(Math.abs(Math.hypot(normal.getX(k), normal.getY(k), normal.getZ(k)) - 1) < 1e-5, id)
      }
      assert.ok(count <= 7000, id)
    }
  }
  const egg = bounds(food('eggs'))
  assert.ok(Math.abs(egg.max.y - 2 * EGG_HALF) < 0.001)
  assert.ok(Math.abs(egg.max.z - EGG_WIDTH) < 0.001)
})

test('a strip steak keeps the same profile through searing, flipping and local scorching', () => {
  const raw = food('steak')
  const turned = food('steak', { stage: 1, faces: [1, 0] })
  const scorched = food('steak', { stage: 1, faces: [4, 0] })
  closed(turned)
  assert.deepEqual(bounds(turned), bounds(raw))
  assert.equal(hit(turned, 1).object.material.map, textures.beef)
  assert.equal(hit(turned, -1).object.material.map, textures.crust)
  const tone = (p, side) => hit(p, side).object.geometry.attributes.color.array
  assert.deepEqual(tone(turned, 1), tone(scorched, 1))
  const sum = (a) => a.reduce((total, v) => total + v, 0)
  assert.ok(sum(tone(scorched, -1)) < 0.4 * sum(tone(turned, -1)))
  turned.rotation.x = Math.PI
  turned.position.y = 0.038
  assert.equal(hit(turned).object.material.map, textures.crust)
  assert.equal(hit(raw).object.material.map, textures.beef)
})

test('the salmon loin tapers toward the belly and stays attached to the skin at every stage', () => {
  for (const stage of [0, 1, 2]) {
    const fish = food('salmon', { stage })
    closed(fish)
    assert.ok(hit(fish).point.y > hit(fish, 1, 0, 0.035).point.y + 0.006)
    assert.equal(hit(fish, -1).object.material.userData.finish, 'scales')
    assert.equal(hit(fish).object.material.map, stage === 2 ? textures.roast : textures.fillet)
    assert.ok(fish.children.reduce((n, m) => n + triangles(m.geometry), 0) < 5000)
  }
})

test('rounds have two cut faces and a continuous edge at the requested plate height', () => {
  for (const kind of ['lemon', 'tomato', 'mozzarella']) {
    const p = group()
    const s = slice(p, kind, 0, 0, 0, 0.923, 0.044, 0.011)
    assert.equal(s.parent, p)
    batch(p)
    closed(p)
    assert.ok(Math.abs(hit(p).point.y - 0.011) < 0.001)
    assert.ok(Math.abs(hit(p, -1).point.y) < 0.001)
    if (kind !== 'mozzarella') {
      assert.equal(hit(p).object.material.map, textures[kind])
      assert.equal(hit(p, -1).object.material.map, textures[kind])
    }
  }
})

test('seeded cuts repeat and a dish can recolor its copy without affecting the source', () => {
  function pieces(seed) {
    const p = group()
    diced(p, 'tomato', 24, 0, 0, 0.078, 0, seed)
    return batch(p).children[0].geometry.attributes.position.array
  }
  assert.deepEqual(pieces(41), pieces(41))
  assert.notDeepEqual(pieces(41), pieces(42))
  const p = group()
  const a = food('scramble'),
    b = food('scramble')
  assert.notEqual(a, b)
  assert.equal(a.children[0].geometry, b.children[0].geometry)
  p.add(a)
  batch(p).children[0].geometry.attributes.color.array.fill(0)
  assert.ok(b.children[0].geometry.attributes.color.array.every((v) => v > 0))
})
