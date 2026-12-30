// What a shot was, and what it teaches. Everything here is measured from
// the release and the flight the physics then produced.
import { HOOP, COURT, predict, idealRelease, threePointer, DEEP } from './physics.js'

const deg = 180 / Math.PI

// Shot-tracking data puts the best shooters at about 45° and a little
// past the middle of the rim, within a few centimetres of centre.
export const IDEAL = { entry: 45, depth: HOOP.inner + DEEP, side: 0 }

export const ZONES = ['paint', 'midrange', 'corner three', 'wing three', 'top three', 'deep']
export function zone(x, z) {
  const far = Math.hypot(x, z)
  if (!threePointer(x, z)) return Math.abs(x) < COURT.laneHalf && z < COURT.freeThrow + 0.1 ? 'paint' : 'midrange'
  if (far > 8.4) return 'deep'
  if (z < 1.6) return 'corner three'
  return Math.abs(Math.atan2(x, z)) < 0.44 ? 'top three' : 'wing three'
}

// The slice of rim a ball can drop through cleanly at this angle,
// measured front to back along its path.
export function margin(entry, r = 0.1193) {
  const s = Math.sin(entry / deg)
  return s <= 0 ? 0 : Math.max(0, 2 * HOOP.inner - (2 * r) / s)
}

// Describe a release before anything has been hit.
export function measure(e, ball) {
  const { p, v } = e
  const far = Math.hypot(p.x, p.z)
  // Straight under the rim there is no shot line. Face the board.
  const ux = far > 1e-6 ? -p.x / far : 0,
    uz = far > 1e-6 ? -p.z / far : -1
  const flat = Math.hypot(v.x, v.z)
  const speed = Math.hypot(v.x, v.y, v.z)
  const angle = Math.atan2(v.y, flat)
  // A shot is worth what the shooter's feet say, not the outstretched hand.
  const feet = e.feet ?? p
  const shot = {
    x: feet.x,
    z: feet.z,
    height: p.y,
    distance: Math.hypot(feet.x, feet.z),
    three: threePointer(feet.x, feet.z),
    zone: zone(feet.x, feet.z),
    speed,
    angle: angle * deg,
    spin: e.spin / (2 * Math.PI),
    measured: e.measured,
    helped: e.helped,
    aim: Math.atan2(v.z * ux - v.x * uz, v.x * ux + v.z * uz) * deg,
    rim: 0,
    board: 0,
    other: 0,
    result: 'flight',
    made: false,
  }
  // Where it would cross the rim's height with nothing in the way.
  const hit = predict(p, v, e.w, ball)
  if (hit) {
    shot.entry = hit.entry
    shot.apex = hit.apex
    shot.time = hit.t
    // Along the shot line from the front of the rim, and across it.
    shot.depth = hit.x * ux + hit.z * uz + HOOP.inner
    // Positive is to the shooter's right.
    shot.side = hit.z * ux - hit.x * uz
    shot.margin = margin(hit.entry, ball.r)
  } else {
    shot.entry = 0
    shot.depth = -far
    shot.side = 0
    shot.margin = 0
  }
  // The pace this arc needed, where that shot would have come down,
  // and how far off the player was.
  // `room` is how much the ball would clear the rim by, front and back,
  // at that pace. None at all means this arc cannot drop clean from here
  // however hard it is thrown.
  const ideal = idealRelease(p, angle, e.spin, ball)
  const need = ideal ? ideal.speed : 0
  shot.need = need
  shot.room = ideal ? ideal.room : 0
  shot.pace = need ? speed / need - 1 : 0
  shot.ideal = IDEAL.depth
  if (need) {
    const c = Math.cos(angle) * need
    const best = predict(p, { x: ux * c, y: Math.sin(angle) * need, z: uz * c }, { x: -uz * e.spin, y: 0, z: ux * e.spin }, ball)
    if (best) shot.ideal = best.x * ux + best.z * uz + HOOP.inner
  }
  return shot
}

const band = (value, good, ok) => (Math.abs(value) <= good ? 2 : Math.abs(value) <= ok ? 1 : 0)

// A 0–100 form score that does not depend on the bounce.
export function grade(shot) {
  const arc = band(shot.entry - 46, 5, 9)
  const depth = band(shot.depth - shot.ideal, 0.05, 0.1)
  const line = band(shot.side, 0.05, 0.085)
  const touch = shot.spin >= 1.3 && shot.spin <= 3.4 ? 2 : shot.spin >= 0.7 ? 1 : 0
  // Arc counts most: it sets how much rim there is to hit.
  const score = Math.round(((arc * 2.2 + depth * 1.5 + line * 1.5 + touch * 0.6) / 11.6) * 100)
  return { arc, depth, line, touch, score, letter: score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 55 ? 'C' : score >= 35 ? 'D' : 'E' }
}

