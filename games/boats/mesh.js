import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export function canvasMap(w, h, paint) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  paint(c.getContext('2d'), w, h)
  const texture = new T.CanvasTexture(c)
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

export function geometry(positions, indices, uvs, normals, colors) {
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  if (indices) geo.setIndex(indices)
  if (uvs) geo.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  if (normals) geo.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  else geo.computeVertexNormals()
  if (colors) geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  return geo
}

export function mesh(parent, geo, material, x = 0, y = 0, z = 0) {
  const obj = new T.Mesh(geo, material)
  obj.position.set(x, y, z)
  parent.add(obj)
  return obj
}

export function box(parent, material, x, y, z, w, h, d) {
  return mesh(parent, new T.BoxGeometry(w, h, d), material, x, y, z)
}

export function cylinder(parent, material, x, y, z, r, h, segments = 16, r2 = r) {
  return mesh(parent, new T.CylinderGeometry(r, r2, h, segments), material, x, y, z)
}
export function rod(parent, material, a, b, r, segments = 8, r2 = r) {
  const v = new T.Vector3().fromArray(b),
    u = new T.Vector3().fromArray(a)
  const o = cylinder(parent, material, 0, 0, 0, r, v.distanceTo(u), segments, r2)
  o.position.lerpVectors(u, v, 0.5)
  o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), v.sub(u).normalize())
  return o
}

// Static assemblies are built from many small shapes. Bake transforms once
// and collect each material into a draw call, keeping the root pivot intact.
export function* batchSteps(parent) {
  const groups = new Map()
  let count = 0
  for (const o of parent.children) {
    if (!o.isMesh || o.isInstancedMesh) continue
    o.updateMatrix()
    let geo = o.geometry
    if (!geo.index) throw Error('Batch geometry needs indices')
    geo.applyMatrix4(o.matrix)
    const list = groups.get(o.material) ?? []
    list.push(geo)
    groups.set(o.material, list)
    if (++count % 256 === 0) yield
  }
  // These temporary meshes have never been rendered. Compact the child
  // array once rather than splicing the front for every piece of scenery.
  const children = parent.children
  let kept = 0
  for (const child of children) {
    if (child.isMesh && !child.isInstancedMesh) child.parent = null
    else children[kept++] = child
  }
  children.length = kept
  for (const [mat, geos] of groups) {
    const geo = geos.length === 1 ? geos[0] : mergeGeometries(geos)
    if (geos.length > 1) for (const g of geos) g.dispose()
    mesh(parent, geo, mat)
    if (geos.length > 96) yield
  }
  return parent
}

export function batch(parent) {
  const steps = batchSteps(parent)
  let part
  do {
    part = steps.next()
  } while (!part.done)
  return part.value
}

export function disposeTree(root) {
  const found = new Set()
  root.traverse((o) => {
    if (o.geometry) found.add(o.geometry)
    if (o.isInstancedMesh) found.add(o)
    for (const m of [o.material].flat()) {
      if (!m || m.userData.shared) continue
      found.add(m)
      if (m.map?.isCanvasTexture && !m.map.userData.shared) found.add(m.map)
    }
  })
  for (const asset of found) asset.dispose()
  root.removeFromParent()
}

export function panelPath(ctx, color, ...points) {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(points[0], points[1])
  for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1])
  ctx.closePath()
  ctx.fill()
}
