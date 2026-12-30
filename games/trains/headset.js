import * as T from 'three'
import { enterXR, supports } from '../../src/xr.ts'
import { Glove, JOINTS, TIP } from './hands.js'
import { pressControl } from './input.js'
import { HIGH } from './line.js'
import { Tablet } from './tablet.js'
import { clamp } from './util.js'

const V = new T.Vector3(), W = new T.Vector3(), M = new T.Matrix4(), N = new T.Matrix4(), Q = new T.Quaternion(), E = new T.Euler(0, 0, 0, 'YXZ'), R = new T.Ray(), PLANE = new T.Plane()
const NEAR = 0.12, FAR = 1.9

/** Seated VR driving: hold levers, press buttons, touch the tablet. */
export function createHeadset(app) {
  const { renderer, rig } = app, root = new T.Group()
  root.visible = false
  rig.add(root)
  const makeHand = (right) => {
    const glove = new Glove(root, right)
    const beam = new T.Mesh(new T.CylinderGeometry(0.0009, 0.0016, 1, 6).translate(0, 0.5, 0).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: 0xfff1cc, transparent: true, opacity: 0.5, depthTest: false, depthWrite: false, toneMapped: false }))
    const dot = new T.Mesh(new T.SphereGeometry(0.0055, 12, 8), beam.material)
    beam.renderOrder = dot.renderOrder = 95
    root.add(beam, dot)
    return { right, glove, beam, dot, grip: new T.Matrix4(), palm: new T.Vector3(), tip: new T.Vector3(), ray: new T.Ray(), was: {}, held: null, poke: null, shift: new T.Vector3() }
  }
  const hands = [makeHand(false), makeHand(true)]
  const head = { p: new T.Vector3(), yaw: 0 }, zero = { p: new T.Vector3(), yaw: 0 }
  let session = null, fresh = true, turn = 0, wait = 0, opening = false, turned = false, warm = null
  const act = {
    change(how) {
      if (how === 'route') app.emit('reload')
      else if (how === 'air') app.setAir()
      else app.dress()
    },
    drive() {
      show(false)
      app.drive()
    },
    yard: () => app.yard(),
    close: () => show(false),
    view: (id) => (app.setView(id), show(false)),
    recenter: () => (fresh = true),
    leave: () => session?.end(),
  }
  const tablet = new Tablet(app, root, act)
  const pulse = (hand, power, ms) => hand.source?.gamepad?.hapticActuators?.[0]?.pulse?.(power, ms)?.catch?.(() => {})

  /** Opens the tablet in front of the player at reading height. */
  function show(on) {
    tablet.mesh.visible = on
    if (!on) return
    const menu = app.mode === 'menu', side = menu ? 0.34 : -0.1
    V.set(-Math.sin(head.yaw - side * 0.9), 0, -Math.cos(head.yaw - side * 0.9))
    tablet.mesh.position.copy(head.p).addScaledVector(V, menu ? 0.92 : 0.62)
    tablet.mesh.position.y -= menu ? 0.2 : 0.16
    face(tablet.mesh)
    tablet.draw()
  }
  const face = (o) => {
    V.subVectors(head.p, o.position)
    o.rotation.set(-Math.asin(clamp(V.y / V.length(), -1, 1)), Math.atan2(V.x, V.z), 0, 'YXZ')
  }
  function letGo(hand) {
    const k = hand.held
    hand.held = null
    if (!k || !app.session?.st) return
    k.held = false
    if (k.spring) k.write(app.session.st, k.min)
  }
  const release = () => hands.forEach((h) => {
    letGo(h)
    if (h.poke && app.room) pressControl(app, h.poke, false)
    h.poke = null
    h.was = {}
  })

  async function enter() {
    if (opening || session) return
    opening = true
    try {
      renderer.xr.setFramebufferScaleFactor(app.tier === 'low' ? 0.9 : 1)
      session = await enterXR(renderer)
      renderer.xr.setFoveation(0.7)
      session.addEventListener('end', left, { once: true })
      session.addEventListener('visibilitychange', () => session?.visibilityState !== 'visible' && release())
      renderer.xr.getReferenceSpace().addEventListener?.('reset', () => (fresh = true))
      root.visible = true
      fresh = true
      turn = 0
      app.camera.clearViewOffset()
      if (app.mode === 'pause') app.pause(false)
      app.emit('mode', app.mode)
    } catch (error) {
      console.error(error)
      session = null
      app.emit('vr', 'VR could not start. Check that the headset is connected and that this site may use it.')
    } finally {
      opening = false
    }
  }
  function left() {
    release()
    session = null
    root.visible = false
    renderer.xr.enabled = false
    app.camera.scale.setScalar(1)
    app.camera.quaternion.identity()
    app.resize()
    if (app.mode === 'drive') app.pause(true)
    app.emit('mode', app.mode)
  }
  app.on('view', () => {
    release()
    turn = 0
    fresh = true
  })
  app.on('mode', (m, done) => {
    if (done) tablet.done = done
    if (!app.xr) return
    release()
    fresh = true
    queueMicrotask(() => (tablet.want = m !== 'drive'))
  })

  /** Reads head, hands and buttons for this frame in reference space. */
  function read(frame, dt) {
    const space = renderer.xr.getReferenceSpace(), viewer = frame.getViewerPose(space)
    if (!viewer) return false
    const p = viewer.transform.position, o = viewer.transform.orientation
    head.p.set(p.x, p.y, p.z)
    head.yaw = E.setFromQuaternion(Q.set(o.x, o.y, o.z, o.w), 'YXZ').y
    for (const h of hands) h.seen = false
    for (const source of session.inputSources) {
      const h = hands[source.handedness === 'left' ? 0 : 1]
      if (source.targetRayMode === 'screen' || h.seen) continue
      const aim = frame.getPose(source.targetRaySpace, space)
      if (!aim) continue
      h.source = source
      M.fromArray(aim.transform.matrix)
      h.ray.origin.setFromMatrixPosition(M)
      h.ray.direction.set(0, 0, -1).transformDirection(M)
      if (source.hand) {
        let n = 0
        JOINTS.forEach((name, i) => {
          const joint = frame.getJointPose?.(source.hand.get(name), space)
          if (joint) h.glove.at[i].copy(joint.transform.position), n++
        })
        if (n < 20) continue
        h.palm.copy(h.glove.at[0]).add(h.glove.at[11]).multiplyScalar(0.5).lerp(h.glove.at[14], 0.35)
        const pinch = h.glove.at[4].distanceTo(h.glove.at[TIP]) < (h.pinch ? 0.032 : 0.019), fist = h.glove.at[14].distanceTo(h.glove.at[0]) < 0.085
        h.pinch = pinch
        h.now = { trigger: pinch, grip: pinch || fist, x: 0, y: 0 }
        h.tracked = true
      } else {
        const g = source.gripSpace && frame.getPose(source.gripSpace, space)
        if (!g) continue
        h.grip.fromArray(g.transform.matrix)
        h.palm.setFromMatrixPosition(h.grip)
        const b = source.gamepad?.buttons ?? [], a = source.gamepad?.axes ?? []
        h.now = { trigger: b[0]?.value > (h.was.trigger ? 0.3 : 0.6), grip: b[1]?.value > (h.was.grip ? 0.3 : 0.55), a: !!b[4]?.pressed, b: !!b[5]?.pressed, x: a[2] ?? 0, y: a[3] ?? 0 }
        h.tracked = false
        const fist = h.held || h.now.grip
        h.glove.shape(h.grip, fist ? 'fist' : h.near === 'button' || tablet.open ? 'point' : 'open', dt)
      }
      h.seen = true
      h.tip.copy(h.glove.at[TIP])
    }
    return true
  }

  /** Puts the player's head at the driver's eye, or on the platform. */
  app.on('rig', () => {
    if (!app.xr || !app.seat) return
    if (fresh && head.ok) {
      fresh = false
      zero.p.copy(head.p)
      zero.yaw = head.yaw
      tablet.place = true
    }
    const { seat } = app, route = app.world.route, v = app.service
    let yaw = seat.yaw + turn, stand = false
    V.copy(seat.eye)
    if (app.view === 'yard') {
      const side = v.platformSide, p = app.world.local(v.s + 2.5, side * 5.3, {})
      V.set(p.x, p.y + HIGH[route.def.sign], p.z)
      yaw = -p.h + side * 2.15 + turn
      stand = true
    }
    N.makeRotationY(yaw - zero.yaw)
    rig.matrix.makeTranslation(V)
    if (seat.matrix && !stand) rig.matrix.premultiply(seat.matrix)
    rig.matrix.multiply(N).multiply(M.makeTranslation(-zero.p.x, stand ? 0 : -zero.p.y, -zero.p.z))
  })

  app.on('before', (dt, frame) => {
    if (!app.xr || !frame || !session) return
    head.ok = read(frame, dt)
    if (!head.ok) return
    const [l, r] = hands, play = app.mode === 'drive'
    const tap = (h, key, run) => h.seen && h.now[key] && !h.was[key] && run()
    tap(l, 'a', () => play && show(!tablet.open))
    if (play) {
      tap(l, 'b', () => (app.cycle(1), show(false)))
      tap(r, 'b', () => app.session.act('doors', true, app.service.platformSide))
      if (r.seen && !!r.now.a !== !!r.was.a) app.session.act('horn', !!r.now.a)
      // Right stick: power and brake. Left stick: walk. Either side: turn.
      wait -= dt
      const y = r.seen && !r.held ? r.now.y : 0
      if (Math.abs(y) > 0.6) {
        if (wait <= 0) app.session.nudge(-Math.sign(y)), pulse(r, 0.4, 18), (wait = 0.26)
      } else wait = Math.min(wait, 0)
      if (l.seen && !l.held && (Math.abs(l.now.x) > 0.2 || Math.abs(l.now.y) > 0.2) && app.room) {
        E.setFromRotationMatrix(rig.matrix, 'YXZ')
        app.look.yaw = -(head.yaw - zero.yaw + (app.seat?.yaw ?? 0) + turn)
        app.walk(l.now.x * dt * 1.3, -l.now.y * dt * 1.3)
      }
    }
    const x = r.seen && !r.held ? r.now.x : 0
    if (Math.abs(x) > 0.7 && !turned) (turn -= Math.sign(x) * Math.PI / 6), (turned = true)
    else if (Math.abs(x) < 0.3) turned = false
  })

  /** Everything here runs in cab space, after the cab has moved. */
  function useCab(h, other) {
    const room = app.room, play = app.mode === 'drive' && app.view !== 'coach'
    h.near = null
    h.aimed = null
    h.shift.set(0, 0, 0)
    if (!room || !play) return letGo(h)
    M.copy(room.group.matrixWorld).invert().multiply(rig.matrixWorld)
    const palm = h.palm.clone().applyMatrix4(M), tip = h.tip.clone().applyMatrix4(M)
    if (h.held) {
      const k = h.held
      if (!h.now.grip && !(h.byTrigger && h.now.trigger)) {
        letGo(h)
        pulse(h, 0.2, 12)
        return
      }
      if (k.spring) k.write(app.session.st, k.min + (k.max - k.min) * clamp(palm.distanceTo(h.from) / 0.07))
      else {
        V.copy(palm).add(h.offset)
        const raw = room.valueAt(k, V)
        if (app.session.operate(k, raw)) pulse(h, 0.55, 22)
        k.raw = k.steps ? k.raw : raw
      }
      if (h.close) h.shift.subVectors(k.where, palm).transformDirection(N.copy(M).invert()).multiplyScalar(k.where.distanceTo(palm))
      return
    }
    // Touch: fingertip against a button face.
    let touch = null, near = 0.14
    for (const k of room.controls) {
      if (k.fixed || k.type === 'lever') continue
      const gap = tip.distanceTo(k.where)
      if (gap < near) (near = gap), (h.near = 'button')
      if (k.type === 'item') continue
      V.copy(tip).applyMatrix4(N.copy(k.base).invert())
      if (Math.abs(V.x) < k.reach + 0.006 && Math.abs(V.y) < k.reach + 0.006 && V.z < (h.poke === k ? 0.034 : 0.022) && V.z > -0.05) touch = k
    }
    if (touch !== h.poke && !h.pointed) {
      if (h.poke) pressControl(app, h.poke, false)
      h.poke = touch
      if (touch) pressControl(app, touch, true), pulse(h, 0.5, 24)
    }
    // Reach: the closest handle to the palm, or whatever the beam points at.
    let best = null, score = NEAR
    for (const k of room.controls) {
      if (k.type !== 'lever' && k.type !== 'item') continue
      if (other.held === k) continue
      const gap = Math.min(palm.distanceTo(k.where), k.wheel ? Math.abs(palm.distanceTo(k.where) - (k.r ?? 0)) : 9)
      if (gap < score) (score = gap), (best = k)
    }
    const close = !!best
    if (best) h.near = 'lever'
    if (!best && !touch) {
      R.copy(h.ray).applyMatrix4(M)
      let q = 1
      for (const k of room.controls) {
        if (k.fixed || other.held === k) continue
        const along = V.subVectors(k.where, R.origin).dot(R.direction)
        if (along < 0.05 || along > FAR) continue
        const miss = R.distanceToPoint(k.where) / Math.max(k.reach * 1.1, along * 0.035)
        if (miss < q) (q = miss), (best = k), (h.aimed = { along })
      }
    }
    h.best = best
    if (!best) {
      if (h.pointed && !h.now.trigger) pressControl(app, h.pointed, false), (h.pointed = null)
      return
    }
    const grab = h.now.grip && !h.was.grip, pull = h.now.trigger && !h.was.trigger
    if (best.type === 'lever' ? grab || pull : false) {
      h.held = best
      h.byTrigger = pull
      h.close = close
      h.from = palm.clone()
      h.offset = new T.Vector3().subVectors(best.where, palm)
      best.held = true
      best.raw = best.read(app.session.st)
      pulse(h, 0.7, 30)
    } else if (best.type === 'item' ? grab || pull : pull) {
      pressControl(app, best, true)
      h.pointed = best
      pulse(h, 0.6, 26)
    }
    if (h.pointed && !h.now.trigger && !h.now.grip) pressControl(app, h.pointed, false), (h.pointed = null)
  }
  /** Returns true when the hand is using the tablet. */
  function usePanel(h) {
    if (!tablet.open || h.held) return false
    const m = tablet.mesh
    m.updateMatrix()
    N.copy(m.matrix).invert()
    const g = m.geometry.parameters
    V.copy(h.tip).applyMatrix4(N)
    let u = V.x / g.width, v = V.y / g.height, touching = V.z < 0.012 && V.z > -0.05
    const hover = V.z < 0.12 && V.z > -0.05 && Math.abs(u) < 0.5 && Math.abs(v) < 0.5
    h.aimed = null
    if (!hover) {
      touching = false
      PLANE.setFromNormalAndCoplanarPoint(W.set(0, 0, 1).transformDirection(m.matrix), m.position)
      const at = h.ray.intersectPlane(PLANE, V)
      if (!at) return false
      const along = at.distanceTo(h.ray.origin)
      at.applyMatrix4(N)
      u = at.x / g.width
      v = at.y / g.height
      if (Math.abs(u) > 0.5 || Math.abs(v) > 0.5) return false
      h.aimed = { along }
    }
    const spot = tablet.spot(u, v)
    if (spot) tablet.next = spot
    const go = hover ? touching && !h.touching : h.now.trigger && !h.was.trigger
    h.touching = touching
    if (go && spot) {
      pulse(h, 0.6, 24)
      tablet.press(spot)
    }
    return true
  }
  app.on('after', (dt) => {
    if (!app.xr || !head.ok) return
    if (tablet.place) {
      tablet.place = false
      if (app.mode !== 'drive' || tablet.open) show(true)
      else show(false)
      // Job card above the windshield, clear of the track and the dials.
      const room = app.room, side = room ? -room.sill : -1
      V.set(side * 0.2, 0.27, -0.8).applyAxisAngle(W.set(0, 1, 0), head.yaw)
      tablet.note.position.copy(head.p).add(V)
      face(tablet.note)
    }
    if (tablet.want != null) {
      if (!tablet.want || !fresh) show(tablet.want)
      tablet.want = null
    }
    tablet.note.visible = app.mode === 'drive' && app.profile.settings.hints && !tablet.open
    tablet.next = null
    const lit = []
    hands.forEach((h, i) => {
      h.glove.group.visible = h.seen
      h.beam.visible = h.dot.visible = false
      if (!h.seen) return letGo(h)
      const panel = usePanel(h)
      if (!panel) useCab(h, hands[1 - i])
      const k = h.held ?? (panel ? null : h.best)
      if (k && app.room) lit.push(k)
      if (h.aimed && !h.held) {
        h.beam.visible = h.dot.visible = true
        h.beam.position.copy(h.ray.origin)
        h.beam.quaternion.setFromUnitVectors(W.set(0, 0, -1), h.ray.direction)
        h.beam.scale.set(1, 1, h.aimed.along)
        h.dot.position.copy(h.ray.origin).addScaledVector(h.ray.direction, h.aimed.along)
      }
      if (h.shift.lengthSq()) h.glove.slide(h.shift)
      h.glove.elbow.set(h.right ? 0.24 : -0.24, -0.48, 0.06).applyAxisAngle(W.set(0, 1, 0), head.yaw).add(head.p)
      h.glove.draw()
      h.was = h.now
      h.best = null
    })
    for (const k of warm ?? []) if (!lit.includes(k)) app.room?.controls.includes(k) && app.room.hover(k, false)
    for (const k of lit) app.room.hover(k, true)
    warm = lit
    if (tablet.next?.label !== tablet.hot?.label || tablet.next?.x !== tablet.hot?.x || tablet.next?.y !== tablet.hot?.y) (tablet.hot = tablet.next), tablet.draw()
    tablet.update(dt)
  })
  const ready = supports('immersive-vr').then((ok) => ({ ok, note: ok ? '' : isSecureContext ? 'Open this page in a headset browser to drive in VR.' : 'VR needs HTTPS or localhost.' }))
  return { enter, ready, tablet, hands }
}
