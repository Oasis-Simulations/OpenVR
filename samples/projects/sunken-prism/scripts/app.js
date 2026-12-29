import * as THREE from './three.module.js'
import { CHAMBERS, trace } from './chambers.js'
import { buildTemple, CELL, HALF, place } from './temple.js'

const HUES = { gold: 0xffc44a, rose: 0xff5f9e }
const BEAM = 1.3

const stage = document.querySelector('.stage')
const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 80)
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.setSize(innerWidth, innerHeight)
stage.appendChild(renderer.domElement)
const ripple = buildTemple(scene)

// ---- Reusable parts of a chamber ----
const sandstone = new THREE.MeshLambertMaterial({ color: 0xe0c08e }), teal = new THREE.MeshLambertMaterial({ color: 0x2f8f92 })
const bronze = new THREE.MeshLambertMaterial({ color: 0xb9854a, emissive: 0x24160a })
const glass = new THREE.MeshPhongMaterial({ color: 0xbfeef0, emissive: 0x2a5a60, specular: 0xffffff, shininess: 90 })
const stand = new THREE.CylinderGeometry(0.36, 0.5, 0.75, 8), base = new THREE.CylinderGeometry(0.62, 0.66, 0.14, 8)
const pane = new THREE.BoxGeometry(1.15, 1, 0.07), rim = new THREE.BoxGeometry(1.29, 1.14, 0.05), jewel = new THREE.OctahedronGeometry(0.42)
const hoop = new THREE.TorusGeometry(0.78, 0.035, 8, 36).rotateX(Math.PI / 2)
const chamberGroup = new THREE.Group()
scene.add(chamberGroup)
const part = (parent, shape, material, y = 0) => {
  const mesh = new THREE.Mesh(shape, material)
  mesh.position.y = y
  parent.add(mesh)
  return mesh
}
const highlight = part(scene, hoop, new THREE.MeshBasicMaterial({ color: 0xffffff }))

const beams = Object.fromEntries(Object.entries(HUES).map(([hue, color]) => {
  const core = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.05, 0.05), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }), 40)
  const glow = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.17, 0.17), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }), 40)
  core.frustumCulled = glow.frustumCulled = false
  scene.add(core, glow)
  return [hue, [core, glow]]
}))

// ---- Tablets carved into each wall, plus a notice that comes to the player ----
class Tablet {
  constructor(width, height, pixels, glowing) {
    this.canvas = document.createElement('canvas')
    this.canvas.width = pixels
    this.canvas.height = Math.round(pixels * height / width)
    this.texture = new THREE.CanvasTexture(this.canvas)
    this.texture.colorSpace = THREE.SRGBColorSpace
    this.shape = new THREE.PlaneGeometry(width, height)
    this.material = new THREE.MeshBasicMaterial({ map: this.texture, fog: false, transparent: Boolean(glowing), depthTest: !glowing })
  }
  at(x, y, z, turn = 0) {
    const mesh = new THREE.Mesh(this.shape, this.material)
    mesh.position.set(x, y, z)
    mesh.rotation.y = turn
    scene.add(mesh)
    return mesh
  }
  carve(key, lines) {
    if (key === this.key) return
    this.key = key
    const g = this.canvas.getContext('2d'), w = this.canvas.width, h = this.canvas.height
    g.fillStyle = '#123f47'
    g.fillRect(0, 0, w, h)
    g.strokeStyle = '#e8c98f'
    g.lineWidth = 12
    g.strokeRect(12, 12, w - 24, h - 24)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    for (const [text, y, size, color] of lines) {
      g.font = `600 ${size}px 'Palatino Linotype', Palatino, 'Noto Serif', serif`
      g.fillStyle = color
      g.fillText(text, w / 2, y * h, w - 90)
    }
    this.texture.needsUpdate = true
  }
}
const SAND = '#f6e3bd', LIGHT = '#ffd36e', SEA = '#9ff0df'
const status = new Tablet(4.4, 1.83, 768)
// The long walls have columns, so their tablets hang in front of them.
status.at(0, 3.9, -HALF.z + 1.1)
status.at(0, 3.9, HALF.z - 1.1, Math.PI)
status.at(-HALF.x + 0.06, 3.9, 0, Math.PI / 2)
status.at(HALF.x - 0.06, 3.9, 0, -Math.PI / 2)
const notice = new Tablet(2.7, 1.45, 1024, true)
const noticeMesh = notice.at(0, 1.6, 0)
noticeMesh.renderOrder = 9

// ---- State ----
const game = {
  phase: 'ready', chamber: 0, turns: 0, states: [], lit: new Set(), facing: -1, solvedFor: 0, clock: 0, ended: 0,
  position: new THREE.Vector3(0, 0, 6), yaw: 0, pitch: 0, CHAMBERS, CELL, place,
}
window.game = game
let mirrors = [], crystals = [], obstacles = []
const active = {}

