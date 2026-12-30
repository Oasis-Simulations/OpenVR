import { clamp, mod } from './catalog.js'

const throttle = { keys: 'W', pad: 'RT', touch: 'the yellow pedal', vr: 'right trigger' }
const boost = { keys: 'Hold Space', pad: 'Hold A', touch: 'Hold the bolt', vr: 'Squeeze either grip' }

export function distance(metres, metric) {
  return Math.round(Math.max(0, metres) * (metric ? 1 : 3.28084)) + (metric ? ' m' : ' ft')
}

// Use unwrapped progress to find the next position, and the actual view
// from the helm to find traffic. A lapped boat can still be in a blind spot.
export function readField(r, metric, out) {
  const b = r.player
  const lead = b.position === 1
  const target = r.order[lead ? 1 : b.position - 2]
  out.left = out.right = 0
  out.gap = ''
  out.lead = lead
  if (!target || r.time < 0.68 || r.done) return
  const gap = Math.abs((target.finish === null ? target.d : r.total) - b.d)
  const name = target.finish !== null ? 'Finish' : lead ? 'Lead' : target.name
  out.gap = name + '  ·  ' + (gap >= r.course.length ? '1+ lap' : distance(gap, metric))
  if (b.wrong || b.reset || b.v < 9) return
  const sin = Math.sin(b.yaw),
    cos = Math.cos(b.yaw)
  for (const o of r.boats) {
    if (o.player || o.finish !== null || o.reset) continue
    const x = o.x - b.x,
      z = o.z - b.z
    const front = x * sin - z * cos
    if (front > 6 || front < -24) continue
    const side = x * cos + z * sin
    const lateral = Math.abs(side)
    if (lateral < 1.2 || lateral > 18) continue
    const closing = clamp((o.v - b.v) / 15)
    const urgency = clamp((18 - lateral) / 9) * clamp((front + 15 + 9 * closing) / 11) * clamp((6 - front) / 5)
    if (side < 0) out.left = Math.max(out.left, urgency)
    else out.right = Math.max(out.right, urgency)
  }
}

// Teach one action at a time during play. Progress lives with the race so
// pausing, changing devices or reopening settings cannot restart a lesson.
export function guidance(r, device, novice) {
  const { player: b, time: t } = r
  if (t < 0) {
    if (b.spool >= 0.9) return 'Launch ready'
    if (r.auto) return 'Auto throttle'
    return 'Hold ' + throttle[device] + ' to launch'
  }
  if (r.done || b.wrong || b.braking || b.reset) return ''
  if (b.v < 3 && b.throttle < 0.2 && (t < 12 || b.progress < 1))
    return 'Hold ' + throttle[device] + ' to accelerate'
  if (!novice || t < 1 || t > 20 || b.lap > 1 || b.v < 12 || b.air || b.ramp) return ''
  if (t < 4.3 && !r.usedBoost) return boost[device] + ' to boost'
  if (t < 8 && !b.pickups && b.fuel < b.props.capacity - 7) {
    for (const f of r.course.fuel) {
      const gap = mod(f.d - b.d, r.course.length)
      if (gap > 20 && gap < 2.3 * b.v && Math.abs(f.s - b.s) < 16) return 'Aim for cyan fuel'
    }
  }
  if (t < 8 && !b.jumps) {
    for (const f of r.course.ramps) {
      const gap = mod(f.d - b.d, r.course.length)
      if (gap > 40 && gap < 2.2 * b.v && Math.abs(f.s - b.s) < 17) return 'Line up with the yellow ramp'
    }
  }
  if (t > 7 && b.draft > 0.46 && !b.boost && b.fuel > 12) return 'Pull out and boost to pass'
  return ''
}
