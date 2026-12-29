import * as THREE from 'three'
import { makeStadium } from './stadium.js'
import { nightSky } from './sky.js'
import { makeWarehouse } from './warehouse.js'
import crestUrl from './assets/crests.webp'
import faceUrl from '../red-light-green-light/assets/faces.webp'
import { lighting } from './lighting.js'
import { createTop, finishes } from './model.js'
import { attributes } from './parts.js'
import { makeArena, softSpot } from './arena.js'
import { makeStands } from './stands.js'
import { showcase } from './showcase.js'
import { duel } from './duel.js'
import { effects } from './effects.js'

export async function makeView(g, canvas, onStamp) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.toneMapping = THREE.NeutralToneMapping
  const maxRatio = Math.min(devicePixelRatio, 2)
  let resolution = maxRatio,
    slow = 0,
    stable = 0
  renderer.setPixelRatio(resolution)
  const scene = new THREE.Scene(),
    root = new THREE.Group()
  const camera = new THREE.PerspectiveCamera(36, 1, 0.04, 240)
  scene.add(root)
  const loader = new THREE.TextureLoader()
  const [crests, faces] = await Promise.all([
    ...[crestUrl, faceUrl].map((url) => loader.loadAsync(url)),
    document.fonts.load('italic 900 30px Exo'),
    document.fonts.load('600 16px Barlow'),
  ])
  for (const image of [crests, faces]) image.colorSpace = THREE.SRGBColorSpace
  faces.flipY = false
  const lowMotion = matchMedia('(prefers-reduced-motion: reduce)').matches
  const materials = finishes(crests)
  const fog = new THREE.FogExp2(0x0c1b4e, 0.018)
  const spot = softSpot()
  lighting(scene)
  const audience = makeStands(faces),
    arena = makeArena()
  const stadium = makeStadium(spot),
    sky = nightSky(),
    warehouse = makeWarehouse(spot)
  const shopFog = new THREE.FogExp2(0x071731, 0.036)
  root.add(arena, audience.group, stadium.group, sky.sky, warehouse.group)
  const display = showcase(root, spot, lowMotion),
    combat = duel(root, faces, crests, lowMotion)
  const fx = effects(root, spot, lowMotion)
  const tops = []
  let seen = -1,
    time = 0,
    energy = 0,
    kick = 0
  let arriving = false,
    departing = false
  let workshopOpen = false,
    moveAge = 1,
    openDistance = 0
  const poses = [new THREE.Object3D(), new THREE.Object3D()]
  const startPosition = new THREE.Vector3(),
    direction = new THREE.Vector3(),
    inverse = new THREE.Quaternion()
  function snapshot() {
    for (const [i, top] of tops.entries()) {
      const pose = poses[i]
      pose.position.copy(top.pivot.position)
      pose.quaternion.multiplyQuaternions(top.pivot.quaternion, top.rotor.quaternion)
      pose.scale.copy(top.pivot.scale)
      pose.visible = top.pivot.visible
    }
  }
  function transfer(weight) {
    if (weight <= 0) return
    for (const [i, top] of tops.entries()) {
      const pose = poses[i]
      if (!pose.visible || !top.pivot.visible) continue
      const { pivot, rotor } = top
      pivot.position.lerp(pose.position, weight)
      pivot.scale.lerp(pose.scale, weight)
      pivot.quaternion.multiply(rotor.quaternion).slerp(pose.quaternion, weight)
      rotor.rotation.y = 0
    }
  }
  function reconcile() {
    if (seen === g.revision) return
    seen = g.revision
    for (let i = 0; i < 2; i++) {
      const build = g.garage.build(i)
      const key = JSON.stringify(build)
      if (tops[i]?.key === key) continue
      tops[i]?.dispose()
      tops[i] = createTop(build, materials)
      Object.assign(tops[i], { key, age: 0, radius: attributes(build).radius })
      root.add(tops[i].pivot)
    }
  }

  function resize() {
    if (renderer.xr.isPresenting) return
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
    renderer.setSize(innerWidth, innerHeight, false)
  }
  resize()
  window.addEventListener('resize', resize)
  function tuneResolution(dt) {
    // Keep HTML and hit targets at native resolution. Only the 3D buffer
    // steps down after sustained slow frames. Recover much more slowly
    // to avoid repeatedly resizing on the edge of a frame budget.
    if (!dt || document.hidden) return
    slow = Math.max(0, slow + (dt > 0.034 ? dt : -dt * 1.35))
    stable = dt < 0.023 ? stable + dt : 0
    if (slow < 0.66 && stable < 14) return
    const next =
      slow >= 0.66
        ? Math.max(Math.min(maxRatio, 0.68), resolution * 0.8)
        : Math.min(maxRatio, resolution * 1.15)
    stable = slow = 0
    if (Math.abs(next - resolution) < 0.01) return
    resolution = next
    renderer.setPixelRatio(resolution)
  }
  function frameCamera(playing, shop, transition, returning) {
    const ratio = camera.aspect
    if (!playing && !returning) {
      const drift = lowMotion ? 0 : Math.sin(0.47 * time)
      camera.fov = 36 + 0.31 * drift
      camera.position.set(0.39 * drift, 4.3 + 0.052 * drift, 9.7)
      camera.lookAt(0, shop ? 2.75 : 3.12, 0)
    } else {
      const elapsed = g.battle ? (g.phase === 'drop' ? g.age : g.battle.dropTime + g.battle.time) : 0
      const factor = returning ? 1 : lowMotion ? 0 : THREE.MathUtils.smoothstep(elapsed, 0.065, 0.88)
      const pitch = 0.491 + factor * 0.084
      const vertical = ((69 - factor * 5) * Math.PI) / 360
      camera.fov = (2 * Math.max(vertical, Math.atan(0.548 / ratio)) * 180) / Math.PI
      camera.position.set(0, 6.45 + 0.57 * factor, 8.4 - 0.56 * factor)
      const blend = 1 - transition
      camera.fov = THREE.MathUtils.lerp(36, camera.fov, blend)
      camera.position.lerp(startPosition.set(0, 4.3, 9.7), transition)
      const tilt = THREE.MathUtils.lerp(0.121, pitch, blend)
      camera.rotation.set(
        -tilt + (lowMotion ? 0 : kick * Math.sin(time * 84) * 0.011),
        0,
        lowMotion ? 0 : kick * Math.cos(time * 53) * 0.012,
      )
    }
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }

  function event(event) {
    fx.event(g, event)
    if (event.type === 'upgrade') warehouse.interact()
    if (event.type === 'lock' && g.phase === 'countdown' && g.turn === 0) {
      arriving = true
      snapshot()
    }
    if (event.type === 'result') {
      departing = true
      snapshot()
    }
    if (event.type === 'hit' || event.type === 'wall') {
      kick = Math.max(kick, event.impact * (event.type === 'hit' ? 1 : 0.4))
      energy = Math.min(1, energy + kick * 0.51)
    }
    if (event.type === 'finish' || event.type === 'result') energy = 1
  }
  function draw(dt) {
    const playing = g.active || g.phase === 'handoff'
    const shop = !!g.garage.draft
    const xr = renderer.xr.isPresenting
    const frozen = playing && !!g.menu
    time += dt
    if (!xr) tuneResolution(dt)
    kick = Math.max(0, kick - dt * 5)
    energy = Math.max(0, energy - dt * 0.44)
    if (frozen) dt = 0
    if (shop !== workshopOpen) {
      // Carry the same live model to and from the bench. When leaving,
      // close the gap between components before the whole top settles.
      snapshot()
      openDistance = shop ? 0 : display.separation
      moveAge = lowMotion ? 1 : 0
      workshopOpen = shop
    }
    moveAge = playing ? 1 : moveAge + dt
    reconcile()
    tops.forEach((t) => (t.age += dt))
    arriving = arriving && g.phase === 'countdown' && g.age < 0.52 && !lowMotion
    departing = departing && g.phase === 'result' && g.age < 0.57 && !lowMotion
    const weight = arriving
      ? 1 - THREE.MathUtils.smoothstep(g.age, 0, 0.52)
      : departing
        ? 1 - THREE.MathUtils.smoothstep(g.age, 0, 0.57)
        : 0
    const elevation = xr ? 0 : playing ? weight : 1 - weight
    warehouse.group.visible = shop
    if (shop && warehouse.update(time, dt)) onStamp()
    stadium.group.visible = sky.sky.visible = !shop
    if (!shop) {
      sky.update(time)
      stadium.update(time, elevation, energy)
    }
    if (!xr) frameCamera(playing, shop, elevation, departing)
    shopFog.density = xr ? 0.36 : 0.036
    scene.fog = shop ? shopFog : playing || xr ? fog : null
    fog.density = xr ? 0.18 : 0.018
    arena.visible = !shop
    audience.group.visible = (playing || xr) && !shop
    audience.group.position.y = -36 * elevation
    if (audience.group.visible) {
      if (xr) camera.getWorldDirection(direction).applyQuaternion(inverse.copy(root.quaternion).invert())
      const yaw = xr ? Math.atan2(-direction.x, -direction.z) : 0
      audience.update(time, energy, xr || innerWidth < 670 || resolution < maxRatio * 0.92, yaw)
    }
    if (playing) {
      display.hide()
      combat.update(g, tops, camera, time, dt, xr)
    } else {
      combat.hide()
      display.update(g, camera, tops, time, dt, xr)
    }
    transfer(weight)
    if (moveAge < 0.42) {
      if (!shop) {
        const amount = openDistance * (1 - THREE.MathUtils.smoothstep(moveAge, 0, 0.25))
        for (const [i, top] of tops.entries()) {
          if (poses[i].visible) top.spread(amount)
        }
      }
      transfer(1 - THREE.MathUtils.smoothstep(moveAge, 0, 0.42))
    }
    display.align(time)
    fx.update(g, tops, dt)
  }
  // Prepare the first-person shaders behind the animated loading screen.
  // A first-use program link during the countdown can mask the first cue.
  reconcile()
  scene.fog = fog
  await renderer.compileAsync(scene, camera)
  return { renderer, scene, root, camera, draw, resize, display, combat, event, crests }
}
