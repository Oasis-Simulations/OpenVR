export function lightSurfaces(root) {
  root.updateMatrixWorld(true)
  const meshes = []
  function walk(object) {
    if (object.userData.dynamic) return
    if (object.isMesh && object.material.vertexColors && object.material.isMeshStandardMaterial)
      meshes.push(object)
    for (const child of object.children) walk(child)
  }
  walk(root)
  return meshes
}
