import * as Three from './vendor/three.module.min.js'
import { makePenguin } from './penguin.js'

const canvas = document.querySelector('#c')
const renderer = new Three.WebGLRenderer({ canvas, antialias: true })
const scene = new Three.Scene()
const camera = new Three.PerspectiveCamera(52, 2, 0.1, 400)
camera.position.set(0, 6.8, 15.5)
camera.lookAt(0, 1.7, 0)
scene.background = new Three.Color(0x151c44)
scene.fog = new Three.Fog(0x2b3a78, 28, 120)
scene.add(new Three.HemisphereLight(0xb8d4ff, 0x6f5aa8, 2.3))
const lowSun = new Three.DirectionalLight(0xffc0d8, 2)
lowSun.position.set(-8, 9, 6)
scene.add(lowSun)

// -- Polar night -------------------------------------------------------------
const skyTime = { value: 0 }
const sky = new Three.Mesh(new Three.SphereGeometry(180, 32, 20), new Three.ShaderMaterial({
  side: Three.BackSide, depthWrite: false, uniforms: { t: skyTime },
  vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `
    uniform float t; varying vec3 d;
    void main() {
      vec3 r = normalize(d);
      float up = max(r.y, 0.), a = atan(r.x, -r.z);
      vec3 c = mix(vec3(.20, .16, .42), vec3(.012, .02, .09), smoothstep(0., .6, up));
      c += vec3(.75, .22, .35) * pow(1. - up, 9.) * .5;
      for (int i = 0; i < 3; i++) {
        float k = float(i);
        float edge = .05 + k * .075 + .03 * sin(a * (2.3 + k) + t * .13 + k * 2.) + .025 * sin(a * 7. - t * .21);
        float glow = smoothstep(edge - .015, edge + .01, up) * exp(-(up - edge) * 9.);
        float rays = .65 + .35 * sin(a * 46. + sin(a * 9. + t * .3) * 4.);
        c += mix(vec3(.1, .95, .62), vec3(.55, .3, 1.), smoothstep(edge, edge + .22, up)) * glow * rays * (.42 - k * .1);
      }
      vec3 cell = floor(r * 80.);
      float h = fract(sin(dot(cell, vec3(12.99, 78.23, 37.72))) * 43758.5);
      c += step(.997, h) * smoothstep(.4, .1, length(fract(r * 80.) - .5)) * up * 1.6;
      gl_FragColor = vec4(c, 1.);
      #include <colorspace_fragment>
    }`,
}))
scene.add(sky)
const ocean = new Three.Mesh(new Three.CircleGeometry(170, 48).rotateX(-Math.PI / 2), new Three.MeshLambertMaterial({ color: 0x1f3a78 }))
ocean.position.y = -1.1
scene.add(ocean)
const bergMaterial = new Three.MeshLambertMaterial({ color: 0xa9c4f0, flatShading: true })
for (let i = 0; i < 15; i++) {
  const angle = i * 2.4 + 0.3, r = 24 + i * 11 % 38, h = 2.5 + i * 5 % 7
  const berg = new Three.Mesh(new Three.DodecahedronGeometry(1), bergMaterial)
  berg.position.set(Math.cos(angle) * r, -1, Math.sin(angle) * r - 8)
  berg.scale.set(h * 0.8, h, h * 0.7)
  berg.rotation.set(0.3, i, 0.2)
  if (berg.position.z < 14) scene.add(berg)
}
const flakes = new Three.Points(new Three.BufferGeometry().setAttribute('position', new Three.BufferAttribute(Float32Array.from({ length: 900 }, (_, i) => (Math.random() - 0.5) * [36, 16, 30][i % 3] + [0, 7, 0][i % 3]), 3)),
  new Three.PointsMaterial({ color: 0xffffff, size: 0.075, transparent: true, opacity: 0.8 }))
scene.add(flakes)

