import * as THREE from 'three'
import { enterXR, supports } from '../../src/xr.ts'
import { TrackedStroke } from './launcher.js'
import { vibrate } from './input.js'
import { spatialUI } from './spatial-ui.js'
import { v } from './props.js'
import { clamp } from './parts.js'

function pointer(scene, left) {
  const group = new THREE.Group()
  const mat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0.69,
    toneMapped: false,
    depthTest: false,
    depthWrite: false,
  })
  const ray = new THREE.Mesh(new THREE.CylinderGeometry(0.00094, 0.0012, 1, 6).rotateX(-Math.PI / 2), mat)
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.009, 10, 7), mat)
  ray.renderOrder = 18
  dot.renderOrder = 19
  group.add(ray, dot)
  scene.add(group)
  const caster = new THREE.Raycaster()
  function aim(pose, ui, visible) {
    group.visible = visible && !!pose
    if (!group.visible) return
    group.position.copy(pose.position)
    group.quaternion.copy(pose.orientation)
    caster.ray.origin.copy(group.position)
    caster.ray.direction.set(0, 0, -1).applyQuaternion(group.quaternion)
    const target = ui.target(caster)
    if (!target && !ui.freeAim()) group.visible = false
    const d = target?.distance ?? 0.64
    mat.color.set(target?.code ? 0xffdc3b : left ? 0x61e5ff : 0xffffff)
    dot.position.z = -d
    dot.visible = !!target
    ray.scale.z = d
    ray.position.z = -0.5 * d
    return target?.code
  }
  return {
    aim,
    hide() {
      group.visible = false
    },
  }
}

