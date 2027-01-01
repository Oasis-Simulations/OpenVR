import { tactileEvent } from './haptics.js'
import * as T from 'three'
import { rayPlan } from './placement.js'
import { enterXR, supports } from '../../src/xr.ts'
import { group, vec } from './geometry.js'
import { glove } from './glove.js'
import { handActions, heldPose, poseGrip, vibrate } from './hands.js'
import { Controller, controllerSources, kitchenRig, resolveGrips, trackedTransform } from './xr-tracking.js'
import { spatialUI } from './xr-ui.js'

const forward = vec(0, 0, -1)
const rayLength = 4.1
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
    rig.quaternion.setFromUnitVectors(forward, ray.direction)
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
  const poses = [heldPose(), heldPose()]
  const hands = poses.map((pose, h) =>
    Object.assign(new Controller(), {
      h,
      pose,
      events: handActions(h, app, g, volumes, poses),
      glove: glove(root, h),
      pointer: laser(root, h),
    }),
  )
  let session,
    ui,
    space,
    rig = kitchenRig(player),
    opening = false,
    unavailable = false
  const device = {
    active: false,
    activeTarget: null,
    error: '',
    frame,
    action,
    enter,
    rig: root,
    get head() {
      return rig.head
    },
    heading: () => rig.heading(),
    go(id, focus) {
      rig.go(id, volumes.get(focus))
    },
    recenter() {
      rig.recenter()
    },
    station: () => rig.station(),
    exit: () => session?.end().catch(() => {}),
  }
  supports('immersive-vr').then((ok) => {
    unavailable = !ok
  })
  function hide(hand) {
    hand.glove.hand.visible = hand.pointer.rig.visible = hand.pose.tracked = false
    hand.hit = hand.hover = visuals.grip[hand.h] = null
  }
  function resetInputs(release = false) {
    visuals.placements.fill(null)
    for (const hand of hands) {
      if (release) hand.events.release(true)
      hand.events.reset()
      hand.bind(null)
      hide(hand)
    }
    app.input.cancel()
    device.activeTarget = null
  }
  function end() {
    space?.removeEventListener('reset', rig.originChanged)
    space = null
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
    app.input.go(device.station())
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
      ui ??= spatialUI(root, app, g, volumes, visuals)
      const started = await enterXR(renderer)
      session = started
      rig = kitchenRig(player)
      rig.go(station)
      nextSession(started)
      device.error = ''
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
      if (active === session && active.visibilityState !== 'visible') {
        resetInputs(true)
        if (!g.menu) app.open('pause')
      }
    })
    const input = (event) => {
      if (active !== session || active.visibilityState !== 'visible') return
      hands.find((hand) => hand.source === event.inputSource)?.event(event.type)
    }
    for (const type of ['selectstart', 'select', 'selectend', 'squeezestart', 'squeeze', 'squeezeend'])
      active.addEventListener(type, input)
  }
  function track(hand) {
    const { ray, h, position, orientation, press, pose, aim } = hand
    hand.project(player)
    const held = g.hands[h]
    poseGrip(pose, held, position, orientation, h, g.items[held])
    visuals.grip[h] = pose
    if (!pose.tracked) {
      hand.hit = hand.hover = null
      hand.inReach = hand.pointer.rig.visible = false
      return
    }
    const menuHit = aim && ui.hit(ray)
    let hit = menuHit || (aim && !g.menu && volumes.raycast(ray, h, rayLength))
    if (aim && !menuHit && !g.paused && !held && (!hit || hit.distance > 0.32)) {
      const nearby = volumes.near(position, 0.064)
      if (nearby) hit = { ...nearby, distance: 0, point: nearby.center }
    }
    hand.hit = hit
    // Match the spatial label's "Go closer" distance, even with the
    // pointing arm extended. Keep the real ray length for the laser.
    hand.inReach = hit?.id && (hit.distance === 0 || rig.head.distanceTo(hit.point) <= 1.9)
    const pointing =
      !!aim && (!!g.menu || !!menuHit || ((!press.grip || press.trigger) && hit?.distance !== 0))
    hand.pointer.aim(ray, hit, pointing)
    const hover = (pointing || hit?.distance === 0) && (hit?.action || hit?.id)
    if (g.haptics && hover && hover !== hand.hover && hover !== 'surface') vibrate(hand.pad, 0.066, 12)
    hand.hover = hover
  }
  function showHand(hand) {
    const { h, pose, position, orientation, press } = hand
    const held = g.hands[h]
    if (pose.item !== g.items[held]) poseGrip(pose, held, position, orientation, h, g.items[held])
    const gripShape = held === 'plate' && g.id === 'soup' ? 'bowl' : held
    hand.glove.update(position, orientation, gripShape, press.grip, press.trigger, pose)
    if (held === 'mitt' || g.items[held]?.withMitt || hand.source.skipRendering)
      hand.glove.hand.visible = false
    if (!held || g.paused) return
    if (press.grip) visuals.placements[h] = hand.events.preview()
    else if (hand.inReach) visuals.placements[h] = rayPlan(g, volumes, h, hand.hit, rayLength)
  }
  function execute(hand, t) {
    const { h, events, press, hit, position, orientation } = hand
    const wasOpen = g.menu
    if (press.b) {
      app.command(h === 1 && !wasOpen ? 'book' : 'back')
      return true
    }
    if (press.a && !wasOpen) {
      if (h === 0) app.command(g.guide().wait ? 'hurry' : 'hint')
      else {
        const i = g.hands[1] ? 1 : 0
        g.putBack(i)
        volumes.refresh()
      }
      return true
    }
    if (hit?.ui && press.select) {
      if (hit.action === 'recenter') {
        device.recenter()
        app.open('')
      } else if (hit.action) app.command(hit.action)
      return true
    }
    if (g.menu || press.pending) return false
    if (press.grip) events.dragControl(position, orientation)
    if (press.select && hit?.id) {
      if (!hand.inReach) {
        if (hit.id !== 'surface') app.go(hit.station, hit.id)
      } else if (hit.id !== 'surface') {
        app.use(hit.id, h, { point: volumes.relative(hit.id, hit.point) })
      } else {
        const plan = rayPlan(g, volumes, h, hit, rayLength)
        if (plan) app.use('surface', h, { point: plan.point, heading: plan.yaw, blocked: volumes.blocked })
      }
    } else if (!press.trigger && !press.squeeze && !press.released) events.sample(t)
    return g.menu !== wasOpen
  }
  function frame(frame, dt, t) {
    visuals.placements.fill(null)
    device.activeTarget = null
    if (!session || session.visibilityState !== 'visible') return
    const current = renderer.xr.getReferenceSpace()
    if (space !== current) {
      if (space) {
        space.removeEventListener('reset', rig.originChanged)
        rig.originChanged()
      }
      space = current
      space?.addEventListener('reset', rig.originChanged)
    }
    const viewerPose = space && frame?.getViewerPose(space)
    const viewer = trackedTransform(viewerPose)
    if (viewerPose?.emulatedPosition) rig.originChanged()
    const sources = controllerSources(session.inputSources, hands)
    for (const hand of hands) {
      const source = sources[hand.h]
      const disconnected = !source || (hand.source && source !== hand.source)
      if (disconnected && g.hands[hand.h] && g.putBack(hand.h)) volumes.refresh()
      if (source !== hand.source) {
        hand.events.reset()
        hand.bind(source)
      }
      if (source) hand.read(viewer ? frame : null, space)
      if (!hand.seen) hide(hand)
    }
    if (!viewer) return resolveGrips(hands, true)
    const jumped = rig.update(viewer, hands, dt, g.paused, g.seated)
    ui.place(rig.head, rig.heading(), jumped)
    // Both moving vessels and tools need current poses before either
    // release can run. A jump or a lost grip cannot land at a new pose.
    for (const hand of hands) {
      if (!hand.seen) continue
      hand.pose.tracked = !jumped && hand.continuous
      track(hand)
    }
    resolveGrips(hands, jumped || g.paused)
    let focus
    for (const hand of hands) {
      if (!hand.seen) continue
      const { hit, press } = hand
      // Don't replace the active tool's guide with whatever its hidden
      // laser happens to intersect across the room.
      if (hit?.id && hit.id !== 'surface' && (!press.grip || press.trigger || press.select)) {
        if (!focus || press.select || (!focus.press.select && hit.id === g.guide().target)) focus = hand
      }
      if (!jumped && hand.continuous && execute(hand, t)) break
    }
    device.activeTarget = focus?.hit
    for (const hand of hands) if (hand.seen) showHand(hand)
    ui.render(rig.head, device.activeTarget, focus?.h || 0, visuals.placements)
  }
  function action(e) {
    if (e.type === 'start') hands.forEach((h) => h.events.reset())
    const response = tactileEvent(g, e)
    if (!response) return
    const pulse = (h) => vibrate(h.pad, response.strength, response.duration)
    if (response.both) hands.forEach(pulse)
    else if (hands[e.hand]) pulse(hands[e.hand])
  }
  return device
}
