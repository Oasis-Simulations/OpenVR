import { Vector3, Quaternion, Euler } from 'three'
import { BOARD, clamp } from './layout.js'
import { brothSurface } from './cooking.js'
import { pointerMotion } from './motion.js'
import { cutPoint, positionOf } from './targets.js'
import { toolTip, spoutHeight } from './hands.js'
import { projectedLip } from './rim.js'

import { gestureFor } from './technique.js'

const euler = new Euler(0, 0, 0, 'YXZ'),
  offset = new Vector3()
export function poseAtTip(item, id, tip, pitch, yaw, roll) {
  item.quaternion.setFromEuler(euler.set(pitch, yaw, roll, 'YXZ'))
  const anchor = toolTip[id]
  if (anchor) offset.fromArray(anchor)
  else if (id === 'mix') offset.set(-0.109, 0.121, 0)
  else offset.set(0, spoutHeight[id] || 0, 0)
  item.position.copy(tip).sub(offset.applyQuaternion(item.quaternion))
}
export function pointerWork(app, view, g, volumes, visuals, project, cast, targetVolume) {
  const { pose } = view
  const point = new Vector3()
  // Base the stroke on the original ingredient. Slices accumulating on
  // either side must never widen the trigger or lengthen the next swipe.
  function cutProjection(hit) {
    const base = positionOf(g, hit.id)
    const center = point.set(base.x, hit.y, base.z)
    const screen = project({ center, w: hit.uncutWidth || hit.w })
    if (!screen) return
    screen.radius = Math.max(24, screen.radius)
    return screen
  }
  function leadIn(x, y, reach) {
    let best = Infinity,
      chosen
    for (const o of volumes.all()) {
      if (g.loc(o.id) !== 'board' || g.chopped(o.id)) continue
      const p = cutProjection(o)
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
    const center = kind === 'cut' ? cutProjection(hit) : kind === 'crack' ? hit.lip?.screen : project(hit)
    if (!center) return
    const cut = kind === 'cut' || kind === 'crack'
    const radius = Math.max(cut ? 24 : 19, center.radius)
    const motion = pointerMotion(kind, center.x, center.y, radius, performance.now() * 0.001)
    motion.sy = a.y
    motion.tool = g.hands[0]
    motion.target = hit.id
    motion.lip = hit.lip
    motion.hold = a.drag
    motion.approach = a.lead === hit
    a.motion = motion
    a.hit = hit
    track(a, false)
  }
  function track(a, show = true) {
    const m = a.motion
    const { kind, tool, target, radius: r } = m
    const o = targetVolume(target)
    if (!o || tool !== g.hands[0] || kind !== gestureFor(g, target)) return
    const t = performance.now() * 0.001
    const x = a.x,
      y = a.y
    let dx = (x - m.x) / r,
      dy = (y - m.y) / r
    const to = point.copy(o.center)
    const base = target === g.hands[1] ? view.items[target].position : positionOf(g, target)
    let pitch = 0,
      roll = 0,
      yaw = pose.yaw
    let px = x,
      py = y
    const surface =
      target === 'mix'
        ? 0.059
        : target === 'pot'
          ? g.cook.stock
            ? brothSurface(g.cook, g.cook.plate.soup)
            : 0.046
          : target === 'sheet'
            ? 0.056
            : 0.033
    if (kind === 'stir' || kind === 'baste') {
      // Intersect the pointer ray with the liquid plane. A circle in the
      // vessel is an ellipse on the screen, especially at a shallow angle.
      const ray = cast(x, y)
      // Project against the visible opening. The hand extends the tool
      // to the food below it, even behind a steep pot wall.
      const plane = o.y
      const depth = (plane - ray.origin.y) / ray.direction.y
      if (!Number.isFinite(depth) || depth <= 0 || depth > 2.5) {
        m.sweep.reset()
        return
      }
      ray.at(depth, to)
      const width = target === 'mix' ? 0.099 : target === 'pot' ? 0.132 : 0.137
      dx = (to.x - o.x) / width
      dy = (to.z - o.z) / width
      px = m.x + dx * r
      py = m.y + dy * r
      pitch = -2.71
      roll = clamp(-dx * 0.38, -0.46, 0.46)
      to.y = base.y + surface
      to.y +=
        kind === 'baste'
          ? 0.104 * clamp((0.87 - Math.hypot(dx, dy)) / 0.61, 0, 1)
          : 0.012 * Math.sin(dx * 3 + dy * 2)
    }
    const hit = m.sample(px, py, t)
    const depth = m.depth
    let accuracy = 1
    if (kind === 'cut') {
      const food = cutPoint(g, target)
      const spread = target === 'asparagus' ? 0.109 : target === 'chives' ? 0.093 : 0.062
      const turn = g.items[target].yaw
      // Blade follows the fingertip horizontally. While hints are enabled,
      // the central stroke is guided onto the next anatomical cut line.
      const line = project({ center: point.set(food.x, o.y, food.z), w: o.w })
      const lineError = line ? (x - line.x) / r : dx
      const error = (g.assist && Math.abs(dx) < Math.abs(lineError) ? dx : lineError) * spread
      const actual = clamp(error, -spread, spread)
      const ideal = food
      const crush = target === 'garlic' && g.id === 'steak'
      roll = crush ? Math.PI * 0.5 : 0
      yaw = turn
      to.set(
        ideal.x + Math.cos(turn) * actual,
        BOARD + (crush ? 0.018 : 0.002) + (1 - depth) * Math.max(0.074, food.y - BOARD + 0.026),
        ideal.z - Math.sin(turn) * actual,
      )
      accuracy = clamp(1 - Math.hypot(to.x - food.x, to.z - food.z) / 0.072, 0, 1)
      if (Math.abs(error) > spread * 0.99) m.valid = false
    } else if (kind === 'crack') {
      const bowl = view.items.mix
      to.copy(m.lip.local).applyQuaternion(bowl.quaternion).add(bowl.position)
      to.y += 0.065 * (1 - depth)
    } else if (kind === 'pour') {
      roll =
        depth *
        (tool === 'ladle' ? -1.26 : tool === 'mix' ? 1.46 : tool.toLowerCase().includes('salt') ? 2.85 : 2.08)
      pitch = tool === 'ladle' ? -1.76 : 0
      to.y = base.y + surface + 0.099 + (target === 'pot' ? 0.098 : 0) + 0.073 * (1 - depth)
      to.x += clamp(dx, -1, 1) * 0.055
      to.z += clamp(dy, -1, 1) * 0.035
    } else if (kind === 'probe') {
      to.x += clamp(dx, -1, 1) * 0.045
      to.z -= target === 'sheet' ? 0.046 : 0
      to.y = base.y + 0.032 + 0.131 * (1 - depth)
      pitch = -2.82
    } else if (kind === 'dip' || kind === 'flip') {
      pitch = kind === 'dip' ? -1.86 : -1.72
      to.y = base.y + surface + (kind === 'dip' ? 0.144 * (1 - depth) : 0.13 * Math.sin(depth * Math.PI))
      to.x += clamp(dx, -1, 1) * 0.069
      if (kind === 'flip') roll = -Math.PI * depth
    }
    if (show) {
      if (m.valid) {
        const p = (visuals.gestures[0] ??= { position: new Vector3(), quaternion: new Quaternion() })
        p.target = target
        p.kind = kind
        p.depth = depth
        p.tool = tool
        if (kind === 'pour') {
          p.flow = clamp((depth - 0.58) / 0.42, 0, 1)
          p.flowTarget = target
          p.outlet ??= new Vector3()
          p.outlet.copy(to)
        } else p.flow = 0
        p.stir = kind === 'stir' ? target : null
        p.stirX = dx
        p.stirZ = dy
        poseAtTip(p, tool, to, pitch, yaw, roll)
      } else visuals.gestures[0] = null
    }
    if (!hit || !m.valid) return
    m.attempted = true
    if (
      app.use(target, 0, {
        accuracy,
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
