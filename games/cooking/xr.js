import * as T from 'three'
import { rayPlan } from './placement.js'
import { enterXR, supports } from '../../src/xr.ts'
import { group, vec } from './geometry.js'
import { clamp, walk, stationPose, nearestStation } from './layout.js'
import { glove } from './glove.js'
import { handActions, heldPose, poseGrip, vibrate, buttonState } from './hands.js'
import { spatialUI } from './xr-ui.js'

const up = vec(0, 1, 0)
const deadzone = (x) => (Math.abs(x) < 0.17 ? 0 : (Math.sign(x) * (Math.abs(x) - 0.17)) / 0.83)
function laser(root, index) {
  const rig = group(root)
  const mat = new T.MeshBasicMaterial({
    toneMapped: false,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    depthTest: false,
  })
  const line = new T.Mesh(new T.CylinderGeometry(0.0009, 0.0015, 1, 6).rotateX(-Math.PI / 2), mat)
  const dot = new T.Mesh(new T.SphereGeometry(0.006, 12, 9), mat)
  line.renderOrder = 230
  dot.renderOrder = 231
  rig.add(line, dot)
  function aim(ray, hit, enabled) {
    rig.visible = enabled
    if (!enabled) return
    const d = hit?.distance ?? 0.42
    rig.position.copy(ray.origin)
    rig.quaternion.setFromUnitVectors(vec(0, 0, -1), ray.direction)
    line.scale.z = d
    line.position.z = -0.5 * d
    dot.position.z = -d
    dot.visible = !!hit
    mat.color.set(hit?.action || hit?.id ? 0xffbf5e : index ? 0x83e5e4 : 0xfffee7)
    mat.opacity = (hit?.action || hit?.id)?.length ? 0.78 : 0.24
  }
  return { rig, aim }
}
export function createXR(app, view, g, volumes, visuals) {
  const { scene, player, camera, renderer } = view
  const root = group(scene)
  root.visible = false
  const overlay = document.getElementById('hud')
  const signals = new WeakMap()
  const head = vec(),
    direction = vec(),
    offset = vec(),
    next = vec()
  const landing = vec()
  let destination
  const orientation = new T.Quaternion()
  const poses = [heldPose(), heldPose()]
  const hands = poses.map((pose, h) => ({
    h,
    pose,
    events: handActions(h, app, g, volumes, poses),
    glove: glove(root, h),
    pointer: laser(root, h),
    position: vec(),
    orientation: new T.Quaternion(),
    ray: new T.Ray(),
    pad: null,
    last: null,
    press: null,
    seen: false,
  }))
  let session,
    ui,
    opening = false,
    request,
    worldYaw = 0,
    unavailable = false,
    rigged = false,
    turnReady = true,
    blink = false
  const device = {
    active: false,
    activeTarget: null,
    error: '',
    frame,
    action,
    enter,
    rig: root,
    heading: () => worldYaw,
    go(id, focus) {
      request = { id, focus }
    },
    recenter() {
      request = { id: nearestStation(head) }
    },
    station: () =>
      destination && Math.hypot(landing.x - head.x, landing.z - head.z) < 0.65
        ? destination
        : nearestStation(head),
    exit: () => session?.end().catch(() => {}),
  }
  supports('immersive-vr').then((ok) => {
    unavailable = !ok
  })
  function resetInputs(release = false) {
    visuals.placements.fill(null)
    for (const hand of hands) {
      if (release) hand.events.release(true)
      hand.events.reset()
      hand.glove.hand.visible = false
      hand.pointer.rig.visible = false
      hand.last = hand.pad = null
      hand.seen = hand.pose.tracked = false
      visuals.grip[hand.h] = null
    }
    app.input.cancel()
    device.activeTarget = null
  }
  function end() {
    session = null
    device.active = false
    root.visible = false
    resetInputs()
    if (g.hands[1] && !g.hands[0]) {
      const held = g.hands[1]
      g.hands[0] = held
      g.hands[1] = null
      g.items[held].place = 'hand0'
      g.revision++
    }
    if (g.hands[1]) g.putBack(1)
    volumes.refresh()
    renderer.xr.enabled = false
    player.position.set(0, 0, 0)
    player.quaternion.identity()
    player.updateMatrixWorld(true)
    camera.scale.setScalar(1)
    camera.near = 0.022
    camera.far = 42
    view.resize()
    app.input.go(rigged ? device.station() : 'prep')
    overlay.hidden = false
    if (!g.completed) app.open('pause')
  }
  async function enter() {
    if (opening || session) return
    if (!navigator.xr || unavailable) {
      app.open('vrHelp')
      return
    }
    opening = true
    const station = app.currentStation()
    try {
      ui ??= spatialUI(root, app, g, volumes)
      const started = await enterXR(renderer)
      session = started
      nextSession(started)
      rigged = false
      request = { id: station }
      device.active = true
      root.visible = true
      overlay.hidden = true
      if (!g.completed) app.open('')
      resetInputs()
      camera.near = 0.018
      camera.updateProjectionMatrix()
      renderer.xr.setFoveation(0.53)
    } catch {
      device.error =
        'Couldn’t enter VR. Check the headset connection, permission and WebXR support, then try again.'
      app.open('vrHelp')
    } finally {
      opening = false
    }
  }
  function nextSession(active) {
    active.addEventListener('end', end, { once: true })
    active.addEventListener('visibilitychange', () => {
      if (active.visibilityState !== 'visible') {
        resetInputs(true)
        if (!g.menu) app.open('pause')
      }
    })
    for (const type of ['selectstart', 'selectend', 'squeezestart', 'squeezeend']) {
      active.addEventListener(type, (e) => {
        const on = signals.get(e.inputSource) || {}
        on[type.startsWith('select') ? 'trigger' : 'grip'] = type.endsWith('start')
        signals.set(e.inputSource, on)
      })
    }
  }
  function moveTo(transform, localYaw) {
    const { id, focus } = request
    const s = stationPose(id, volumes.get(focus), true)
    const { x, z } = s
    destination = id
    landing.set(x, 0, z)
    player.rotation.set(0, s.yaw - localYaw, 0)
    offset.copy(transform.position).applyQuaternion(player.quaternion)
    const y = g.seated ? 1.477 - offset.y : clamp(offset.y, 1.32, 1.91) - offset.y
    player.position.set(x - offset.x, y, z - offset.z)
    if (!rigged || id === 'prep') turnReady = true
    rigged = true
    request = null
    blink = true
    for (const hand of hands) {
      // Resolve a simultaneous release before invalidating the source
      // pose. A teleport must never drop food at the destination.
      if (hand.press?.released) hand.events.release(true)
      hand.events.reset(hand.press?.grip)
    }
  }
  function locomotion(dt, transform, localYaw) {
    if (request) moveTo(transform, localYaw)
    head.copy(transform.position).applyQuaternion(player.quaternion).add(player.position)
    if (!g.paused) {
      const left = hands[1].pad?.axes,
        right = hands[0].pad?.axes
      const x = deadzone(left?.[2] ?? left?.[0] ?? 0),
        z = deadzone(left?.[3] ?? left?.[1] ?? 0)
      const turn = right?.[2] ?? right?.[0] ?? 0
      if (Math.abs(turn) < 0.29) turnReady = true
      if (turnReady && Math.abs(turn) > 0.68) {
        turnReady = false
        const angle = (-Math.sign(turn) * Math.PI) / 6
        player.position.sub(head).applyAxisAngle(up, angle).add(head)
        player.rotation.y += angle
        blink = true
      }
      if (x || z) {
        const yaw = localYaw + player.rotation.y,
          c = Math.cos(yaw),
          s = Math.sin(yaw)
        const speed = (Math.min(0.05, dt) * 1.29) / Math.max(1, Math.hypot(x, z))
        next.copy(head)
        walk(next, (x * c + z * s) * speed, (-x * s + z * c) * speed, 0.165)
        player.position.add(offset.subVectors(next, head))
        head.copy(next)
      }
    }
    worldYaw = localYaw + player.rotation.y
    player.updateMatrixWorld(true)
  }
  function buttons(source, hand) {
    const pad = (hand.pad = source.gamepad),
      b = pad?.buttons,
      signal = signals.get(source)
    const prev = hand.last
    const triggerInput = buttonState(b?.[0]?.pressed, signal?.trigger, prev?.triggerInput)
    const gripInput = buttonState(b?.[1]?.pressed, signal?.grip, prev?.gripInput)
    const val = {
      triggerInput,
      gripInput,
      trigger: triggerInput.down,
      grip: gripInput.down,
      a: !!b?.[4]?.pressed,
      b: !!b?.[5]?.pressed,
    }
    hand.press = {
      ...val,
      get: (first) => !!prev && !prev[first] && val[first],
      released: prev?.grip && !val.grip,
    }
    hand.last = val
  }
  function track(source, frame, space, hand) {
    const aim = frame.getPose(source.targetRaySpace, space)
    const grip = source.gripSpace ? frame.getPose(source.gripSpace, space) : aim
    if (!aim || !grip) return
    hand.seen = hand.pose.tracked = true
    const { ray, h, position, orientation, press, pose } = hand
    position.copy(grip.transform.position).applyQuaternion(player.quaternion).add(player.position)
    // The grip origin is the palm. Native controllers give the pointing
    // axis a separate orientation, often 45° away from the grip axis.
    // Align the tool's long edge with that axis while retaining wrist roll.
    orientation.copy(aim.transform.orientation).premultiply(player.quaternion)
    ray.origin.copy(aim.transform.position).applyQuaternion(player.quaternion).add(player.position)
    ray.direction.set(0, 0, -1).applyQuaternion(orientation)
    poseGrip(pose, g.hands[h], position, orientation, h, g.items[g.hands[h]])
    visuals.grip[h] = pose
    const held = g.hands[h]
    const gripShape = held === 'plate' && g.id === 'soup' ? 'bowl' : held
    hand.glove.update(position, orientation, gripShape, press.grip, press.trigger)
    if (g.hands[h] === 'mitt' || g.items[g.hands[h]]?.withMitt) hand.glove.hand.visible = false
    const menuHit = ui.hit(ray)
    let hit = menuHit || (!g.menu && volumes.raycast(ray, h, 4.1))
    if (!menuHit && !g.paused) {
      const nearby = volumes.near(position, 0.064)
      if (nearby && (!hit || hit.distance > 0.32) && !g.hands[h])
        hit = { ...nearby, distance: 0, point: nearby.center }
    }
    hand.hit = hit
    hand.pointer.aim(ray, hit, !!g.menu || !!menuHit || (!press.grip && hit?.distance !== 0))
    const hover = hit?.action || hit?.id
    if (g.haptics && hover && hover !== hand.hover && hover !== 'surface') vibrate(hand.pad, 0.066, 12)
    hand.hover = hover
  }
  function execute(hand, t) {
    const { h, events, press, hit, position, orientation } = hand
    const wasOpen = g.menu
    if (press.get('b')) {
      app.command(h === 1 && !wasOpen ? 'book' : 'back')
      return true
    }
    if (press.get('a') && !wasOpen) {
      if (h === 0) app.command(g.guide().wait ? 'hurry' : 'hint')
      else {
        const i = g.hands[1] ? 1 : 0
        g.putBack(i)
        volumes.refresh()
      }
      return true
    }
    if (hit?.ui && press.get('trigger')) {
      if (hit.action === 'recenter') {
        device.recenter()
        app.open('')
      } else if (hit.action) app.command(hit.action)
      return true
    }
    if (g.menu) {
      events.reset(press.grip)
      return false
    }
    if (press.get('grip')) events.gripStart(position, orientation, hit?.ui ? null : hit)
    if (press.grip) events.dragControl(position, orientation)
    if (press.get('trigger') && hit?.id) {
      if (hit.distance > 1.98 && hit.id !== 'surface') app.go(hit.station, hit.id)
      else if (hit.distance <= 1.98) {
        const plan = rayPlan(g, volumes, h, hit, 1.98)
        if (hit.id !== 'surface') app.use(hit.id, h, { point: volumes.relative(hit.id, hit.point) })
        else if (plan)
          app.use('surface', h, { point: plan.point, heading: plan.yaw, blocked: volumes.blocked })
      }
    } else if (!press.trigger && !press.get('grip') && !press.released) events.sample(t)
    poseGrip(hand.pose, g.hands[h], position, orientation, h, g.items[g.hands[h]])
    return g.menu !== wasOpen
  }
  function frame(frame, dt, t) {
    visuals.placements.fill(null)
    if (!frame || !session || session.visibilityState === 'hidden') return
    const space = renderer.xr.getReferenceSpace()
    if (!space) return
    const viewer = frame.getViewerPose(space)
    if (!viewer) return
    const { transform } = viewer
    direction.set(0, 0, -1).applyQuaternion(orientation.copy(transform.orientation))
    const localYaw = Math.atan2(-direction.x, -direction.z)
    for (const hand of hands) {
      hand.seen = hand.pose.tracked = false
      hand.source = null
      hand.pad = null
    }
    let fallback = 0
    for (const source of session.inputSources) {
      const hand =
        hands[source.handedness === 'left' ? 1 : source.handedness === 'right' ? 0 : fallback++ % 2]
      if (hand.source) continue
      hand.source = source
      buttons(source, hand)
    }
    locomotion(dt, transform, localYaw)
    ui.place(head, worldYaw, blink)
    blink = false
    for (const hand of hands) {
      if (hand.source) track(hand.source, frame, space, hand)
      if (!hand.seen) {
        hand.glove.hand.visible = false
        hand.pointer.rig.visible = false
        if (hand.source && hand.press.released) hand.events.release(true)
        hand.events.reset(hand.source && hand.press.grip)
        visuals.grip[hand.h] = null
        if (!hand.source) hand.last = null
        if (!hand.source && g.hands[hand.h]) {
          g.putBack(hand.h)
          volumes.refresh()
        }
      }
    }
    // Resolve both grips before a menu button can consume the frame.
    for (const hand of hands) if (hand.seen && hand.press.released) hand.events.release(!!g.menu)
    let focus
    for (const hand of hands) {
      if (!hand.seen) continue
      if (
        hand.hit?.id &&
        hand.hit.id !== 'surface' &&
        (!focus || hand.press.trigger || hand.hit.id === g.guide().target)
      )
        focus = hand
      if (execute(hand, t)) break
    }
    device.activeTarget = focus?.hit
    for (const hand of hands) {
      if (!hand.seen || !g.hands[hand.h] || g.paused) continue
      visuals.placements[hand.h] = hand.press.grip
        ? hand.events.preview()
        : rayPlan(g, volumes, hand.h, hand.hit, 1.98)
    }
    ui.render(head, device.activeTarget, focus?.h || 0, visuals.placements)
  }
  function action(e) {
    if (e.type === 'start') hands.forEach((h) => h.events.reset())
    if (!g.haptics) return
    if (e.type === 'warn') hands.forEach((h) => vibrate(h.pad, 0.52, 138))
    if (['alarm', 'serve', 'progress', 'ready'].includes(e.type))
      hands.forEach((h) => vibrate(h.pad, 0.34, e.type === 'progress' ? 48 : 156))
    if (e.type === 'switch' || e.type === 'door') hands.forEach((h) => vibrate(h.pad, 0.17, 29))
    if (e.hand !== undefined) {
      const pad = hands[e.hand].pad
      if (e.type === 'crack') vibrate(pad, 0.5, 34)
      else vibrate(pad, e.type === 'cut' ? 0.61 : 0.26, e.type === 'cut' ? 50 : 30)
    }
  }
  return device
}
