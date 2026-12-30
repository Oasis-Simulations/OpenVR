import * as T from 'three'
import { buildBoat, buildFleet } from './boat.js'
import { Wake } from './wake.js'
import { Ocean } from './ocean.js'
import { loadAssets, Setting } from './setting.js'
import { disposeTree } from './mesh.js'
import { trackEquipment, fuelBuoys } from './course-art.js'
import { harbor } from './harbor.js'
import { sceneryCulling } from './visibility.js'
import { gulls } from './gulls.js'
import { distanceAlong, rivalBuild } from './race.js'
import { ChaseFlight } from './flight.js'
import { falls } from './falls.js'
import { islands } from './islands.js'
import { surface } from './waves.js'
import { damp, clamp, angle } from './catalog.js'

// Preparing a circuit is interruptible. During boat selection we build a
// little at a time. An early Start just finishes the remaining steps once.
function* prepareCourse(course, assets, ocean) {
  const environment = yield* (course.def.theme ? harbor : islands)(course, assets)
  const cull = sceneryCulling(environment)
  yield
  const equipment = yield* trackEquipment(course, ocean.uniforms)
  yield
  const fuel = fuelBuoys(course)
  yield
  const effects = new T.Group()
  const night = course.def.theme
  const birds = night ? null : gulls(effects, course, ocean.uniforms.time)
  const flight = night ? new ChaseFlight(effects, course, environment.userData.tunnel, ocean) : null
  const water = falls(effects, course, assets, ocean)
  yield
  const wake = new Wake(effects, ocean, assets)
  return { environment, equipment, fuel, cull, effects, flight, birds, falls: water, wake }
}

