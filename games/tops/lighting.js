import * as THREE from 'three'

// A small linear HDR environment. Narrow softboxes and dark gaps give the
// machined edges bright moving highlights without a file or reflection pass.
function lightTent() {
  const width = 512,
    height = 256
  const pixels = new Uint16Array(width * height * 4)
  const half = THREE.DataUtils.toHalfFloat
  const lights = [
    [0.09, 0.73, 0.053, 0.086, 5, 8, 13],
    [0.215, 0.61, 0.009, 0.25, 4, 6, 12],
    [0.27, 0.74, 0.064, 0.049, 6, 6, 7],
    [0.53, 0.6, 0.052, 0.026, 5, 4, 4],
    [0.68, 0.75, 0.028, 0.123, 9, 9, 10],
    [0.79, 0.56, 0.063, 0.025, 4, 5, 8],
    [0.925, 0.68, 0.009, 0.15, 12, 6, 5],
    [0.499, 0.84, 0.167, 0.017, 4, 5, 8],
    [0.75, 0.33, 0.13, 0.012, 3, 3, 5],
  ]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / width,
        v = y / height
      const t = v < 0.48 ? 0.025 : 0.045 + Math.pow(v - 0.48, 2) * 1.1
      let r = t * 0.7,
        g = t * 0.83,
        b = t * 1.18
      for (const [cx, cy, w, h, red, green, blue] of lights) {
        if (Math.abs(u - cx) > w || Math.abs(v - cy) > h) continue
        r += red
        g += green
        b += blue
      }
      const i = (y * width + x) * 4
      pixels[i] = half(r)
      pixels[i + 1] = half(g)
      pixels[i + 2] = half(b)
      pixels[i + 3] = half(1)
    }
  }
  const tex = new THREE.DataTexture(pixels, width, height, THREE.RGBAFormat, THREE.HalfFloatType)
  tex.mapping = THREE.EquirectangularReflectionMapping
  tex.needsUpdate = true
  return tex
}

export function lighting(scene) {
  scene.environment = lightTent()
  scene.environmentIntensity = 0.72
  scene.add(new THREE.HemisphereLight(0xe6f5ff, 0x989dff, 0.35))
  function light(x, y, z, color, intensity) {
    const l = new THREE.DirectionalLight(color, intensity)
    l.position.set(x, y, z)
    scene.add(l)
  }
  light(-3, 7, 5, 0xfffaff, 1.7)
  light(-5, 3, -4, 0x7fc2ff, 1.85)
  light(5, 2, -2, 0xffe3d2, 1.25)
}
