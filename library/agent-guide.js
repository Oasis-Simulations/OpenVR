// Prompts and a starter game for people who build with a coding agent.
// Plain strings with no imports, so a page, a server or a build script can use them.

const rules = `Rules for a game that converts well
- Three.js with one WebGLRenderer, one Scene and one PerspectiveCamera, created once at the top level. Import it with: import * as THREE from 'three'
- Call renderer.render(scene, camera) once per frame, from renderer.setAnimationLoop. No postprocessing, orthographic camera, WebGPU or worker rendering.
- Do not write WebXR code. OpenVR adds Enter VR, the headset cameras and controller input.
- Keep game rules and state separate from rendering. Map desktop and headset inputs to the same actions. Advance the game once per frame, even with two eyes.
- In first person put the player at eye level inside the world. In third person keep the original framing and a stable view of the character or board. Use real depth. Label a flat panel as a viewer.
- One unit is one metre and the eyes are about 1.65 m up. Keep the horizon level and avoid camera shake or forced turns.
- Use keyboard and mouse events. Quest controllers send: left stick WASD, right trigger left mouse button, left trigger right mouse button, A Space, B KeyC, X KeyR, right grip KeyE, left grip ShiftLeft. In first person the right controller aims through mouse movement, so use pointer lock and movementX/movementY. In third person the right stick sends mouse movement.
- Players must be able to start, play and restart with only those inputs. No typing, hover or small click targets.
- HTML is invisible in the headset. Draw the score, goal, warnings and restart message inside the 3D scene, for example on a CanvasTexture sign. Make text large.
- Aim for a steady 72 frames per second in two views: few draw calls, shared geometry, no large shadows.
- Keep everything local. No CDN, remote fonts, trackers, sign-ins or keys. Make models, textures and sounds in code when you can.`

