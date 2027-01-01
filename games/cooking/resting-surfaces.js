import { BufferGeometry, Float32BufferAttribute, ShapeUtils, Vector2 } from 'three'
import { batch, group, half, mesh, paint, palette } from './geometry.js'
import { indexSurface } from './indexed.js'
import { COUNTER, mounts } from './layout.js'
import { footprint } from './worktop.js'

// The edges of adjoining faces share a contour. This leaves real channels
// in the surface without stacking coplanar panels or drawing hidden bases.
function outline(w, d, radius, y, x = 0, z = 0) {
  const points = []
  for (let i = 0; i < 4; i++) {
    const cx = x + (i === 0 || i === 3 ? 1 : -1) * (w / 2 - radius)
    const cz = -z + (i < 2 ? 1 : -1) * (d / 2 - radius)
    for (let j = 0; j <= 4; j++) {
      const a = (i + j / 4) * half
      points.push(new Vector2(cx + radius * Math.cos(a), cz + radius * Math.sin(a)))
    }
  }
  return { points, y }
}

function face(parent, material, outer, ...holes) {
  // Pair corresponding corner samples on a bevel. A flat triangulation
  // can cut across the curved ends of a narrow channel.
  const indices = []
  if (holes.length === 1) {
    const n = outer.points.length
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      indices.push(i, j, i + n, i + n, j, j + n)
    }
  } else {
    for (const tri of ShapeUtils.triangulateShape(
      outer.points,
      holes.map((h) => h.points),
    ))
      indices.push(...tri)
  }
  const xyz = [],
    uv = []
  for (const { points, y } of [outer, ...holes]) {
    for (const p of points) {
      xyz.push(p.x, y, -p.y)
      uv.push(p.x * 3, p.y * 3)
    }
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(xyz, 3))
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  mesh(parent, geo, material).castShadow = false
}

function drainer(root) {
  // The last raised rib of the basin reaches x = -1.522. Leave 2 mm of
  // marble between it and the steel rim, within worktop's return slots.
  const x = -1.605
  const mat = group(root, x, COUNTER, 0.172)
  const steel = paint(palette.steel, 'steel')
  const edge = outline(0.162, 0.366, 0.014, 0)
  const rim = outline(0.16, 0.364, 0.013, 0.0022)
  const insert = outline(0.153, 0.357, 0.0095, 0.0022)
  const top = outline(0.15, 0.354, 0.008, 0.004)
  face(mat, steel, edge, rim)
  face(mat, steel, rim, insert)
  face(mat, paint(0x35574d, 'matte'), insert, top)

  // Kitchen.store returns the wide tools on the left and the whisk or
  // probe on the right. Their jaws, wires and handles straddle the slots.
  const slots = [-1.644, -1.549].map((axis) => {
    const mouth = outline(0.009, 0.295, 0.004, 0.004, axis - x)
    const bed = outline(0.006, 0.292, 0.0025, 0.0022, axis - x)
    face(mat, paint(0x233e38, 'matte'), mouth, bed)
    face(mat, steel, bed)
    return mouth
  })
  face(mat, paint(0x52796b, 'matte'), top, ...slots)
  return batch(mat)
}

function trivet(root) {
  const { x, y, z } = mounts.sheetStand
  const { w, d } = footprint('sheet')
  const pad = group(root, x, y, z)
  // The baking sheet's underside is only 0.5 mm above its pivot, even
  // when turned or set down loose. Keep the entire insert below that.
  const lift = 0.00045
  const iron = paint(0x344540, 'cast')
  const edge = outline(w - 0.008, d - 0.008, 0.023, 0)
  const rim = outline(w - 0.01, d - 0.01, 0.022, lift)
  const field = outline(w - 0.016, d - 0.016, 0.019, lift)
  face(pad, iron, edge, rim)
  face(pad, paint(0xb78851, 'cast'), rim, field)
  const grooves = []
  for (let i = -3; i <= 3; i++) {
    const mouth = outline(w - 0.084, 0.008, 0.0038, lift, 0, i * 0.043)
    const bed = outline(w - 0.087, 0.005, 0.0023, 0.00025, 0, i * 0.043)
    face(pad, iron, mouth, bed)
    face(pad, paint(0x222e2b, 'cast'), bed)
    grooves.push(mouth)
  }
  face(pad, paint(0x495951, 'cast'), field, ...grooves)
  // Keep the nearly flush bevel distinct from the stone on lower-precision
  // depth buffers. The batched cast finish is shared with the cookware.
  const [inlay] = batch(pad).children
  inlay.material = inlay.material.clone()
  inlay.material.polygonOffset = true
  inlay.material.polygonOffsetUnits = -1
  return pad
}

export function restingSurfaces(root) {
  for (const surface of [drainer(root), trivet(root)]) {
    for (const part of surface.children) indexSurface(part.geometry)
  }
}
