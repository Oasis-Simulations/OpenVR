import { Vector3, Quaternion } from 'three'
import { overFood } from './blade.js'
import { BOARD, clamp } from './layout.js'
import { pointerMotion } from './motion.js'
import { cutPoint, positionOf } from './targets.js'
import { projectedLip } from './rim.js'
import { gestureFor } from './technique.js'
import { bastePose, liftPose, poseAtTip, pourPose, probePose, stirPose, sweepRadius } from './pointer-pose.js'

export { poseAtTip }

const up = new Vector3(0, 1, 0)
export function pointerWork(app, view, g, volumes, visuals, project, cast, targetVolume, modelHit) {
  const { pose } = view
  const point = new Vector3(),
    origin = new Vector3(),
    aim = new Vector3(),
    normal = new Vector3(),
    frame = new Quaternion(),
    inverse = new Quaternion()
  // Base the stroke on the original ingredient. Slices accumulating on
  // either side must never widen the trigger or lengthen the next swipe.
  function cutProjection(hit, x, y, approach) {
    const base = positionOf(g, hit.id)
    const center = point.set(base.x, hit.y, base.z)
    const w = hit.uncutWidth || hit.w
    const screen = project({ center, w })
    if (!screen) return
    screen.radius = Math.max(24, screen.radius)
    screen.initial = base
    screen.plane = hit.y
    // The last cut through a pair of tomatoes can project beyond the
    // original radius. Let a swipe start on the actual line, keeping the
    // same radius and drop distance as a swipe through the middle.
    const at = cutPoint(g, hit.id)
    const line = project({ center: point.copy(at), w })
    const distance = (p) => (p ? Math.hypot(x - p.x, approach ? 0 : y - p.y) : Infinity)
    if (
      line &&
      (!approach || y < line.y) &&
      distance(line) < Math.min(distance(screen), distance(project(hit)))
    ) {
      screen.x = line.x
      screen.y = line.y
      screen.plane = at.y
    }
    return screen
  }
  function leadIn(x, y, reach) {
    let best = Infinity,
      chosen
    for (const o of volumes.all()) {
      if (g.loc(o.id) !== 'board' || g.chopped(o.id)) continue
      const p = cutProjection(o, x, y, true)
      if (!p || p.distance > reach) continue
      const lead = p.y - y,
        dx = Math.abs(x - p.x)
      if (lead <= 0 || lead > Math.max(71, 1.55 * p.radius) || dx >= 0.99 * p.radius) continue
      if (lead + dx < best) {
        best = lead + dx
        chosen = o
      }
    }
    return chosen
  }
  function begin(a, hit) {
    const kind = gestureFor(g, hit.id)
    if (!kind || !hit.center || hit.id === 'board') return
    const approach = a.lead === hit
    const center =
      kind === 'cut'
        ? cutProjection(hit, a.x, a.y, approach)
        : kind === 'crack'
          ? hit.lip?.screen
          : project(hit)
    if (!center) return
    const cut = kind === 'cut' || kind === 'crack'
    const radius = Math.max(cut ? 24 : 19, center.radius)
    const motion = pointerMotion(kind, center.x, center.y, radius, performance.now() * 0.001)
    motion.sy = a.y
    motion.tool = g.hands[0]
    motion.target = hit.id
    motion.lip = hit.lip
    motion.hold = a.drag
    motion.approach = approach
    motion.aimY = approach ? center.y : a.y
    motion.pose = {
      position: new Vector3(),
      quaternion: new Quaternion(),
      target: hit.id,
      kind,
      tool: motion.tool,
      flow: 0,
      stir: kind === 'stir' ? hit.id : null,
    }
    if (kind === 'cut') {
      motion.plane = center.plane
      motion.initial = center.initial
    }
    a.motion = motion
    a.hit = hit
    track(a, false)
  }
  // Work in the original food frame as the pile of slices grows.
  // A supported dish may move and tilt between samples.
  function workFrame(m, o) {
    const id = m.target === 'steak' && g.loc('steak') === 'rest' ? 'rest' : m.target
    if (id === g.hands[1] || m.kind === 'crack') {
      origin.copy(view.items[id].position)
      frame.copy(view.items[id].quaternion)
    } else {
      origin.copy(positionOf(g, id))
      frame.setFromAxisAngle(up, g.items[id]?.yaw || 0)
    }
    normal.copy(up).applyQuaternion(frame)
    inverse.copy(frame).invert()
    // Intersect at the visible opening, then extend the tool below it.
    // Using the floor directly would miss the back of a deep pot.
    return m.kind === 'cut' ? m.plane - origin.y : origin.distanceTo(o.center)
  }
  function projectToWork(x, y, height) {
    const ray = cast(x, y)
    const slope = ray.direction.dot(normal)
    if (slope >= -0.0001 || normal.y < 0.48) return false
    const t = (height + point.subVectors(origin, ray.origin).dot(normal)) / slope
    if (!(t > 0 && t <= 2.5)) return false
    ray.at(t, aim).sub(origin).applyQuaternion(inverse)
    return Number.isFinite(aim.x + aim.z)
  }
  function knifePose(m, p, o, yaw, hit, t) {
    const { target, depth } = m
    const at = cutPoint(g, target)
    const line = point.subVectors(at, origin).applyQuaternion(inverse).x
    let error = aim.x - line
    if (m.surface > BOARD) {
      const x = aim.x,
        z = aim.z
      if (
        projectToWork(m.pointerX, m.aimY, m.surface - origin.y) &&
        overFood(g, target, aim.x) &&
        (!g.assist || Math.abs(aim.x - line) < Math.abs(error))
      ) {
        error = aim.x - line
      } else aim.set(x, 0, z)
    }
    if (g.assist) {
      // Keep a short swipe through the marker lined up even when the
      // visible slices expand and the slot moves to fit them on the wood.
      for (const center of [m.initial, o.center]) {
        const dx = aim.x - point.subVectors(center, origin).applyQuaternion(inverse).x
        if (Math.abs(dx) < Math.abs(error)) error = dx
      }
      // Treat the width of a fingertip on the projected line as centred.
      if (Math.abs(error) < 0.006) error = 0
    }
    // Match the blade against the standing food, not a round already
    // lying on the board. A short assisted stroke can use the guide.
    if (!overFood(g, target, line + error)) {
      if (g.assist && Math.abs(error) <= 0.024) error = 0
      else {
        m.valid = false
        return
      }
    }
    const spread = target === 'asparagus' ? 0.109 : target === 'chives' ? 0.093 : 0.062
    if (Math.abs(error) > spread) {
      m.valid = false
      return
    }
    const crush = target === 'garlic' && g.id === 'steak'
    const lift = crush ? 0.047 : Math.max(0.067, at.y - BOARD + 0.026)
    const facing = Math.cos(yaw) < 0 ? -1 : 1
    // The steel draws across the same piece of food. Keep the contact on
    // the straight part of the edge, behind the last 8 cm of curved tip.
    const travel = crush ? 0 : clamp((depth - 0.5) * 0.05 + aim.z * facing, -0.065, 0.037)
    if (m.lifted && !depth) {
      m.raisedAt = t
      m.startDraw = travel
    }
    const height = BOARD - origin.y + (crush ? 0.012 : 0.002) + (1 - depth) * lift
    aim.set(line + error, height, 0)
    const pitch = crush ? 0 : -0.18 * (1 - depth)
    poseAtTip(p, 'knife', aim, pitch, facing < 0 ? Math.PI : 0, crush ? Math.PI / 2 : 0)
    // Center the broad face on the clove.
    p.position.add(point.set(0, crush ? -0.025 : 0, travel).applyQuaternion(p.quaternion))
    // Stay at the old contact until the blade lifts clear of the board.
    if (!hit && !m.lifted && m.rest) {
      point.subVectors(m.rest, origin).applyQuaternion(inverse)
      p.position.x += depth * (point.x - p.position.x)
      p.position.z += depth * (point.z - p.position.z)
    }
    if (!hit) return
    m.rest ??= new Vector3()
    m.rest.copy(p.position).applyQuaternion(frame).add(origin)
    const draw = Math.abs(travel - (m.startDraw ?? travel))
    return {
      cutPoint: aim.clone().applyQuaternion(frame).add(origin),
      speed: Math.hypot(lift, draw) / Math.max(0.008, t - (m.raisedAt ?? m.first)),
      offset: error,
      draw,
      accuracy: clamp(1 - Math.max(0, Math.abs(error) - 0.002) / 0.072, 0, 1),
    }
  }
  function track(a, show = true) {
    const m = a.motion
    const { kind, tool, target, radius: r, pose: p } = m
    const o = targetVolume(target)
    if (!o || tool !== g.hands[0]) {
      m.valid = false
      visuals.gestures[0] = null
      return
    }
    if (kind !== gestureFor(g, target)) return
    const t = performance.now() * 0.001
    // A continuous rocking stroke must acquire the new guide on the
    // upstroke. On a rotated bunch it can be well behind the first one.
    let cut
    if (kind === 'cut') {
      m.pointerX = a.x
      if (a.y <= m.sy && (m.lifted || m.sy - a.y >= m.lift)) {
        if (m.did) {
          const next = cutProjection(o, a.x, a.y, false)
          if (next) {
            m.plane = next.plane
            m.aimY = a.y
            m.x = next.x
            m.y = next.y
          }
        }
        // Sample the actual visible shoulder at the top of the stroke
        // once. Keep that depth throughout the descent, so dragging down
        // follows the blade instead of sliding along the curved skin.
        const food = view.items?.[target]
        if (food?.isObject3D && modelHit) {
          cast(a.x, m.aimY)
          const contact = modelHit(food)?.point
          m.surface = contact?.y
          // The face can extend below the projected centre of a tall
          // tomato or onion. Allow a downstroke starting on the solid
          // flesh without widening the trigger over bare wood.
          if (contact && contact.y > BOARD + 0.008 && a.y > m.y) {
            const local = food.worldToLocal(contact)
            if (overFood(g, target, local.x)) m.y = a.y
          }
        }
      }
      cut = m.sample(a.x, a.y, t)
    }
    const plane = workFrame(m, o)
    const sweep = kind === 'stir' || kind === 'baste'
    // Preserve the original depth on the worktop while steering an
    // insertion sideways. Sweeps and pours can move freely in both axes.
    let px = a.x,
      py = a.y,
      aimY = m.aimY
    if (!sweep && target === g.hands[1] && kind !== 'crack') {
      // Keep the gesture relative to the dish if the support hand moves.
      const center = project(o)
      if (center) {
        const scale = r / Math.max(19, center.radius)
        px = m.x + (a.x - center.x) * scale
        py = m.y + (a.y - center.y) * scale
        aimY = center.y + (m.aimY - m.y) / scale
      }
    }
    if (sweep || kind === 'pour') aimY = a.y
    if (kind !== 'crack' && !projectToWork(a.x, aimY, plane)) {
      m.sample(NaN, NaN, t)
      visuals.gestures[0] = null
      return
    }
    if (sweep) {
      px = m.x + (aim.x / sweepRadius[target]) * r
      py = m.y + (aim.z / sweepRadius[target]) * r
    }
    const hit = kind === 'cut' ? cut : m.sample(px, py, t)
    let contact
    if (m.valid) {
      p.depth = m.depth
      const steer = clamp((px - m.x) / r, -1, 1)
      point.set(Math.sin(pose.yaw), 0, Math.cos(pose.yaw)).applyQuaternion(inverse)
      const yaw = Math.atan2(point.x, point.z)
      if (kind === 'cut') contact = knifePose(m, p, o, yaw, hit, t)
      else if (kind === 'crack') {
        p.position.copy(m.lip.local)
        p.position.y += 0.065 * (1 - m.depth)
        p.quaternion.identity()
      } else if (kind === 'stir') stirPose(p, g, aim, yaw)
      else if (kind === 'baste') bastePose(p, m, aim, yaw)
      else if (kind === 'probe') probePose(p, aim, yaw, steer)
      else if (kind === 'pour') pourPose(p, g, aim, origin, frame, pose.yaw, steer)
      else liftPose(p, g, aim, yaw, steer)
      if (m.valid && kind !== 'pour') {
        p.position.applyQuaternion(frame).add(origin)
        p.quaternion.premultiply(frame)
      }
    }
    if (show) visuals.gestures[0] = m.valid ? p : null
    if (!hit || !m.valid) return
    m.attempted = true
    if (
      app.use(target, 0, {
        accuracy: 1,
        ...contact,
        physical: true,
        explicitPour: kind === 'pour',
        crackPoint: m.lip?.local,
      })
    )
      m.did++
    // Keep the tool under the finger until release, even when the
    // measured portion is complete or the next ingredient becomes active.
    if (g.hands[0] !== tool) visuals.gestures[0] = null
  }
  function eggTarget(hit, x, y, touch, reach) {
    if (g.hands[0] !== 'eggs' || g.id !== 'eggs') return hit
    const lip = projectedLip(view.items.mix, project, x, y, touch, reach)
    if (!lip || (hit && hit.id !== 'mix' && hit.distance < lip.screen.distance - 0.14)) return hit
    return { ...targetVolume('mix'), distance: lip.screen.distance, lip }
  }
  return { begin, track, leadIn, eggTarget }
}
