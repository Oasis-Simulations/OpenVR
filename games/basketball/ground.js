import * as THREE from 'three'
import { COURT } from './physics.js'
import { loadTexture, handheld } from './scene.js'
import asphaltImage from './assets/asphalt.webp'
import asphaltNormal from './assets/asphalt-normal.webp'
import asphaltArm from './assets/asphalt-arm.webp'
import grassImage from './assets/grass.webp'

// The painted slab, in metres on the floor plan.
export const SLAB = { x0: -8.9, x1: 8.9, z0: -2.9, z1: 14.1 }
export const PAD = { x0: -11.4, x1: 11.4, z0: -5.2, z1: 17 }
const TILE = 3.1

const GREEN = '#456a53'
const BRICK = '#84503f'
const LINE = '#ece9df'

function random(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Colour coat and markings for an NCAA-dimension half court: a 12 ft
// lane, a 15 ft free-throw line and the 22 ft 1¾ in arc.
function paint(size) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const c = canvas.getContext('2d')
  const sx = size / (SLAB.x1 - SLAB.x0),
    sz = size / (SLAB.z1 - SLAB.z0)
  c.setTransform(sx, 0, 0, sz, -SLAB.x0 * sx, -SLAB.z0 * sz)
  const { halfWidth: W, baseline: B, far: F, freeThrow: FT, laneHalf: L, arc, corner } = COURT
  c.fillStyle = GREEN
  c.fillRect(SLAB.x0, SLAB.z0, SLAB.x1 - SLAB.x0, SLAB.z1 - SLAB.z0)
  c.fillStyle = BRICK
  c.fillRect(-L, B, 2 * L, FT - B)
  c.beginPath()
  c.arc(0, F, 1.829, Math.PI, 2 * Math.PI)
  c.fill()

  c.strokeStyle = LINE
  c.lineWidth = 0.051
  c.lineCap = 'butt'
  c.lineJoin = 'miter'
  c.strokeRect(-W, B, 2 * W, F - B)
  c.strokeRect(-L, B, 2 * L, FT - B)
  const stroke = (draw) => {
    c.beginPath()
    draw()
    c.stroke()
  }
  stroke(() => c.arc(0, FT, 1.829, 0, Math.PI))
  c.setLineDash([0.4, 0.4])
  stroke(() => c.arc(0, FT, 1.829, Math.PI, 2 * Math.PI))
  c.setLineDash([])
  stroke(() => c.arc(0, F, 1.829, Math.PI, 2 * Math.PI))
  const meet = Math.sqrt(arc * arc - corner * corner)
  stroke(() => {
    c.moveTo(-corner, B)
    c.lineTo(-corner, meet)
    c.arc(0, 0, arc, Math.PI - Math.atan2(meet, corner), Math.atan2(meet, corner), true)
    c.lineTo(corner, B)
  })
  // The no-charge arc under the basket.
  stroke(() => {
    c.moveTo(-1.219, -0.381)
    c.lineTo(-1.219, 0)
    c.arc(0, 0, 1.219, Math.PI, 0, true)
    c.lineTo(1.219, -0.381)
  })
  // Lane blocks and spacing marks.
  c.fillStyle = LINE
  for (const side of [-1, 1]) {
    c.fillRect(side > 0 ? L : -L - 0.203, B + 2.134, 0.203, 0.305)
    for (const z of [B + 3.353, B + 4.318, B + 5.283]) c.fillRect(side > 0 ? L : -L - 0.203, z, 0.203, 0.051)
  }

  // Years of play. Paint goes first where feet pivot and balls land.
  c.setTransform(1, 0, 0, 1, 0, 0)
  const next = random(41)
  c.globalCompositeOperation = 'destination-out'
  const px = (x) => (x - SLAB.x0) * sx,
    pz = (z) => (z - SLAB.z0) * sz
  const scuff = (x, z, r, amount) => {
    const g = c.createRadialGradient(px(x), pz(z), 0, px(x), pz(z), r * sx)
    g.addColorStop(0, `rgba(0,0,0,${amount})`)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    c.fillStyle = g
    c.fillRect(px(x - r), pz(z - r), 2 * r * sx, 2 * r * sz)
  }
  for (let i = 0; i < 150; i++) {
    // Under the basket, along the lane and at the line.
    const z = Math.abs(next() + next() - 1) * 7.5 - 1
    const x = (next() + next() - 1) * (1.6 + z * 0.6)
    scuff(x, z, 0.2 + next() * 0.7, 0.025 + next() * 0.05)
  }
  for (let i = 0; i < 40; i++) scuff((next() - 0.5) * 2.6, FT + (next() - 0.35) * 0.7, 0.15 + next() * 0.4, 0.04 + next() * 0.06)
  for (let i = 0; i < 700; i++)
    scuff(SLAB.x0 + next() * (SLAB.x1 - SLAB.x0), SLAB.z0 + next() * (SLAB.z1 - SLAB.z0), 0.1 + next() * 1.1, 0.02 + next() * 0.06)
  // Hairline cracks sealed long ago.
  c.globalCompositeOperation = 'destination-out'
  c.lineCap = 'round'
  for (let i = 0; i < 9; i++) {
    let x = px(SLAB.x0 + next() * (SLAB.x1 - SLAB.x0)),
      z = pz(SLAB.z0 + next() * (SLAB.z1 - SLAB.z0)),
      a = next() * Math.PI * 2
    c.strokeStyle = 'rgba(0,0,0,0.85)'
    c.lineWidth = Math.max(1.2, size / 1500)
    c.beginPath()
    c.moveTo(x, z)
    for (let k = 0; k < 40; k++) {
      a += (next() - 0.5) * 0.7
      x += Math.cos(a) * size * 0.012
      z += Math.sin(a) * size * 0.012
      c.lineTo(x, z)
    }
    c.stroke()
  }
  c.globalCompositeOperation = 'source-over'
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping
  texture.flipY = false
  return texture
}

