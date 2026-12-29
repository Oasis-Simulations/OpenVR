import * as THREE from '../vendor/three.module.js'
import { glow, merge, painted, part } from './shape.js'

function hull() {
  // Loft half-width, keel depth and gunwale height along the length, bow towards -Z.
  const stations = [[-2.7, 0.04, 0.35, 1.25], [-1.9, 0.55, -0.15, 0.95], [-0.8, 0.92, -0.35, 0.75], [0.6, 0.98, -0.35, 0.72], [1.7, 0.8, -0.2, 0.85], [2.2, 0.62, 0.05, 1]]
  const ring = ([z, w, low, high]) => [[-w, high, z], [-w * 0.72, (low + high) / 2 - 0.12, z], [0, low, z], [w * 0.72, (low + high) / 2 - 0.12, z], [w, high, z]]
  const points = []
  const quad = (a, b, c, d) => points.push(...a, ...b, ...c, ...a, ...c, ...d)
  for (let i = 0; i < stations.length - 1; i++) {
    const a = ring(stations[i]), b = ring(stations[i + 1])
    for (let k = 0; k < 4; k++) quad(a[k], a[k + 1], b[k + 1], b[k])
  }
  const stern = ring(stations.at(-1))
  for (let k = 1; k < 4; k++) points.push(...stern[0], ...stern[k], ...stern[k + 1])
  const deck = stations.map(([z, w]) => [[-w * 0.9, 0.42, z], [w * 0.9, 0.42, z]])
  const floor = points.length
  for (let i = 0; i < deck.length - 1; i++) quad(deck[i][0], deck[i + 1][0], deck[i + 1][1], deck[i][1])
  const make = list => new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(list, 3))
  return [part(make(points.slice(0, floor)), 0xa8473a), part(make(points.slice(floor)), 0xc99662)]
}

function sail() {
  const g = new THREE.PlaneGeometry(2.5, 3, 8, 8), p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / 1.25, v = (p.getY(i) + 1.5) / 3
    p.setX(i, p.getX(i) * (1 - v * 0.42))
    p.setZ(i, -0.62 * Math.cos(u * Math.PI / 2) * Math.sin((0.15 + v * 0.85) * Math.PI))
  }
  const cloth = part(g, 0xf8e9cd, { at: [0, 2.75, -0.35], vary: 0.025 })
  // Dye one band across the middle.
  const { position, color } = cloth.attributes, dye = new THREE.Color(0xe06f4b)
  for (let i = 0; i < position.count; i += 3) {
    const y = (position.getY(i) + position.getY(i + 1) + position.getY(i + 2)) / 3
    if (y > 2.35 && y < 3.1) for (let k = 0; k < 3; k++) dye.toArray(color.array, (i + k) * 3)
  }
  return cloth
}

export function createBoat(scene) {
  const root = new THREE.Group(), tilt = new THREE.Group()
  tilt.add(new THREE.Mesh(merge([
    ...hull(),
    part(new THREE.CylinderGeometry(0.06, 0.09, 4.4, 6), 0x5c3d30, { at: [0, 2.5, -0.3] }),
    part(new THREE.CylinderGeometry(0.05, 0.05, 2.8, 6), 0x5c3d30, { at: [0, 1.25, -0.36], turn: [0, 0, Math.PI / 2] }),
    part(new THREE.ConeGeometry(0.2, 0.5, 3), 0xe06f4b, { at: [0.25, 4.6, -0.3], turn: [0, 0, -Math.PI / 2], scale: [1, 1, 0.2] }),
    part(new THREE.BoxGeometry(1.6, 0.1, 0.4), 0x7e5540, { at: [0, 0.72, 1.35] }),
    // The keeper: cloak, scarf, head and pointed hood.
    part(new THREE.ConeGeometry(0.42, 1.05, 8), 0x2e4a63, { at: [0, 1.2, 1.3] }),
    part(new THREE.TorusGeometry(0.2, 0.08, 5, 9), 0xf0b34a, { at: [0, 1.55, 1.3], turn: [Math.PI / 2, 0, 0] }),
    part(new THREE.IcosahedronGeometry(0.23, 1), 0xeab994, { at: [0, 1.78, 1.26] }),
    part(new THREE.ConeGeometry(0.3, 0.6, 8), 0x2e4a63, { at: [0, 2.02, 1.36], turn: [0.35, 0, 0] }),
    part(new THREE.CylinderGeometry(0.03, 0.03, 1.5, 5), 0x5c3d30, { at: [0, 1.5, -2.55], turn: [-0.6, 0, 0] }),
  ]), painted), new THREE.Mesh(sail(), painted))

  const lantern = new THREE.Group()
  lantern.position.set(0, 1.85, -3)
  const fire = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 1), new THREE.MeshBasicMaterial({ color: 0xffd27a }))
  const halo = glow(0xff8a3a, 3.4)
  const light = new THREE.PointLight(0xff9a4a, 40, 22, 1.7)
  lantern.add(fire, halo, light)
  tilt.add(lantern)
  root.add(tilt)
  scene.add(root)

  // Foam patches dropped behind the stern, shared by one instanced mesh.
  const wake = new THREE.InstancedMesh(new THREE.CircleGeometry(0.5, 7).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xf3e6dc, transparent: true, opacity: 0.34, depthWrite: false }), 36)
  wake.frustumCulled = false
  scene.add(wake)
  const foam = Array.from({ length: 36 }, () => ({ x: 0, z: 0, age: 9 }))
  const pose = new THREE.Object3D()
  let next = 0, travelled = 0

  return {
    root, tilt, lantern,
    update(dt, time, { speed, steer, flame, wave }) {
      root.position.y = wave(root.position.x, root.position.z, time)
      const ahead = wave(root.position.x - Math.sin(root.rotation.y) * 2, root.position.z - Math.cos(root.rotation.y) * 2, time)
      const settle = 1 - Math.exp(-5 * dt)
      tilt.rotation.x += ((ahead - root.position.y) * 0.4 + speed * 0.008 - tilt.rotation.x) * settle
      tilt.rotation.z += (steer * speed * 0.017 + Math.sin(time * 1.3) * 0.03 - tilt.rotation.z) * settle
      const flicker = 1 + Math.sin(time * 17) * 0.06 + Math.sin(time * 29) * 0.04
      const size = 0.35 + 0.65 * flame
      fire.scale.setScalar(size * flicker)
      halo.scale.setScalar(3.4 * size * flicker)
      light.intensity = 40 * flame * flicker
      travelled += Math.abs(speed) * dt
      if (travelled > 0.75) {
        travelled = 0
        const side = next % 2 ? 0.45 : -0.45, yaw = root.rotation.y
        foam[next] = { x: root.position.x + Math.sin(yaw) * 2 + Math.cos(yaw) * side, z: root.position.z + Math.cos(yaw) * 2 - Math.sin(yaw) * side, age: 0 }
        next = (next + 1) % foam.length
      }
      foam.forEach((patch, i) => {
        patch.age += dt
        pose.position.set(patch.x, wave(patch.x, patch.z, time) + 0.07, patch.z)
        pose.scale.setScalar(patch.age < 2.6 ? Math.sin(Math.min(1, patch.age / 2.6) * Math.PI) * (0.7 + patch.age) : 0)
        pose.updateMatrix()
        wake.setMatrixAt(i, pose.matrix)
      })
      wake.instanceMatrix.needsUpdate = true
    },
  }
}
