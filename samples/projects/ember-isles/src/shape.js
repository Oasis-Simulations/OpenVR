import * as THREE from '../vendor/three.module.js'

// Low-poly parts are coloured per facet and merged, so a whole island is one draw call.
let seed = 7
export function random() {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}

export function part(geometry, color, { at = [0, 0, 0], turn = [0, 0, 0], scale = [1, 1, 1], rough = 0, vary = 0.07 } = {}) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry
  const position = g.attributes.position
  if (rough) {
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i)
      // Displace by location, not by index, so shared corners stay closed.
      const wobble = k => Math.sin(x * 12.99 * k + y * 78.23 + z * 37.72 * k) * rough
      position.setXYZ(i, x + wobble(1), y + wobble(1.7) * 0.6, z + wobble(2.3))
    }
  }
  g.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(...scale)))
  g.computeVertexNormals()
  const base = new THREE.Color(color), facet = new THREE.Color()
  const colors = new Float32Array(position.count * 3)
  for (let i = 0; i < position.count; i += 3) {
    facet.copy(base).multiplyScalar(1 + (random() - 0.5) * 2 * vary)
    for (let k = 0; k < 3; k++) facet.toArray(colors, (i + k) * 3)
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return g
}

export function merge(parts) {
  const merged = new THREE.BufferGeometry()
  for (const name of ['position', 'normal', 'color']) {
    const arrays = parts.map(p => p.attributes[name].array)
    const out = new Float32Array(arrays.reduce((n, a) => n + a.length, 0))
    let offset = 0
    for (const array of arrays) { out.set(array, offset); offset += array.length }
    merged.setAttribute(name, new THREE.BufferAttribute(out, 3))
  }
  return merged
}

export const painted = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })

export const glowTexture = (() => {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const g = canvas.getContext('2d')
  const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  fade.addColorStop(0, '#fff')
  fade.addColorStop(0.25, '#fffa')
  fade.addColorStop(1, '#fff0')
  g.fillStyle = fade
  g.fillRect(0, 0, 64, 64)
  return new THREE.CanvasTexture(canvas)
})()

export function glow(color, size, opacity = 1) {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture, color, opacity, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }))
  sprite.scale.setScalar(size)
  return sprite
}
