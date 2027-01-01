import * as T from 'three'

// A rounded lip and a narrower tail where the tool swept through the food.
// Keep the normals smooth across the seam for the room reflections.
const drop = new T.SphereGeometry(1, 10, 6)
const { position, normal } = drop.attributes
const n = new T.Vector3()
for (let i = 0; i < position.count; i++) {
  const x = position.getX(i),
    y = position.getY(i),
    z = position.getZ(i)
  const r = 1 + 0.32 * y
  position.setXYZ(i, x * r, y, z * r)
  n.set(x, y * r - 0.32 * (1 - y * y), z).normalize()
  normal.setXYZ(i, n.x, n.y, n.z)
}

function liquid(color, opacity) {
  return new T.MeshStandardMaterial({
    color,
    opacity,
    roughness: 0.13,
    envMapIntensity: 1.5,
    transparent: true,
    depthWrite: false,
  })
}
const egg = liquid(0xffc535, 0.85)
const juices = liquid(0xb45436, 0.61)
const water = liquid(0xd5f0f9, 0.41)

// Positions and radii in millimetres, local to equipment.utensil. Sink the
// base of each film into the face so only a thin, curved surface shows.
function mark(x, y, z, w, h, d, roll = 0, pitch = 0) {
  return new T.Matrix4()
    .makeRotationFromEuler(new T.Euler(pitch, 0, roll))
    .scale(new T.Vector3(w, h, d).multiplyScalar(0.001))
    .setPosition(x * 0.001, y * 0.001, z * 0.001)
}

// Midpoints and slopes of the actual 23-segment wire, from tip to handle.
// Opposite halves of a loop are seven steps apart around the cage.
const wire = [
  [11.99, 180.7, 0.974],
  [21.79, 171.82, 0.695],
  [28.02, 160.33, 0.298],
  [29.87, 147.29, -0.016],
]
function strand(i, section, width, length, offset = 0.48) {
  const [x, y, roll] = wire[section]
  return new T.Matrix4()
    .makeRotationY((i * Math.PI) / 7)
    .multiply(mark(x, y, offset, width, length, width, roll))
}
function jaw(side, ...args) {
  return new T.Matrix4()
    .makeRotationZ(side * 0.099)
    .setPosition(0, -0.135, 0)
    .multiply(mark(...args))
}

const traces = {
  whisk: {
    finish: egg,
    film: [
      strand(0, 1, 2.49, 7.8),
      strand(2, 0, 2.69, 6.2),
      strand(4, 2, 2.32, 6.1),
      strand(6, 0, 2.81, 7.1),
      strand(7, 2, 2.68, 5.3),
      strand(9, 1, 2.39, 8.1),
      strand(10, 3, 2.28, 4.1),
      strand(11, 0, 2.85, 6.8),
      strand(13, 2, 2.42, 7.3),
      mark(0.4, 184.9, 0, 5.1, 2.67, 4.2),
    ],
    rinse: [strand(0, 2, 1.35, 2, 1.5), strand(8, 0, 1.51, 2.2, 1.5), strand(12, 1, 1.14, 1.6, 1.5)],
  },
  spatula: {
    finish: egg,
    film: [
      mark(-10, 166, 6.72, 5.7, 15, 1.23, -0.17),
      mark(-18.5, 171, 6.79, 1.76, 8.4, 0.93, -0.21),
      mark(-14.4, 148, 6.76, 1.4, 2.1, 1.04),
      mark(11, 177, 6.71, 11.4, 3.6, 1.14, -0.08),
      mark(19, 168, 6.81, 2.2, 3.4, 1.1, 0.19),
      mark(13, 168, -6.74, 4.5, 12.2, 1.22, 0.22),
      mark(-5, 177, -6.71, 8.1, 3.9, 1.06, 0.09),
    ],
    rinse: [
      mark(-17, 166, 6.9, 1.8, 2.5, 1.3),
      mark(-19, 157, 6.9, 0.94, 1.1, 0.8),
      mark(7, 176, 6.9, 1.25, 1.74, 1.1),
      mark(12, 162, -6.9, 1.5, 1.8, 1.2),
    ],
  },
  tongs: {
    finish: juices,
    film: [
      jaw(1, 5.05, 290, 9, 1.24, 10, 3.49, 0.078),
      jaw(1, 5.51, 282, -8.6, 1.02, 6.3, 2.7, 0.044),
      jaw(1, 1, 287, 19.1, 2.58, 6.6, 1.21, 0, -0.17),
      jaw(-1, -5.18, 286, 0, 1.28, 11.2, 4.1, -0.067),
      jaw(-1, -1.2, 292, 18.7, 2.45, 7.1, 1.14, 0, -0.19),
      jaw(-1, -1, 283, -19.5, 1.91, 5.7, 0.98, 0, 0.09),
    ],
    rinse: [jaw(1, 5.3, 287, 9, 1.24, 2.1, 1.5), jaw(-1, -1, 285, 19.5, 1.62, 2.3, 1.29)],
  },
  probe: {
    finish: juices,
    film: [mark(0, 168, 0.74, 1.83, 5.4, 1.76), mark(-0.7, 160, -1.2, 1.23, 2.3, 1.1)],
    rinse: [mark(0, 169, 1.65, 1.04, 1.56, 0.87)],
  },
}

export function utensilTraces(items, g) {
  const tools = Object.entries(traces).map(([id, shape]) => {
    const mesh = new T.InstancedMesh(drop, shape.finish, shape.film.length)
    mesh.name = id + ' traces'
    mesh.visible = false
    mesh.count = 0
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.boundingSphere = new T.Sphere(new T.Vector3(0, 0.155, 0), 0.06)
    items[id].add(mesh)
    return { ...shape, mesh, flag: id + 'Dirty', dirty: false, drain: 0 }
  })
  const matrix = new T.Matrix4(),
    size = new T.Vector3()
  let lesson = g.cook
  return (dt) => {
    const clear = !g.motion || lesson !== g.cook
    const elapsed = g.paused ? 0 : dt
    for (let i = 0; i < tools.length; i++) {
      const tool = tools[i]
      const { mesh, film, rinse } = tool
      if (g[tool.flag]) {
        if (tool.dirty) continue
        tool.dirty = mesh.visible = true
        tool.drain = 0
        mesh.material = tool.finish
        mesh.count = film.length
        for (let j = 0; j < film.length; j++) mesh.setMatrixAt(j, film[j])
        mesh.instanceMatrix.needsUpdate = true
        continue
      }
      // Only a real wash leaves water. A new lesson clears even a wet tool.
      if (tool.dirty) tool.drain = g.water > 0 ? 1.35 : 0
      else if (!tool.drain || (!elapsed && !clear)) continue
      tool.dirty = false
      tool.drain = clear ? 0 : Math.max(0, tool.drain - elapsed)
      mesh.visible = tool.drain > 0
      mesh.count = mesh.visible ? rinse.length : 0
      if (!mesh.visible) continue
      mesh.material = water
      for (let j = 0; j < rinse.length; j++) {
        // Retreat into each individual contact point, never the tool origin.
        size.setScalar(Math.min(1, tool.drain * (0.93 + j * 0.17)))
        mesh.setMatrixAt(j, matrix.copy(rinse[j]).scale(size))
      }
      mesh.instanceMatrix.needsUpdate = true
    }
    lesson = g.cook
  }
}
