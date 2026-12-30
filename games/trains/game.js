import * as T from 'three'
import { air } from './air.js'
import { loadFonts } from './art.js'
import { Sound } from './audio.js'
import { light } from './interior.js'
import { DEFAULTS, STORE, TRAINS, buildFor, trainById } from './catalog.js'
import { Smoke, Weather } from './effects.js'
import { Post } from './post.js'
import { ROUTES } from './routes.js'
import { Session } from './session.js'
import { Sky } from './sky.js'
import { World } from './world.js'
import { clamp, damp, lerp, noise, smooth } from './util.js'

export const VIEWS = [
  { id: 'cab', name: 'Cab' },
  { id: 'lean', name: 'Out of the window' },
  { id: 'coach', name: 'Passenger coach' },
  { id: 'chase', name: 'Chase' },
  { id: 'line', name: 'Lineside' },
  { id: 'nose', name: 'Nose camera' },
]
const INSIDE = new Set(['cab', 'lean', 'coach'])
const V = new T.Vector3(), W = new T.Vector3(), M = new T.Matrix4(), Q = new T.Quaternion(), E = new T.Euler(0, 0, 0, 'YXZ')

function readProfile() {
  let saved = {}
  try {
    saved = JSON.parse(localStorage.getItem(STORE)) ?? {}
  } catch {
    // Private windows may refuse storage. The game still runs.
  }
  const p = { ...structuredClone(DEFAULTS), ...saved }
  p.settings = { ...DEFAULTS.settings, ...saved.settings }
  if (!ROUTES.some((r) => r.id === p.route)) p.route = DEFAULTS.route
  p.train = trainById(p.train).id
  return p
}
/** Picks a starting detail level from the kind of device. */
function guessTier(gl) {
  const agent = navigator.userAgent
  if (/OculusBrowser|Quest|Pico|Android|iPhone|iPad|Mobile/i.test(agent)) return 'low'
  const info = gl.getExtension('WEBGL_debug_renderer_info'), name = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : ''
  if (/SwiftShader|llvmpipe|Software|Intel/i.test(name)) return 'low'
  return /RTX|RX [679]\d{3}|Apple M\d (Pro|Max|Ultra)|Tesla|L4|A10/i.test(name) ? 'high' : 'medium'
}

