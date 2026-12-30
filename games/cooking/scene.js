import { indexSurface } from './indexed.js'
import { fixedVisibility } from './culling.js'
import * as T from 'three'
import { half, group, loadSurfaceMaps, batch, metal } from './geometry.js'
import { applyLighting } from './baked.js'
import { makeRoom } from './room.js'
import { fixtures } from './fixtures.js'
import { plate, bowl, bottle, utensil, tray, skillet } from './equipment.js'
import { RIM_HEIGHT, RIM_RADIUS } from './eggs.js'
import { food } from './food.js'
import { stations, mounts, movable, tools, seasonings, wells } from './layout.js'

function daylight(scene, root, renderer) {
  scene.background = new T.Color(0xb7def6)
  const hemi = new T.HemisphereLight(0xe2efff, 0xffdbc3, 0.82)
  scene.add(hemi)
  const sun = new T.DirectionalLight(0xffebc1, 5.3)
  sun.position.set(-6, 2.36, 1.154).multiplyScalar(1.5)
  sun.castShadow = true
  const shadow = sun.shadow
  shadow.mapSize.set(2048, 2048)
  Object.assign(shadow.camera, { left: -5, right: 5, bottom: -4.2, top: 4.2, near: 0.1, far: 22 })
  shadow.bias = -0.00017
  shadow.normalBias = 0.003
  shadow.radius = 2
  scene.add(sun)
  const fill = new T.DirectionalLight(0xc9e7ff, 0.51)
  fill.position.set(1, 4, 3)
  scene.add(fill)
  const spots = []
  for (const a of [
    [0.02, 1.85, -2.59, 1.43, 1.83],
    [0.07, 2.31, -0.01, 1.28, 2.2],
    [3.02, 1.85, 0.473, 0.62, 1.75],
  ]) {
    const [x, y, z, i, distance] = a
    const spot = new T.PointLight(0xffdd96, i, distance, 1.65)
    spot.position.set(x, y, z)
    spots.push(spot)
    root.add(spot)
  }
  // Capture the room once in linear light for reflections in steel,
  // glass, glazed tiles and the copper pots. There is no live cube pass.
  const target = new T.WebGLCubeRenderTarget(256, {
    type: T.HalfFloatType,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  })
  const cube = new T.CubeCamera(0.05, 35, target)
  cube.position.set(0.12, 1.39, 0.03)
  const panels = group(scene)
  function softbox(x, y, z, w, h, r, g, b) {
    const m = new T.MeshBasicMaterial({ color: new T.Color(r, g, b), side: T.DoubleSide })
    const panel = new T.Mesh(new T.PlaneGeometry(w, h), m)
    panel.position.set(x, y, z)
    panel.lookAt(cube.position)
    panels.add(panel)
  }
  softbox(-2, 1.69, -0.3, 2.74, 1.42, 5.2, 6, 7)
  softbox(1.098, 2.198, 0.9, 1.77, 0.16, 4.97, 4.62, 3.62)
  softbox(0.745, 1.38, 1.72, 0.241, 1.39, 2.09, 2.37, 2.52)
  softbox(1.83, 1.387, -0.32, 0.33, 0.92, 3.2, 3.1, 3)
  softbox(-0.04, 1.49, 1.898, 0.33, 1.41, 2.6, 2.8, 3.18)
  softbox(-0.72, 1.741, -1.56, 0.713, 1.24, 3.52, 3.72, 4.12)
  cube.update(renderer, scene)
  scene.remove(panels)
  panels.children.forEach((m) => {
    m.geometry.dispose()
    m.material.dispose()
  })
  const pmrem = new T.PMREMGenerator(renderer)
  scene.environment = pmrem.fromCubemap(target.texture).texture
  scene.environmentIntensity = 0.53
  target.dispose()
  pmrem.dispose()
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true
}
export function makeModel(id, options = {}) {
  const obj = group()
  if (tools.includes(id)) utensil(obj, id)
  else if (seasonings.includes(id))
    bottle(obj, id === 'stoveSalt' ? 'salt' : id === 'stoveOil' ? 'oil' : id, 0, 0, 0)
  else if (id === 'sheet') tray(obj, 0, 0, 0, 0.514, 0.369, metal(), true)
  else if (id === 'plate') plate(obj, 0, 0, 0, 0.157, options.deep)
  else if (id === 'mix') bowl(obj, 0, 0, 0, RIM_RADIUS, RIM_HEIGHT, 0x619e92)
  else if (id === 'pot' || id === 'pan') skillet(obj, 0, 0, 0, id === 'pot', id === 'pot' ? 0 : -1.04)
  else obj.add(food(id, options))
  return batch(obj)
}
export function restPose(id, obj) {
  const { x, y, z } = mounts[id]
  obj.position.set(x, y, z)
  obj.rotation.set(0, 0, 0)
  if (id === 'knife') obj.rotation.set(0, 0.209, half, 'YXZ')
  if (id === 'whisk') obj.rotation.set(0.24, 0, 0.03)
  if (id === 'ladle') obj.rotation.set(0.14, 0.492, -0.09)
  if (id === 'spatula') obj.rotation.set(0.288, -0.195, 0.22)
  if (id === 'tongs') obj.rotation.set(0.219, 0.33, -0.175)
  if (id === 'spoon') obj.rotation.set(0.189, 0.11, 0.18)
  if (id === 'probe') obj.rotation.set(-half, 0, -half, 'XYZ')
}
export async function createScene(canvas) {
  await Promise.all([
    loadSurfaceMaps(),
    document.fonts.load('800 18px Manrope'),
    document.fonts.load('800 24px Fraunces'),
  ])
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  })
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.025
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(63, 1, 0.022, 42)
  const root = group(scene)
  const room = makeRoom(root)
  const controls = fixtures(root)
  applyLighting(root)
  const cull = fixedVisibility(root)
  const player = group(scene)
  player.add(camera)
  const items = {}
  for (const id of movable) {
    if (wells.includes(id)) continue
    const obj = makeModel(id, id === 'eggs' ? { n: 3 } : {})
    restPose(id, obj)
    items[id] = obj
    root.add(obj)
  }
  controls.water.visible = false
  controls.display('00:00', '#e3f5cb')
  controls.stove.temperature('OFF')
  controls.stove.countdown('00:00')
  root.traverse((o) => {
    if (o.isMesh) indexSurface(o.geometry)
  })
  daylight(scene, root, renderer)
  scene.onBeforeRender = cull
  const pose = { ...stations.prep }
  function updateCamera() {
    if (renderer.xr.isPresenting) return
    camera.position.set(pose.x, pose.eye, pose.z)
    camera.rotation.set(pose.pitch, pose.yaw, 0, 'YXZ')
    camera.updateMatrixWorld()
  }
  function resize() {
    if (renderer.xr.isPresenting) return
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    renderer.setPixelRatio(Math.min(1.75, devicePixelRatio, Math.sqrt(3100000 / (w * h))))
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.fov = Math.min(85, 63 + Math.max(0, 1.22 - camera.aspect) * 24)
    camera.updateProjectionMatrix()
  }
  window.addEventListener('resize', resize)
  resize()
  updateCamera()
  return { renderer, scene, root, room, camera, player, pose, controls, items, resize, updateCamera }
}