function buildChamber(index) {
  const chamber = CHAMBERS[index]
  chamberGroup.clear()
  Object.assign(game, { chamber: index, turns: chamber.turns, states: chamber.mirrors.map(m => m[2]), solvedFor: 0, yaw: 0, pitch: 0 })
  game.position.set(0, 0, 6)
  obstacles = []
  mirrors = chamber.mirrors.map(([column, row]) => {
    const root = new THREE.Group()
    root.position.copy(place(column, row))
    part(root, base, teal, 0.07)
    part(root, stand, sandstone, 0.45)
    const head = new THREE.Group()
    head.position.y = BEAM + 0.1
    part(head, rim, bronze)
    part(head, pane, glass)
    root.add(head)
    chamberGroup.add(root)
    obstacles.push({ at: root.position, r: 0.95 })
    return { root, head }
  })
  crystals = chamber.crystals.map(({ x, y, hue }) => {
    const root = new THREE.Group()
    root.position.copy(place(x, y))
    part(root, base, teal, 0.07)
    part(root, stand, sandstone, 0.4)
    const gem = part(root, jewel, new THREE.MeshPhongMaterial({ color: HUES[hue], shininess: 80, flatShading: true }), BEAM)
    chamberGroup.add(root)
    obstacles.push({ at: root.position, r: 0.95 })
    return { gem, hue }
  })
  for (const { x, y, way, hue } of chamber.lamps) {
    const lamp = new THREE.Group()
    lamp.position.copy(place(x, y))
    part(lamp, stand, sandstone, 0.4)
    const barrel = part(lamp, new THREE.CylinderGeometry(0.2, 0.3, 0.9, 10).rotateZ(way === 'right' ? -Math.PI / 2 : Math.PI / 2), bronze, BEAM)
    part(barrel, new THREE.SphereGeometry(0.26, 14, 10), new THREE.MeshBasicMaterial({ color: HUES[hue] })).position.x = way === 'right' ? 0.35 : -0.35
    chamberGroup.add(lamp)
    obstacles.push({ at: lamp.position, r: 0.95 })
  }
  for (const [x, y] of chamber.pillars) {
    const pillar = new THREE.Group()
    pillar.position.copy(place(x, y))
    part(pillar, new THREE.CylinderGeometry(0.5, 0.56, 3.1, 8), sandstone, 1.55)
    part(pillar, new THREE.DodecahedronGeometry(0.62), sandstone, 3.1)
    chamberGroup.add(pillar)
    obstacles.push({ at: pillar.position, r: 1 })
  }
  mirrors.forEach(({ head }, i) => { head.rotation.y = angleFor(i) })
  shine()
}
const angleFor = i => game.states[i] ? -Math.PI / 4 : Math.PI / 4

function shine() {
  const { segments, lit } = trace(CHAMBERS[game.chamber], game.states)
  game.lit = lit
  const pose = new THREE.Object3D()
  for (const [hue, meshes] of Object.entries(beams)) {
    const own = segments.filter(s => s.hue === hue)
    own.forEach(({ from, to }, i) => {
      const a = place(...from, BEAM), b = place(...to, BEAM)
      pose.position.copy(a).lerp(b, 0.5)
      pose.rotation.y = from[1] === to[1] ? 0 : Math.PI / 2
      pose.scale.x = Math.max(0.01, a.distanceTo(b))
      pose.updateMatrix()
      meshes.forEach(mesh => mesh.setMatrixAt(i, pose.matrix))
    })
    meshes.forEach(mesh => { mesh.count = own.length; mesh.instanceMatrix.needsUpdate = true })
  }
}

function enter(index) {
  buildChamber(index)
  game.phase = 'playing'
}

function turnMirror() {
  if (game.phase !== 'playing') {
    if (game.ended < 0.6 && game.phase !== 'ready') return
    return enter(game.phase === 'lost' ? game.chamber : 0)
  }
  if (game.facing < 0 || game.solvedFor > 0 || game.turns <= 0) return
  game.states[game.facing] ^= 1
  game.turns--
  shine()
  if (game.lit.size === crystals.length) game.solvedFor = 0.01
  else if (game.turns === 0) { game.phase = 'lost'; game.ended = 0 }
}

// ---- Input ----
window.addEventListener('keydown', event => {
  active[event.code] = true
  if (['Space', 'ArrowUp', 'ArrowDown'].includes(event.code)) event.preventDefault()
  if (event.repeat) return
  if (['KeyE', 'Space', 'Enter'].includes(event.code)) turnMirror()
  if (event.code === 'KeyR') enter(game.phase === 'won' ? 0 : game.chamber)
})
window.addEventListener('keyup', event => { active[event.code] = false })
window.addEventListener('blur', () => { for (const code in active) active[code] = false })
renderer.domElement.addEventListener('mousedown', event => {
  if (event.button !== 0) return
  if (document.pointerLockElement !== renderer.domElement) renderer.domElement.requestPointerLock()
  turnMirror()
})
document.addEventListener('mousemove', event => {
  if (document.pointerLockElement !== renderer.domElement) return
  game.yaw -= event.movementX * 0.0022
  game.pitch = Math.max(-1.3, Math.min(1.3, game.pitch - event.movementY * 0.0022))
})
window.addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
})

