import * as THREE from '../vendor/three.module.js'
import { glow, merge, painted, part, random } from './shape.js'

export const ISLES = [
  { name: 'Hearth', x: 0, z: 0, r: 9 },
  { name: 'Cinder Point', x: 40, z: -44, r: 7.5, stripe: 0xc8433f },
  { name: 'Old Tooth', x: -6, z: -88, r: 9, stripe: 0x2f5d8a },
  { name: 'Gull Rest', x: -62, z: -52, r: 7.5, stripe: 0xd98a2b },
  { name: 'Saltwick', x: 72, z: 6, r: 8, stripe: 0x3d7f6a },
  { name: 'Far Candle', x: -50, z: 26, r: 7.5, stripe: 0x7a4a86 },
]
export const LAMP_HEIGHT = 10.3

function ground(r) {
  return [
    part(new THREE.CylinderGeometry(r * 0.98, r * 1.2, 1.7, 15, 1), 0xe6bf86, { at: [0, -0.1, 0], rough: 0.35 }),
    part(new THREE.CylinderGeometry(r * 0.6, r * 0.84, 1.5, 13, 1), 0x6f9a52, { at: [0, 1.4, 0], rough: 0.35, vary: 0.12 }),
    part(new THREE.CylinderGeometry(r * 0.34, r * 0.52, 1.1, 9, 1), 0x86ad58, { at: [0, 2.5, 0], rough: 0.25, vary: 0.12 }),
    ...Array.from({ length: 7 }, (_, i) => {
      const angle = i * 0.9 + random(), s = 0.6 + random() * 1.1
      return part(new THREE.DodecahedronGeometry(1), 0x6d6470, {
        at: [Math.cos(angle) * r * 0.98, 0.2 + s * 0.2, Math.sin(angle) * r * 0.98], scale: [s, s * 1.2, s * 0.9], turn: [random(), random() * 3, 0], vary: 0.12,
      })
    }),
  ]
}

function pine(x, z, s) {
  return [
    part(new THREE.CylinderGeometry(0.1, 0.16, 1, 5), 0x6a4634, { at: [x, 2 + 0.2 * s, z], scale: [s, s, s] }),
    ...[0, 1, 2].map(k => part(new THREE.ConeGeometry(0.95 - k * 0.24, 1.15, 7), k % 2 ? 0x2f6b58 : 0x3b7d5c, {
      at: [x, 2 + (0.95 + k * 0.62) * s, z], scale: [s, s, s], turn: [0, k, 0], vary: 0.1,
    })),
  ]
}

function hut(x, z, turn, roof) {
  return [
    part(new THREE.BoxGeometry(1.9, 1.4, 1.6), 0xf0dcc0, { at: [x, 2.5, z], turn: [0, turn, 0] }),
    part(new THREE.ConeGeometry(1.7, 1.2, 4), roof, { at: [x, 3.8, z], turn: [0, turn + Math.PI / 4, 0] }),
    part(new THREE.BoxGeometry(0.42, 0.42, 1.68), 0xffd27a, { at: [x, 2.6, z], turn: [0, turn, 0], vary: 0 }),
  ]
}

function tower(stripe) {
  const pieces = []
  for (let i = 0; i < 5; i++) {
    const low = 1.45 - i * 0.13
    pieces.push(part(new THREE.CylinderGeometry(low - 0.13, low, 1.25, 12), i % 2 ? stripe : 0xf6ead8, { at: [0, 3.5 + i * 1.25, 0], vary: 0.03 }))
  }
  pieces.push(
    part(new THREE.CylinderGeometry(1.25, 0.95, 0.3, 12), 0x4b3b46, { at: [0, 9.3, 0] }),
    part(new THREE.ConeGeometry(1.05, 1.1, 12), stripe, { at: [0, 11.75, 0] }),
    part(new THREE.SphereGeometry(0.17, 8, 6), 0xf2c25c, { at: [0, 12.4, 0] }),
    part(new THREE.BoxGeometry(0.75, 1.3, 0.3), 0x5a3b33, { at: [0, 3.55, 1.32] }),
  )
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2
    pieces.push(part(new THREE.CylinderGeometry(0.05, 0.05, 1.7, 4), 0x4b3b46, { at: [Math.cos(a) * 0.8, 10.3, Math.sin(a) * 0.8] }))
  }
  return pieces
}

export function createIsles(scene) {
  const beam = new THREE.ConeGeometry(3.4, 34, 14, 6, true).translate(0, -17, 0).rotateZ(Math.PI / 2)
  // Fade the beam along its length with vertex colour. Additive black is invisible.
  const fade = new Float32Array(beam.attributes.position.count * 3)
  for (let i = 0; i < beam.attributes.position.count; i++) {
    fade.fill((1 - Math.min(1, Math.abs(beam.attributes.position.getX(i)) / 34)) ** 2, i * 3, i * 3 + 3)
  }
  beam.setAttribute('color', new THREE.BufferAttribute(fade, 3))
  const beamMaterial = new THREE.MeshBasicMaterial({
    color: 0xffd58a, vertexColors: true, transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  })

  return ISLES.map((isle, index) => {
    const pieces = ground(isle.r)
    const trees = isle.stripe ? 7 : 9
    for (let i = 0; i < trees; i++) {
      const a = i / trees * Math.PI * 2 + 0.5, d = isle.r * (0.55 + random() * 0.18)
      if (isle.stripe || Math.abs(Math.sin(a / 2)) > 0.35) pieces.push(...pine(Math.cos(a) * d, Math.sin(a) * d, 0.8 + random() * 0.7))
    }
    if (isle.stripe) pieces.push(...tower(isle.stripe))
    else {
      pieces.push(...hut(3.4, -2.6, 0.5, 0xb9493f), ...hut(4.6, 1.4, -0.4, 0x3f6f8c), ...hut(-3.6, 2.9, 2.2, 0xc77b35))
      pieces.push(part(new THREE.CylinderGeometry(1.5, 0.8, 1.2, 9), 0x5b5060, { at: [0, 3.6, 0] }))
      pieces.push(part(new THREE.BoxGeometry(1.4, 0.2, 7), 0x8a6044, { at: [0, 0.75, -9.5] }))
    }
    const group = new THREE.Group()
    group.position.set(isle.x, 0, isle.z)
    group.add(new THREE.Mesh(merge(pieces), painted))

    const lamp = new THREE.Mesh(new THREE.OctahedronGeometry(isle.stripe ? 0.5 : 0.95, 1), new THREE.MeshBasicMaterial({ color: 0x2a2438 }))
    lamp.position.y = isle.stripe ? LAMP_HEIGHT : 4.9
    const halo = glow(0xffa04a, isle.stripe ? 7 : 9)
    halo.position.copy(lamp.position)
    const beams = new THREE.Group()
    beams.position.copy(lamp.position)
    beams.add(new THREE.Mesh(beam, beamMaterial))
    beams.children[0].rotation.y = index
    group.add(lamp, halo, beams)
    scene.add(group)

    return {
      ...isle, beacon: Boolean(isle.stripe), lit: false,
      setLit(lit) {
        this.lit = lit
        lamp.material.color.setHex(lit || !isle.stripe ? 0xffdf9a : 0x2a2438)
        halo.visible = lit || !isle.stripe
        beams.visible = lit && Boolean(isle.stripe)
      },
      update(time) {
        lamp.rotation.y = time * 1.4
        halo.scale.setScalar((isle.stripe ? 7 : 9) * (1 + Math.sin(time * 9 + index) * 0.05))
        beams.rotation.y = time * 0.5
      },
    }
  })
}
