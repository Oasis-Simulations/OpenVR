import { BufferAttribute, BufferGeometry, ConeGeometry, Group, Mesh, MeshLambertMaterial, SphereGeometry, TorusGeometry, CylinderGeometry } from './vendor/three.module.min.js'

const skins = new MeshLambertMaterial({ vertexColors: true })

// Join coloured parts so that each penguin is a body plus two flippers.
function join(parts) {
  const arrays = { position: [], normal: [], color: [] }
  for (const [shape, hex, [x, y, z], [sx, sy, sz] = [1, 1, 1], [rx, ry, rz] = [0, 0, 0]] of parts) {
    const g = shape.clone().scale(sx, sy, sz).rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z)
    const flat = g.index ? g.toNonIndexed() : g
    arrays.position.push(...flat.attributes.position.array)
    arrays.normal.push(...flat.attributes.normal.array)
    // Vertex colours are linear; square the sRGB channel as a close match.
    const rgb = [hex >> 16 & 255, hex >> 8 & 255, hex & 255].map(v => (v / 255) ** 2.2)
    for (let i = 0; i < flat.attributes.position.count; i++) arrays.color.push(...rgb)
  }
  const joined = new BufferGeometry()
  for (const name in arrays) joined.setAttribute(name, new BufferAttribute(new Float32Array(arrays[name]), 3))
  return joined
}

const ball = new SphereGeometry(1, 18, 12), cone = new ConeGeometry(1, 1, 10)

export function makePenguin(scarf, hat) {
  const root = new Group(), lean = new Group()
  root.add(lean)
  const NAVY = 0x2a3358, WHITE = 0xfdf8ee, ORANGE = 0xff9a3c
  const parts = [
    [ball, NAVY, [0, 0.62, 0], [0.46, 0.6, 0.42]],
    [ball, WHITE, [0, 0.56, -0.12], [0.36, 0.5, 0.34]],
    [ball, NAVY, [0, 1.22, 0], [0.34, 0.32, 0.33]],
    [ball, WHITE, [-0.12, 1.2, -0.17], [0.16, 0.18, 0.17]],
    [ball, WHITE, [0.12, 1.2, -0.17], [0.16, 0.18, 0.17]],
    [cone, ORANGE, [0, 1.14, -0.42], [0.09, 0.26, 0.07], [-Math.PI / 2, 0, 0]],
    [ball, 0x14182c, [-0.13, 1.27, -0.31], [0.045, 0.055, 0.04]],
    [ball, 0x14182c, [0.13, 1.27, -0.31], [0.045, 0.055, 0.04]],
    [ball, ORANGE, [-0.18, 0.06, -0.1], [0.15, 0.06, 0.22]],
    [ball, ORANGE, [0.18, 0.06, -0.1], [0.15, 0.06, 0.22]],
    [new TorusGeometry(0.3, 0.085, 8, 20), scarf, [0, 0.98, 0], [1, 1, 1], [Math.PI / 2, 0, 0]],
    [new CylinderGeometry(0.07, 0.1, 0.42, 6), scarf, [0.24, 0.8, 0.26], [1, 1, 0.5], [0.4, 0, 0.2]],
  ]
  if (hat) parts.push([new CylinderGeometry(0.22, 0.3, 0.2, 14), scarf, [0, 1.5, 0.02]], [ball, WHITE, [0, 1.65, 0.02], [0.1, 0.1, 0.1]])
  lean.add(new Mesh(join(parts), skins))
  const wing = join([[ball, NAVY, [0, -0.24, 0], [0.08, 0.32, 0.17]]])
  const flippers = [-1, 1].map(side => {
    const flipper = new Mesh(wing, skins)
    flipper.position.set(side * 0.42, 0.88, 0)
    lean.add(flipper)
    return flipper
  })
  return { root, lean, flippers }
}
