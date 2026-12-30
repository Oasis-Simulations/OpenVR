import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RACK } from './rack.js'

const tube = (ax, ay, az, bx, by, bz, r = RACK.tube) => {
  const from = new THREE.Vector3(ax, ay, az),
    to = new THREE.Vector3(bx, by, bz)
  const span = to.clone().sub(from)
  const g = new THREE.CylinderGeometry(r, r, span.length(), 10, 1)
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), span.clone().normalize()))
  return g.translate((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2)
}

// A rolling rack that keeps five balls at waist height on two rails.
export function createRack() {
  const { half, rail, gauge } = RACK
  const steel = [],
    rubber = []
  const leg = 0.21,
    end = half - 0.06
  for (const z of [-gauge, gauge]) {
    steel.push(tube(-half, rail, z, half, rail, z))
    steel.push(tube(-half, 0.34, z * 1.6, half, 0.34, z * 1.6, 0.009))
    // Upturned ends stop the last ball rolling off.
    for (const x of [-half, half]) steel.push(tube(x, rail, z, x, rail + 0.075, z))
  }
  for (const x of [-half, half]) steel.push(tube(x, rail + 0.075, -gauge, x, rail + 0.075, gauge))
  for (const x of [-end, end]) {
    steel.push(tube(x, rail - 0.03, -leg, x, rail - 0.03, leg, 0.014))
    steel.push(tube(x, rail - 0.03, -gauge, x, rail, -gauge), tube(x, rail - 0.03, gauge, x, rail, gauge))
    steel.push(tube(x, 0.34, -leg, x, 0.34, leg, 0.011))
    for (const z of [-leg, leg]) {
      steel.push(tube(x, 0.09, z, x, rail - 0.03, z, 0.014))
      rubber.push(new THREE.CylinderGeometry(0.038, 0.038, 0.026, 14).rotateX(Math.PI / 2).translate(x, 0.038, z))
      steel.push(tube(x, 0.038, z - 0.02, x, 0.1, z, 0.008))
    }
  }
  const group = new THREE.Group()
  const frame = new THREE.Mesh(mergeGeometries(steel), new THREE.MeshStandardMaterial({ color: 0x2a2f33, roughness: 0.42, metalness: 0.85 }))
  const wheels = new THREE.Mesh(mergeGeometries(rubber), new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.85 }))
  frame.castShadow = frame.receiveShadow = wheels.castShadow = true
  group.add(frame, wheels)
  return group
}

// Beads along the last shot's flight.
export function createTrail(limit = 360) {
  const material = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false })
  const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.011, 8, 6), material, limit)
  mesh.frustumCulled = false
  mesh.count = 0
  const m = new THREE.Matrix4()
  let drawn = 0,
    source = null
  return {
    mesh,
    update(points, age, made, live) {
      if (points !== source || points.length < drawn) {
        source = points
        drawn = 0
      }
      for (; drawn < Math.min(points.length, limit); drawn++) {
        const p = points[drawn]
        mesh.setMatrixAt(drawn, m.makeTranslation(p.x, p.y, p.z))
        mesh.instanceMatrix.needsUpdate = true
      }
      mesh.count = drawn
      material.color.set(live ? 0xffffff : made ? 0x8dffa0 : 0xffc9a8)
      // It lingers long enough to read, then gets out of the way.
      material.opacity = 0.85 * Math.max(0, Math.min(1, (9 - age) / 2))
      mesh.visible = drawn > 1 && material.opacity > 0
    },
  }
}

// Painted marks where the rack can be set down.
export function createSpots(spots) {
  const material = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  const mesh = new THREE.InstancedMesh(new THREE.RingGeometry(0.2, 0.235, 40).rotateX(-Math.PI / 2), material, spots.length)
  const m = new THREE.Matrix4(),
    color = new THREE.Color()
  spots.forEach((s, i) => mesh.setMatrixAt(i, m.makeTranslation(s.x, 0.006, s.z)))
  material.opacity = 0.5
  mesh.renderOrder = 2
  return {
    mesh,
    mark(active) {
      spots.forEach((_, i) => mesh.setColorAt(i, color.set(i === active ? 0xffe9a8 : 0x9fa8a0)))
      mesh.instanceColor.needsUpdate = true
    },
  }
}