/** Owns the renderer, the world, the current session and the camera. */
export class App {
  constructor(canvas) {
    this.canvas = canvas
    this.profile = readProfile()
    const r = (this.renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }))
    r.shadowMap.enabled = true
    r.shadowMap.type = T.PCFShadowMap
    r.toneMapping = T.CustomToneMapping
    r.info.autoReset = false
    // The sky reflections live only on the GPU, so make them again after a reset.
    canvas.addEventListener('webglcontextrestored', () => setTimeout(() => this.lookup && this.sky.reset()))
    this.tier = this.profile.settings.quality === 'auto' ? guessTier(r.getContext()) : this.profile.settings.quality
    this.scene = new T.Scene()
    this.camera = new T.PerspectiveCamera(62, 1, 0.05, 14000)
    this.probe = new T.PerspectiveCamera()
    this.rig = new T.Group()
    this.rig.matrixAutoUpdate = false
    this.rig.add(this.camera)
    this.scene.add(this.rig)
    this.world = new World(this.scene, r)
    this.sky = new Sky(r, this.scene)
    this.smoke = new Smoke(this.scene)
    this.weather = new Weather(this.scene)
    this.post = new Post(r)
    this.sound = new Sound()
    this.sound.volume = this.profile.settings.volume
    this.lamp = new T.SpotLight(0xfff1d6, 0, 900, 0.72, 1, 1.05)
    this.lamp.matrixAutoUpdate = this.lamp.target.matrixAutoUpdate = false
    this.lamp.matrixWorldAutoUpdate = this.lamp.target.matrixWorldAutoUpdate = false
    this.scene.add(this.lamp, this.lamp.target)
    this.mode = 'load'
    this.view = 'yard'
    this.look = { yaw: 0, pitch: -0.1 }
    this.orbit = { yaw: 2.6, pitch: 0.07, far: 16.5, along: 6, spin: 0 }
    this.step = new T.Vector2()
    this.fov = 62
    this.gain = 1
    this.scale = 1
    this.slow = 0
    this.fps = 60
    this.clock = 0
    this.listeners = {}
    this.fade = 0
    addEventListener('resize', () => this.resize())
    this.resize()
  }
  on(name, run) {
    ;(this.listeners[name] ??= []).push(run)
    return this
  }
  emit(name, ...args) {
    for (const run of this.listeners[name] ?? []) run(...args)
  }
  save() {
    try {
      localStorage.setItem(STORE, JSON.stringify(this.profile))
    } catch {
      // Nothing to do when storage is full or blocked.
    }
  }
  get service() {
    return this.session?.service
  }
  get train() {
    return trainById(this.profile.train)
  }
  get build() {
    return buildFor(this.profile, this.train)
  }
  get inside() {
    return INSIDE.has(this.view)
  }
  get xr() {
    return this.renderer.xr.isPresenting
  }
  get options() {
    const { hour, weather, mode, leg } = this.profile
    return { hour, weather, mode, leg }
  }
  async start(progress = () => {}) {
    progress(0.05, 'Laying ballast')
    await loadFonts()
    progress(0.12, 'Painting stations')
    await this.world.prepare()
    await this.loadRoute(progress)
    this.renderer.setAnimationLoop(this.frame)
    this.mode = 'menu'
    this.emit('mode', 'menu')
  }
  /** Loads the chosen line and fills the first view before showing it. */
  async loadRoute(progress = () => {}) {
    const ticket = (this.ticket = (this.ticket ?? 0) + 1), def = ROUTES.find((r) => r.id === this.profile.route)
    this.busy = true
    const old = this.session
    this.session = null
    old?.free()
    this.smoke.clear()
    progress(0.2, 'Surveying ' + def.name)
    await this.world.load(def, this.tier)
    if (ticket !== this.ticket) return
    this.session = new Session(this, this.options)
    this.session.dress(this.train, this.build)
    progress(0.4, 'Growing trees')
    const until = performance.now() + 20000
    for (let n = 0; performance.now() < until; n++) {
      this.world.update(this.service.s, 0.016, 28)
      if (this.world.ready) break
      progress(0.4 + 0.5 * (1 - Math.exp(-n / 40)), 'Growing trees')
      await new Promise((ok) => setTimeout(ok))
      if (ticket !== this.ticket) return
    }
    progress(0.94, 'Waiting for the light')
    await this.setAir(false)
    this.sound.train(this.train, this.build.horn)
    this.session.place(0)
    this.line = null
    this.busy = false
    this.setView(this.view)
    progress(1, 'Ready')
  }
  async setAir(redress = true) {
    const { hour, weather } = this.profile, { route } = this.world
    const low = this.tier === 'low'
    this.sky.sun.span({ low: [[13, 1536, 1, 0.45], [75, 1536, 3, 0.6]], medium: [[13, 2048, 1, 0.45], [85, 2560, 1, 0.6]], high: [[12, 3072, 1, 0.45], [70, 3072, 1, 0.55], [330, 3072, 24, 0.7]] }[this.tier])
    this.lookup = (await this.sky.set(hour, weather, { heading: route.pose(this.service?.s ?? 700).h, ground: this.world.mean })) ?? this.lookup
    this.weather.set(weather)
    const s = this.lookup.sun
    this.smoke.uniforms.sunny.value.setRGB(...s)
    if (redress && this.session) this.dress()
  }
  /** Applies a change made in the garage right away. */
  dress() {
    this.session.options = this.options
    this.session.dress(this.train, this.build)
    this.sound.train(this.train, this.build.horn)
    this.setView(this.view)
  }
  drive() {
    this.sound.start()
    this.sound.setVolume(this.profile.settings.volume)
    this.session.options = { ...this.options, seed: 1 + Math.floor(Math.random() * 1e5) }
    this.session.dress(this.train, this.build)
    this.sound.train(this.train, this.build.horn)
    this.sound.hush(false)
    this.smoke.clear()
    this.mode = 'drive'
    this.look.yaw = 0
    this.look.pitch = this.train.traction === 'steam' ? -0.04 : -0.13
    this.setView('cab')
    this.emit('mode', 'drive')
    this.wink()
  }
  pause(on = this.mode === 'drive') {
    if (on ? this.mode !== 'drive' : this.mode !== 'pause') return
    this.mode = on ? 'pause' : 'drive'
    this.service.controls.horn = false
    this.sound.hush(on)
    this.emit('mode', this.mode)
  }
  yard() {
    this.mode = 'menu'
    this.sound.hush(true)
    this.dress()
    this.setView('yard')
    this.emit('mode', 'menu')
    this.wink()
  }
  finish(done) {
    const p = this.profile, v = this.service, key = v.route.def.id + '/' + v.train.id
    p.distance += v.distance / 1000
    p.runs++
    if (v.mode === 'service' && done.total > (p.records[key]?.total ?? -1) && done.medal) p.records[key] = { total: done.total, medal: done.medal }
    this.save()
    this.mode = 'result'
    this.sound.hush(true)
    this.emit('mode', 'result', done)
  }
  /** A short blink that hides camera cuts. */
  wink() {
    this.fade = 1
  }
  setView(id) {
    if (!this.session?.rolling) return
    if (id === 'coach' && !this.session.hasCoach) id = 'chase'
    const was = this.view
    this.view = id
    this.room = this.session.enter(id === 'lean' ? 'cab' : INSIDE.has(id) ? id : '')
    if (id !== was) {
      this.step.set(0, 0)
      this.leaning = id === 'lean' ? 0 : this.leaning
      this.look.pitch = id === 'lean' ? -0.04 : id === 'coach' ? -0.03 : id === 'cab' && this.train.traction !== 'steam' ? -0.13 : -0.05
      this.look.yaw = id === 'coach' ? this.room?.view ?? 0.5 : 0
      if (id === 'chase') Object.assign(this.orbit, { yaw: 2.7, pitch: 0.2, far: 26, along: 6 })
      if (id === 'yard') Object.assign(this.orbit, { yaw: 2.6, pitch: 0.07, far: 16.5, along: 6 })
      this.line = null
      this.wink()
      this.emit('view', id)
    }
  }
  cycle(dir = 1) {
    const list = VIEWS.filter((v) => v.id !== 'coach' || this.session.hasCoach), i = list.findIndex((v) => v.id === this.view)
    this.setView(list[(i + dir + list.length) % list.length].id)
  }
  /** Walks inside the cab or along the coaches. Units are meters. */
  walk(right, ahead) {
    const room = this.room
    if (!room || this.view === 'lean') return
    const c = Math.cos(this.look.yaw), s = Math.sin(this.look.yaw), b = room.bounds
    let x = room.eye[0] + this.step.x + right * c + ahead * s, z = room.eye[2] + this.step.y + right * s - ahead * c
    if (this.view === 'coach') {
      const { vehicles } = this.session.rolling, at = this.session.coachAt
      if (z < b.z0 && ahead * c > 0) {
        if (this.through(vehicles, at - 1)) (z = b.z1 - 0.2), this.wink()
        else if (this.train.unitTrain || at === 1 || vehicles[at - 1]?.car.kind !== 'coach') return this.setView('cab')
      } else if (z > b.z1 && ahead * c < 0 && this.through(vehicles, at + 1)) (z = b.z0 + 0.2), this.wink()
    } else if (z > b.z1 + 0.15 && this.session.hasCoach && !this.train.body.tender) {
      this.setView('coach')
      const q = this.room.bounds
      this.step.set(-this.room.eye[0], q.z0 + 0.4 - this.room.eye[2])
      this.look.yaw = Math.PI
      return
    }
    x = clamp(x, -room.bounds.x, room.bounds.x)
    z = clamp(z, b.z0, b.z1 + (this.view === 'cab' && this.session.hasCoach ? 0.2 : 0))
    this.step.set(x - room.eye[0], z - room.eye[2])
  }
  /** Moves the furnished interior into the neighboring coach. */
  through(list, i) {
    const from = list[this.session.coachAt], to = list[i]
    if (!to || to.car.id !== from.car.id || to.car.kind !== 'coach' || to.flip !== from.flip || to.car.tail) return false
    from.shell.visible = true
    to.shell.visible = false
    to.group.add(this.session.coach.group)
    this.session.coachAt = i
    return true
  }
  resize() {
    if (this.xr) return
    const w = innerWidth, h = innerHeight, most = this.tier === 'low' ? 1.25 : this.tier === 'medium' ? 1.5 : 2
    this.ratio = Math.min(devicePixelRatio || 1, most) * this.scale
    this.renderer.setPixelRatio(this.ratio)
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    const b = this.renderer.getDrawingBufferSize(new T.Vector2())
    this.post.resize(b.x, b.y, this.tier === 'high' ? 4 : 2)
  }
  setTier(name) {
    this.profile.settings.quality = name
    this.save()
    const next = name === 'auto' ? guessTier(this.renderer.getContext()) : name
    if (next === this.tier) return
    this.tier = next
    this.scale = 1
    this.resize()
    return true
  }
  frame = (now, frame) => {
    const dt = Math.min(0.1, Math.max(0.0005, (now - (this.last ?? now - 16)) / 1000))
    this.last = now
    this.tick(dt, frame)
  }
  tick(dt, frame) {
    this.clock += dt
    this.fade = Math.max(0, this.fade - dt * 3.2)
    if (this.session?.rolling && !this.busy) {
      this.emit('before', dt, frame)
      const halt = this.mode !== 'drive'
      // Long frames are split so the brakes and couplers stay stable.
      const n = Math.ceil(dt / 0.034), moving = halt ? dt : dt / n
      for (let i = 0; i < (halt ? 1 : n) && this.session; i++) this.session.update(moving, halt)
      this.world.update(this.service.s, halt ? dt * +(this.mode === 'menu') : dt, this.xr ? 2.5 : 4, 1)
      this.place(dt)
      this.events()
      this.ambience(dt)
      this.emit('after', dt, frame)
    }
    this.draw()
    this.pace(dt)
  }
  place(dt) {
    const { session, room, camera, rig } = this, v = this.service
    session.place(dt)
    if (room) {
      const host = session.host(this.view === 'coach' ? 'coach' : 'cab').group
      this.leaning = damp(this.leaning ?? 0, this.view === 'lean' ? 1 : 0, 6, dt)
      // The body of the train comes into view once the viewer's head is outside.
      if (this.view === 'lean' && this.train.traction !== 'steam') this.session.rolling.lead.shell.visible = this.leaning > 0.86
      const reach = room.half - Math.abs(room.eye[0]) + 0.34
      const eye = V.set(room.eye[0] + this.step.x + this.leaning * room.sill * reach, room.eye[1], room.eye[2] + this.step.y - this.leaning * 0.12)
      // Standing height once out of the seat.
      eye.y += 0.42 * smooth(0.25, 0.6, this.step.length()) * (room.style === 'footplate' ? 0.3 : 1)
      if (!this.xr) {
        rig.matrix.copy(host.matrixWorld)
        const k = this.profile.settings.shake ? clamp(v.speed / 45) : 0, t = v.s * 0.9
        eye.x += noise(t * 0.35, 3) * 0.007 * k
        eye.y += noise(t * 0.8, 9) * 0.005 * k
        eye.z += clamp(v.dynamics.accel, -1.5, 1.5) * 0.018
        camera.position.copy(eye)
        camera.quaternion.setFromEuler(E.set(this.look.pitch + noise(t * 0.5, 21) * 0.0016 * k, -this.look.yaw, noise(t * 0.3, 33) * 0.003 * k, 'YXZ'))
      } else this.seat = { matrix: host.matrixWorld, eye: eye.clone(), yaw: this.view === 'coach' ? -(room.view ?? 0) : 0 }
    } else {
      this.outside(dt)
      const { probe } = this
      if (this.xr) this.seat = { eye: probe.position.clone(), yaw: E.setFromQuaternion(probe.quaternion, 'YXZ').y }
      else rig.matrix.identity(), camera.position.copy(probe.position), camera.quaternion.copy(probe.quaternion)
    }
    this.emit('rig', dt)
    rig.matrixWorldNeedsUpdate = true
    this.shiftView(dt)
    const fov = this.fov * (this.camera.aspect < 1 ? lerp(1.35, 1, this.camera.aspect) : 1)
    if (!this.xr && Math.abs(camera.fov - fov) > 0.01) (camera.fov = damp(camera.fov, fov, 14, dt)), camera.updateProjectionMatrix()
    rig.updateMatrixWorld(true)
  }
  /** Slides the picture aside so the garage panel never covers the train. */
  shiftView(dt) {
    const w = innerWidth, h = innerHeight, on = this.mode === 'menu' && !this.xr, tall = w < 760
    this.pan = damp(this.pan ?? 0, on ? 1 : 0, 6, dt)
    if (this.xr || this.pan < 0.002) {
      if (this.camera.view?.enabled) this.camera.clearViewOffset()
      return
    }
    this.camera.setViewOffset(w, h, tall ? 0 : -this.pan * Math.min(190, w * 0.12), tall ? this.pan * h * 0.2 : this.pan * 34, w, h)
  }
  /** Cameras beside and around the train. */
  outside(dt) {
    const { session, world, probe: camera, orbit } = this, v = this.service, route = world.route
    if (this.view === 'line') {
      const side = -route.def.side
      const gone = this.line && (v.s - session.rolling.length > this.line.s + 40 || this.line.s - v.s > this.line.wait)
      if (!this.line || gone) {
        let s = Math.min(route.length - 200, v.s + clamp(v.speed * 4.5, 45, 330))
        for (let i = 0; i < 110 && (route.kindAt(s) === 2 || v.signals.some((q) => Math.abs(q.at - s) < 26)); i++) s += 30
        const near = 4.6 + Math.random() * 5
        this.line = { s, d: side * (route.kindAt(s) ? 4.2 : near), h: 1.5 + Math.random() * 1.6, wait: Math.max(700, s - v.s + 100) }
        if (gone) this.wink()
      }
      const l = this.line, p = route.pose(l.s, l.d, {})
      const y = Math.max(p.y + l.h - 0.4, route.ground(l.s, l.d, p.x, p.z) + l.h)
      camera.position.set(p.x - world.shift.x, y - world.shift.y, p.z - world.shift.z)
      // Watch the tunnel mouth until the train comes out of it.
      const a = l.s - v.s > 330 ? l.s - 90 : clamp(l.s, v.s - session.rolling.length, v.s - 6)
      world.local(a, 0, (this._l ??= {}))
      W.set(this._l.x, this._l.y + 2.1, this._l.z)
      camera.up.set(0, 1, 0)
      camera.lookAt(W)
      const gap = camera.position.distanceTo(W)
      this.autoFov = clamp(1500 / (gap + 14), 16, 62)
      this.fov = damp(this.fov, this.autoFov, 3, dt)
      return
    }
    const lead = session.rolling.lead.group.matrixWorld
    if (this.view === 'nose') {
      const L = session.rolling.lead.length
      camera.position.set(0, 1.75, -L / 2 - 1.1).applyMatrix4(lead)
      Q.setFromRotationMatrix(lead)
      camera.quaternion.copy(Q).multiply(new T.Quaternion().setFromEuler(E.set(this.look.pitch, -this.look.yaw, 0, 'YXZ')))
      return
    }
    if (this.view === 'yard' && !this.held) orbit.spin += dt * 0.016
    const idle = this.view === 'yard' ? Math.sin(orbit.spin * 2) * 0.24 : 0
    world.local(v.s - orbit.along, 0, (this._l ??= {}))
    const yaw = this._l.h + orbit.yaw + idle, k = Math.cos(orbit.pitch) * orbit.far
    this.turn = this.turn == null || this.fade > 0.9 ? yaw : this.turn + Math.atan2(Math.sin(yaw - this.turn), Math.cos(yaw - this.turn)) * (1 - Math.exp(-7 * dt))
    const lift = this.view === 'yard' ? 1.75 : 2.6
    W.set(this._l.x, this._l.y + lift, this._l.z)
    camera.position.set(W.x - Math.sin(this.turn) * k, W.y + Math.sin(orbit.pitch) * orbit.far, W.z + Math.cos(this.turn) * k)
    // Stay above the ground and outside tunnel linings.
    if (route.kindAt(v.s - orbit.along) === 2 || route.kindAt(v.s + 20) === 2) {
      const p = world.local(v.s + 7, 0, {})
      camera.position.set(p.x, p.y + 4.1, p.z)
    } else {
      const floor = route.height(camera.position.x + world.shift.x, camera.position.z + world.shift.z) - world.shift.y + 1
      camera.position.y = Math.max(camera.position.y, floor)
    }
    camera.up.set(0, 1, 0)
    camera.lookAt(W)
  }
  events() {
    const v = this.service, list = v.events, { sound } = this
    while (list.length) {
      const [type, a, b] = list.shift()
      if (type === 'message') {
        this.emit('toast', a, b)
        if (b === 'warn' || b === 'bad') sound.ready && sound.chime('warn')
      } else if (type === 'signal') a.at - v.s > 0 && a.at - v.s < 1800 && a.aspect === 2 && sound.ready && sound.chime('clear')
      else if (type === 'doors' && sound.ready) sound.chime(a), sound.doors(a === 'open')
      else if (type === 'bell2' && sound.ready) sound.chime('ready')
      else if (type === 'arrive' && sound.ready) sound.chime('arrive')
      else if (type === 'penalty' && sound.ready) sound.click('clunk'), sound.hiss(0.5, 1.6)
      else if (type === 'done') this.finish(a)
    }
  }
  ambience(dt) {
    const { session, world, camera, room } = this, v = this.service, route = world.route, night = air.night.value
    camera.getWorldPosition(V)
    const lead = session.rolling.lead, m = lead.group.matrixWorld
    this.eyeAt = this.view === 'line' && this.line ? this.line.s : this.view === 'coach' ? v.s - session.rolling.cars[session.coachAt].offset : v.s - 4
    const dark = route.kindAt(this.eyeAt) === 2 ? 1 : 0
    this.dark = damp(this.dark ?? 0, dark, 2.6, dt)
    air.indoor.value = 1 - 0.94 * this.dark
    // Eyes adjust slowly to the dark and quickly to daylight.
    this.gain = damp(this.gain, 1 + this.dark * (night ? 0.1 : 0.3), dark ? 0.7 : 2.4, dt)
    this.exposure = (this.lookup?.exposure ?? 1) * this.gain * (room && !night ? 1.08 : 1)
    this.renderer.toneMappingExposure = this.exposure
    // One real headlight beam. It stays in the scene so shaders never rebuild.
    const on = v.controls.lights, L = lead.length / 2 + (lead.stacks ? 0.6 : 0)
    this.lamp.intensity = damp(this.lamp.intensity, on * (0.2 + 0.8 * Math.max(night, this.dark, this.profile.hour === 'day' ? 0 : 0.35)) * 300, 9, dt)
    this.lamp.position.set(0, 3.1, -L - 0.4).applyMatrix4(m)
    this.lamp.matrixWorld.makeTranslation(this.lamp.position)
    W.set(0, -0.6, -L - 75).applyMatrix4(m)
    this.lamp.target.matrixWorld.makeTranslation(W)
    this.weather.update(this.mode === 'pause' ? 0 : dt, V, W.set(0, 0, this.view === 'line' || this.view === 'yard' ? 0 : -v.speed).transformDirection(m).multiplyScalar(this.view === 'line' ? 0 : v.speed), dark, room && this.view !== 'lean' ? room : null)
    this.smoke.update(dt, V, air.wind.value)
    if (room) {
      const { hour, weather } = this.profile, c = v.controls, coach = this.view === 'coach'
      room.update(session.st, dt, { rain: weather === 'rain' && !dark ? 1 : 0, snow: weather === 'snow' && !dark ? 1 : 0, rate: v.speed })
      const glow = Math.max(hour === 'night' ? 1 : hour === 'day' ? 0 : 0.3, this.dark * 0.8)
      const seat = session.host(coach ? 'coach' : 'cab').group.matrixWorld, lamp = coach ? (glow > 0.2 ? 1.1 : 0.3) : c.cabLight ? 1 : (glow > 0.5 ? (room.style === 'footplate' ? 0.4 : 0.035) : 0) // firelight or dials at night
      light(room, seat, { ambient: this.sky.ambient, sun: this.sky.beam, lamp, night: glow })
      // Take fresh reflections on entering, and again when the light changes.
      const key = [room.id, room.glow ? 1 : 0, this.sky.changes, lamp].join()
      if (key !== this.mirrored && this.world.ready && this.fade < 0.95) (this.mirrored = key), this.sky.snapshot(room, seat)
    }
    // Shadows sit ahead of the viewer, where they are looking.
    world.look(V, this.view === 'line' || this.view === 'yard' ? this.eyeAt : this.eyeAt + 6)
    camera.getWorldDirection(W)
    W.y = 0
    this.sky.sun.follow(V, this.view === 'yard' ? W.multiplyScalar(0.3) : W, air.sun.value)
    if (this.sound.ready) {
      const ring = world.ringing, far = V.distanceTo(W.setFromMatrixPosition(m))
      this.sound.update(dt, session.st, {
        outside: !room, open: this.view === 'lean', near: clamp(1.25 - far / 260, 0.05, 1), tunnel: !!dark, bridge: route.kindAt(this.eyeAt) === 1, rain: this.profile.weather === 'rain' ? 1 : 0, s: v.s,
        crossing: ring ? clamp(1 - Math.abs(ring.gap) / 220) : 0, pass: session.pass, bend: session.bend, beat: session.beat,
      })
    }
  }
  draw() {
    const r = this.renderer
    r.info.reset()
    if (this.xr || this.tier === 'low' || !this.lookup) r.render(this.scene, this.camera)
    else this.post.render(this.scene, this.camera, { exposure: this.exposure ?? 1, time: this.clock })
  }
  /** Trades resolution for a steady frame rate. */
  pace(dt) {
    this.fps = damp(this.fps, 1 / dt, 2, dt)
    if (this.xr || document.hidden || this.profile.settings.quality !== 'auto' || this.busy || this.clock < 4) return
    this.slow = clamp(this.slow + (dt > 0.0235 ? dt : -dt * 0.7), 0, 3)
    if (this.slow > 1.6 && this.scale > 0.55) {
      this.scale *= 0.85
      this.slow = 0
      this.resize()
    }
  }
}
export { TRAINS, ROUTES }
