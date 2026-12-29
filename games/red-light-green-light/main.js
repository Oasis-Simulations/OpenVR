import * as THREE from 'three'
import { enterXR, supports } from '../../src/xr.ts'
import skyUrl from './assets/sky.webp'
import turfUrl from './assets/turf.webp'
import firUrl from './assets/woodland.webp'
import masonryUrl from './assets/masonry.webp'
import facesUrl from './assets/faces.webp'
import { Race, SPEED, clamp, elevation } from './race.js'
import { makeCrowd } from './crowd.js'
import { arena } from './arena.js'
import { createInput } from './input.js'
import { createHud, resultVisible } from './hud.js'
import { createSound } from './sound.js'
import { firstPersonArms } from './arms.js'
import { gunfire } from './effects.js'

const canvas = document.querySelector('#field')
const loading = document.querySelector('#load')

async function game() {
  // Ask for hardware acceleration first. Keep WebGL usable without it by
  // scaling the 3D buffer and geometry independently of the HTML controls.
  const context = canvas.getContext('webgl2', {
    alpha: false,
    antialias: true,
    powerPreference: 'high-performance',
    failIfMajorPerformanceCaveat: true,
  })
  const compact = !context
  const renderer = new THREE.WebGLRenderer({
    canvas,
    context,
    antialias: !compact,
    alpha: false,
    powerPreference: 'high-performance',
  })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  const camera = new THREE.PerspectiveCamera(66, 1, 0.045, 440)
  const scene = new THREE.Scene()
  const rig = new THREE.Group()
  rig.add(camera)
  scene.add(rig)
  const loader = new THREE.TextureLoader()
  const [sky, faces, turf, fir, masonry] = await Promise.all([
    loader.loadAsync(skyUrl),
    loader.loadAsync(facesUrl),
    loader.loadAsync(turfUrl),
    loader.loadAsync(firUrl),
    loader.loadAsync(masonryUrl),
    document.fonts.load('700 42px "Barlow Condensed"'),
    document.fonts.load('600 16px Barlow'),
  ])
  sky.colorSpace = faces.colorSpace = fir.colorSpace = THREE.SRGBColorSpace
  masonry.wrapS = masonry.wrapT = THREE.RepeatWrapping
  masonry.anisotropy = 4
  faces.flipY = false
  const updateArena = arena(scene, { sky, turf, fir, masonry }, compact)
  const crowd = makeCrowd(scene, faces, compact)
  const arms = firstPersonArms(crowd.body, rig)
  const effects = gunfire(scene)
  const sound = createSound()
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const mobile = matchMedia('(pointer:coarse)')
  const xr = renderer.xr
  xr.setFramebufferScaleFactor(0.86)
  let race = new Race()
  let yaw = 0,
    pitch = -0.055,
    previous,
    time = 0,
    holding = false,
    align = true,
    entering = false
  const localHead = new THREE.Euler(0, 0, 0, 'YXZ')
  const orientation = new THREE.Quaternion()
  const origin = new THREE.Vector3()
  const offset = new THREE.Vector3()
  const eye = new THREE.Vector3()

  function resize() {
    if (xr.isPresenting) return
    const { clientWidth: w, clientHeight: h } = canvas
    camera.aspect = w / Math.max(1, h)
    camera.fov = clamp(66 / Math.pow(camera.aspect / 1.5, 0.17), 62, 87)
    camera.updateProjectionMatrix()
    const cap = compact ? Math.sqrt(165000 / Math.max(1, w * h)) : mobile.matches ? 1.4 : 1.65
    renderer.setPixelRatio(Math.min(devicePixelRatio, cap))
    renderer.setSize(w, h, false)
  }
  resize()
  window.addEventListener('resize', resize)
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.code !== 'KeyM') sound.enable()
    },
    { once: true },
  )
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (!e.target.closest('#mute')) sound.enable()
    },
    { once: true },
  )
  function clear() {
    input.clear()
    holding = false
    sound.hush()
    previous = undefined
  }
  function pause() {
    if (race.over) return
    clear()
    race.paused = !race.paused
  }
  function suspend() {
    if (!entering && race.active && !race.paused) pause()
  }
  function restart() {
    if (!race.paused && !resultVisible(race, reduced.matches)) return
    clear()
    effects.clear()
    race = new Race()
    yaw = 0
    pitch = -0.055
    align = true
  }
  function confirm() {
    sound.enable()
    if (race.paused) pause()
    else if (race.over) restart()
    else race.begin()
  }
  function movement() {
    // A tap can begin and end between animation frames.
    if (!race.paused && race.phase === 'red') race.signal('shot')
  }
  async function enter() {
    if (entering || xr.isPresenting) return
    entering = true
    sound.enable()
    clear()
    if (race.active) race.paused = true
    try {
      const session = await enterXR(renderer)
      align = true
      session.addEventListener('visibilitychange', () => {
        if (session.visibilityState !== 'visible') suspend()
      })
      session.addEventListener('inputsourceschange', (e) => {
        if ([...e.removed].some((s) => s.handedness === 'left')) suspend()
      })
    } catch (error) {
      hud.notice('Could not enter VR. ' + error.message)
    } finally {
      entering = false
    }
  }
  const actions = {
    pause,
    suspend,
    restart,
    confirm,
    movement,
    enter,
    mute() {
      sound.toggle()
    },
    async fullscreen() {
      if (!document.fullscreenEnabled) return
      try {
        if (document.fullscreenElement) await document.exitFullscreen()
        else await document.documentElement.requestFullscreen()
      } catch {
        hud.notice('Fullscreen is unavailable in this window.')
      }
    },
    sprint(on) {
      holding = on
      if (on) movement()
    },
    xr: () => xr.isPresenting,
    isMenu: () => race.paused || race.over,
  }
  const hud = createHud(camera, actions)
  const input = createInput(canvas, actions)
  let lost = false,
    painted = false
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    lost = true
    painted = false
    suspend()
    clear()
    delete canvas.dataset.ready
    loading.querySelector('span').textContent = 'Restoring graphics…'
    loading.hidden = false
  })
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false
    previous = undefined
    resize()
  })
  supports('immersive-vr').then(hud.canEnter)
  xr.addEventListener('sessionend', () => {
    clear()
    suspend()
    rig.position.set(0, 0, 0)
    rig.rotation.set(0, 0, 0)
    pitch = -0.055
    resize()
  })

  function dispatch(event, viewYaw) {
    sound.cue(event, race, viewYaw)
    if (event.type === 'hit') effects.fire(event.runner)
    if (event.type === 'shot') {
      effects.fire(race.player, true)
      input.rumble(0.9, 285)
    }
    if (event.type === 'warning') input.rumble(0.42, 195)
    if (event.type === 'green') input.rumble(0.19, 80)
    if (race.over) holding = false
  }

  function desktopView() {
    const p = race.player
    const fall = race.phase === 'shot' && !reduced.matches ? clamp(race.phaseTime / 0.77, 0, 1) : 0
    const running = reduced.matches ? 0 : p.speed / SPEED
    const bob = Math.sin(p.steps * Math.PI * 4) * 0.026 * running
    const height = 1.64 + bob - fall * fall * 1.28
    const shake = fall > 0 ? 0.042 * Math.sin(fall * 26) * (1 - fall) ** 4 : 0
    camera.position.set(p.x + shake, height + elevation(p.s), -p.s)
    camera.rotation.set(pitch + shake - 0.12 * fall, yaw, -fall * 0.67, 'YXZ')
  }

  function immersiveView() {
    // Rotate the playspace around the current head position during a snap,
    // preserving room-scale translation and the user's physical eye height.
    offset.copy(origin).applyAxisAngle(THREE.Object3D.DEFAULT_UP, yaw)
    rig.rotation.y = yaw
    rig.position.set(race.player.x - offset.x, elevation(race.player.s), -race.player.s - offset.z)
  }

  renderer.setAnimationLoop((ms, frame) => {
    if (lost) return
    const dt = previous === undefined ? 0 : clamp((ms - previous) / 1000, 0, compact ? 0.25 : 0.1)
    previous = ms
    const session = frame?.session
    const ref = xr.getReferenceSpace()
    const pose = frame?.getViewerPose(ref)
    const command = input.sample(dt, session)
    if (pose) {
      localHead.setFromQuaternion(orientation.copy(pose.transform.orientation), 'YXZ')
      if (align) {
        yaw = -localHead.y
        origin.copy(pose.transform.position)
        origin.y = 0
        align = false
      }
    }
    if (!race.paused && !race.over && !entering) {
      if (pose && command.yaw) {
        const head = pose.transform.position
        offset
          .set(head.x - origin.x, 0, head.z - origin.z)
          .applyAxisAngle(THREE.Object3D.DEFAULT_UP, command.yaw)
        origin.set(head.x - offset.x, 0, head.z - offset.z)
      }
      yaw -= command.yaw
      pitch = clamp(pitch - command.pitch, -1.24, 1.24)
    }
    const viewYaw = yaw + (pose ? localHead.y : 0)
    if (loading.hidden) race.tick(dt, command.x, holding ? 1 : command.forward, viewYaw)
    for (const e of race.events) dispatch(e, viewYaw)
    race.events.length = 0
    if (!race.paused) time += dt
    const low = compact || mobile.matches || !!frame
    if (frame) {
      immersiveView()
      if (pose) eye.copy(pose.transform.position).applyQuaternion(rig.quaternion).add(rig.position)
    } else {
      desktopView()
      eye.copy(camera.position)
    }
    const fieldAngle = frame ? 1.2 : Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect)
    const halfFov = fieldAngle + Math.abs(frame ? localHead.x : pitch) * 0.9 + (race.over ? 0.6 : 0)
    renderer.shadowMap.enabled = !low
    updateArena(race, time, low)
    crowd.update(race, low, eye, viewYaw, halfFov, race.paused ? 0 : dt)
    arms(frame, ref, camera.aspect, reduced.matches)
    effects.update(race.paused ? 0 : dt)
    sound.update(race)
    hud.mute(sound.muted || sound.blocked)
    hud.update(race, !!frame, holding, reduced.matches)
    renderer.render(scene, camera)
    // Leave the loading cover up until a frame has made it to the display.
    if (!loading.hidden && !renderer.getContext().isContextLost()) {
      if (!painted) {
        painted = true
        return
      }
      loading.hidden = true
      canvas.dataset.ready = true
    }
  })
}

game().catch((error) => {
  console.error(error)
  loading.textContent = 'Unable to load the race. Open this file in a browser with WebGL 2 enabled.'
})