// -- The floe: 91 hexagons ---------------------------------------------------
const HEX = 0.98, RINGS = 5
const cells = []
for (let q = -RINGS; q <= RINGS; q++) for (let r = -RINGS; r <= RINGS; r++) {
  const ring = Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r))
  if (ring <= RINGS) cells.push({ q, r, ring, x: HEX * 1.5 * q, z: HEX * Math.sqrt(3) * (r + q / 2), state: 'firm', timer: 0, y: 0 })
}
const cellAt = new Map(cells.map(cell => [cell.q + ',' + cell.r, cell]))
const slabShape = new Three.CylinderGeometry(HEX * 0.985, HEX * 0.8, 1.1, 6).rotateY(Math.PI / 6).translate(0, -0.55, 0)
const floe = new Three.InstancedMesh(slabShape, new Three.MeshLambertMaterial({ flatShading: true }), cells.length)
floe.frustumCulled = false
scene.add(floe)
const splash = new Three.InstancedMesh(new Three.IcosahedronGeometry(0.13), new Three.MeshBasicMaterial({ color: 0xdff0ff }), 48)
splash.frustumCulled = false
scene.add(splash)
const drops = Array.from({ length: 48 }, () => ({ at: new Three.Vector3(0, -50, 0), v: new Three.Vector3() }))
let nextDrop = 0

function under(x, z) {
  // Nearest hexagon by cube rounding.
  const q = x / (HEX * 1.5), r = z / (HEX * Math.sqrt(3)) - q / 2, s = -q - r
  let a = Math.round(q), b = Math.round(r)
  const c = Math.round(s), da = Math.abs(a - q), db = Math.abs(b - r), dc = Math.abs(c - s)
  if (da > db && da > dc) a = -b - c
  else if (db > dc) b = -a - c
  return cellAt.get(a + ',' + b)
}

// -- Cast --------------------------------------------------------------------
const cast = [[0xff4f5e, true], [0x4fc3ff, false], [0xffd34f, false], [0x8ee06a, false]].map(([color, hat], i) => {
  const model = makePenguin(color, hat)
  scene.add(model.root)
  const shade = new Three.Mesh(new Three.CircleGeometry(0.5, 20).rotateX(-Math.PI / 2), new Three.MeshBasicMaterial({ color: 0x35508c, transparent: true, opacity: 0.35, depthWrite: false }))
  scene.add(shade)
  return { ...model, shade, color, i, x: 0, z: 0, y: 0, vx: 0, vz: 0, yaw: 0, slide: 0, rest: 0, out: false, sink: 0, want: { x: 0, z: 0 }, mull: 0, prey: null }
})
const you = cast[0]
const halo = new Three.Mesh(new Three.RingGeometry(0.6, 0.72, 32).rotateX(-Math.PI / 2), new Three.MeshBasicMaterial({ color: 0xffffff }))
scene.add(halo)

// -- Match state -------------------------------------------------------------
const game = { phase: 'ready', round: 1, yours: 0, theirs: 0, clock: 0, time: 0, pause: 0, melted: 0, you, cast, cells, verdict: '' }
window.game = game
const TARGET = 2
const keyState = new Set()

function line() {
  cells.forEach(cell => { cell.state = 'firm'; cell.timer = 0; cell.y = 0 })
  cast.forEach((p, i) => {
    const angle = Math.PI / 2 + i * Math.PI / 2
    Object.assign(p, { x: Math.cos(angle) * 4.6, z: Math.sin(angle) * 4.6, y: 0, vx: 0, vz: 0, yaw: Math.PI / 2 - angle, slide: 0, rest: 0.4 + i * 0.3, out: false, sink: 0, mull: 0 })
  })
  Object.assign(game, { phase: 'counting', time: 0, pause: 1.6, melted: 0, verdict: 'Round ' + game.round })
}
function fresh() {
  Object.assign(game, { round: 1, yours: 0, theirs: 0 })
  line()
}
function settle(won) {
  if (won) game.yours++
  else game.theirs++
  game.pause = 2.2
  game.verdict = won ? 'Last one standing!' : 'Splash!'
  game.phase = 'between'
}

function dash(p) {
  if (p.rest > 0 || p.out) return
  const { x, z } = p.want, size = Math.hypot(x, z)
  const dx = size > 0.1 ? x / size : -Math.sin(p.yaw), dz = size > 0.1 ? z / size : -Math.cos(p.yaw)
  p.vx = p.vx * 0.3 + dx * 8.4
  p.vz = p.vz * 0.3 + dz * 8.4
  p.yaw = Math.atan2(-dx, -dz)
  p.slide = 0.45
  p.rest = p === you ? 1.1 : 2.7
}
function press() {
  if (game.phase === 'playing') dash(you)
  else if (game.phase === 'ready' || ((game.phase === 'won' || game.phase === 'lost') && game.pause <= 0)) fresh()
}
document.addEventListener('keydown', e => {
  if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault()
  if (e.repeat) return
  keyState.add(e.code)
  if (e.code === 'Space') press()
  if (e.code === 'KeyR') fresh()
})
document.addEventListener('keyup', e => keyState.delete(e.code))
window.addEventListener('blur', () => keyState.clear())
canvas.addEventListener('mousedown', e => { if (e.button === 0) press() })

