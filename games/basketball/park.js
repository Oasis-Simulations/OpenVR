import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { COURT } from './physics.js'
import { loadTexture } from './scene.js'
import { PAD } from './ground.js'
import barkImage from './assets/bark.webp'
import leafImage from './assets/leaf.webp'

function random(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Two-inch galvanised diamond mesh, four diamonds to a tile.
function chainLink() {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const c = canvas.getContext('2d')
  c.lineCap = 'round'
  for (const [width, color] of [
    [4.4, '#5d6367'],
    [2.2, '#aab0b3'],
    [0.9, '#e2e6e8'],
  ]) {
    c.strokeStyle = color
    c.lineWidth = width
    c.beginPath()
    for (let i = -4; i <= 8; i++) {
      c.moveTo(i * 64, 0)
      c.lineTo(i * 64 + size, size)
      c.moveTo(i * 64, 0)
      c.lineTo(i * 64 - size, size)
    }
    c.stroke()
  }
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 8
  return t
}

// A leafy twig on one card. Leaves are drawn near life size so a crown
// reads as foliage and not as paper cut-outs.
function spray(image) {
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const c = canvas.getContext('2d')
  const next = random(5)
  const w = image.width / 3
  for (let twig = 0; twig < 9; twig++) {
    let x = size * (0.5 + (next() - 0.5) * 0.2),
      y = size * (0.52 + (next() - 0.5) * 0.2),
      a = (twig / 9) * Math.PI * 2 + next()
    for (let i = 0; i < 44; i++) {
      a += (next() - 0.5) * 0.55
      x += Math.cos(a) * size * 0.0125
      y += Math.sin(a) * size * 0.0125
      if (Math.hypot(x - size / 2, y - size / 2) > size * 0.46) break
      c.save()
      c.translate(x + (next() - 0.5) * 26, y + (next() - 0.5) * 26)
      c.rotate(a + (next() - 0.5) * 2.4)
      const s = (0.2 + next() * 0.12) * (1 - i / 90)
      c.filter = `brightness(${0.5 + next() * 0.6}) saturate(${0.85 + next() * 0.3})`
      c.drawImage(image, Math.floor(next() * 3) * w, 0, w, image.height, -w * s * 0.5, -image.height * s * 0.5, w * s, image.height * s)
      c.restore()
    }
  }
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

const TREES = [
  // x, z, height, crown radius, seed
  [-14.6, 9.5, 11.5, 4.3, 1],
  [-15.8, 0.5, 13, 4.8, 2],
  [-13.2, -7.5, 10.5, 4, 3],
  [-3.8, -10.2, 12.5, 4.6, 4],
  [5.6, -9.4, 11, 4.1, 5],
  [14.2, -5.4, 12.2, 4.5, 6],
  [15.4, 5.8, 10.4, 3.9, 7],
  [14.8, 17.5, 12.6, 4.6, 8],
  [-8.5, 21.5, 11.2, 4.2, 9],
  [4.2, 23, 12, 4.4, 10],
]

function trees(bark, leaves) {
  const wood = [],
    position = [],
    normal = [],
    uv = [],
    sway = [],
    index = []
  const v = new THREE.Vector3(),
    right = new THREE.Vector3(),
    upward = new THREE.Vector3(),
    out = new THREE.Vector3(),
    lit = new THREE.Vector3()
  const limb = (from, to, r0, r1) => {
    const length = from.distanceTo(to)
    const g = new THREE.CylinderGeometry(r1, r0, length, 9, 3)
    const u = g.attributes.uv
    for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * Math.max(1, Math.round(r0 * 9)), u.getY(i) * length * 0.55)
    g.translate(0, length / 2, 0)
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()))
    g.translate(from.x, from.y, from.z)
    wood.push(g)
  }
  for (const [x, z, height, crown, seed] of TREES) {
    const next = random(seed * 977)
    const base = new THREE.Vector3(x, -0.05, z)
    const fork = new THREE.Vector3(x + (next() - 0.5) * 0.5, height * 0.42, z + (next() - 0.5) * 0.5)
    const girth = 0.17 + height * 0.011
    limb(base, fork, girth, girth * 0.72)
    const centre = new THREE.Vector3(x, height * 0.68, z)
    const branches = 4 + Math.floor(next() * 3)
    for (let i = 0; i < branches; i++) {
      const a = (i / branches) * Math.PI * 2 + next()
      const tip = new THREE.Vector3(
        x + Math.cos(a) * crown * (0.45 + next() * 0.3),
        height * (0.6 + next() * 0.25),
        z + Math.sin(a) * crown * (0.45 + next() * 0.3),
      )
      limb(fork, tip, girth * 0.55, girth * 0.14)
    }
    limb(fork, new THREE.Vector3(x, height * 0.9, z), girth * 0.6, girth * 0.12)
    // A crown is several overlapping masses, each leafy at its surface.
    const lobes = [[centre.clone(), crown * 0.74]]
    const count = 6 + Math.floor(next() * 3)
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + next() * 0.8,
        lift = (next() - 0.35) * crown * 0.75
      lobes.push([
        new THREE.Vector3(x + Math.cos(a) * crown * 0.56, centre.y + lift, z + Math.sin(a) * crown * 0.56),
        crown * (0.36 + next() * 0.2),
      ])
    }
    for (const [middle, radius] of lobes) {
      const cards = Math.round(radius * radius * 34)
      for (let i = 0; i < cards; i++) {
        const u = next() * 2 - 1,
          a = next() * Math.PI * 2,
          shell = 0.62 + 0.38 * Math.cbrt(next())
        const flat = Math.sqrt(1 - u * u)
        out.set(flat * Math.cos(a), u, flat * Math.sin(a))
        v.set(out.x * radius, out.y * radius * 0.82, out.z * radius).multiplyScalar(shell).add(middle)
        if (v.y < height * 0.34) continue
        right.set(next() - 0.5, next() - 0.5, next() - 0.5).normalize()
        upward.crossVectors(out, right).normalize()
        right.crossVectors(upward, out).lerp(out, (next() - 0.5) * 1.1).normalize()
        upward.crossVectors(out, right).lerp(out, (next() - 0.5) * 0.8).normalize()
        const size = 0.5 + next() * 0.45
        const start = position.length / 3
        const phase = next() * 6.28
        // Shade each mass as a rounded volume, leaning toward the sky.
        lit.copy(v).sub(centre).normalize().multiplyScalar(0.55).addScaledVector(out, 0.6)
        lit.y += 0.3
        lit.normalize()
        for (const [cx, cy] of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ]) {
          position.push(v.x + (right.x * cx + upward.x * cy) * size, v.y + (right.y * cx + upward.y * cy) * size, v.z + (right.z * cx + upward.z * cy) * size)
          normal.push(lit.x, lit.y, lit.z)
          uv.push(cx * 0.5 + 0.5, cy * 0.5 + 0.5)
          sway.push(phase, 0.3 + shell)
        }
        index.push(start, start + 1, start + 2, start, start + 2, start + 3)
      }
    }
  }
  const group = new THREE.Group()
  const trunkMaterial = new THREE.MeshStandardMaterial({ map: bark, roughness: 0.95, color: 0x8d8478 })
  const trunks = new THREE.Mesh(mergeGeometries(wood), trunkMaterial)
  trunks.castShadow = trunks.receiveShadow = true
  group.add(trunks)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('sway', new THREE.Float32BufferAttribute(sway, 2))
  g.setIndex(index)
  const time = { value: 0 }
  const breeze = (shader) => {
    shader.uniforms.time = time
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 sway;\nuniform float time;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float gust = sin(time * 1.3 + sway.x) + 0.5 * sin(time * 2.9 + sway.x * 1.7);
        transformed += vec3(0.035, 0.012, 0.022) * gust * sway.y;`,
      )
  }
  const foliage = new THREE.MeshStandardMaterial({
    map: leaves,
    color: 0x7f9a5c,
    roughness: 0.7,
    side: THREE.DoubleSide,
    alphaTest: 0.42,
    alphaToCoverage: true,
  })
  foliage.onBeforeCompile = breeze
  const crowns = new THREE.Mesh(g, foliage)
  crowns.castShadow = true
  crowns.receiveShadow = true
  crowns.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leaves, alphaTest: 0.42 })
  crowns.customDepthMaterial.onBeforeCompile = breeze
  group.add(crowns)
  return { group, time }
}

function fence(scene) {
  const F = COURT.fence
  const group = new THREE.Group()
  const mesh = new THREE.MeshStandardMaterial({
    map: chainLink(),
    transparent: true,
    side: THREE.DoubleSide,
    metalness: 0.7,
    roughness: 0.45,
    depthWrite: false,
  })
  const pipe = new THREE.MeshStandardMaterial({ color: 0x9ba1a4, metalness: 0.85, roughness: 0.4 })
  const pipes = []
  const tile = 0.29
  const run = (x0, z0, x1, z1) => {
    const length = Math.hypot(x1 - x0, z1 - z0)
    const g = new THREE.PlaneGeometry(length, F.height - 0.06)
    const u = g.attributes.uv
    for (let i = 0; i < u.count; i++) u.setXY(i, (u.getX(i) * length) / tile, (u.getY(i) * F.height) / tile)
    const m = new THREE.Mesh(g, mesh)
    m.position.set((x0 + x1) / 2, F.height / 2 + 0.03, (z0 + z1) / 2)
    m.rotation.y = Math.atan2(-(z1 - z0), x1 - x0)
    m.renderOrder = 3
    group.add(m)
    const posts = Math.round(length / 3.05)
    for (let i = 0; i <= posts; i++) {
      const k = i / posts
      pipes.push(new THREE.CylinderGeometry(0.03, 0.03, F.height + 0.12, 10).translate(x0 + (x1 - x0) * k, F.height / 2, z0 + (z1 - z0) * k))
    }
    for (const y of [F.height, F.height * 0.5, 0.08]) {
      const rail = new THREE.CylinderGeometry(0.021, 0.021, length, 8).rotateZ(Math.PI / 2)
      rail.rotateY(Math.atan2(-(z1 - z0), x1 - x0))
      rail.translate((x0 + x1) / 2, y, (z0 + z1) / 2)
      pipes.push(rail)
    }
  }
  run(-F.x, F.back, F.x, F.back)
  run(F.x, F.back, F.x, F.front)
  run(F.x, F.front, -F.x, F.front)
  run(-F.x, F.front, -F.x, F.back)
  const frame = new THREE.Mesh(mergeGeometries(pipes), pipe)
  frame.castShadow = frame.receiveShadow = true
  group.add(frame)
  scene.add(group)
}

function bench(x, z, turn, parts) {
  const m = new THREE.Matrix4().makeRotationY(turn).setPosition(x, 0, z)
  const put = (list, g) => list.push(g.applyMatrix4(m))
  for (let i = 0; i < 4; i++) put(parts.wood, new THREE.BoxGeometry(1.8, 0.035, 0.09).translate(0, 0.45, -0.17 + i * 0.105))
  for (let i = 0; i < 3; i++)
    put(parts.wood, new THREE.BoxGeometry(1.8, 0.09, 0.03).rotateX(-0.22).translate(0, 0.6 + i * 0.115, -0.255 - i * 0.026))
  for (const side of [-0.78, 0.78]) {
    put(parts.iron, new THREE.BoxGeometry(0.05, 0.44, 0.05).translate(side, 0.22, 0.14))
    put(parts.iron, new THREE.BoxGeometry(0.05, 0.9, 0.05).rotateX(-0.2).translate(side, 0.45, -0.25))
    put(parts.iron, new THREE.BoxGeometry(0.05, 0.04, 0.46).translate(side, 0.425, -0.03))
  }
}

function lamp(x, z, turn, parts) {
  const m = new THREE.Matrix4().makeRotationY(turn).setPosition(x, 0, z)
  const put = (list, g) => list.push(g.applyMatrix4(m))
  put(parts.iron, new THREE.CylinderGeometry(0.055, 0.085, 6.4, 12).translate(0, 3.2, 0))
  put(parts.iron, new THREE.CylinderGeometry(0.12, 0.14, 0.5, 12).translate(0, 0.25, 0))
  put(parts.iron, new THREE.CylinderGeometry(0.03, 0.03, 1.5, 8).rotateX(Math.PI / 2 - 0.16).translate(0, 6.42, 0.7))
  put(parts.iron, new THREE.BoxGeometry(0.34, 0.1, 0.72).rotateX(-0.16).translate(0, 6.5, 1.55))
  put(parts.glass, new THREE.BoxGeometry(0.28, 0.02, 0.6).rotateX(-0.16).translate(0, 6.44, 1.56))
}

function bin(x, z, parts) {
  const m = new THREE.Matrix4().setPosition(x, 0, z)
  const put = (list, g) => list.push(g.applyMatrix4(m))
  put(parts.green, new THREE.CylinderGeometry(0.27, 0.23, 0.82, 22, 1, true).translate(0, 0.47, 0))
  put(parts.green, new THREE.CylinderGeometry(0.29, 0.29, 0.04, 22).translate(0, 0.9, 0))
  put(parts.iron, new THREE.CylinderGeometry(0.22, 0.22, 0.06, 18).translate(0, 0.05, 0))
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2
    put(parts.green, new THREE.BoxGeometry(0.016, 0.8, 0.012).rotateY(-a).translate(Math.cos(a) * 0.262, 0.47, Math.sin(a) * 0.262))
  }
}

export async function createPark(view) {
  const { scene } = view
  const [bark, leafSheet] = await Promise.all([
    loadTexture(barkImage, { srgb: true, repeat: true, anisotropy: 4 }),
    new Promise((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = () => reject(Error('The leaf artwork failed to decode.'))
      image.src = leafImage
    }),
  ])
  fence(scene)
  const wooded = trees(bark, spray(leafSheet))
  scene.add(wooded.group)

  const parts = { wood: [], iron: [], green: [], glass: [] }
  bench(-PAD.x1 + 2.55, 3.4, Math.PI / 2, parts)
  bench(-PAD.x1 + 2.55, 7.6, Math.PI / 2, parts)
  bench(PAD.x1 - 2.55, 5.5, -Math.PI / 2, parts)
  lamp(-10.6, -4.3, Math.PI * 0.25, parts)
  lamp(10.6, 16.2, Math.PI * 1.25, parts)
  bin(-PAD.x1 + 2.6, 10.4, parts)
  const materials = {
    wood: new THREE.MeshStandardMaterial({ color: 0x80563a, roughness: 0.72 }),
    iron: new THREE.MeshStandardMaterial({ color: 0x1c2022, roughness: 0.5, metalness: 0.6 }),
    green: new THREE.MeshStandardMaterial({ color: 0x21412f, roughness: 0.5, metalness: 0.4, side: THREE.DoubleSide }),
    glass: new THREE.MeshStandardMaterial({ color: 0xdfe6ea, roughness: 0.15, metalness: 0 }),
  }
  for (const [name, list] of Object.entries(parts)) {
    const mesh = new THREE.Mesh(mergeGeometries(list), materials[name])
    mesh.castShadow = mesh.receiveShadow = true
    scene.add(mesh)
  }
  return {
    update(seconds) {
      wooded.time.value = seconds
    },
  }
}
