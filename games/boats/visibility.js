import { DynamicDrawUsage, Frustum, Matrix4 } from 'three'

// Course scenery is merged by material. Adjacent triangles are normally
// from one island, bridge or stretch of quay, so their small bounds still
// let us drop sections without splitting the material into more draws.
const blockSize = 256 * 3
function chunks(geometry) {
  const index = geometry.index,
    coords = geometry.attributes.position.array
  const source = index.array.slice()
  const blocks = []
  for (let start = 0; start < source.length; start += blockSize) {
    const cells = source.subarray(start, start + blockSize)
    let x0 = Infinity,
      x1 = -Infinity,
      z0 = Infinity,
      z1 = -Infinity,
      y = 0
    for (let i = 0; i < cells.length; i++) {
      const k = cells[i] * 3
      x0 = Math.min(x0, coords[k])
      x1 = Math.max(x1, coords[k])
      z0 = Math.min(z0, coords[k + 2])
      z1 = Math.max(z1, coords[k + 2])
      y = Math.max(y, Math.abs(coords[k + 1]))
    }
    blocks.push({
      cells,
      x: (x0 + x1) / 2,
      z: (z0 + z1) / 2,
      rx: (x1 - x0) / 2,
      rz: (z1 - z0) / 2,
      y,
      visible: true,
    })
  }
  index.setUsage(DynamicDrawUsage)
  return { geometry, blocks }
}

// Both cameras see the same horizontal bounds. Extend each block below
// sea level for the reflection, and add a margin for moving foliage.
function inside(b, plane) {
  const { x, y, z } = plane.normal
  return x * b.x + z * b.z + plane.constant + Math.abs(x) * b.rx + Math.abs(z) * b.rz + Math.abs(y) * b.y >= -5
}
export function sceneryCulling(environment) {
  const batches = [],
    frusta = [new Frustum()],
    matrix = new Matrix4(),
    view = new Matrix4(),
    fromWorld = new Matrix4()
  for (const o of environment.children) {
    if (o.geometry?.index?.count > 5 * blockSize) batches.push(chunks(o.geometry))
  }
  return (camera, eyes, rig) => {
    let views = 0
    if (camera) {
      camera.updateMatrixWorld()
      frusta[views++].setFromProjectionMatrix(
        matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      )
    }
    // The water reflects the center camera. Either eye may see farther,
    // especially with asymmetric lens projections or a turned head.
    if (eyes?.length) {
      fromWorld.copy(rig.matrixWorld).invert()
      for (const eye of eyes) {
        matrix.fromArray(eye.projectionMatrix)
        view.fromArray(eye.transform.inverse.matrix)
        matrix.multiply(view).multiply(fromWorld)
        frusta[views] ??= new Frustum()
        frusta[views++].setFromProjectionMatrix(matrix)
      }
    }
    for (const { geometry, blocks } of batches) {
      let changed = false
      for (const b of blocks) {
        let visible = views === 0
        for (let i = 0; i < views && !visible; i++) {
          const planes = frusta[i].planes
          visible = inside(b, planes[0]) && inside(b, planes[1])
        }
        if (visible !== b.visible) {
          b.visible = visible
          changed = true
        }
      }
      if (!changed) continue
      const index = geometry.index
      let count = 0
      for (const b of blocks)
        if (b.visible) {
          index.array.set(b.cells, count)
          count += b.cells.length
        }
      geometry.setDrawRange(0, count)
      if (!count) continue
      index.clearUpdateRanges()
      index.addUpdateRange(0, count)
      index.needsUpdate = true
    }
  }
}