function think(p, dt) {
  p.mull -= dt
  if (p.mull <= 0) {
    p.mull = 0.25 + Math.random() * 0.3
    const others = cast.filter(o => o !== p && !o.out)
    // Rivals would rather fight each other than gang up on the player.
    const appeal = o => Math.hypot(o.x - p.x, o.z - p.z) + (o === you ? 2.2 : 0) + Math.random() * 1.5
    p.prey = others.map(o => [appeal(o), o]).sort((a, b) => a[0] - b[0])[0]?.[1]
  }
  const far = Math.hypot(p.x, p.z), limit = safeRadius()
  // Head home when near the edge, otherwise lean towards the prey.
  if (far > limit - 1.5) { p.want.x = -p.x / far; p.want.z = -p.z / far; return }
  if (!p.prey) return
  const dx = p.prey.x - p.x, dz = p.prey.z - p.z, gap = Math.hypot(dx, dz) || 1
  // Circle a little instead of walking straight in.
  const side = p.i % 2 ? 0.35 : -0.35
  p.want.x = (dx - dz * side) / gap * 0.62
  p.want.z = (dz + dx * side) / gap * 0.62
  const outward = (dx * p.prey.x + dz * p.prey.z) > 0
  if (gap < 3.1 && p.rest <= 0 && outward && Math.random() < dt * 2) dash(p)
}
const safeRadius = () => (RINGS - game.melted) * HEX * 1.55 + 0.5

function glide(p, dt) {
  p.slide -= dt
  p.rest -= dt
  if (p.out) {
    p.sink += dt
    p.y -= (2 + p.sink * 9) * dt
    p.x += p.vx * dt * 0.6
    p.z += p.vz * dt * 0.6
    return
  }
  const force = p.slide > 0 ? 3 : 15, drag = p.slide > 0 ? 1.4 : 2.7
  p.vx += p.want.x * force * dt
  p.vz += p.want.z * force * dt
  p.vx *= Math.exp(-drag * dt)
  p.vz *= Math.exp(-drag * dt)
  p.x += p.vx * dt
  p.z += p.vz * dt
  if (Math.hypot(p.want.x, p.want.z) > 0.1 && p.slide <= 0) {
    const aim = Math.atan2(-p.want.x, -p.want.z)
    p.yaw += Math.atan2(Math.sin(aim - p.yaw), Math.cos(aim - p.yaw)) * (1 - Math.exp(-10 * dt))
  }
  const cell = under(p.x, p.z)
  if (!cell || cell.state === 'sunk') {
    p.out = true
    p.splashed = false
  }
}

function collide() {
  const up = cast.filter(p => !p.out)
  for (let i = 0; i < up.length; i++) for (let k = i + 1; k < up.length; k++) {
    const a = up[i], b = up[k], dx = b.x - a.x, dz = b.z - a.z, gap = Math.hypot(dx, dz) || 0.01
    if (gap > 0.92) continue
    const nx = dx / gap, nz = dz / gap, fix = (0.92 - gap) / 2
    a.x -= nx * fix; a.z -= nz * fix
    b.x += nx * fix; b.z += nz * fix
    const closing = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz
    if (closing <= 0) continue
    // A slider passes on most of its speed and is knocked back less.
    const heavyA = a.slide > 0 ? 0.65 : 1, heavyB = b.slide > 0 ? 0.65 : 1, punch = closing * (a.slide > 0 || b.slide > 0 ? 1.25 : 0.9)
    a.vx -= nx * punch * heavyA; a.vz -= nz * punch * heavyA
    b.vx += nx * punch * heavyB; b.vz += nz * punch * heavyB
  }
}

function melt(dt) {
  // One ring starts cracking every eleven seconds, down to the middle seven.
  const due = Math.min(RINGS - 1, Math.floor(game.time / 11))
  if (due > game.melted) {
    game.melted = due
    for (const cell of cells) if (cell.ring === RINGS + 1 - due) { cell.state = 'cracking'; cell.timer = 2 + Math.random() * 1.6 }
  }
  for (const cell of cells) {
    if (cell.state === 'cracking' && (cell.timer -= dt) <= 0) cell.state = 'sunk'
    if (cell.state === 'sunk') cell.y = Math.max(-4, cell.y - dt * 3.5)
  }
}

