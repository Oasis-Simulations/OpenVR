import { BufferGeometry, CanvasTexture, CatmullRomCurve3, Float32BufferAttribute, Mesh, MeshLambertMaterial, RepeatWrapping, SRGBColorSpace, Vector3 } from '../libs/three/three.module.min.js'

export const HALF_WIDTH = 3.6
export const SAMPLES = 480
const corners = [[0, 24], [24, 25], [42, 17], [40, 0], [24, -5], [22, -18], [38, -28], [20, -36], [-4, -29], [-10, -12], [-26, -8], [-42, -20], [-48, -4], [-40, 14], [-20, 21]]
const curve = new CatmullRomCurve3(corners.map(([x, z]) => new Vector3(x, 0, z)), true, 'centripetal')
export const length = curve.getLength()
const spots = curve.getSpacedPoints(SAMPLES).slice(0, SAMPLES)

/** Evenly spaced centre-line points, each with its direction of travel. */
export const line = spots.map((at, i) => {
  const along = spots[(i + 1) % SAMPLES].clone().sub(spots[(i + SAMPLES - 1) % SAMPLES]).normalize()
  return { x: at.x, z: at.z, dx: along.x, dz: along.z }
})
export const wrap = i => ((i % SAMPLES) + SAMPLES) % SAMPLES

/** Nearest sample, searched only near the last one so crossings never confuse it. */
export function locate(x, z, near) {
  let best = near, least = Infinity
  for (let i = near - 14; i <= near + 14; i++) {
    const p = line[wrap(i)], d = (p.x - x) ** 2 + (p.z - z) ** 2
    if (d < least) { least = d; best = wrap(i) }
  }
  const p = line[best]
  return { index: best, side: (x - p.x) * -p.dz + (z - p.z) * p.dx }
}

function ribbon(from, to, y, uScale) {
  const position = [], uv = [], index = []
  for (let i = 0; i <= SAMPLES; i++) {
    const p = line[i % SAMPLES], v = i / SAMPLES * Math.round(length / uScale)
    position.push(p.x - p.dz * from, y, p.z + p.dx * from, p.x - p.dz * to, y, p.z + p.dx * to)
    uv.push(0, v, 1, v)
    if (i < SAMPLES) index.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(position, 3))
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  g.setIndex(index)
  g.computeVertexNormals()
  if (g.attributes.normal.getY(0) < 0) { g.setIndex(index.reverse()); g.computeVertexNormals() }
  return g
}

function strip(width, height, draw) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  draw(canvas.getContext('2d'))
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.anisotropy = 8
  return new MeshLambertMaterial({ map: texture })
}

export function buildTrack(scene) {
  // Graph paper with a pencil centre line, edged in red and white tape.
  const paper = strip(256, 256, g => {
    g.fillStyle = '#eef3ee'; g.fillRect(0, 0, 256, 256)
    g.fillStyle = '#bcd6dc'
    for (let i = 0; i < 256; i += 32) { g.fillRect(i, 0, 2, 256); g.fillRect(0, i, 256, 2) }
    g.fillStyle = '#54636e'; g.fillRect(121, 24, 14, 118)
  })
  const tape = strip(8, 64, g => {
    g.fillStyle = '#e24b3f'; g.fillRect(0, 0, 8, 32)
    g.fillStyle = '#fff5e6'; g.fillRect(0, 32, 8, 32)
  })
  scene.add(new Mesh(ribbon(-HALF_WIDTH, HALF_WIDTH, 0.03, 7), paper))
  scene.add(new Mesh(ribbon(-HALF_WIDTH - 0.55, -HALF_WIDTH, 0.05, 2.4), tape), new Mesh(ribbon(HALF_WIDTH, HALF_WIDTH + 0.55, 0.05, 2.4), tape))
}
