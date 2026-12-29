import * as THREE from './lib/three.module.min.js'

const materials = {}
const paint = color => materials[color] ??= new THREE.MeshLambertMaterial({ color })

export class Model extends THREE.Group {
  add3(geometry, color, x = 0, y = 0, z = 0, rotation = [0, 0, 0], scale = 1) {
    const mesh = new THREE.Mesh(geometry, paint(color))
    mesh.position.set(x, y, z)
    mesh.rotation.set(...rotation)
    if (Array.isArray(scale)) mesh.scale.set(...scale)
    else mesh.scale.setScalar(scale)
    this.add(mesh)
    return this
  }
  /** Collapse the parts into one geometry that many copies can share. */
  fuse() {
    this.updateMatrixWorld(true)
    const position = [], normal = [], color = []
    this.traverse(mesh => {
      if (!mesh.isMesh) return
      const g = (mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone()).applyMatrix4(mesh.matrixWorld)
      for (const value of g.attributes.position.array) position.push(value)
      for (const value of g.attributes.normal.array) normal.push(value)
      for (let i = 0; i < g.attributes.position.count; i++) color.push(...mesh.material.color.toArray())
    })
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3))
    return g
  }
}
export const tinted = new THREE.MeshLambertMaterial({ vertexColors: true })

const ball = new THREE.SphereGeometry(1, 14, 10), cone = new THREE.ConeGeometry(1, 1, 10), rod = new THREE.CylinderGeometry(1, 1, 1, 8)

export function snail(shell, stripe, armoured) {
  const m = new Model()
  m.add3(ball, 0xf0d9a8, 0, 0.1, 0.05, [0, 0, 0], [0.17, 0.1, 0.42])
  m.add3(ball, 0xf0d9a8, 0, 0.24, -0.33, [0, 0, 0], [0.13, 0.17, 0.13])
  for (const side of [-1, 1]) {
    m.add3(rod, 0xf0d9a8, side * 0.07, 0.42, -0.38, [-0.2, 0, -side * 0.2], [0.02, 0.2, 0.02])
    m.add3(ball, 0x3a2c38, side * 0.09, 0.53, -0.4, [0, 0, 0], 0.04)
  }
  m.add3(ball, shell, 0, 0.37, 0.1, [0, 0, 0], [0.2, 0.3, 0.3])
  for (const side of [-1, 1]) {
    m.add3(new THREE.TorusGeometry(0.17, 0.05, 6, 18), stripe, side * 0.13, 0.37, 0.1, [0, Math.PI / 2, 0])
    m.add3(ball, stripe, side * 0.18, 0.37, 0.1, [0, 0, 0], [0.05, 0.07, 0.07])
  }
  if (armoured) for (let i = 0; i < 5; i++) {
    const a = -1.1 + i * 0.55
    m.add3(cone, 0xd9dfe6, 0, 0.37 + Math.cos(a) * 0.34, 0.1 + Math.sin(a) * 0.34, [a, 0, 0], [0.06, 0.18, 0.06])
  }
  return m.fuse()
}

export function thornbloom() {
  const m = new Model()
  m.add3(rod, 0x3f8f4a, 0, 0.28, 0, [0, 0, 0], [0.05, 0.56, 0.05])
  for (const side of [-1, 1]) m.add3(ball, 0x58ab52, side * 0.18, 0.12, 0, [0, 0, side * 0.5], [0.2, 0.04, 0.09])
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2
    m.add3(ball, i % 2 ? 0xf0476d : 0xff6f86, Math.cos(a) * 0.2, 0.6 + Math.sin(a) * 0.2, 0, [0, 0, a], [0.15, 0.085, 0.05])
  }
  m.add3(ball, 0xffd04f, 0, 0.6, -0.03, [0, 0, 0], [0.13, 0.13, 0.1])
  m.add3(cone, 0x7a4a26, 0, 0.6, -0.18, [-Math.PI / 2, 0, 0], [0.045, 0.16, 0.045])
  return m.fuse()
}