// -- Signs -------------------------------------------------------------------
function poster(width, height, pixels) {
  const surface = document.createElement('canvas')
  surface.width = pixels
  surface.height = pixels * height / width
  const map = new Three.CanvasTexture(surface)
  map.colorSpace = Three.SRGBColorSpace
  const mesh = new Three.Mesh(new Three.PlaneGeometry(width, height), new Three.MeshBasicMaterial({ map, transparent: true, fog: false, depthTest: false }))
  mesh.quaternion.copy(camera.quaternion)
  mesh.renderOrder = 7
  scene.add(mesh)
  let old
  return { mesh, set(key, draw) {
    if (key === old) return
    old = key
    const g = surface.getContext('2d')
    g.clearRect(0, 0, surface.width, surface.height)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    draw(g, surface.width, surface.height)
    map.needsUpdate = true
  } }
}
const face = size => `800 ${size}px 'Futura', 'Century Gothic', 'Trebuchet MS', sans-serif`
const score = poster(8, 1.1, 1024), notice = poster(8.6, 4.4, 1024)
score.mesh.position.set(0, 5.6, -4.5)
notice.mesh.position.set(0, 4.1, 4)

function writeSigns() {
  const live = ['counting', 'playing', 'between'].includes(game.phase)
  score.mesh.visible = live
  notice.mesh.visible = !live
  const center = game.phase === 'playing' ? (you.rest > 0 ? 'Catching breath' : 'Slide ready') : game.verdict
  if (live) score.set([game.yours, game.theirs, center].join(), (g, w, h) => {
    g.fillStyle = '#0d1436d9'; g.beginPath(); g.roundRect(4, 4, w - 8, h - 8, h / 2); g.fill()
    g.fillStyle = '#fff'; g.font = face(60); g.fillText(center, w / 2, h / 2 + 4, 520)
    for (let i = 0; i < TARGET; i++) {
      g.fillStyle = i < game.yours ? '#ff4f5e' : '#ffffff2e'; g.beginPath(); g.arc(76 + i * 74, h / 2, 26, 0, 7); g.fill()
      g.fillStyle = i < game.theirs ? '#4fc3ff' : '#ffffff2e'; g.beginPath(); g.arc(w - 76 - i * 74, h / 2, 26, 0, 7); g.fill()
    }
  })
  else notice.set(game.phase, (g, w, h) => {
    g.fillStyle = '#0d1436e6'; g.beginPath(); g.roundRect(6, 6, w - 12, h - 12, 60); g.fill()
    const [title, ...lines] = {
      ready: ['Floe Rumble', 'Knock three penguins into the sea.', 'W A S D waddle     Space or click slide', 'The ice cracks from the edge. First to two rounds.', 'Press Space to rumble'],
      won: ['Floe champion', `${game.yours} rounds to ${game.theirs}`, 'The ice is yours.', '', 'Press Space for a rematch'],
      lost: ['All wet', `${game.yours} rounds to ${game.theirs}`, 'Slide when a rival has the edge behind it.', '', 'Press Space for a rematch'],
    }[game.phase]
    g.fillStyle = '#8ff5d2'; g.font = face(112); g.fillText(title, w / 2, 126, w - 90)
    lines.forEach((text, i) => { g.fillStyle = i === 3 ? '#ff9ab0' : '#fff'; g.font = face(i === 3 ? 50 : 40); g.fillText(text, w / 2, 250 + i * 76, w - 90) })
  })
}

// -- Frame -------------------------------------------------------------------
const pose = new Three.Object3D(), tone = new Three.Color(), white = new Three.Color(0xffffff)
const tones = [0xeaf4ff, 0xd3e6ff, 0xf2e6ff].map(hex => new Three.Color(hex)), alarm = new Three.Color(0xff8fa8)
let then

