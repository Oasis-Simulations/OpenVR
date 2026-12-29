// An existing Three.js scene keeps its renderer, interaction and model.
// This example imports the local source. For an installed module see docs/porting.md.
import * as THREE from 'three'
import { enterXR, supports } from '../src/index.ts'

const canvas = document.querySelector('canvas')
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
const camera = new THREE.PerspectiveCamera(48, 1, 0.02, 30)
const scene = new THREE.Scene()
scene.background = new THREE.Color('#0d192d')
scene.fog = new THREE.Fog(0x0d192d, 2.5, 7)
scene.add(new THREE.GridHelper(14, 56, 0x355781, 0x203654))
scene.add(new THREE.HemisphereLight(0xcceeff, 0x475574, 2.1))
const light = new THREE.DirectionalLight(0xfff4df, 3.2)
light.position.set(1, 2, 1)
scene.add(light)
const model = new THREE.Group()
model.position.set(0, 1.45, -1.3)
scene.add(model)

function part(geometry, color, z = 0, parent = model) {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, metalness: 0.36, roughness: 0.42 }))
  mesh.position.z = z
  parent.add(mesh)
  return mesh
}
function disk(radius, depth, z, color, parent) {
  const mesh = part(new THREE.CylinderGeometry(radius, radius, depth, 64), color, z, parent)
  mesh.rotation.x = Math.PI / 2
  return mesh
}

const navy = 0x243958, blue = 0x386de7, silver = 0xa2bdd4, mint = 0x54efcd
disk(0.376, 0.14, -0.09, navy)
disk(0.329, 0.01, -0.015, 0x0d1825)
part(new THREE.TorusGeometry(0.35, 0.029, 16, 80), silver)
part(new THREE.TorusGeometry(0.35, 0.012, 16, 80), blue, 0.027)
part(new THREE.BoxGeometry(0.16, 1.22, 0.12), navy, -0.12).position.y = -0.81
part(new THREE.BoxGeometry(0.8, 0.08, 0.48), blue, -0.12).position.y = -1.41
const rotor = new THREE.Group()
model.add(rotor)
const blade = new THREE.Shape()
blade.moveTo(-0.04, 0)
blade.bezierCurveTo(-0.09, 0.16, -0.055, 0.23, 0.075, 0.293)
blade.bezierCurveTo(0.12, 0.31, 0.16, 0.226, 0.119, 0.17)
blade.lineTo(0.045, 0)
blade.closePath()
const geometry = new THREE.ExtrudeGeometry(blade, { depth: 0.016, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2 })
for (let i = 0; i < 7; i++) {
  const vane = part(geometry, i ? blue : mint, 0.03, rotor)
  vane.rotation.order = 'ZYX'
  vane.rotation.z = i * Math.PI * 2 / 7
  vane.rotation.y = 0.23
}
disk(0.093, 0.09, 0.052, silver, rotor)
disk(0.078, 0.018, 0.104, navy, rotor)
const lamp = disk(0.027, 0.012, 0.12, mint, rotor)

// The browser button and both XR controllers invoke the same action.
const toggle = document.querySelector('#motor')
let running = true, speed = 0
function switchMotor() {
  running = !running
  toggle.textContent = running ? 'Stop fan' : 'Start fan'
  lamp.material.color.setHex(running ? mint : 0xf29d48)
}
toggle.onclick = switchMotor
canvas.onclick = switchMotor
for (let side = 0; side < 2; side++) {
  const ray = renderer.xr.getController(side)
  ray.addEventListener('selectstart', switchMotor)
  scene.add(ray)
}

function desktop() {
  renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio))
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false)
  camera.aspect = canvas.clientWidth / canvas.clientHeight
  camera.position.set(0.45, 1.68, Math.max(0.05, 1.05 / camera.aspect - 1.3))
  camera.lookAt(model.position)
  camera.updateProjectionMatrix()
}
desktop()
window.addEventListener('resize', () => { if (!renderer.xr.isPresenting) desktop() })
renderer.xr.addEventListener('sessionend', desktop)
const enter = document.querySelector('#enter')
supports('immersive-vr').then(ok => { enter.hidden = !ok })
enter.onclick = async () => {
  enter.disabled = true
  try { await enterXR(renderer) }
  catch (error) { document.querySelector('[role=alert]').textContent = error.message }
  finally { enter.disabled = false }
}

// Three switches the one loop between desktop and XR. Limit catch-up on resume.
let previous = 0
renderer.setAnimationLoop(ms => {
  const dt = Math.max(0, Math.min(0.05, (ms - previous) / 1000))
  previous = ms
  speed = THREE.MathUtils.damp(speed, running ? 3.8 : 0, 3, dt)
  rotor.rotation.z -= speed * dt
  renderer.render(scene, camera)
})
