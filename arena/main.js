import * as T from 'three'
import { enterXR, supports } from '../src/xr.ts'
import { buildWorld } from './world.js'
import { createWeapon } from './weapons.js'
import { createRival } from './rivals.js'
import { createEffects } from './effects.js'
import { Match, clamp, flat, move, trace } from './match.js'
import { controls } from './controls.js'
import { createHud } from './hud.js'
import { createGestures } from './gestures.js'
import { createRoomScan } from './room-scan.js'
import { RoomSetup, roomLayout } from './room.js'
import { spatialHints } from './spatial.js'
import { casings } from './casings.js'
import { sound } from './audio.js'

const vec = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)

// Capture real side elevations from the same models used in the match.
function previews(guns, capture) {
  const scene = new T.Scene()
  const light = new T.DirectionalLight(0xffefda, 2.1)
  light.position.set(-1, 2, 3)
  scene.add(light, new T.HemisphereLight(0xe7faff, 0xcedae8, 2))
  const cam = new T.OrthographicCamera(-.5, .5, .152, -.152, .01, 5)
  cam.position.z = 2
  return guns.map(({ gun }) => {
    scene.add(gun)
    gun.rotation.y = Math.PI / 2
    const bounds = new T.Box3().setFromObject(gun)
    const center = bounds.getCenter(vec())
    cam.position.set(center.x, center.y, 2)
    const size = bounds.getSize(vec())
    cam.zoom = .93 / Math.max(size.x, size.y / .304)
    cam.updateProjectionMatrix()
    const color = capture(scene, cam)
    const white = color.cloneNode()
    const ctx = white.getContext('2d')
    ctx.drawImage(color, 0, 0)
    ctx.globalCompositeOperation = 'source-in'
    ctx.fillStyle = '#f4fdff'
    ctx.fillRect(0, 0, 700, 213)
    gun.rotation.y = 0
    scene.remove(gun)
    return { color, white }
  })
}