const cm = (m) => Math.round(Math.abs(m) * 100)

// One sentence a coach would say first.
export function cue(shot) {
  const g = grade(shot)
  if (!shot.entry) return 'That one never reached the rim. Push through the ball and finish high.'
  const off = shot.depth - shot.ideal
  if (g.line === 0)
    return `${cm(shot.side)} cm ${shot.side > 0 ? 'right' : 'left'} of centre. Point your shooting hand at the rim and keep the guide hand quiet.`
  if (g.depth === 0 && shot.need)
    return off < 0
      ? `${cm(off)} cm short. This arc needed ${(shot.need - shot.speed).toFixed(2)} m/s more, about ${Math.round(-shot.pace * 100)}% extra push.`
      : `${cm(off)} cm long. Take ${Math.round(shot.pace * 100)}% off, or keep the pace and add arc.`
  if (shot.need && shot.room <= 0)
    return `Too flat to drop clean from here at ${Math.round(shot.angle)}°: any pace clips the rim. Get under the ball and send it higher.`
  if (shot.entry < 38)
    return `Flat at ${Math.round(shot.entry)}°. The rim was only ${cm(shot.margin)} cm deep from there. Release higher on the ball.`
  if (shot.entry > 56) return `A rainbow at ${Math.round(shot.entry)}°. A little less arc makes distance easier to repeat.`
  if (g.touch === 0 && shot.measured) return 'Almost no backspin. Let it roll off your index and middle fingers as the wrist snaps.'
  if (g.line === 1) return `${cm(shot.side)} cm ${shot.side > 0 ? 'right' : 'left'}. Finish with your fingers at the rim.`
  if (g.depth === 1) return off < 0 ? `A touch short, ${cm(off)} cm. Same shot with a little more legs.` : `A touch long, ${cm(off)} cm. Same shot, softer.`
  if (g.arc === 2) return `Pure. ${Math.round(shot.entry)}° in, ${cm(shot.depth - HOOP.inner)} cm past centre.`
  return 'Good line and distance. Keep that release.'
}

export function label(shot) {
  switch (shot.result) {
    case 'swish':
      return 'Swish'
    case 'made':
      return shot.board ? 'Bank' : shot.rim > 1 ? 'Rattled in' : shot.rim ? 'Rim and in' : 'Lucky bounce'
    case 'rim':
      return shot.depth < HOOP.inner ? 'Front rim' : Math.abs(shot.side) > 0.13 ? 'Side rim' : 'Back rim'
    case 'board':
      return 'Off the board'
    case 'air':
      return 'Air ball'
    default:
      return ''
  }
}

const mean = (list) => list.reduce((s, v) => s + v, 0) / (list.length || 1)
const spread = (list) => {
  if (list.length < 2) return 0
  const m = mean(list)
  return Math.sqrt(list.reduce((s, v) => s + (v - m) ** 2, 0) / (list.length - 1))
}

export function createSession() {
  const session = { shots: [], made: 0, points: 0, streak: 0, best: 0, zones: {} }
  session.add = (shot) => {
    session.shots.push(shot)
    if (session.shots.length > 400) session.shots.shift()
    const z = (session.zones[shot.zone] ??= { made: 0, taken: 0 })
    z.taken++
    if (shot.made) {
      z.made++
      session.made++
      session.points += shot.three ? 3 : 2
      session.streak++
      session.best = Math.max(session.best, session.streak)
    } else session.streak = 0
  }
  // Repeatability over the last few attempts from about the same range.
  session.form = () => {
    const recent = session.shots.slice(-12)
    if (recent.length < 4) return null
    return {
      count: recent.length,
      entry: mean(recent.map((s) => s.entry)),
      entrySpread: spread(recent.map((s) => s.entry)),
      depthSpread: spread(recent.map((s) => s.depth)),
      sideSpread: spread(recent.map((s) => s.side)),
      side: mean(recent.map((s) => s.side)),
      depth: mean(recent.map((s) => s.depth)),
      pace: spread(recent.map((s) => s.pace)),
    }
  }
  session.reset = () => {
    session.shots.length = 0
    session.made = session.points = session.streak = session.best = 0
    session.zones = {}
  }
  return session
}
