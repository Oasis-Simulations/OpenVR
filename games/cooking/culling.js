import { Frustum, Matrix4 } from 'three'

// A shelf batched by finish is often several metres wide and just a few
// centimetres deep. A bounding sphere extends well past the player. Use a
// second, tighter world-space test for the fixed kitchen only.
export function fixedVisibility(root) {
  const fixed = []
  root.updateMatrixWorld(true)
  function visit(o) {
    if (o.userData.dynamic || !o.visible) return
    if (o.isMesh) {
      const geo = o.geometry
      if (!geo.boundingBox) geo.computeBoundingBox()
      const bounds = geo.boundingBox.clone().applyMatrix4(o.matrixWorld).expandByScalar(0.006)
      fixed.push({ mesh: o, bounds })
    }
    for (const child of o.children) visit(child)
  }
  visit(root)
  const matrix = new Matrix4(),
    frustum = new Frustum()
  // Three provides the union projection in WebXR. Keep off-camera
  // casters for shadow passes, including those during door movement.
  return (renderer, _scene, camera) => {
    const renderShadows = renderer.shadowMap.needsUpdate || renderer.shadowMap.autoUpdate
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    frustum.setFromProjectionMatrix(matrix, camera.coordinateSystem, camera.reversedDepth)
    for (const { mesh, bounds } of fixed) {
      mesh.visible = (renderShadows && mesh.castShadow) || frustum.intersectsBox(bounds)
    }
  }
}