function update(dt) {
  game.clock += dt
  game.pause -= dt
  if (game.phase === 'counting' && game.pause <= 0) game.phase = 'playing'
  if (game.phase === 'between' && game.pause <= 0) {
    if (game.yours >= TARGET || game.theirs >= TARGET) { game.phase = game.yours >= TARGET ? 'won' : 'lost'; game.pause = 0.8 } else { game.round++; line() }
  }
  if (game.phase === 'playing' || game.phase === 'between') {
    game.time += dt
    melt(dt)
    const has = (...codes) => codes.some(code => keyState.has(code)) ? 1 : 0
    const x = has('KeyD', 'ArrowRight') - has('KeyA', 'ArrowLeft'), z = has('KeyS', 'ArrowDown') - has('KeyW', 'ArrowUp'), size = Math.hypot(x, z) || 1
    you.want.x = x / size
    you.want.z = z / size
    for (const p of cast) {
      if (p !== you && !p.out) think(p, dt)
      glide(p, dt)
      if (p.out && !p.splashed && p.y < -0.9) {
        p.splashed = true
        for (let i = 0; i < 14; i++) {
          const drop = drops[nextDrop++ % drops.length]
          drop.at.set(p.x, -0.9, p.z)
          drop.v.set((Math.random() - 0.5) * 4, 3 + Math.random() * 4, (Math.random() - 0.5) * 4)
        }
      }
    }
    collide()
    if (game.phase === 'playing') {
      if (you.out) settle(false)
      else if (cast.every(p => p === you || p.out)) settle(true)
    }
  }
}

function draw(dt) {
  skyTime.value = game.clock
  cells.forEach((cell, i) => {
    const shake = cell.state === 'cracking' ? Math.sin(game.clock * 50 + i) * 0.035 : 0
    pose.position.set(cell.x + shake, cell.y, cell.z)
    pose.rotation.set(cell.y * 0.1, 0, cell.y * 0.14)
    pose.updateMatrix()
    floe.setMatrixAt(i, pose.matrix)
    tone.copy(tones[(cell.q - cell.r + 30) % 3])
    if (cell.state === 'cracking') tone.lerp(alarm, 0.55 + Math.sin(game.clock * 14) * 0.35)
    floe.setColorAt(i, tone)
  })
  floe.instanceMatrix.needsUpdate = floe.instanceColor.needsUpdate = true
  for (const p of cast) {
    const speed = Math.hypot(p.vx, p.vz), waddle = game.phase === 'ready' ? game.clock * 5 + p.i : game.clock * 13 + p.i
    p.root.position.set(p.x, p.y, p.z)
    p.root.rotation.y = p.yaw
    const flat = p.slide > 0 ? 1.25 : 0
    p.lean.rotation.x += (-flat - p.lean.rotation.x) * Math.min(1, dt * 14)
    p.lean.position.y += ((p.slide > 0 ? 0.42 : 0) - p.lean.position.y) * Math.min(1, dt * 14)
    p.lean.rotation.z = p.slide > 0 ? 0 : Math.sin(waddle) * Math.min(0.16, 0.03 + speed * 0.05)
    p.flippers.forEach((wing, i) => { wing.rotation.z = (i ? 1 : -1) * (p.slide > 0 ? 1.4 : 0.25 + Math.abs(Math.sin(waddle)) * (p.out ? 1.6 : 0.35)) })
    p.shade.visible = !p.out
    p.shade.position.set(p.x, 0.015, p.z)
    p.root.visible = p.y > -4
  }
  halo.visible = !you.out
  halo.position.set(you.x, 0.025, you.z)
  halo.scale.setScalar(you.rest > 0 ? 0.8 : 1 + Math.sin(game.clock * 6) * 0.05)
  halo.material.color.set(you.rest > 0 ? 0x7f8fc0 : 0xff4f5e)
  drops.forEach((drop, i) => {
    drop.v.y -= 11 * dt
    drop.at.addScaledVector(drop.v, dt)
    pose.position.copy(drop.at)
    pose.rotation.set(0, 0, 0)
    pose.updateMatrix()
    splash.setMatrixAt(i, pose.matrix)
  })
  splash.instanceMatrix.needsUpdate = true
  const snow = flakes.geometry.attributes.position
  for (let i = 0; i < snow.count; i++) {
    const y = snow.getY(i) - dt * (0.6 + i % 5 * 0.12)
    snow.setY(i, y < -1 ? 15 : y)
  }
  snow.needsUpdate = true
  writeSigns()
}

function onResize() {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setSize(window.innerWidth, window.innerHeight, false)
  camera.aspect = window.innerWidth / window.innerHeight
  camera.updateProjectionMatrix()
}
window.addEventListener('resize', onResize)
onResize()
line()
game.phase = 'ready'

function render(timestamp) {
  const dt = Math.min((timestamp - (then ?? timestamp)) / 1000, 0.05)
  then = timestamp
  update(dt)
  draw(dt)
  renderer.render(scene, camera)
}
renderer.setAnimationLoop(render)
