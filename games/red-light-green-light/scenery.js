import * as THREE from 'three'

// Group static parts by shape, including their colors. A whole picket fence
// or grandstand costs a handful of draws instead of one for every plank.
export function construction(parent, receive = true) {
  const shapes = new Map()
  const model = new THREE.Object3D()
  const along = new THREE.Vector3(0, 1, 0)
  function part(name, geometry, color, x, y, z, w, h, d, rx = 0, ry = 0, rz = 0) {
    let shape = shapes.get(name)
    if (!shape) {
      shape = { geometry: geometry(), instance: [] }
      shapes.set(name, shape)
    }
    model.position.set(x, y, z)
    model.scale.set(w, h, d)
    if (rx.isQuaternion) model.quaternion.copy(rx)
    else model.rotation.set(rx, ry, rz, 'YXZ')
    model.updateMatrix()
    shape.instance.push([model.matrix.clone(), new THREE.Color(color)])
  }
  function box(color, x, y, z, w, h, d, rx, ry, rz) {
    part('box', () => new THREE.BoxGeometry(), color, x, y, z, w, h, d, rx, ry, rz)
  }
  function pole(color, x, y, z, r, h, rx, ry, rz, ratio = 1, n = 12) {
    part(
      'pole' + ratio + ':' + n,
      () => new THREE.CylinderGeometry(ratio, 1, 1, n),
      color,
      x,
      y,
      z,
      r,
      h,
      r,
      rx,
      ry,
      rz,
    )
  }
  function beam(color, from, to, w, d = w) {
    const a = new THREE.Vector3(...from),
      b = new THREE.Vector3(...to)
    const mid = a.clone().lerp(b, 0.5)
    const q = new THREE.Quaternion().setFromUnitVectors(along, b.clone().sub(a).normalize())
    box(color, mid.x, mid.y, mid.z, w, a.distanceTo(b), d, q)
  }
  function finish(
    cast = true,
    material = new THREE.MeshPhongMaterial({ specular: 0x151515, shininess: 22 }),
  ) {
    for (const { geometry, instance } of shapes.values()) {
      const mesh = new THREE.InstancedMesh(geometry, material, instance.length)
      instance.forEach(([m, c], i) => {
        mesh.setMatrixAt(i, m)
        mesh.setColorAt(i, c)
      })
      mesh.receiveShadow = receive
      mesh.castShadow = cast
      parent.add(mesh)
    }
  }
  return { box, beam, pole, part, finish }
}

export function canvasMap(w, h, draw) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d'), w, h)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  return map
}

export function lightGlow() {
  return canvasMap(128, 128, (c) => {
    const ramp = c.createRadialGradient(64, 64, 0, 64, 64, 64)
    for (const [p, a] of [
      [0, 0.99],
      [0.13, 0.75],
      [0.33, 0.3],
      [0.6, 0.085],
      [1, 0],
    ])
      ramp.addColorStop(p, 'rgba(255,255,255,' + a + ')')
    c.fillStyle = ramp
    c.fillRect(0, 0, 128, 128)
  })
}