export async function createGround(view) {
  const { anisotropy } = view
  const [map, normalMap, arm, grass] = await Promise.all([
    loadTexture(asphaltImage, { srgb: true, repeat: true, anisotropy }),
    loadTexture(asphaltNormal, { repeat: true, anisotropy }),
    loadTexture(asphaltArm, { repeat: true, anisotropy }),
    loadTexture(grassImage, { srgb: true, repeat: true, anisotropy }),
  ])
  const coat = paint(handheld ? 2048 : 4096)
  coat.anisotropy = anisotropy
  const group = new THREE.Group()

  const pad = new THREE.PlaneGeometry(PAD.x1 - PAD.x0, PAD.z1 - PAD.z0).rotateX(-Math.PI / 2)
  pad.translate((PAD.x0 + PAD.x1) / 2, 0, (PAD.z0 + PAD.z1) / 2)
  const uv = pad.attributes.uv,
    at = pad.attributes.position
  for (let i = 0; i < uv.count; i++) uv.setXY(i, at.getX(i) / TILE, at.getZ(i) / TILE)
  const asphalt = new THREE.MeshStandardMaterial({
    map,
    normalMap,
    roughnessMap: arm,
    aoMap: arm,
    roughness: 1,
    metalness: 0,
    normalScale: new THREE.Vector2(1.1, 1.1),
  })
  asphalt.onBeforeCompile = (shader) => {
    shader.uniforms.coat = { value: coat }
    shader.uniforms.slab = { value: new THREE.Vector4(SLAB.x0, SLAB.z0, 1 / (SLAB.x1 - SLAB.x0), 1 / (SLAB.z1 - SLAB.z0)) }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPlan;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlan = (modelMatrix * vec4(position, 1.0)).xz;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D coat;\nuniform vec4 slab;\nvarying vec2 vPlan;\nfloat coated;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        // A second, much larger read of the same stone breaks up the repeat.
        float wide = texture2D(map, vPlan * 0.031 + 0.37).g * 7.0;
        float stone = dot(diffuseColor.rgb, vec3(0.3333));
        diffuseColor.rgb *= 1.1 + 0.75 * wide;
        vec2 at = (vPlan - slab.xy) * slab.zw;
        vec4 film = texture2D(coat, at);
        float inside = step(0.0, at.x) * step(at.x, 1.0) * step(0.0, at.y) * step(at.y, 1.0);
        // The coat wears off the high stones first.
        coated = inside * smoothstep(0.34, 0.6, film.a * 1.1 - (stone - 0.085) * 2.4);
        diffuseColor.rgb = mix(diffuseColor.rgb, film.rgb * (0.6 + stone * 1.7 + 0.22 * wide), coated);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, roughnessFactor * 0.86, coated);',
      )
  }
  const slab = new THREE.Mesh(pad, asphalt)
  slab.receiveShadow = true
  group.add(slab)

  // Lawn out to the tree line, fading into the photographed ground.
  const lawn = new THREE.RingGeometry(0.01, 150, 72, 14).rotateX(-Math.PI / 2)
  const lu = lawn.attributes.uv,
    lp = lawn.attributes.position
  for (let i = 0; i < lu.count; i++) lu.setXY(i, lp.getX(i) / 2.4, lp.getZ(i) / 2.4)
  const turf = new THREE.MeshStandardMaterial({ map: grass, roughness: 0.93, metalness: 0, transparent: true })
  turf.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPlan;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlan = (modelMatrix * vec4(position, 1.0)).xz;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPlan;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float blades = dot(diffuseColor.rgb, vec3(1.0)) / 0.116;
        float patchy = texture2D(map, vPlan * 0.013).g / 0.045;
        diffuseColor.rgb = vec3(0.15, 0.185, 0.05) * mix(1.0, blades, 0.75) * (0.72 + 0.3 * patchy);
        diffuseColor.a *= 1.0 - smoothstep(70.0, 140.0, length(vPlan));`,
      )
  }
  const field = new THREE.Mesh(lawn, turf)
  field.position.y = -0.035
  field.receiveShadow = true
  field.renderOrder = -5
  group.add(field)

  // A concrete kerb holds the slab's edge.
  const kerb = new THREE.MeshStandardMaterial({ color: 0xa6a49c, roughness: 0.92 })
  const edge = (w, d, x, z) => {
    const g = new THREE.BoxGeometry(w, 0.1, d)
    const m = new THREE.Mesh(g, kerb)
    m.position.set(x, -0.012, z)
    m.receiveShadow = m.castShadow = true
    group.add(m)
  }
  const cx = (PAD.x0 + PAD.x1) / 2,
    cz = (PAD.z0 + PAD.z1) / 2
  edge(PAD.x1 - PAD.x0 + 0.3, 0.15, cx, PAD.z0 - 0.075)
  edge(PAD.x1 - PAD.x0 + 0.3, 0.15, cx, PAD.z1 + 0.075)
  edge(0.15, PAD.z1 - PAD.z0, PAD.x0 - 0.075, cz)
  edge(0.15, PAD.z1 - PAD.z0, PAD.x1 + 0.075, cz)
  view.scene.add(group)
  return { group, coat }
}