export class Stage {
  constructor(canvas, profile) {
    this.p = profile
    this.canvas = canvas
    this.renderer = new T.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    })
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = T.PCFShadowMap
    this.scene = new T.Scene()
    this.camera = new T.PerspectiveCamera(45, 1, 0.15, 1550)
    this.scene.add(this.camera)
    // Bits 1 and 2 are reserved for the left and right XR eyes.
    this.camera.layers.enable(3)
    this.ocean = new Ocean(this.scene)
    this.quality = 0
    this.resolution = 1
    this.clearSamples()
    this.time = 0
    this.shake = 0
    this.yaw = 2.345
    this.targetYaw = this.yaw
    this.elevation = 0.254
    this.targetElevation = this.elevation
    this.zoom = 1
    this.targetZoom = 1
  }
  async init() {
    this.assets = await loadAssets()
    this.setting = new Setting(this.scene, this.assets)
    this.resize()
  }
  resize() {
    if (this.renderer.xr.isPresenting) return
    const w = this.canvas.clientWidth,
      h = this.canvas.clientHeight
    if (!w || !h) return
    // Only resize the 3D buffer. HUD and menu text stay at native resolution.
    const ratio = Math.min(devicePixelRatio || 1, Math.sqrt([1950000, 3060000, 960000][this.quality] / (w * h)))
    const scale = this.quality === 0 && this.race ? this.resolution : 1
    this.renderer.setDrawingBufferSize(w, h, ratio * scale)
    this.w = w
    this.h = h
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }
  clearSamples() {
    this.sampleTime = 0
    this.sampleFrames = 0
    this.fastWindows = 0
  }
  // Ignore individual hitches. Back off in busy turns and wait for several
  // good windows before restoring detail to avoid resizing on every lap bend.
  adapt(dt) {
    if (this.quality || !this.race || this.race.done || !dt) return
    this.sampleTime += Math.min(dt, 0.08)
    this.sampleFrames++
    if (this.sampleTime < 0.8 || this.sampleFrames < 12) return
    const fps = this.sampleFrames / this.sampleTime
    this.sampleTime = this.sampleFrames = 0
    this.fastWindows = fps > 55 ? this.fastWindows + 1 : 0
    let scale = this.resolution
    if (fps < 28) scale = Math.max(0.5, scale - 0.2)
    else if (fps < 42 && scale > 0.72) scale = Math.max(0.72, scale - 0.14)
    else if (this.fastWindows >= 5) scale = Math.min(1, scale + 0.1)
    if (Math.abs(scale - this.resolution) > 0.001) {
      this.resolution = scale
      this.fastWindows = 0
      this.resize()
    }
  }
  resetView() {
    this.targetYaw = 2.345
    this.targetElevation = 0.254
    this.targetZoom = 1
  }
  showBoat(build) {
    const key = JSON.stringify(build)
    if (this.modelKey === key) return
    this.modelKey = key
    if (this.model) disposeTree(this.model)
    this.model = buildBoat(build)
    this.scene.add(this.model)
    this.model.rotation.order = 'YXZ'
  }
  showArena(course) {
    this.theme = course.def.theme
    this.setting.set(this.theme)
    this.prepare(course)
  }
  prepare(course) {
    if (this.pending?.course === course) return
    if (this.pending?.ready) {
      this.pending.warm?.return()
      const { equipment, fuel, environment, effects } = this.pending.value
      for (const o of [environment, equipment.group, fuel.group, effects]) disposeTree(o)
      if (this.pending.fleet) disposeTree(this.pending.fleet)
    }
    this.pending = { course, steps: prepareCourse(course, this.assets, this.ocean), ready: false }
  }
  *warmup(job) {
    const pack = job.value
    const r = this.renderer
    const { opponents, builds, boat } = this.p
    const lineup = Array.from({ length: opponents }, (_, i) => rivalBuild(i, builds[boat].paint, this.p.difficulty))
    job.fleet = new T.Group()
    yield* buildFleet(lineup, job.fleet)
    job.lineup = JSON.stringify(lineup)
    const maps = new Set([this.assets.splash, this.assets.foam])
    const programs = new Set()
    // Submit shader programs ahead of their first draw. WebGL uses
    // different programs for the sRGB display and linear mirror target.
    const hero = this.model
    for (const o of [
      hero,
      this.setting.sky,
      this.ocean.mesh,
      job.fleet,
      pack.environment,
      pack.equipment.group,
      pack.fuel.group,
      pack.effects,
    ]) {
      const shadows = r.shadowMap.enabled
      const inMarina = o === hero || o === this.setting.sky || o === this.ocean.mesh
      for (const target of [null, this.ocean.reflection]) {
        if ((o === hero && hero !== this.model) || (o === this.ocean.mesh && target)) break
        const previous = r.getRenderTarget()
        r.shadowMap.enabled = false
        try {
          r.setRenderTarget(target)
          for (const mat of r.compile(o, this.camera, this.scene)) {
            const program = r.properties.get(mat).currentProgram
            if (program) programs.add(program)
          }
        } finally {
          r.setRenderTarget(previous)
          r.shadowMap.enabled = shadows
        }
        // The preview still uses shadows. Leave its materials pointing
        // at their display programs until we actually switch to the race.
        if (inMarina) r.compile(o, this.camera, this.scene)
        yield true
      }
      if (!inMarina)
        o.traverse((part) => {
          const map = part.material?.map
          if (map) maps.add(map)
        })
    }
    for (const map of maps) {
      r.initTexture(map)
      yield
    }
    // Avoid an implicit GPU flush on the first uniform query. Never wait
    // on the main thread, and release the fence if the arena changes.
    const gl = r.getContext()
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    if (fence) {
      try {
        while (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) yield true
      } finally {
        gl.deleteSync(fence)
      }
    }
    // Three.js normally waits for the first draw to query each linked
    // program's uniforms and attributes. Finish that work incrementally
    // after submitting both passes. A boat change may release programs.
    for (const program of programs) {
      if (!program.usedTimes) continue
      if (program.isReady?.() === false) continue
      program.getUniforms?.()
      yield
    }
  }
  advancePreparation(until) {
    const job = this.pending
    if (!job) return
    if (job.ready) {
      if (!job.warm || until === Infinity) return
      do {
        const part = job.warm.next()
        if (part.done) job.warm = null
        if (part.done || part.value) break
      } while (performance.now() < until)
      return
    }
    do {
      const part = job.steps.next()
      if (part.done) {
        job.ready = true
        job.value = part.value
        job.warm = this.warmup(job)
        job.steps = null
        break
      }
    } while (performance.now() < until)
  }
  viewBoat(dt) {
    const { w, h, camera: c, model, theme, time: t } = this
    const portrait = w / h <= 1
    const aspect = w / h
    const aim = portrait
      ? 0.47
      : clamp(0.5 - 0.5 * (Math.max(0.285, Math.min(0.34, 0.42 / aspect)) + 0.064), 0.288, 0.31) -
        (w <= 1000 ? 0.02 : 0)
    const centerY = portrait ? (document.body.dataset.screen === 'garage' ? 0.215 : 0.271) : h < 610 ? 0.47 : 0.5
    this.yaw = damp(this.yaw, this.targetYaw, 11, dt)
    this.zoom = damp(this.zoom, this.targetZoom, 9, dt)
    this.elevation = damp(this.elevation, this.targetElevation, 11, dt)
    const distance =
      (portrait
        ? Math.max(11.3, 8.17 / aspect)
        : Math.max(h < 610 ? 10.45 : 9.64, (w <= 1000 ? 19.64 : 18.92) / aspect)) * this.zoom
    c.fov = portrait ? 66 : 46
    const tilt = this.elevation * (portrait ? 0.77 : 1)
    c.position.set(0, 0.51 + Math.sin(tilt) * distance, Math.cos(tilt) * distance)
    c.lookAt(0, 0.51, 0)
    c.setViewOffset(w, h, (0.5 - aim) * w, (0.5 - centerY) * h, w, h)
    c.updateProjectionMatrix()
    const yaw = this.yaw + 0.021 * Math.sin(t * 0.45)
    const chop = 0.348
    model.position.set(0, surface(0, 0, t, chop) - 0.04, 0)
    const y = (f, s) =>
      surface(f * Math.sin(yaw) + s * Math.cos(yaw), -f * Math.cos(yaw) + s * Math.sin(yaw), t, chop)
    model.rotation.set((y(3, 0) - y(-3, 0)) / 6 + 0.01, -yaw, (y(0, 1.7) - y(0, -1.7)) / 3.4, 'YXZ')
    this.ocean.update(t, theme, chop, [model], true, this.quality)
  }
  grid(race, p) {
    const key = JSON.stringify(race.boats.map((b) => b.build))
    if (this.race?.course === race.course && this.gridKey === key) {
      this.wake.reset(race.views)
    } else {
      this.leave()
      this.gridKey = key
      this.buildCourse(race)
    }
    this.race = race
    this.p = p
    this.clearSamples()
    this.lookBack = false
    this.finishShot = 0
    this.centerChase()
    this.camera.clearViewOffset()
    this.viewRace(0)
  }
  shadows(enabled) {
    this.renderer.shadowMap.enabled = enabled
    // These meshes are shared by the marina and race. Switching shadow
    // modes changes their shader variant even when the lights are reused.
    for (const o of [this.setting.sky, this.ocean.mesh, ...this.model.children]) {
      if (o.material) o.material.needsUpdate = true
    }
  }
  buildCourse(race) {
    this.showBoat(race.player.build)
    this.course = new T.Group()
    this.scene.add(this.course)
    this.theme = race.course.def.theme
    this.setting.set(this.theme, false)
    this.shadows(false)
    this.prepare(race.course)
    this.advancePreparation(Infinity)
    const job = this.pending
    job.warm?.return()
    this.pending = null
    Object.assign(this, job.value)
    this.course.add(this.equipment.group, this.fuel.group, this.environment, this.effects)
    this.ocean.setShoreline(this.environment.userData.coasts, race.course.cascades)
    // The selected boat, paint and field size may have changed before
    // warmup completed. Never reuse a stale or partially built lineup.
    const builds = race.boats.slice(0, -1).map((b) => b.build)
    let fleet = job.fleet
    if (job.lineup !== JSON.stringify(builds)) {
      if (fleet) disposeTree(fleet)
      fleet = new T.Group()
      const steps = buildFleet(builds, fleet)
      while (!steps.next().done) continue
    }
    this.models = [...fleet.children, this.model]
    this.course.add(fleet, this.model)
    this.wake.attach(race.views, this.models)
  }
  centerChase() {
    const b = this.race.view
    this.direction = b.yaw
    this.zoomSpeed = 0
    this.camY = b.y * 0.42
    this.bank = this.sway = this.compression = this.shake = 0
  }
  leave() {
    if (!this.race) return
    // Return the player's detailed hull to the marina, leaving the
    // race-only jets for disposal with the course and other effects.
    this.scene.add(this.model)
    this.model.userData.tail.color.set(0xff3016)
    this.course.add(...this.wake.jets.at(-1))
    disposeTree(this.course)
    this.ocean.setShoreline(null)
    this.race = null
    if (this.resolution !== 1) {
      this.resolution = 1
      this.resize()
    }
    this.cull = this.falls = this.flight = this.birds = null
    this.tunnel = 0
    this.course = this.environment = this.fuel = this.equipment = this.effects = this.wake = null
    this.models = null
    this.model.visible = true
    this.shadows(true)
    this.setting.set(this.theme, true)
  }
  viewRace(dt) {
    const { race: r, camera: c, p } = this
    const b = r.view
    const t = r.renderTime
    const data = this.environment.userData
    data.clock.value = t
    const d = data.tunnel ? distanceAlong(b.d, data.tunnel, r.course.length) : 0
    this.tunnel = data.tunnel ? clamp((101 - Math.abs(d)) / 29) : 0
    if (this.theme) this.setting.cover(this.tunnel, d)
    this.birds?.(b)
    this.flight?.update(t, b)
    this.falls?.(b, this.canvas.height)
    this.equipment.update(t, b)
    this.fuel.update(t, b)
    r.views.forEach((a, i) => {
      const o = this.models[i]
      o.visible = !a.retired && (a.x - b.x) ** 2 + (a.z - b.z) ** 2 < 425 ** 2
      o.userData.tail.color.set(a.braking ? 0xffb097 : 0xff1706)
      o.position.set(a.x, a.y, a.z)
      o.rotation.set(a.pitch, -a.yaw, a.roll, 'YXZ')
    })
    const speed = clamp(b.v / 79)
    const surge = p.motion ? b.burn * 0.51 + b.draft * 0.18 : 0
    this.zoomSpeed = p.motion ? damp(this.zoomSpeed, speed + surge, 5.4, dt) : 0.76
    const heading = b.travel + angle(b.yaw - b.travel) * (b.air ? 0.39 : 0.62)
    this.direction += angle(heading - this.direction) * (1 - Math.exp(-dt * 13))
    // Decouple chop and roll from the horizon. Follow a sustained rise
    // closely enough to keep the hull in shot over a ramp or boost jump.
    this.camY = damp(this.camY, b.y * 0.42 + Math.max(0, b.y - 0.28) * 0.57, 17, dt)
    this.bank = damp(this.bank, b.roll, 7, dt)
    this.sway = damp(this.sway, clamp(b.rate * speed, -1.1, 1.1), 7.5, dt)
    this.compression = damp(this.compression, b.wake, 12, dt)
    const reveal =
      p.motion && !p.camera && !this.lookBack && !this.renderer.xr.isPresenting ? clamp((-t - 0.5) / 2.5) : 0
    const sweep = reveal * reveal * (3 - 2 * reveal)
    const yaw = this.direction + (this.lookBack ? Math.PI : 0) + sweep * (b.s > 0 ? 1 : -1) * 0.86
    const sin = Math.sin(yaw),
      cos = Math.cos(yaw)
    const portrait = this.w / this.h <= 1
    const wide = p.camera === 1
    const bow = p.camera === 2 && !this.lookBack
    if (this.finishShot) {
      const arc = 0.42 + this.finishShot * 0.88
      const angle = b.yaw + (b.s > 0 ? -arc : arc)
      const distance = portrait ? 16.3 : 11.4
      c.fov = portrait ? 68 : 44
      c.position.set(
        b.x + Math.sin(angle) * distance,
        3.9 + this.camY - this.finishShot * 1.93,
        b.z - Math.cos(angle) * distance,
      )
      c.lookAt(b.x, b.y + 1.12, b.z)
    } else if (bow) {
      const ahead = 1.21,
        cs = Math.cos(b.yaw),
        sn = Math.sin(b.yaw)
      const eye = 2.11 + b.y * 0.43 + this.camY * 0.57 + b.pitch * ahead * 0.68
      c.position.set(b.x + sn * ahead, eye, b.z - cs * ahead)
      c.fov = (portrait ? 84 : 69) + this.zoomSpeed * 7
      const slope = (p.motion ? b.pitch * 0.25 : 0) - 0.084
      c.lookAt(b.x + sn * 30, eye + slope * 30, b.z - cs * 30)
    } else {
      const distance = (portrait ? 14.85 : 10.6) + this.zoomSpeed * 0.38 + (wide ? 5.7 : 0)
      const height = (portrait ? 4.18 : 3.16) + speed * 0.32 + (wide ? 3.64 : 0) - 1.08 * sweep
      const sway = this.sway * (portrait ? 0.31 : 0.68) * (this.lookBack ? -1 : 1)
      c.position.set(
        b.x - sin * distance + cos * sway,
        height + this.camY - (p.motion ? this.compression * 0.26 : 0),
        b.z + cos * distance + sin * sway,
      )
      c.fov = (portrait ? 73 : 55) + this.zoomSpeed * 7.8 + (wide ? 3 : 0) - sweep * 3.5
      c.lookAt(
        b.x + sin * 10 + cos * sway * 0.64,
        this.camY + (wide ? 1.12 : 0.49) - 0.85 * sweep,
        b.z - cos * 10 + sin * sway * 0.64,
      )
    }
    this.shake = Math.max(0, this.shake - dt * 3.4)
    if (p.motion && !this.finishShot) {
      c.rotateZ(this.bank * (bow ? 0.32 : 0.18))
      // A single damped kick with a smooth release. Avoid sustained
      // high-frequency vibration and phase jumps from sampling wall time.
      const kick = this.shake * Math.sin(this.shake * 9)
      c.rotateX(kick * 0.022 + b.burn * 0.008)
      c.rotateZ(kick * 0.016)
    }
    c.updateProjectionMatrix()
    if (!this.renderer.xr.isPresenting) this.cull(c)
    this.ocean.update(t, this.theme, r.course.def.chop, this.models, false, this.quality)
    this.wake.update(t, dt, this.canvas.height, this.quality)
  }
  draw(dt) {
    this.adapt(dt)
    this.time += dt
    if (this.race) this.viewRace(dt)
    else this.viewBoat(dt)
    this.ocean.render(this.renderer, this.scene, this.camera, [0.57, 0.7, 0.34][this.quality])
    this.renderer.render(this.scene, this.camera)
    if (!this.race && dt > 0 && this.pending) this.advancePreparation(performance.now() + 2.6)
  }
}
