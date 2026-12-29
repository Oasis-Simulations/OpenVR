import * as T from '../vendor/three.module.min.js'

export const toon = (() => {
  const steps = new T.DataTexture(new Uint8Array([110, 190, 255]), 3, 1, T.RedFormat)
  steps.needsUpdate = true
  const cache = new Map()
  return color => {
    if (!cache.has(color)) cache.set(color, new T.MeshToonMaterial({ color, gradientMap: steps }))
    return cache.get(color)
  }
})()

export function put(parent, geometry, material, x = 0, y = 0, z = 0) {
  const mesh = new T.Mesh(geometry, typeof material === 'number' ? toon(material) : material)
  mesh.position.set(x, y, z)
  parent.add(mesh)
  return mesh
}

export const INGREDIENTS = {
  noodles: { label: 'Noodles', color: '#f6d98a' },
  broth: { label: 'Broth', color: '#d9803a' },
  egg: { label: 'Egg', color: '#ffb238' },
  scallion: { label: 'Scallion', color: '#7ccf5a' },
  nori: { label: 'Nori', color: '#3f8f78' },
  fishcake: { label: 'Fish cake', color: '#ff86a8' },
}

/** One serving of a topping, about 12 cm across, sitting on y = 0. */
export function serving(name) {
  const g = new T.Group()
  if (name === 'noodles') {
    for (let i = 0; i < 5; i++) {
      const loop = put(g, new T.TorusGeometry(0.055 + i % 2 * 0.02, 0.011, 6, 18), 0xf6d98a, Math.cos(i * 2.4) * 0.025, 0.012 + i * 0.009, Math.sin(i * 2.4) * 0.025)
      loop.rotation.set(Math.PI / 2 + (i % 3 - 1) * 0.16, i * 0.1, 0)
    }
  } else if (name === 'broth') put(g, new T.CylinderGeometry(0.075, 0.06, 0.035, 18), 0xd9803a, 0, 0.018, 0)
  else if (name === 'egg') {
    for (const side of [-1, 1]) {
      const half = put(g, new T.SphereGeometry(0.042, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), 0xfff3e0, side * 0.045, 0.042, 0)
      put(half, new T.CylinderGeometry(0.042, 0.042, 0.004, 18), 0xfff3e0)
      put(half, new T.SphereGeometry(0.024, 12, 8), 0xffa526).scale.y = 0.5
    }
  } else if (name === 'scallion') {
    for (let i = 0; i < 9; i++) {
      const r = 0.055 * Math.sqrt(i / 9), a = i * 2.4
      const slice = put(g, new T.TorusGeometry(0.014, 0.006, 5, 10), i % 2 ? 0x7ccf5a : 0xb8ec8a, Math.cos(a) * r, 0.01 + i % 3 * 0.006, Math.sin(a) * r)
      slice.rotation.set(Math.PI / 2 + Math.sin(i) * 0.5, 0, 0)
    }
  } else if (name === 'nori') {
    for (let i = 0; i < 2; i++) {
      const sheet = put(g, new T.BoxGeometry(0.08, 0.1, 0.004), 0x2f6b5b, i * 0.028 - 0.014, 0.05, i * 0.014)
      sheet.rotation.set(-0.25, 0, i * 0.2 - 0.1)
    }
  } else {
    for (let i = 0; i < 2; i++) {
      const cake = put(g, new T.CylinderGeometry(0.036, 0.036, 0.012, 12), 0xfffaf2, i * 0.066 - 0.033, 0.012 + i * 0.006, 0)
      const swirl = put(cake, new T.TorusGeometry(0.015, 0.0045, 5, 12, 4.6), 0xff6f98, 0, 0.007, 0)
      swirl.rotation.x = Math.PI / 2
    }
  }
  return g
}

export function customer(kind) {
  const g = new T.Group()
  const [fur, belly, scarf] = [[0xf2a65a, 0xfff0d8, 0x3f7fc2], [0x8d6bb8, 0xe9d8ff, 0xf2c14e], [0x66b878, 0xe6f7c8, 0xe0607e]][kind]
  put(g, new T.SphereGeometry(0.34, 20, 14), fur, 0, 0.2, 0).scale.set(1, 1.15, 0.8)
  put(g, new T.SphereGeometry(0.31, 22, 16), fur, 0, 0.72, 0).scale.set(1.08, 0.94, 0.95)
  const collar = put(g, new T.TorusGeometry(0.21, 0.065, 8, 20), scarf, 0, 0.47, 0.02)
  collar.rotation.x = Math.PI / 2
  put(g, new T.SphereGeometry(0.12, 14, 10), belly, 0, 0.64, 0.23).scale.set(1.3, 0.85, 0.75)
  const eyes = [-1, 1].map(side => {
    if (kind === 0) { // fox ears
      put(g, new T.ConeGeometry(0.11, 0.26, 4), fur, side * 0.2, 1.05, 0).rotation.z = -side * 0.25
      put(g, new T.ConeGeometry(0.06, 0.16, 4), 0x5a3048, side * 0.2, 1.05, 0.05).rotation.z = -side * 0.25
    } else if (kind === 1) put(g, new T.SphereGeometry(0.11, 12, 10), fur, side * 0.22, 0.98, 0)
    else put(g, new T.SphereGeometry(0.12, 14, 10), fur, side * 0.17, 0.98, 0.08)
    const eye = put(g, new T.SphereGeometry(0.042, 12, 10), 0x241a30, side * 0.13, kind === 2 ? 1 : 0.77, kind === 2 ? 0.17 : 0.27)
    put(eye, new T.SphereGeometry(0.014, 8, 6), new T.MeshBasicMaterial({ color: 0xffffff }), -0.012, 0.016, 0.034)
    put(g, new T.SphereGeometry(0.075, 12, 8), fur, side * 0.24, 0.32, 0.26)
    return eye
  })
  if (kind !== 2) put(g, new T.SphereGeometry(0.035, 10, 8), 0x3a2030, 0, 0.7, 0.33)
  const mouth = put(g, new T.TorusGeometry(0.045, 0.01, 6, 14, Math.PI), 0x3a2030, 0, 0.63, 0.325)
  g.userData = { eyes, mouth }
  return g
}

export function label(width, height, pixels = 512) {
  const canvas = document.createElement('canvas')
  canvas.width = pixels
  canvas.height = Math.round(pixels * height / width)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  const mesh = new T.Mesh(new T.PlaneGeometry(width, height), new T.MeshBasicMaterial({ map, transparent: true }))
  let was = ''
  mesh.print = (key, draw) => {
    if (key === was) return
    was = key
    const c = canvas.getContext('2d')
    c.clearRect(0, 0, canvas.width, canvas.height)
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    draw(c, canvas.width, canvas.height)
    map.needsUpdate = true
  }
  return mesh
}
export const font = size => `700 ${size}px 'Avenir Next', 'Segoe UI', Roboto, sans-serif`
