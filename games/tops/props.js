import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const finishes = {
  metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.27, metalness: 0.8 }),
  body: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.22 }),
  rubber: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.76 }),
  light: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
}

export const v = (x, y, z) => new THREE.Vector3(x, y, z)

// Static modeled detail is merged in local space. A moving assembly (e.g.
// the reel) gets its own group, not a separate draw for each screw and rib.
export class Parts {
  batches = new Map()
  add(mesh, color, surface, x, y, z, rot = []) {
    if (rot.length) mesh.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)))
    mesh.translate(x, y, z)
    const geo = mesh.index ? mesh.toNonIndexed() : mesh
    const c = new THREE.Color(color)
    const rgb = new Float32Array(geo.attributes.position.count * 3)
    for (let i = 0; i < rgb.length; i += 3) c.toArray(rgb, i)
    geo.setAttribute('color', new THREE.BufferAttribute(rgb, 3))
    if (!this.batches.has(surface)) this.batches.set(surface, [])
    this.batches.get(surface).push(geo)
  }
  box(color, surface, x, y, z, w, h, d, radius = 0, rot) {
    this.add(
      radius ? new RoundedBoxGeometry(w, h, d, 1, radius) : new THREE.BoxGeometry(w, h, d),
      color,
      surface,
      x,
      y,
      z,
      rot,
    )
  }
  disc(color, surface, x, y, z, r, h, n = 32, rot) {
    this.add(new THREE.CylinderGeometry(r, r, h, n), color, surface, x, y, z, rot)
  }
  plate(color, surface, points, y, h, bevel = 0.02) {
    const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)))
    this.add(
      new THREE.ExtrudeGeometry(shape, {
        depth: h,
        bevelEnabled: bevel > 0,
        bevelSize: bevel,
        bevelThickness: bevel,
        bevelSegments: 2,
      }),
      color,
      surface,
      0,
      y,
      0,
      [-Math.PI / 2, 0, 0],
    )
  }
  group() {
    const group = new THREE.Group()
    for (const [type, list] of this.batches) {
      group.add(new THREE.Mesh(mergeGeometries(list), finishes[type]))
    }
    return group
  }
}