export function headset(g, view, hud, dispatch, audio, controls) {
  const { scene, camera, root, renderer, combat, display } = view
  const xr = renderer.xr
  const previous = new Map(),
    signals = new Map()
  const forward = v(),
    orientation = new THREE.Quaternion(),
    base = v()
  const pointers = [pointer(scene, true), pointer(scene, false)]
  for (const p of pointers) p.hide()
  let session,
    ui,
    opening = false,
    locate = true,
    hold,
    trigger,
    hover
  let viewerLocated = false,
    waitForRelease = false
  supports('immersive-vr').then(hud.setVR)
  function clearHands() {
    hold = trigger = null
    g.cancel()
    combat.extension.set(0, 0, 0)
  }
  function interrupt() {
    clearHands()
    waitForRelease = true
    signals.clear()
    previous.clear()
    g.pause()
  }
  function end() {
    session = null
    interrupt()
    root.scale.setScalar(1)
    root.position.set(0, 0, 0)
    root.rotation.set(0, 0, 0)
    root.updateMatrixWorld()
    combat.anchor.set(0, 0, 0)
    combat.handedness = 1
    camera.position.set(0, 0, 0)
    camera.quaternion.identity()
    camera.near = 0.04
    camera.far = 240
    camera.scale.setScalar(1)
    camera.updateProjectionMatrix()
    pointers.forEach((p) => p.hide())
    ui?.hide()
    hud.setVR(true)
    view.resize()
  }

  async function enter() {
    if (opening || session) return
    controls.cancel()
    audio.unlock()
    opening = true
    try {
      ui ??= spatialUI(root, g)
      const next = await enterXR(renderer)
      session = next
      locate = true
      viewerLocated = false
      camera.near = 0.018
      camera.far = 36
      camera.updateProjectionMatrix()
      next.addEventListener('end', end, { once: true })
      next.addEventListener('visibilitychange', () => {
        if (next.visibilityState !== 'visible') interrupt()
      })
      for (const type of ['selectstart', 'selectend', 'squeezestart', 'squeezeend']) {
        next.addEventListener(type, (e) => {
          const on = signals.get(e.inputSource) ?? {}
          on[type.startsWith('select') ? 'trigger' : 'grip'] = type.endsWith('start')
          signals.set(e.inputSource, on)
        })
      }
    } catch {
      hud.notice('VR could not start. Check the headset connection and permission.', 4500)
    } finally {
      opening = false
    }
  }

  function recenter(viewer) {
    const pose = viewer.transform
    forward.set(0, 0, -1).applyQuaternion(orientation.copy(pose.orientation))
    const yaw = Math.atan2(-forward.x, -forward.z)
    root.rotation.set(0, yaw, 0)
    // Game lengths are decimeters. Align the bowl with a seated or
    // standing person's actual eye height, once, without moving the camera.
    root.scale.setScalar(0.1)
    root.position.copy(pose.position).sub(base.set(0, 0.645, 0.84).applyQuaternion(root.quaternion))
    root.updateMatrixWorld(true)
    locate = false
    combat.anchor.set(0, 0, 0)
  }

  function run(action) {
    if (action === 'exit') session?.end().catch(() => {})
    else if (action === 'recenter') locate = true
    else dispatch(action)
  }
  function mainAction() {
    return g.menu ? (g.menu === 'warehouse' ? 'equip' : 'back') : g.active ? 'strike' : 'start'
  }
  function snapshot(source, frame, space, i) {
    const aim = frame.getPose(source.targetRaySpace, space)
    const pose = source.gripSpace ? frame.getPose(source.gripSpace, space) : aim
    const pad = source.gamepad,
      buttons = pad?.buttons
    const sign = source.handedness === 'left' ? -1 : 1
    const index = source.handedness === 'none' ? i : sign < 0 ? 0 : 1
    const code = pointers[index]?.aim(aim?.transform, ui, !g.pull)
    const enabled = signals.get(source)
    const now = {
      source,
      sign,
      code,
      pad,
      pos: pose ? root.worldToLocal(v().copy(pose.transform.position)) : null,
      trigger: !!(buttons?.[0]?.pressed || enabled?.trigger),
      grip: !!(buttons?.[1]?.pressed || enabled?.grip),
      confirm: !!buttons?.[4]?.pressed,
      back: !!buttons?.[5]?.pressed,
    }
    const before = previous.get(source)
    previous.set(source, now)
    now.select = before && !before.trigger && now.trigger
    now.accept = before && !before.confirm && now.confirm
    now.cancel = before && !before.back && now.back
    now.squeeze = before && !before.grip && now.grip
    if (code && before && code !== before.code) vibrate(pad, 0.14, 17)
    return now
  }

  function pull(hands, ms) {
    const { anchor, extension } = combat
    if (hold) {
      const other = hands.find((h) => h.source === hold.source)
      if (!other?.pos || !other.grip) hold = null
      else {
        anchor.subVectors(other.pos, hold.pos).add(hold.offset)
        const mirror = hold.sign
        anchor.x = mirror * clamp(mirror * anchor.x, -1.1, 3.19)
        anchor.y = clamp(anchor.y, -1.31, 1.84)
        anchor.z = clamp(anchor.z, -1.37, 0.36)
      }
    }
    if (!trigger && g.phase === 'armed' && !waitForRelease) {
      const hand = hands.find((h) => h.pos && h.trigger && !h.code && h.source !== hold?.source)
      if (hand && g.grab(ms)) {
        combat.handedness = hand.sign
        trigger = { source: hand.source, stroke: new TrackedStroke(hand.pos, anchor, hand.sign) }
      }
    }
    if (!trigger) return
    const hand = hands.find((h) => h.source === trigger.source)
    const stroke = hand?.pos && trigger.stroke.motion(hand.pos, anchor)
    if (!stroke) {
      clearHands()
      waitForRelease = true
      return
    }
    extension.set(stroke.dx, stroke.dy, stroke.dz)
    g.draw(ms, stroke.distance, stroke.lateral)
    if (!hand.trigger || stroke.distance >= 1.2) {
      combat.release(g)
      trigger = hold = null
    }
  }

  function update(ms, frame, dt) {
    if (!session || !frame || frame.session !== session) return
    const space = xr.getReferenceSpace()
    const viewer = space && frame.getViewerPose(space)
    if (!viewer || session.visibilityState !== 'visible') {
      if (viewerLocated) interrupt()
      viewerLocated = false
      return
    }
    viewerLocated = true
    if (locate) recenter(viewer)
    ui.draw(ms, hover)
    pointers.forEach((p) => p.hide())
    const sources = [...session.inputSources].slice(0, 2)
    for (const source of previous.keys()) {
      if (!sources.includes(source)) {
        previous.delete(source)
        signals.delete(source)
      }
    }
    const hands = sources.map((source, i) => snapshot(source, frame, space, i))
    if (!hands.length && trigger) interrupt()
    if (hands.length && hands.every((h) => !h.trigger)) waitForRelease = false
    if (!trigger && !hold && hands.length === 1) combat.handedness = hands[0].sign
    hover = hands.find((h) => h.code)?.code ?? ''
    if ((g.phase !== 'armed' && g.phase !== 'countdown') || g.menu) {
      if (trigger || hold) clearHands()
      if (!g.active) combat.anchor.set(0, 0, 0)
    }
    for (const hand of hands) {
      if (hand.cancel) {
        clearHands()
        run(!g.menu && g.phase === 'result' ? 'setup' : 'back')
        return
      }
      if (hand.accept || (hand.select && hand.code)) {
        run(hand.accept ? mainAction() : hand.code)
        return
      }
      if (hand.select && !g.menu && g.phase === 'battle') {
        run('strike')
        return
      }
      if (g.menu === 'warehouse' && hand.pad) {
        const x = hand.pad.axes[2] ?? 0,
          y = hand.pad.axes[3] ?? 0
        if (Math.abs(x) > 0.16 || Math.abs(y) > 0.16)
          display.spin(x * dt * 3, Math.abs(y) > 0.16 ? y * dt * 2 : 0)
      }
      if (
        !g.menu &&
        hand.squeeze &&
        hand.pos &&
        !hold &&
        hand.source !== trigger?.source &&
        ['armed', 'countdown'].includes(g.phase)
      ) {
        combat.handedness = -hand.sign
        hold = { source: hand.source, sign: -hand.sign, pos: hand.pos, offset: combat.anchor.clone() }
        vibrate(hand.pad, 0.33, 51)
      }
    }
    if (!g.menu && ['armed', 'countdown'].includes(g.phase)) pull(hands, ms)
  }

  return {
    enter,
    update,
    draw(ms) {
      if (session && viewerLocated) ui.draw(ms, hover)
    },
    pulse(amount, ms) {
      if (!session) return
      for (const source of session.inputSources) vibrate(source.gamepad, amount, ms)
    },
  }
}