// The standalone page and the in-headset picker share a match and simulation.
// The caller owns the renderer, animation loop and session lifetime.
export function createTactical({ renderer, overlay, capture, onReturn }) {
  const picker = !!onReturn
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(68, 1, .025, 135)
  const rig = new T.Group(), controller = new T.Group()
  rig.add(camera, controller)
  scene.add(rig)
  const world = new T.Scene()
  const arena = buildWorld(world)
  const environment = world.children.filter(o => !o.isLight)
  scene.background = world.background
  scene.add(...world.children.slice())
  const audio = sound()
  const weapons = [0, 1, 2].map(createWeapon)
  const draw = createHud(overlay, previews(weapons, capture))
  for (const w of weapons) { w.group.add(w.gun); camera.add(w.group) }
  // A short, layered muzzle bloom is attached to the barrel, even during recoil.
  const bloom = new T.Group()
  for (const [color, radius, length] of [[0xffab41, .043, .125], [0xfff8ce, .027, .17]]) {
    const spark = new T.Mesh(new T.OctahedronGeometry(), new T.MeshBasicMaterial({
      color, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    }))
    spark.scale.set(radius, radius * .82, length)
    spark.position.z = -length * .76
    bloom.add(spark)
  }
  let glow = 0
  const actors = [0, 1, 2, 3].map(createRival)
  for (const { group } of actors) scene.add(group)
  const fx = createEffects(scene), brass = casings(scene)
  const texture = new T.CanvasTexture(overlay)
  texture.colorSpace = T.SRGBColorSpace
  texture.generateMipmaps = false
  texture.minFilter = T.LinearFilter
  const panel = new T.Mesh(new T.PlaneGeometry(2.02, 1.2625), new T.MeshBasicMaterial({
    map: texture, transparent: true, depthWrite: false, depthTest: false,
  }))
  panel.position.z = -1.45
  panel.renderOrder = 1000
  camera.add(panel)
  const reticle = new T.Mesh(new T.RingGeometry(.68, 1, 28), new T.MeshBasicMaterial({
    color: 0x58ffdc, depthWrite: false, depthTest: false, transparent: true,
  }))
  reticle.renderOrder = 990
  scene.add(reticle)
  const raycaster = new T.Raycaster()
  const state = {
    screen: 'welcome', started: false, xr: picker, picker, pad: false, tags: [], stick: { x: 0, y: 0 },
    player: vec(), heading: 0, buttons: [], touch: !picker && matchMedia('(pointer:coarse)').matches,
  }
  let m = state.match = new Match(arena, false, emit)
  let yaw = 0, pitch = 0, kick = 0, zoom = 0, stride = 0, last = 0, noteUntil = 0, dirty = true
  const gestures = createGestures(), hints = spatialHints(scene)
  let scanner, roomOriginPending = false, savedMatch, connected = false, pendingXR = false, motor
  const origin = vec(), dir = vec(), tip = vec(), forward = vec(), facing = vec()
  const input = controls(state, overlay, action, look, audio.unlock)
  let disposed = false, returning = false, recenter = false
  function visibility() {
    if (renderer.xr.getSession()?.visibilityState !== 'visible' && state.screen === 'game') screen('welcome')
  }
  const borrowed = picker && renderer.xr.getSession()
  if (picker) {
    borrowed.addEventListener('visibilitychange', visibility)
    borrowed.addEventListener('end', dispose, { once: true })
    audio.unlock()
  } else {
    for (const mode of ['vr', 'ar']) supports('immersive-' + mode).then(ok => { state[mode] = ok; dirty = true })
    window.addEventListener('resize', resize)
  }

  function note(s) {
    state.note = s
    noteUntil = performance.now() + 2200
    dirty = true
  }
  function emit(event, param) {
    const pan = param?.isVector3 ? flat(param.clone().sub(state.player)).dot(vec(Math.cos(state.heading), 0, Math.sin(state.heading))) : 0
    if (!state.muted) audio.play(event, param, pan)
    if (event === 'shot' || event === 'kill' || event === 'ability') {
      const index = event === 'ability' ? 'left' : 'right'
      const source = motor?.find(s => s.handedness === index && !s.hand)
      source?.gamepad?.hapticActuators?.[0]?.pulse?.(event === 'shot' ? [.3, .53, .73][param] : .4, event === 'shot' ? 44 : 85)?.catch(() => {})
    }
    if (event === 'shot') {
      brass.eject(weapons[param].group, param === 2)
      kick = [1, 1.45, 2.2][param]
      weapons[param].muzzle.add(bloom)
      bloom.rotation.z = Math.random() * Math.PI
      glow = .054
      bloom.visible = true
      bloom.scale.setScalar([.52, 1, 1.19][param])
    }
    if (event === 'note') note(param)
    if (event === 'respawn' && !m.room) home()
  }
  function resize() {
    if (!state.xr) {
      const dpi = Math.min(1.6, window.devicePixelRatio)
      renderer.setPixelRatio(dpi)
      renderer.setSize(innerWidth, innerHeight, false)
      overlay.width = Math.round(innerWidth * dpi)
      overlay.height = Math.round(innerHeight * dpi)
      camera.aspect = innerWidth / innerHeight
      camera.updateProjectionMatrix()
    } else {
      overlay.width = 1440
      overlay.height = 900
    }
    panel.visible = state.xr
    dirty = true
  }
  function home() {
    brass.frame(0, true)
    yaw = pitch = kick = zoom = stride = 0
    rig.position.set(0, 0, m.room ? 0 : 9)
    rig.rotation.set(0, 0, 0)
    recenter = picker
    if (!state.xr) {
      camera.position.set(0, 1.65, 0)
      camera.rotation.set(0, 0, 0)
      camera.fov = 68
      camera.updateProjectionMatrix()
    }
  }
  function screen(name) {
    state.screen = name
    state.focus = null
    state.cursor = null
    state.note = ''
    input.clear()
    dirty = true
    if (!picker && name !== 'game' && document.pointerLockElement) document.exitPointerLock()
    if (name === 'game' && !state.xr && !state.pad && !state.touch && !document.pointerLockElement) {
      input.capture()
    }
  }
  function look(dx, dy) {
    if (m.dead) return
    const speed = 1 - zoom * .35
    if (state.xr) {
      const before = camera.getWorldPosition(vec())
      rig.rotation.y -= dx
      rig.position.add(before.sub(camera.getWorldPosition(vec())))
    } else {
      yaw -= dx * speed
      pitch = clamp(pitch - dy * speed, -1.48, 1.48)
    }
  }
  function spawnSpots() {
    const p = state.player.clone().setY(0)
    const f = flat(forward)
    if (f.lengthSq() < .1) f.set(0, 0, -1)
    const r = vec(-f.z, 0, f.x)
    return [[-.93, 2.54], [1.16, 2.71], [-2, 1.06], [2.25, 1.34]].map(([x, z]) => p.clone().addScaledVector(f, z).addScaledVector(r, x))
  }
  function layoutRoom(fresh = true) {
    scanner.openFloor(state.setup.entries.some(e => e.kind === 'stairs' && e.path[0].y < 0))
    state.scan = scanner.current
    const layout = roomLayout(state.scan, state.setup.entries, state.player, forward)
    m.forward.copy(forward)
    m.setRoom(layout, state.player, fresh)
    dirty = true
  }
  function place() {
    if (!connected) return note('Track your right hand to set a marker')
    const setup = state.setup, n = setup.entries.length
    const point = setup.target(origin, dir, state.player)
    if (setup.mode === 'spot' && point && !m.layout.clear(point)) return note('Pick a clear spot on the detected floor')
    const message = setup.mark(point, state.player, state.scan)
    if (setup.entries.length > n) layoutRoom()
    note(message)
  }
  async function enter(room) {
    if (pendingXR || state.xr) return
    pendingXR = true
    try {
      const session = await enterXR(renderer, room ? 'immersive-ar' : 'immersive-vr', 'local-floor',
        room ? ['plane-detection', 'mesh-detection'] : [])
      savedMatch = { m, started: state.started, yaw, pitch, pos: rig.position.clone() }
      state.xr = true
      state.started = false
      state.pad = false
      state.touch = false
      roomOriginPending = room
      if (room) {
        scanner = createRoomScan(scene)
        state.setup = new RoomSetup(scene)
      }
      scene.background = room ? null : world.background
      for (const obj of environment) obj.visible = !room
      const next = new Match(room ? { boxes: [], spawns: spawnSpots() } : arena, room, emit)
      for (const field of ['cash', 'pistol', 'rifle', 'kit', 'selected']) next[field] = m[field]
      m = state.match = next
      screen('welcome')
      home()
      resize()
      session.addEventListener('visibilitychange', () => {
        if (session.visibilityState !== 'visible' && state.screen === 'game') screen('welcome')
      })
      session.addEventListener('end', () => {
        gestures.reset()
        scanner?.dispose()
        state.setup?.dispose()
        scanner = state.setup = state.scan = motor = state.gesture = null
        state.xr = connected = roomOriginPending = state.pinch = false
        state.touch = matchMedia('(pointer:coarse)').matches
        scene.background = world.background
        for (const obj of environment) obj.visible = true
        m = state.match = savedMatch.m
        state.started = savedMatch.started
        home()
        yaw = savedMatch.yaw
        pitch = savedMatch.pitch
        rig.position.copy(savedMatch.pos)
        screen('welcome')
        resize()
      }, { once: true })
    } catch (e) { note(e.message || 'Headset access unavailable') }
    finally { pendingXR = false }
  }

  function action(id) {
    const playing = state.screen === 'game'
    if (id === 'vr' || id === 'ar') return enter(id === 'ar')
    if (id === 'exit') {
      if (picker) returning = true
      else void renderer.xr.getSession()?.end()
      return
    }
    if (id.startsWith('mark-') && state.setup && state.screen === 'welcome') {
      const mode = id.slice(5)
      if (mode === 'undo') { state.setup.undo(); layoutRoom() }
      else if (mode === 'up' || mode === 'down') state.setup.adjust(mode === 'up' ? 1 : -1)
      else state.setup.select(mode)
      dirty = true
      state.note = ''
      return
    }
    if (id === 'sound') {
      state.muted = !state.muted
      audio.mute(state.muted)
      dirty = true
    } else if (id === 'start' || (id === 'pause' && state.screen === 'welcome')) {
      if (playing) return
      if (m.over) {
        if (m.room) m.spawns = spawnSpots()
        m.reset()
        home()
        if (m.room) layoutRoom()
      }
      if (m.room && m.bots.every(b => b.hidden)) return note('Mark a clear spawn point before playing')
      state.started = true
      screen('game')
    } else if (id === 'back' || id === 'pause' || (id === 'buy' && state.screen === 'buy') || (id === 'help' && state.screen === 'help')) {
      screen(playing || !state.started || m.over ? 'welcome' : 'game')
    } else if (id === 'buy' || id === 'help') screen(id)
    else if (state.screen === 'buy' && id.startsWith('gun')) {
      if (!m.buy(Number(id.at(-1)))) note('Insufficient credits')
      dirty = true
    } else if (state.screen === 'buy' && id.startsWith('kit')) {
      m.kit = Number(id.at(-1))
      emit('equip')
      dirty = true
    } else if (m.room && state.screen === 'welcome' && id === 'reload') place()
    else if (id.startsWith('ability') && (playing || state.screen === 'welcome')) {
      if (!playing) {
        if (state.xr || state.pad || m.over) return
        screen('game')
        state.started = true
      }
      if (!state.xr || connected) m.cast(Number(id.at(-1)), origin, dir, input.aim())
    } else if (playing && !m.dead) {
      if (id === 'reload') m.load()
      if (id === 'switch' || id === 'rifle' || id === 'pistol') {
        const pistol = id === 'pistol' || (id === 'switch' && m.selected !== 2)
        if (!pistol || m.pistol) m.buy(pistol ? 2 : m.rifle)
        else note('Buy the Deagle in the buy menu')
      }
    }
  }

  function aim() {
    camera.getWorldPosition(state.player)
    camera.getWorldDirection(forward)
    state.heading = Math.atan2(forward.x, -forward.z)
    if (state.xr && connected) {
      controller.updateWorldMatrix(true, false)
      origin.set(0, m.selected === 2 ? .045 : .055, 0).applyMatrix4(controller.matrixWorld)
      dir.set(0, 0, -1).transformDirection(controller.matrixWorld)
      origin.y = Math.max(origin.y, .03)
    } else {
      origin.copy(state.player)
      dir.copy(forward)
    }
  }
  function tracking(frame, time) {
    renderer.xr.updateCamera(camera)
    if (recenter) {
      // Someone can face any game in the circle. Align the dockyard with
      // their current gaze and feet without changing the picker's reference space.
      camera.getWorldDirection(forward)
      rig.rotation.y = Math.atan2(forward.x, -forward.z)
      rig.position.sub(camera.position.clone().setY(0).applyQuaternion(rig.quaternion))
      rig.updateMatrixWorld()
      recenter = false
    }
    const space = renderer.xr.getReferenceSpace()
    const sources = frame.session.inputSources
    motor = Array.from(sources)
    const right = motor.find(s => s.handedness === 'right' && s.gamepad && !s.hand)
    const pose = right && frame.getPose(right.targetRaySpace, space)
    camera.getWorldPosition(state.player)
    camera.getWorldDirection(forward)
    const enabled = state.screen === 'game' && !m.dead && !m.phase && frame.session.visibilityState === 'visible'
    const g = state.gesture = gestures.update(frame, space, rig.matrixWorld, state.player, forward, time, enabled)
    connected = !!(pose || g.right)
    state.pinch = !pose && !!g.right?.pressed
    if (connected) {
      controller.position.copy(pose?.transform.position ?? g.right.position)
      controller.quaternion.copy(pose?.transform.orientation ?? g.right.quaternion)
      controller.updateMatrixWorld()
    }
    aim()
    const changed = scanner?.update(frame, space, time, state.player)
    if (roomOriginPending || changed) {
      layoutRoom(roomOriginPending || !state.started)
      roomOriginPending = false
    }
    if (enabled && g.cast) {
      const kit = g.cast.type === 'flash' ? 0 : 1
      const cool = m.cool[kit * 3]
      if (cool) note((kit ? 'Eye' : 'Flash') + ' ready in ' + Math.ceil(cool) + 's')
      else m.cast(0, g.cast.origin, g.cast.dir, g.cast.left, kit)
    }
    if (state.screen !== 'game') {
      panel.updateWorldMatrix(true, false)
      raycaster.set(origin, dir)
      const uv = raycaster.intersectObject(panel)[0]?.uv
      state.cursor = uv && connected ? { x: uv.x, y: 1 - uv.y } : null
      state.focus = state.cursor && state.buttons.find(b => uv.x >= b.x && uv.x <= b.x + b.w && 1 - uv.y >= b.y && 1 - uv.y <= b.y + b.h)?.id
    }
  }
  function updateGun(dt, moving, aiming) {
    const w = weapons[m.selected], pistol = m.selected === 2
    for (const other of weapons) other.group.visible = other === w && !m.dead && (!state.xr || connected)
    const parent = state.xr ? controller : camera
    if (w.group.parent !== parent) parent.add(w.group)
    w.support.visible = !state.xr
    glow = Math.max(0, glow - dt)
    bloom.visible = glow > 0 && state.screen === 'game'
    kick = Math.max(0, kick - 8 * dt)
    const progress = m.reload ? 1 - m.reload / m.gun.reload : 0
    w.cycle(progress, clamp(kick / [1, 1.45, 2.2][m.selected]), !m.clips[m.selected])
    const reload = Math.sin(Math.PI * progress)
    const rise = m.recoilY, side = m.recoilX
    if (state.xr) {
      w.group.position.set(0, 0, kick * .016)
      w.group.rotation.set(rise + .012 * kick + reload * .45, -side, -.25 * reload)
    } else {
      zoom = T.MathUtils.damp(zoom, aiming ? 1 : 0, 17, dt)
      camera.fov = 68 - zoom * 17
      camera.updateProjectionMatrix()
      if (moving) stride += dt * 11
      const bob = moving ? Math.sin(stride) * .009 : Math.sin(performance.now() / 720) * .0014
      const sightHeight = [.108, .119, .08][m.selected]
      const hip = 1 - zoom, sway = bob * hip
      w.group.position.set((pistol ? .18 : .19) * hip + sway,
        (pistol ? -.158 : -.218) * hip - zoom * sightHeight + Math.abs(sway) - reload * .053,
        (pistol ? -.4 : -.37) + kick * .018 - zoom * .045)
      w.group.rotation.set((pistol ? .035 : .045) * hip + kick * .022 + rise + reload * .27,
        (pistol ? .215 : .18) * hip - side + reload * .32, (pistol ? -.047 : -.08) * hip - reload * .96, 'YXZ')
    }
    w.muzzle.getWorldPosition(tip)
  }

  function showRivals(now) {
    state.tags.length = 0
    for (const a of actors) a.group.visible = false
    for (const bot of m.bots) {
      const actor = actors[bot.index]
      actor.group.visible = !bot.hidden && (bot.hp > 0 || bot.death > 1.75)
      if (!actor.group.visible) continue
      actor.group.position.copy(bot.p)
      const face = bot.facing
      actor.group.lookAt(face ? bot.p.x + face.x : state.player.x, bot.p.y, face ? bot.p.z + face.z : state.player.z)
      actor.update(now + bot.index * 1.7, bot.walk, bot.fire, Math.min(1, bot.blind * 4), bot.hp <= 0 ? clamp((2.4 - bot.death) / .65) : 0, bot.duck, bot.strafe, bot.flinch,
        Math.atan2(state.player.y - (bot.p.y + 1.45 - .68 * bot.duck), Math.hypot(state.player.x - bot.p.x, state.player.z - bot.p.z)),
        bot.route?.kind === 'stairs' ? m.layout?.floorY : undefined)
      if (!state.xr && bot.hp > 0 && bot.visible) {
        const p = bot.p.clone()
        p.y += 2.03 - .68 * bot.duck
        p.project(camera)
        if (p.z >= -1 && p.z < 1) state.tags.push({ ...bot, x: (1 + p.x) / 2, y: (1 - p.y) / 2 })
      }
    }
  }
  function showReticle() {
    reticle.visible = connected && (state.screen === 'game' || (m.room && state.screen === 'welcome' && !state.focus))
    if (!reticle.visible) return
    if (m.room && state.screen === 'welcome') {
      const point = state.setup.target(origin, dir, state.player)
      if (!point) { reticle.visible = false; return }
      reticle.position.copy(point)
      reticle.rotation.set(-Math.PI / 2, 0, 0)
      reticle.scale.setScalar(.14)
      reticle.material.color.set(0x58ffdc)
      return
    }
    const { point, d, victim } = trace(m.boxes, m.bots, origin, m.shotDirection(dir))
    reticle.position.copy(point)
    reticle.quaternion.copy(camera.getWorldQuaternion(new T.Quaternion()))
    reticle.scale.setScalar(.005 * d)
    reticle.material.color.set(m.hit ? 0xffffff : victim ? 0xff4a66 : 0x58ffdc)
  }

  let painted = -Infinity
  function frame(time, xrFrame) {
    if (disposed || returning) return
    const dt = clamp((time - last) / 1000, .0001, .05)
    last = time
    if (state.xr && !xrFrame) return
    if (state.xr) tracking(xrFrame, time)
    const inputState = input.read(dt, xrFrame?.session.inputSources)
    if (returning) return onReturn()
    const playing = state.screen === 'game'
    if (!state.xr) camera.rotation.set(pitch, yaw, 0, 'YXZ')
    aim()
    const { x, y, firing, aiming } = inputState
    const moving = playing && !m.dead && !m.room && Math.hypot(x, y) > .01
    if (moving) {
      facing.copy(flat(forward))
      const delta = vec(-facing.z * x, 0, facing.x * x).addScaledVector(facing, -y).clampLength(0, 1)
      delta.multiplyScalar(dt * (aiming ? 2.1 : m.phase ? 6.1 : 4.35))
      const before = state.player.clone()
      const after = move(m.boxes, before.clone(), delta.x, delta.z)
      rig.position.add(after.sub(before))
      aim()
    }
    updateGun(dt, moving, playing && !state.xr && aiming)
    if (playing) {
      m.forward.copy(forward)
      m.update(dt, state.player, moving)
      const braced = state.xr && state.gesture?.left?.distanceTo(controller.localToWorld(vec(0, -.02, -.22))) < .14
      m.trigger(firing && (!state.xr || connected), origin, dir, tip, aiming || braced, moving)
      if (m.over) screen('welcome')
    }
    brass.frame(playing ? dt : 0)
    showRivals(time / 1000)
    showReticle()
    hints(state, camera, time / 1000)
    fx(m.effects, camera, m.time)
    if (state.note && performance.now() >= noteUntil) { state.note = ''; dirty = true }
    if (dirty || time - painted >= (state.xr && playing ? 46 : 16)) {
      input.layout(draw(state))
      if (state.xr) texture.needsUpdate = true
      dirty = false
      painted = time
    }
    renderer.render(scene, camera)
  }
  function dispose() {
    if (disposed) return
    disposed = true
    if (borrowed) {
      borrowed.removeEventListener('visibilitychange', visibility)
      borrowed.removeEventListener('end', dispose)
    } else window.removeEventListener('resize', resize)
    audio.dispose()
    fx.dispose()
    // Some maps and geometries are shared by multiple objects in this match.
    const owned = new Set()
    scene.traverse(node => {
      if (node.isInstancedMesh) owned.add(node)
      if (node.skeleton) owned.add(node.skeleton)
      if (node.geometry) owned.add(node.geometry)
      const material = node.material
      if (!material) return
      owned.add(material)
      if (material.map) owned.add(material.map)
      for (const { value } of Object.values(material.uniforms ?? {})) {
        if (value?.isTexture) owned.add(value)
      }
    })
    for (const resource of owned) resource.dispose()
    scene.clear()
  }
  home()
  resize()
  return { frame, dispose }
}