// Keep the same game requirements in both modes. Local projects only need a
// file, even when the user's agent has access to a hosted OpenVR server.
function makePrompts(host) {
  const local = host === null
  const deliver = local ? `Deliver
Give me a downloadable game file to drop into my local OpenVR window. For a single page, if you cannot attach files, print the complete HTML in one code block for me to save as game.html. Do not upload, publish or send the game to a remote service. Never ask for passwords or keys.
Tell me whether to choose First person or Third person, and the units per metre if it is not 1. Say what you tested and what still needs a headset check.` : `Deliver
1. If the game fits in one HTML file up to 64 KiB with no remote scripts and you have openvr_prepare_game, tell me it sends the game's code to ${host} and ask before you call it. If I agree, give me the returned link. Anyone with that link can read the code for up to 30 minutes. I will review, convert and decide whether to publish.
2. Otherwise give me a real downloadable file. If you cannot attach files, print the complete HTML in one code block and tell me to save it as game.html. I will drop it at https://${host}/#port
Tell me whether to choose First person or Third person there, and the units per metre if it is not 1. Never assume a tool, repository or account exists. Never ask for passwords or keys, and never upload or publish anything without my consent. Say plainly what you tested and what you did not. A headset check is still needed.`
  const starterHint = local
    ? 'Use the attached OpenVR starter HTML if I supplied it. Otherwise the rules below are enough.'
    : `Start from the openvr_starter tool if it is available, or from https://${host}/openvr-starter.html if you can open links. More detail is at https://${host}/llms.txt. If you can reach neither, the rules below are enough.`
  return {
    build: `Build me an original Three.js game that I can play on a Meta Quest through OpenVR.

If I have not described a game, ask me for the idea in one short question, then wait. Use original names, characters, art and sound. Do not copy an existing game's protected content.

${starterHint}

Make one complete HTML file with its script in <script type="module">. The bare import 'three' is correct: OpenVR supplies a local copy and the import map, so the file may not run alone from disk. Finish the game: a clear goal, a fun core action, rising difficulty, feedback for every action, an ending and a quick restart. No placeholders.

${rules}

${deliver}`,

    port: `Adapt my existing game for standalone Meta Quest through OpenVR.

If I have not attached the game, ask me for its files or finished web build, then wait. Confirm that I made it or have permission to change it. A link to a play page is not permission, and do not extract a game from someone else's site.

${local ? '' : `Read https://${host}/llms.txt if you can open links. `}Identify the engine, camera, rules and controls. Keep an untouched original. Only compatible Three.js builds convert automatically. Choose the smallest faithful change.

- For compatible Three.js, reuse the scene, renderer and camera. Keep the game's version unless an upgrade is necessary.
- For 2D games, reuse the simulation. Map sprites, tiles or canvas shapes to objects in a layered 3D scene. Keep collisions, timing, coordinates and the play area intact. Use a third-person view for a board or side view.
- For another engine, work from authorized source or an export. Reuse logic and assets in a Three.js web build where feasible. If a native plugin, missing source or a rewrite is needed, explain what's missing and ask before changing scope. A binary or screen recording alone cannot supply the game.

Preserve mechanics, levels, balance, art, saves, credits and licences. Compare the same play sequence on desktop and in VR, including scoring, losing and restarting where applicable. List changes and untested behavior. Never substitute a different game or claim a flat screen is an immersive port.

${rules}

Package
- A game that needs nothing but Three.js can be one HTML file.
- A game with assets, several scripts, add-ons or other dependencies must be a finished ZIP. Run its build, put index.html at the root, include every file it loads with relative paths, and leave out source maps, node_modules and secrets.${local ? '' : ` Drop that ZIP at https://${host}/#port. The openvr_prepare_game tool does not take ZIPs.`}

${deliver}`,
  }
}

export const hostedPrompts = host => makePrompts(host)
export const prompts = hostedPrompts(typeof __OPENVR_HOST__ === 'undefined' ? 'openvr.dev' : __OPENVR_HOST__)
export const localPrompts = makePrompts(null)

// Only fixed instructions go to the clipboard. A game's title, code, file paths
// and the converter's diagnostic text are all untrusted.
export function portHint({ code, engine }) {
  if (code === 'no-three') {
    if (['2D canvas', 'Phaser', 'PixiJS', 'p5.js', 'Construct'].includes(engine)) {
      return 'Keep the 2D gameplay and give the board, characters and scenery depth in a Three.js view.'
    }
    if (engine === 'Unity' || engine === 'Godot') {
      return 'Start from the editable project. Check which game rules and assets can carry over to a Three.js web build.'
    }
    return 'Check the original engine and adapt the rendering to Three.js while preserving gameplay.'
  }
  if (code === 'orthographic-camera') return 'Add a perspective view that keeps the original play area visible and leaves collision rules unchanged.'
  if (code === 'webgpu') return 'Check that the materials and effects work with a Three.js WebGLRenderer.'
  if (['worker-renderer', 'no-frame-loop', 'no-render-call', 'old-three', 'ambiguous'].includes(code)) {
    return 'Expose the main Three.js scene and camera in one page render loop. Preserve the timing of the game.'
  }
}

/** A complete original game in one file. Drop it on openvr.dev as it is, or build on it. */
export const starter = `<!doctype html>
<!--
MIT License

Copyright (c) 2026 Oasis Simulations

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
-->
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Lantern Keeper</title>
<style>html, body { margin: 0; height: 100%; overflow: hidden; background: #101a33 } canvas { display: block }
/* A desktop crosshair. The headset draws its own. */
body::after { content: ''; position: fixed; left: 50%; top: 50%; width: 6px; height: 6px; margin: -4px; border: 1px solid #101a33; border-radius: 50%; background: #fff; pointer-events: none }</style>
</head>
<body>
<script type="module">
// Lantern Keeper. Throw embers to keep nine lanterns burning. Three go out and the night wins.
// WASD move, mouse aim, click throw, Space jump, Shift run. OpenVR maps Quest controllers to these.
import * as THREE from 'three'

const renderer = new THREE.WebGLRenderer({ antialias: true })
const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 200)
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.setSize(innerWidth, innerHeight)
document.body.append(renderer.domElement)
scene.background = new THREE.Color(0x101a33)
scene.fog = new THREE.Fog(0x101a33, 25, 90)
camera.rotation.order = 'YXZ'

// World: one unit is one metre.
const EYE = 1.65, EDGE = 14
const mesh = (geometry, material, x, y, z, parent = scene) => {
  const item = new THREE.Mesh(geometry, material)
  item.position.set(x, y, z)
  parent.add(item)
  return item
}
const matte = color => new THREE.MeshLambertMaterial({ color, flatShading: true })
const glow = color => new THREE.MeshBasicMaterial({ color })
scene.add(new THREE.HemisphereLight(0x9db8ff, 0x24361f, 2))
const moonlight = new THREE.DirectionalLight(0xcfdcff, 1.6)
moonlight.position.set(-20, 30, -30)
scene.add(moonlight)
mesh(new THREE.CylinderGeometry(EDGE + 1, EDGE - 3, 4, 40), matte(0x3f6b45), 0, -2, 0)
const moon = mesh(new THREE.SphereGeometry(5, 24, 16), new THREE.MeshBasicMaterial({ color: 0xfff3cf, fog: false }), -30, 34, -70)
const stars = new Float32Array(900)
for (let i = 0; i < 300; i++) {
  new THREE.Vector3().randomDirection().multiplyScalar(120).toArray(stars, i * 3)
  stars[i * 3 + 1] = Math.abs(stars[i * 3 + 1])
}
const sky = new THREE.BufferGeometry()
sky.setAttribute('position', new THREE.BufferAttribute(stars, 3))
scene.add(new THREE.Points(sky, new THREE.PointsMaterial({ color: 0xffffff, size: 0.5, fog: false })))

// Lanterns shrink and redden as their fuel runs out.
const post = new THREE.CylinderGeometry(0.07, 0.1, 1, 6), lamp = new THREE.IcosahedronGeometry(0.42, 1)
const cap = new THREE.ConeGeometry(0.55, 0.35, 6), wood = matte(0x94694c), roof = matte(0x7484b8)
const fresh = new THREE.Color(0xffd36b), dying = new THREE.Color(0xff3b1f), dark = new THREE.Color(0x26304a)
const lanterns = Array.from({ length: 9 }, (_, i) => {
  const angle = i / 9 * Math.PI * 2, far = 8 + i % 3 * 2, high = 2 + i * 5 % 3 * 0.7
  const x = Math.sin(angle) * far, z = -Math.cos(angle) * far
  mesh(post, wood, x, high / 2, z).scale.y = high
  mesh(cap, roof, x, high + 0.95, z)
  return { orb: mesh(lamp, glow(0xffd36b), x, high + 0.4, z), fuel: 1, out: false }
})

// Text lives in the scene because HTML is not visible in a headset.
const board = document.createElement('canvas'), ink = board.getContext('2d')
board.width = 1024
board.height = 512
const print = new THREE.CanvasTexture(board)
print.colorSpace = THREE.SRGBColorSpace
const sign = mesh(new THREE.PlaneGeometry(8, 4), new THREE.MeshBasicMaterial({ map: print, fog: false }), 0, 5.6, 0)
mesh(post, wood, 0, 1.8, 0).scale.set(1.5, 3.6, 1.5)
let shown = ''
function write(title, line, hint) {
  if (shown === title + line + hint) return
  shown = title + line + hint
  ink.fillStyle = '#16213f'
  ink.fillRect(0, 0, 1024, 512)
  ink.textAlign = 'center'
  ink.fillStyle = '#ffd36b'
  ink.font = 'bold 120px system-ui, sans-serif'
  ink.fillText(title, 512, 175, 960)
  ink.fillStyle = '#ffffff'
  ink.font = '68px system-ui, sans-serif'
  ink.fillText(line, 512, 300, 960)
  ink.font = '50px system-ui, sans-serif'
  ink.fillText(hint, 512, 420, 960)
  print.needsUpdate = true
}

// Embers and sparks are reused so nothing is created while playing.
const pool = (count, size, color) => Array.from({ length: count }, () => {
  const item = mesh(new THREE.IcosahedronGeometry(size, 0), glow(color), 0, 0, 0)
  item.visible = false
  return { item, speed: new THREE.Vector3(), life: 0 }
})
const embers = pool(16, 0.13, 0xffa53b), sparks = pool(60, 0.07, 0xffe9a8)
const launch = (list, from) => {
  const shot = list.find(entry => entry.life <= 0) ?? list[0]
  shot.item.position.copy(from)
  shot.item.visible = true
  return shot
}
function burst(at, count) {
  for (let i = 0; i < count; i++) {
    const spark = launch(sparks, at)
    spark.speed.randomDirection().multiplyScalar(2 + Math.random() * 3)
    spark.life = 0.5 + Math.random() * 0.4
  }
}
let audio
function beep(from, to, seconds) {
  if (!audio) return
  const tone = audio.createOscillator(), volume = audio.createGain(), now = audio.currentTime
  tone.type = 'triangle'
  tone.frequency.setValueAtTime(from, now)
  tone.frequency.exponentialRampToValueAtTime(to, now + seconds)
  volume.gain.setValueAtTime(0.12, now)
  volume.gain.exponentialRampToValueAtTime(0.001, now + seconds)
  tone.connect(volume).connect(audio.destination)
  tone.start()
  tone.stop(now + seconds)
}

// Controls.
const keys = new Set(), canvas = renderer.domElement
let yaw = 0, pitch = 0, throwing = false
function press() {
  audio ??= new AudioContext()
  audio.resume()
  if (state !== 'play' && clock > ready) begin()
}
canvas.addEventListener('mousedown', event => {
  if (event.button) return
  if (document.pointerLockElement !== canvas) canvas.requestPointerLock?.()?.catch?.(() => {})
  throwing = true
  press()
})
addEventListener('mouseup', event => { if (!event.button) throwing = false })
addEventListener('mousemove', event => {
  if (document.pointerLockElement !== canvas && !event.buttons) return
  yaw -= event.movementX * 0.0022
  pitch = Math.max(-1.4, Math.min(1.4, pitch - event.movementY * 0.0022))
})
addEventListener('keydown', event => {
  if (event.code === 'Space') { event.preventDefault(); if (!event.repeat) press() }
  keys.add(event.code)
})
addEventListener('keyup', event => keys.delete(event.code))
addEventListener('blur', () => { keys.clear(); throwing = false })
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
})

// Rules.
const player = new THREE.Vector3(0, 0, 12), aim = new THREE.Vector3()
let state = 'title', clock = 0, ready = 0, night = 0, score = 0, best = 0, lost = 0, rise = 0, wait = 0
function begin() {
  state = 'play'
  night = score = lost = 0
  wait = 0.3
  lanterns.forEach((lantern, i) => { lantern.fuel = 0.55 + i * 4 % 9 / 20; lantern.out = false })
  beep(330, 660, 0.3)
}
function relight(lantern) {
  // Leaving it late is risky and worth more.
  score += 10 + Math.round((1 - lantern.fuel) * 40)
  lantern.fuel = 1
  burst(lantern.orb.position, 14)
  beep(520, 1040, 0.18)
}
function update(dt) {
  clock += dt
  const side = keys.has('KeyD') - keys.has('KeyA'), ahead = keys.has('KeyW') - keys.has('KeyS')
  const pace = (keys.has('ShiftLeft') ? 7.5 : 4.5) * dt / (Math.hypot(side, ahead) || 1)
  player.x += (side * Math.cos(yaw) - ahead * Math.sin(yaw)) * pace
  player.z -= (side * Math.sin(yaw) + ahead * Math.cos(yaw)) * pace
  const reach = Math.hypot(player.x, player.z)
  if (reach > EDGE) { player.x *= EDGE / reach; player.z *= EDGE / reach }
  if (keys.has('Space') && player.y === 0) rise = 5
  rise -= 12 * dt
  player.y = Math.max(0, player.y + rise * dt)
  if (player.y === 0) rise = 0
  camera.position.set(player.x, player.y + EYE, player.z)
  camera.rotation.set(pitch, yaw, 0)

  wait -= dt
  if (state === 'play') {
    night += dt
    for (const lantern of lanterns) {
      if (lantern.out) continue
      lantern.fuel -= dt * (0.028 + night * 0.0005)
      if (lantern.fuel > 0) continue
      lantern.out = true
      lost++
      burst(lantern.orb.position, 8)
      beep(220, 70, 0.6)
      if (lost < 3) continue
      state = 'over'
      ready = clock + 1.2
      best = Math.max(best, score)
      break
    }
    if (throwing && wait <= 0) {
      wait = 0.28
      camera.getWorldDirection(aim)
      const ember = launch(embers, camera.position)
      ember.item.position.addScaledVector(aim, 0.5)
      ember.speed.copy(aim).multiplyScalar(18)
      ember.speed.y += 1.5
      ember.life = 2.5
      beep(300, 180, 0.08)
    }
  }
  for (const list of [embers, sparks]) {
    for (const shot of list) {
      if (shot.life <= 0) continue
      shot.life -= dt
      shot.speed.y -= 7 * dt
      shot.item.position.addScaledVector(shot.speed, dt)
      if (list === embers) {
        const hit = lanterns.find(lantern => !lantern.out && lantern.orb.position.distanceTo(shot.item.position) < 0.8)
        if (hit && state === 'play') relight(hit)
        if (hit || shot.item.position.y < 0) shot.life = 0
      }
      shot.item.visible = shot.life > 0
    }
  }
}
function draw() {
  for (const { orb, fuel, out } of lanterns) {
    orb.material.color.copy(out ? dark : dying).lerp(fresh, out ? 0 : Math.max(0, fuel))
    // Lanterns about to go out pulse.
    orb.scale.setScalar(out ? 0.4 : 0.55 + fuel * 0.45 + (fuel < 0.3 ? Math.sin(clock * 14) * 0.12 : 0))
  }
  moon.material.color.setRGB(1, 0.92 - lost * 0.24, 0.78 - lost * 0.24)
  sign.rotation.y = Math.atan2(camera.position.x - sign.position.x, camera.position.z - sign.position.z)
  if (state === 'title') write('LANTERN KEEPER', 'Throw embers. Keep the lanterns lit.', 'Click or pull the right trigger to start')
  if (state === 'play') write(String(score), Math.floor(night) + ' seconds', lost ? 'Lanterns lost: ' + lost + ' of 3' : 'Late saves score more')
  if (state === 'over') write('THE NIGHT WINS', 'Score ' + score + '   Best ' + best, 'Click or pull the right trigger to retry')
}

let last
renderer.setAnimationLoop(now => {
  let time = Math.min(0.1, (now - (last ?? now)) / 1000)
  last = now
  for (; time > 0; time -= 0.02) update(Math.min(time, 0.02))
  draw()
  renderer.render(scene, camera)
})
</script>
</body>
</html>
`