export function frostbell() {
  const m = new Model()
  m.add3(rod, 0x3f8f6a, 0, 0.32, 0, [0, 0, 0], [0.045, 0.64, 0.045])
  for (const side of [-1, 1]) m.add3(ball, 0x57b08a, side * 0.18, 0.1, 0, [0, 0, side * 0.5], [0.2, 0.04, 0.09])
  const bell = new THREE.LatheGeometry([[0, 0.2], [0.08, 0.17], [0.12, 0], [0.19, -0.12]].map(p => new THREE.Vector2(...p)), 12)
  for (let i = 0; i < 3; i++) {
    const a = i / 3 * Math.PI * 2
    m.add3(bell, [0x6fa8ff, 0x8fd0ff, 0x7f8dff][i], Math.cos(a) * 0.17, 0.56 - i * 0.06, Math.sin(a) * 0.17, [Math.sin(a) * 0.4, 0, -Math.cos(a) * 0.4])
  }
  m.add3(bell, 0xc4ecff, 0, 0.74, 0, [0, 0, 0], 0.9)
  return m.fuse()
}

export function cabbage() {
  const m = new Model()
  m.add3(ball, 0xbfe07a, 0, 0.2, 0, [0, 0, 0], 0.17)
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2
    m.add3(ball, i % 2 ? 0x7fbf55 : 0x95cf62, Math.cos(a) * 0.15, 0.13, Math.sin(a) * 0.15, [Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6], [0.14, 0.05, 0.14])
  }
  return m.fuse()
}

export function scenery(columns, rows, cell) {
  const m = new Model(), box = new THREE.BoxGeometry(1, 1, 1)
  const w = columns * cell, d = rows * cell
  for (const side of [-1, 1]) {
    m.add3(box, 0xa9693f, 0, -0.3, side * (d / 2 + 0.2), [0, 0, 0], [w + 0.8, 0.9, 0.4])
    m.add3(box, 0xa9693f, side * (w / 2 + 0.2), -0.3, 0, [0, 0, 0], [0.4, 0.9, d])
  }
  // Picket fence and round shrubs along the back and sides.
  for (let i = 0; i < 27; i++) {
    const x = (i - 13) * 0.72
    m.add3(box, 0xfffaf0, x, 0.55, -d / 2 - 1.25, [0, 0, 0], [0.3, 1.2, 0.08])
    m.add3(cone, 0xfffaf0, x, 1.24, -d / 2 - 1.25, [0, Math.PI / 4, 0], [0.18, 0.22, 0.06])
  }
  m.add3(box, 0xf2e8d8, 0, 0.45, -d / 2 - 1.2, [0, 0, 0], [19.6, 0.12, 0.08])
  for (let i = 0; i < 16; i++) {
    const side = i % 2 ? 1 : -1, z = -d / 2 + (i >> 1) * 1.5, s = 0.6 + i * 7 % 5 * 0.13
    m.add3(ball, i % 3 ? 0x5fae5c : 0x79c06a, side * (w / 2 + 1.5 + i % 3 * 0.4), 0.2, z, [0, 0, 0], [s, s * 0.85, s])
    if (i % 3 === 0) {
      m.add3(rod, 0xfff3e0, side * (w / 2 + 0.95), -0.02, z + 0.7, [0, 0, 0], [0.09, 0.36, 0.09])
      m.add3(ball, 0xf0604f, side * (w / 2 + 0.95), 0.16, z + 0.7, [0, 0, 0], [0.26, 0.17, 0.26])
    }
  }
  // Watering can.
  m.add3(rod, 0x4f9fb8, -w / 2 - 1.5, 0.25, d / 2 + 0.2, [0, 0, 0], [0.42, 0.8, 0.42])
  m.add3(rod, 0x4f9fb8, -w / 2 - 0.9, 0.35, d / 2 + 0.2, [0, 0, -0.9], [0.07, 0.9, 0.07])
  m.add3(new THREE.TorusGeometry(0.35, 0.05, 6, 16), 0x3b839b, -w / 2 - 1.9, 0.35, d / 2 + 0.2)
  return new THREE.Mesh(m.fuse(), tinted)
}
