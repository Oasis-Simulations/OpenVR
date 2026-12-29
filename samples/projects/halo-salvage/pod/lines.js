import * as THREE from '../vendor/three.module.js'

const inks = new Map()
export function ink(color) {
  if (!inks.has(color)) inks.set(color, new THREE.LineBasicMaterial({ color }))
  return inks.get(color)
}
const solid = new THREE.MeshBasicMaterial({ color: 0x070a18, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })

/** A dark solid with glowing edges: the look of the whole game. */
export function vector(geometry, color, angle = 12, fill = solid) {
  const mesh = new THREE.Mesh(geometry, fill)
  mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geometry, angle), ink(color)))
  return mesh
}

export function rockShape(variant) {
  const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const s = 1 + 0.24 * Math.sin(x * 3.1 + variant * 2) * Math.cos(y * 2.7 - variant) + 0.14 * Math.sin(z * 5 + variant * 4)
    p.setXYZ(i, x * s, y * s * (0.8 + variant * 0.08), z * s)
  }
  return g
}

export function screen(width, height, pixels) {
  const canvas = document.createElement('canvas')
  canvas.width = pixels
  canvas.height = Math.round(pixels * height / width)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: texture, transparent: true, fog: false }))
  let shown
  return {
    mesh,
    draw(key, paint) {
      if (key === shown) return
      shown = key
      const g = canvas.getContext('2d')
      g.clearRect(0, 0, canvas.width, canvas.height)
      g.textBaseline = 'middle'
      paint(g, canvas.width, canvas.height)
      texture.needsUpdate = true
    },
  }
}
export const mono = size => `600 ${size}px ui-monospace, Menlo, 'Roboto Mono', monospace`