// ---- Each frame ----
const gaze = new THREE.Vector3(), toward = new THREE.Vector3()
function walk(dt) {
  game.yaw += ((active.ArrowLeft ? 1 : 0) - (active.ArrowRight ? 1 : 0)) * 1.9 * dt
  const f = (active.KeyW || active.ArrowUp ? 1 : 0) - (active.KeyS || active.ArrowDown ? 1 : 0), s = (active.KeyD ? 1 : 0) - (active.KeyA ? 1 : 0)
  const pace = 3.3 * dt / (Math.hypot(f, s) || 1), sin = Math.sin(game.yaw), cos = Math.cos(game.yaw), p = game.position
  p.x += (cos * s - sin * f) * pace
  p.z += (-sin * s - cos * f) * pace
  for (const { at, r } of obstacles) {
    const dx = p.x - at.x, dz = p.z - at.z, d = Math.hypot(dx, dz) || 0.001
    if (d < r) { p.x = at.x + dx / d * r; p.z = at.z + dz / d * r }
  }
  p.x = Math.max(-HALF.x + 1, Math.min(HALF.x - 1, p.x))
  p.z = Math.max(-HALF.z + 1.3, Math.min(HALF.z - 1.3, p.z))
}

function chooseMirror() {
  camera.getWorldDirection(gaze).setY(0).normalize()
  game.facing = -1
  let best = 0.8
  mirrors.forEach(({ root }, i) => {
    toward.copy(root.position).sub(game.position).setY(0)
    const range = toward.length()
    if (range > 3.4) return
    const score = toward.dot(gaze) / range - range * 0.02
    if (score > best) { best = score; game.facing = i }
  })
}

function write() {
  const chamber = CHAMBERS[game.chamber]
  status.carve([game.phase, game.chamber, game.turns, game.lit.size].join(), [
    [`Chamber ${game.chamber + 1} of ${CHAMBERS.length}`, 0.24, 54, SEA],
    [`${game.turns} turns left`, 0.54, 92, game.turns > 2 ? LIGHT : '#ff9a7a'],
    [`${game.lit.size} of ${chamber.crystals.length} crystals lit`, 0.82, 48, SAND],
  ])
  noticeMesh.visible = game.phase !== 'playing' || game.solvedFor > 0
  if (!noticeMesh.visible) return
  toward.set(0, 0, -2.1).applyEuler(camera.rotation)
  noticeMesh.position.copy(camera.position).add(toward)
  noticeMesh.quaternion.copy(camera.quaternion)
  if (game.solvedFor > 0) notice.carve('solved' + game.chamber, [[chamber.name, 0.36, 92, LIGHT], ['Every crystal is lit', 0.64, 56, SAND]])
  else if (game.phase === 'ready') notice.carve('ready', [
    ['Sunken Prism', 0.18, 112, LIGHT], ['Bring each beam to the crystal of its colour.', 0.39, 45, SAND], ['W A S D walk    Mouse look    E or click turn mirror', 0.53, 38, SEA], ['Turns are limited. Trace the light first.', 0.67, 45, SAND], ['Press E or click to begin', 0.86, 52, LIGHT]])
  else if (game.phase === 'lost') notice.carve('lost', [['Out of turns', 0.26, 108, LIGHT], ['The chamber falls dark.', 0.5, 50, SAND], ['Press E or click to reset the mirrors', 0.78, 50, LIGHT]])
  else notice.carve('won', [['The temple wakes', 0.26, 104, LIGHT], ['All three chambers are full of light.', 0.5, 48, SAND], ['Press E or click to begin again', 0.78, 50, LIGHT]])
}

const timer = new THREE.Timer()
function tick() {
  timer.update()
  const dt = Math.min(timer.getDelta(), 0.05)
  game.clock += dt
  game.ended += dt
  if (game.phase === 'playing') {
    walk(dt)
    if (game.solvedFor > 0 && (game.solvedFor += dt) > 2.6) {
      if (game.chamber === CHAMBERS.length - 1) { game.phase = 'won'; game.ended = 0; game.solvedFor = 0 } else enter(game.chamber + 1)
    }
  }
  camera.position.set(game.position.x, 1.65, game.position.z)
  camera.rotation.set(game.pitch, game.yaw, 0, 'YXZ')
  chooseMirror()
  mirrors.forEach(({ head }, i) => { head.rotation.y += (angleFor(i) - head.rotation.y) * Math.min(1, dt * 12) })
  crystals.forEach(({ gem, hue }, i) => {
    const lit = game.lit.has(i)
    gem.rotation.y += dt * (lit ? 2.4 : 0.4)
    gem.material.emissive.setHex(HUES[hue]).multiplyScalar(lit ? 0.9 + Math.sin(game.clock * 6) * 0.1 : 0.08)
    gem.scale.setScalar(lit ? 1.15 : 1)
  })
  highlight.visible = game.phase === 'playing' && game.facing >= 0 && !game.solvedFor
  if (game.facing >= 0) highlight.position.copy(mirrors[game.facing].root.position).setY(0.2)
  ripple(game.clock)
  write()
  renderer.render(scene, camera)
}

buildChamber(0)
renderer.setAnimationLoop(tick)
