import * as THREE from 'three'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'
import skyImage from './assets/sky.webp'
import lightProbe from './assets/light.hdr'

// Measured from the unclipped Poly Haven panorama. The sun was cut out
// of the lighting probe, and this lamp puts the same energy back.
export const SUN = {
  direction: new THREE.Vector3(-0.3578, 0.7025, 0.6152),
  irradiance: [5.786, 5.692, 5.32],
}
const SKY_FLOOR = -15

export const headset = /OculusBrowser|Quest|Pico|VisionOS|Android XR/i.test(navigator.userAgent)
export const handheld = headset || /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)

export function loadTexture(url, { srgb = false, repeat = false, anisotropy = 1, flipY = true } = {}) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => {
      const t = new THREE.Texture(image)
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
      if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping
      t.anisotropy = anisotropy
      t.flipY = flipY
      t.needsUpdate = true
      resolve(t)
    }
    image.onerror = () => reject(Error('A park texture failed to decode.'))
    image.src = url
  })
}

function dome(texture) {
  // Directions use the same equirectangular mapping as the lighting
  // probe, so reflections line up with what is visible.
  const cols = 96,
    rows = 40,
    radius = 600
  const position = [],
    uv = [],
    index = []
  for (let j = 0; j <= rows; j++) {
    const el = ((90 - (j / rows) * (90 - SKY_FLOOR)) * Math.PI) / 180
    for (let i = 0; i <= cols; i++) {
      const az = (i / cols - 0.5) * Math.PI * 2
      position.push(Math.cos(el) * Math.cos(az) * radius, Math.sin(el) * radius, Math.cos(el) * Math.sin(az) * radius)
      uv.push(i / cols, 1 - j / rows)
    }
  }
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i,
        b = a + cols + 1
      index.push(a, a + 1, b, b, a + 1, b + 1)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(index)
  const mesh = new THREE.Mesh(
    g,
    new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide, toneMapped: false, depthWrite: false, fog: false }),
  )
  mesh.renderOrder = -10
  mesh.frustumCulled = false
  mesh.matrixAutoUpdate = false
  return mesh
}

export async function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.toneMappingExposure = 1
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.setPixelRatio(Math.min(devicePixelRatio, handheld ? 1.5 : 2))
  // A steady frame rate matters more to a shooting stroke than sharpness.
  renderer.xr.setFramebufferScaleFactor(headset ? 1 : 1.15)
  const anisotropy = Math.min(handheld ? 8 : 16, renderer.capabilities.getMaxAnisotropy())

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(58, 1, 0.05, 900)
  // The rig carries the head through the park. In a headset the camera
  // moves inside it with the player's own steps.
  const player = new THREE.Group()
  player.add(camera)
  scene.add(player)

  const sky = await loadTexture(skyImage, { srgb: true })
  sky.wrapS = THREE.RepeatWrapping
  sky.generateMipmaps = false
  sky.minFilter = THREE.LinearFilter
  scene.add(dome(sky))

  const probe = new HDRLoader().parse(lightProbe.buffer.slice(lightProbe.byteOffset, lightProbe.byteOffset + lightProbe.byteLength))
  const equirect = new THREE.DataTexture(probe.data, probe.width, probe.height, THREE.RGBAFormat, probe.type)
  equirect.mapping = THREE.EquirectangularReflectionMapping
  equirect.colorSpace = THREE.LinearSRGBColorSpace
  equirect.minFilter = equirect.magFilter = THREE.LinearFilter
  equirect.flipY = true
  equirect.needsUpdate = true
  const pmrem = new THREE.PMREMGenerator(renderer)
  scene.environment = pmrem.fromEquirectangular(equirect).texture
  equirect.dispose()
  pmrem.dispose()

  const peak = Math.max(...SUN.irradiance)
  const sun = new THREE.DirectionalLight(new THREE.Color(...SUN.irradiance.map((c) => c / peak)), peak)
  const focus = new THREE.Vector3(0, 0, 5.4)
  sun.position.copy(SUN.direction).multiplyScalar(60).add(focus)
  sun.target.position.copy(focus)
  sun.castShadow = true
  const size = handheld ? 2048 : 4096
  sun.shadow.mapSize.set(size, size)
  const cam = sun.shadow.camera
  cam.left = -15
  cam.right = 15
  cam.top = 16
  cam.bottom = -16
  cam.near = 20
  cam.far = 110
  sun.shadow.bias = -0.00025
  sun.shadow.normalBias = 0.02
  sun.shadow.radius = 2.2
  scene.add(sun, sun.target)

  function resize() {
    if (renderer.xr.isPresenting) return
    const w = canvas.clientWidth || innerWidth,
      h = canvas.clientHeight || innerHeight
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  addEventListener('resize', resize)
  resize()
  return { renderer, scene, camera, player, sun, anisotropy, resize }
}
