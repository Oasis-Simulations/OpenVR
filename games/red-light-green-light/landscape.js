import * as THREE from 'three'
import { elevation, randomSource } from './race.js'

const { cos, sin, PI } = Math

// Distant ridges are different from both ends of the climb. Vary the
// silhouette and the sunlight on the rock at several spatial frequencies.
function ridge(scene, radius, height, color, seed) {
  const random = randomSource(seed)
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true })
  const positions = [],
    colors = [],
    indices = []
  const n = 416
  const tone = new THREE.Color(color)
  for (let i = 0; i <= n; i++) {
    const a = (PI * 2 * i) / n
    const ridge =
      0.76 +
      0.12 * cos(a * 7 + seed) +
      0.08 * sin(a * 11 + 2) +
      0.042 * sin(a * 27 + seed) +
      0.02 * sin(a * 59)
    const crest = height * (ridge + 0.035 * random())
    for (let j = 0; j <= 7; j++) {
      const t = j / 7
      const r = radius * (0.68 + t * 0.32) + 14 * sin(a * 8 + seed) + sin(37 * a) * 3 + t * random() * 1.45
      positions.push(sin(a) * r, t * (crest + 10) - 10, -cos(a) * r - 48)
      const tint = 0.84 + t * 0.16 + random() * 0.14
      colors.push(tone.r * tint, tone.g * tint, tone.b * tint)
      if (i > 0 && j > 0) {
        const b = i * 8 + j
        indices.push(b - 9, b - 1, b, b - 9, b, b - 8)
      }
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  scene.add(new THREE.Mesh(geo, mat))
}

// Outside the fences the meadow climbs into the forest. Sample the same
// ground height when planting the trees, including around the back of the start.
export function groundHeight(x, s) {
  const edge = Math.max(Math.abs(x) - 30, s - 117, -s - 14, 0)
  return elevation(s) + edge * (0.148 + 0.043 * cos(x * 0.081 + s * 0.09) + 0.038 * sin(x * 0.17 - s * 0.055))
}

// Each tree is a different view of a high-detail fir baked into a three-column
// atlas. Its vertical axis stays fixed on the hill as the viewer turns.
function woods(scene, random, fir, compact) {
  const material = new THREE.MeshBasicMaterial({ map: fir, alphaTest: 0.31 })
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <uv_vertex>',
        `
        #include <uv_vertex>
        vMapUv.x = (vMapUv.x + float(gl_InstanceID % 3)) / 3.;
      `,
      )
      .replace(
        '#include <begin_vertex>',
        `
        vec2 eye=normalize(cameraPosition.xz-instanceMatrix[3].xz);
        vec3 transformed = vec3(eye.y*position.x,position.y,-eye.x*position.x);
      `,
      )
  }
  const geo = new THREE.PlaneGeometry(0.5, 1).translate(0, 0.5, 0)
  const grove = new THREE.InstancedMesh(geo, material, compact ? 210 : 890)
  const m = new THREE.Object3D()
  for (let i = 0; i < grove.count; i++) {
    let x = (random() * 2 - 1) * 91,
      s = -67 + random() * 235
    if (s > -19 && s < 127 && Math.abs(x) < 39) x = Math.sign(x) * (39 + random() * 49)
    const h = (5.7 + random() * 13.4) * (0.91 + sin(x * 0.21 + s * 0.12) * 0.24)
    const color = new THREE.Color(0.91, 0.99, 1.05).multiplyScalar(0.71 + random() * 0.73)
    m.position.set(x, groundHeight(x, s) - 0.75, -s)
    m.scale.setScalar(h)
    m.updateMatrix()
    grove.setMatrixAt(i, m.matrix)
    grove.setColorAt(i, color)
  }
  scene.add(grove)
}

function stones(scene, random, compact) {
  const mesh = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, compact ? 0 : 1),
    new THREE.MeshLambertMaterial({ flatShading: true }),
    380,
  )
  const m = new THREE.Object3D()
  for (let i = 0; i < mesh.count; i++) {
    const x = (random() < 0.5 ? -1 : 1) * (i % 4 === 0 ? 17 + random() * 5 : 1 + random() * 16.5)
    const s = random() * 111 - 6
    const r = (0.12 + random() * 0.28) * (Math.abs(x) > 16 ? 1.9 : 0.79)
    m.position.set(x, elevation(s) - 0.08, -s)
    m.rotation.set(0.45 * random(), 6.28 * random(), 0.41 * random())
    m.scale.set(r * (1 + random()), 0.6 * r + r * 0.48 * random(), r * (1 + random()))
    m.updateMatrix()
    mesh.setMatrixAt(i, m.matrix)
    mesh.setColorAt(i, new THREE.Color(0xa79f8d).multiplyScalar(0.42 + random() * 0.59))
  }
  mesh.castShadow = mesh.receiveShadow = true
  scene.add(mesh)
}

export function landscape(scene, fir, compact) {
  ridge(scene, 255, 66, 0x4c6d83, 12)
  ridge(scene, 180, 42, 0x446853, 81)
  ridge(scene, 126, 30, 0x4d663a, 164)
  const random = randomSource(8375)
  woods(scene, random, fir, compact)
  stones(scene, random, compact)
}
