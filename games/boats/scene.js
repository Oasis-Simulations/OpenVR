import * as T from 'three'
import { buildBoat } from './boat.js'
import { Wake } from './wake.js'
import { Ocean } from './ocean.js'
import { loadAssets, Setting } from './setting.js'
import { disposeTree } from './mesh.js'
import { trackEquipment, fuelBuoys } from './course-art.js'
import { harbor } from './harbor.js'
import { islands } from './islands.js'
import { surface } from './waves.js'
import { damp, clamp, angle } from './catalog.js'

export class Stage {
  constructor(canvas) {
    this.canvas = canvas
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' })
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
    if (this.model) disposeTree(this.model)
    this.model = buildBoat(build)
    this.scene.add(this.model)
    this.model.rotation.order = 'YXZ'
  }
  showArena(theme) {
    this.theme = theme
    this.setting.set(theme)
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
    const y = (f, s) => surface(f * Math.sin(yaw) + s * Math.cos(yaw), -f * Math.cos(yaw) + s * Math.sin(yaw), t, chop)
    model.rotation.set((y(3, 0) - y(-3, 0)) / 6 + 0.01, -yaw, (y(0, 1.7) - y(0, -1.7)) / 3.4, 'YXZ')
    this.ocean.update(t, theme, chop, [model], true)
  }
  grid(race, p) {
    this.leave()
    this.race = race
    this.clearSamples()
    this.p = p
    this.model.visible = false
    this.course = new T.Group()
    this.scene.add(this.course)
    this.theme = race.course.def.theme
    this.setting.set(this.theme, false)
    this.renderer.shadowMap.enabled = false
    this.equipment = trackEquipment(race.course)
    this.fuel = fuelBuoys(race.course)
    this.course.add(this.equipment.group, this.fuel.group)
    this.environment = (this.theme ? harbor : islands)(race.course, this.assets)
    this.course.add(this.environment)
    this.ocean.setShoreline(this.environment.userData.coasts)
    this.models = race.boats.map((b) => {
      const o = buildBoat(b.build, !b.player)
      this.course.add(o)
      return o
    })
    this.wake = new Wake(this.course, race.boats, this.models, this.ocean, this.assets)
    this.lookBack = false
    this.finishShot = 0
    this.direction = race.player.yaw
    this.zoomSpeed = 0
    this.camY = 0
    this.shake = 0
    this.camera.clearViewOffset()
    this.viewRace(0)
  }
  leave() {
    if (!this.race) return
    disposeTree(this.course)
    this.ocean.setShoreline(null)
    this.race = null
    if (this.resolution !== 1) {
      this.resolution = 1
      this.resize()
    }
    this.course = this.environment = this.fuel = this.equipment = this.wake = null
    this.models = null
    this.model.visible = true
    this.renderer.shadowMap.enabled = true
    this.setting.set(this.theme, true)
  }
  viewRace(dt) {
    const { race: r, camera: c, p } = this
    const b = r.player
    const t = r.time
    this.equipment.update(t)
    this.fuel.update(t, b)
    r.boats.forEach((a, i) => {
      const o = this.models[i]
      o.visible = !a.retired
      o.userData.tail.color.set(a.braking ? 0xffb097 : 0xff1706)
      o.position.set(a.x, a.y, a.z)
      o.rotation.set(a.pitch, -a.yaw, a.roll, 'YXZ')
    })
    const speed = clamp(b.v / 77)
    this.zoomSpeed = damp(this.zoomSpeed, clamp(speed + 0.21 * (b.boost ? 1 : 0), 0, 1.3), 4, dt)
    const heading = b.travel + angle(b.yaw - b.travel) * 0.46
    this.direction += angle(heading - this.direction) * (1 - Math.exp(-dt * 10))
    this.camY = damp(this.camY, b.y * (b.air > 0 || b.ramp ? 0.71 : 0.46), 9, dt)
    const yaw = this.direction + (this.lookBack ? Math.PI : 0)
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
      const eye = b.y + 2.07 + b.pitch * ahead
      c.position.set(b.x + sn * ahead, eye, b.z - cs * ahead)
      c.fov = (portrait ? 84 : 69) + this.zoomSpeed * 9
      const slope = (p.motion ? b.pitch * 0.39 : 0) - 0.084
      c.lookAt(b.x + sn * 30, eye + slope * 30, b.z - cs * 30)
    } else {
      const distance = (portrait ? 15.6 : 12.18) + this.zoomSpeed * 0.12 + (wide ? 5.7 : 0)
      c.position.set(
        b.x - sin * distance,
        4.01 + this.camY + this.zoomSpeed * 0.29 + (wide ? 3.58 : 0),
        b.z + cos * distance,
      )
      c.fov = (portrait ? 74 : 58) + this.zoomSpeed * 10.6 + (wide ? 3 : 0)
      c.lookAt(b.x + sin * 12, this.camY + 1.13, b.z - cos * 12)
    }
    this.shake = Math.max(0, this.shake - dt * 2.95)
    if (p.motion && !this.finishShot) {
      c.rotateZ(b.roll * (bow ? 0.49 : 0.19))
      const kick = this.shake ** 2 + 0.054 * speed * (b.boost ? 1 : 0)
      c.rotateX(Math.sin(t * 83) * kick * 0.021)
      c.rotateZ(Math.sin(t * 55) * kick * 0.027)
    }
    c.updateProjectionMatrix()
    this.ocean.update(t, this.theme, r.course.def.chop, this.models, false)
    this.wake.update(t, dt, this.canvas.height, this.quality)
  }
  draw(dt) {
    this.adapt(dt)
    this.time += dt
    if (this.race) this.viewRace(dt)
    else this.viewBoat(dt)
    this.ocean.render(this.renderer, this.scene, this.camera, [0.57, 0.7, 0.34][this.quality])
    this.renderer.render(this.scene, this.camera)
  }
}
