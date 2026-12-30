import { createWorld, COURT, BALLS } from './physics.js'
import { createNet, NETS } from './net.js'
import { ASSISTS } from './hold.js'
import { createSession, measure, grade, cue, label } from './shots.js'
import { RACK_SLOTS, seatHeight } from './rack.js'

export const SETTINGS_KEY = 'parkside.v1'

export const SPOTS = [
  { id: 'line', label: 'Free-throw line', x: 0, z: 4.36 },
  { id: 'elbowL', label: 'Left elbow', x: -1.9, z: 4.3 },
  { id: 'elbowR', label: 'Right elbow', x: 1.9, z: 4.3 },
  { id: 'baseL', label: 'Left baseline', x: -3.3, z: 0.5 },
  { id: 'baseR', label: 'Right baseline', x: 3.3, z: 0.5 },
  { id: 'cornerL', label: 'Left corner three', x: -6.95, z: 0.3 },
  { id: 'wingL', label: 'Left wing three', x: -4.95, z: 4.95 },
  { id: 'top', label: 'Top of the arc', x: 0, z: 7.05 },
  { id: 'wingR', label: 'Right wing three', x: 4.95, z: 4.95 },
  { id: 'cornerR', label: 'Right corner three', x: 6.95, z: 0.3 },
  { id: 'close', label: 'In the paint', x: 0.9, z: 2.1 },
  { id: 'deep', label: 'Deep three', x: 0, z: 9.1 },
]
const spot = (id) => SPOTS.findIndex((s) => s.id === id)

export const MODES = {
  free: { label: 'Open run', blurb: 'No clock, no rules. Every shot is measured.' },
  tour: { label: 'Around the arc', blurb: 'Make one from each of five spots and the line. Fewest shots wins.' },
  line: { label: 'Free-throw streak', blurb: 'Fifteen feet. How many in a row?' },
  clock: { label: 'Sixty seconds', blurb: 'Score from anywhere before the clock runs out. Swishes pay one extra.' },
}
const TOUR = ['cornerL', 'wingL', 'top', 'wingR', 'cornerR', 'line']

export const OPTIONS = {
  assist: Object.keys(ASSISTS),
  power: [1, 1.1, 1.2, 1.3, 0.9],
  ball: Object.keys(BALLS),
  net: Object.keys(NETS),
  rim: ['single', 'double'],
  trail: ['last', 'off'],
  tone: ['medium', 'brown', 'deep', 'light', 'tan'],
  sound: [true, false],
}
const DEFAULTS = { assist: 'standard', power: 1, ball: 'leather', net: 'nylon', rim: 'single', trail: 'last', tone: 'medium', sound: true }

function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY))
    return saved && typeof saved === 'object' ? saved : {}
  } catch {
    return {}
  }
}
// Saved records are only believed when they are the right shape.
function records(saved) {
  const count = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0)
  const tour = saved?.tour
  return {
    tour: tour && Number.isFinite(tour.shots) && tour.shots >= TOUR.length && Number.isFinite(tour.time) && tour.time > 0 ? { shots: Math.floor(tour.shots), time: tour.time } : null,
    line: count(saved?.line),
    clock: count(saved?.clock),
    streak: count(saved?.streak),
  }
}
// How far from its mark a drill shot may be taken, in metres.
const MARK = 1

export function createGame() {
  const saved = restore()
  const settings = { ...DEFAULTS }
  for (const key of Object.keys(DEFAULTS)) if (OPTIONS[key].includes(saved.settings?.[key])) settings[key] = saved.settings[key]
  const world = createWorld({ doubleRim: settings.rim === 'double' })
  world.net = createNet(settings.net)
  const g = {
    settings,
    world,
    session: createSession(),
    balls: [],
    events: [],
    live: new Map(),
    last: null,
    lastGrade: null,
    tip: 'Pick up a ball and shoot. Your release is measured as it leaves your hand.',
    trail: [],
    trailAge: 0,
    weak: 0,
    mode: 'free',
    drill: null,
    bests: records(saved.bests),
    player: { x: 0, z: 0, yaw: 0, spot: 0 },
    rack: { x: 0, z: 0, yaw: 0 },
    menu: '',
    time: 0,
    revision: 0,
    count: 0,
  }
  for (let i = 0; i < RACK_SLOTS.length; i++) {
    const b = world.add(settings.ball)
    b.slot = i
    b.racked = true
    b.asleep = true
    b.idle = 0
    b.born = 0
    g.balls.push(b)
  }

  function save() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({ settings, bests: g.bests }))
    } catch {}
  }

  function slotPosition(i, out) {
    const lx = RACK_SLOTS[i]
    out.x = g.rack.x + lx * Math.cos(g.rack.yaw)
    out.y = seatHeight(g.balls[i].r)
    out.z = g.rack.z - lx * Math.sin(g.rack.yaw)
    return out
  }
  function seat(b) {
    b.racked = true
    b.held = false
    b.asleep = true
    b.idle = 0
    b.armed = 0
    b.v.x = b.v.y = b.v.z = b.w.x = b.w.y = b.w.z = 0
    slotPosition(b.slot, b.p)
  }
  function placeRack() {
    const { x, z, yaw } = g.player
    // Waist-high at the player's right hand, turned along the shot line.
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw)
    const rx = -fz,
      rz = fx
    g.rack.x = x + rx * 0.78 + fx * 0.12
    g.rack.z = z + rz * 0.78 + fz * 0.12
    g.rack.yaw = yaw + Math.PI / 2
    for (const b of g.balls) if (b.racked) seat(b)
  }

  g.go = (index, quiet) => {
    const s = SPOTS[index]
    if (!s) return
    g.player.spot = index
    g.player.x = s.x
    g.player.z = s.z
    g.player.yaw = Math.atan2(s.x, s.z)
    placeRack()
    g.revision++
    if (!quiet) g.events.push({ type: 'move', index })
  }
  // Walking in flat mode. The rack waits where it was last set down.
  g.walk = (x, z) => {
    const F = COURT.fence
    g.player.x = Math.max(-F.x + 0.5, Math.min(F.x - 0.5, x))
    g.player.z = Math.max(F.back + 0.5, Math.min(F.front - 0.5, z))
  }
  // Put a ball straight back on the rack.
  g.home = (b) => {
    g.live.delete(b)
    seat(b)
  }
  g.callRack = () => {
    placeRack()
    g.events.push({ type: 'rack' })
  }

  g.set = (key, value) => {
    if (!OPTIONS[key]?.includes(value)) return
    settings[key] = value
    if (key === 'rim') world.doubleRim = value === 'double'
    if (key === 'net') {
      world.net.kind = value
      world.net.reset()
    }
    if (key === 'ball')
      for (const b of g.balls) {
        Object.assign(b, BALLS[value])
        b.kind = value
        if (b.racked) seat(b)
      }
    g.revision++
    g.events.push({ type: 'setting', key, value })
    save()
  }
  g.cycle = (key) => {
    const list = OPTIONS[key]
    g.set(key, list[(list.indexOf(settings[key]) + 1) % list.length])
  }

  g.setMode = (mode) => {
    if (!MODES[mode]) return
    g.mode = mode
    g.drill = mode === 'free' ? null : { state: 'ready', time: mode === 'clock' ? 60 : 0, step: 0, shots: 0, score: 0, streak: 0 }
    g.session.reset()
    g.last = g.lastGrade = null
    g.tip = MODES[mode].blurb
    if (mode === 'tour') g.go(spot(TOUR[0]), true)
    if (mode === 'line') g.go(spot('line'), true)
    g.revision++
    g.events.push({ type: 'mode', mode })
  }
  g.resetStats = () => {
    g.session.reset()
    g.last = g.lastGrade = null
    g.revision++
  }

  // Is this shot from where the drill asks? A tour shot is taken at its
  // mark and no nearer the rim, the line drill from behind the line.
  function onMark(shot) {
    const d = g.drill
    const at = g.mode === 'tour' ? SPOTS[spot(TOUR[d.step])] : g.mode === 'line' ? SPOTS[spot('line')] : null
    if (!at) return true
    return Math.hypot(shot.x - at.x, shot.z - at.z) <= MARK && shot.distance >= Math.hypot(at.x, at.z) - 0.3
  }
  function drillShot(shot) {
    const d = g.drill
    if (!d || d.state === 'done' || shot.late) return
    if (!onMark(shot)) {
      g.tip = g.mode === 'line' ? 'That one was not from the line, so it does not count. Step back behind it.' : 'That one was not from the mark, so it does not count.'
      return
    }
    d.shots++
    if (g.mode === 'tour') {
      if (!shot.made) return
      d.step++
      if (d.step >= TOUR.length) {
        d.state = 'done'
        const better = !g.bests.tour || d.shots < g.bests.tour.shots || (d.shots === g.bests.tour.shots && d.time < g.bests.tour.time)
        if (better) g.bests.tour = { shots: d.shots, time: Math.round(d.time * 10) / 10 }
        d.record = better
        g.events.push({ type: 'finish', record: better })
        save()
      } else g.go(spot(TOUR[d.step]))
    } else if (g.mode === 'line') {
      d.streak = shot.made ? d.streak + 1 : 0
      if (d.streak > g.bests.line) {
        g.bests.line = d.streak
        d.record = true
        save()
      }
    } else if (g.mode === 'clock' && shot.made) d.score += (shot.three ? 3 : 2) + (shot.result === 'swish' ? 1 : 0)
  }
  const missed = (shot) => (shot.rim ? 'rim' : shot.board || shot.other ? 'board' : 'air')

  function settle(shot, result) {
    if (shot.result !== 'flight') return
    shot.result = result
    shot.made = result === 'swish' || result === 'made'
    g.live.delete(shot.ball)
    g.session.add(shot)
    if (g.session.best > g.bests.streak) {
      g.bests.streak = g.session.best
      save()
    }
    g.last = shot
    g.lastGrade = grade(shot)
    g.tip = cue(shot)
    // Real shots get their pace from the legs. A room may not allow it.
    g.weak = shot.measured && shot.pace < -0.08 ? g.weak + 1 : 0
    if (g.weak >= 3 && settings.power < 1.3) g.tip = 'Still short? Raise Arm power on the stand, or bend your knees and drive up through the shot.'
    shot.label = label(shot)
    drillShot(shot)
    g.revision++
    g.events.push({ type: shot.made ? 'make' : 'miss', shot })
  }

  // A release from any input method.
  g.shoot = (e) => {
    const b = e.ball
    b.racked = false
    b.idle = 0
    const old = g.live.get(b)
    if (old) settle(old, missed(old))
    if (e.type !== 'shot') return
    const shot = measure(e, b)
    shot.ball = b
    shot.id = ++g.count
    shot.flight = 0
    g.live.set(b, shot)
    if (g.settings.trail !== 'off') {
      g.trail = [{ ...e.p }]
      g.trail.ball = b
      g.trailAge = 0
    }
    const d = g.drill
    if (d && d.state === 'ready') d.state = 'run'
    // Let go before the buzzer, it still counts. After it, it does not.
    if (d && (d.state === 'buzzer' || d.state === 'done')) shot.late = true
    g.revision++
    g.events.push({ type: 'shot', shot })
  }
  g.grabbed = (b) => {
    b.racked = false
    b.idle = 0
    const shot = g.live.get(b)
    if (!shot) return
    // A ball caught again before it has touched anything was a toss to
    // yourself, not an attempt.
    if (shot.rim || shot.board || shot.other) settle(shot, missed(shot))
    else {
      g.live.delete(b)
      g.revision++
      g.events.push({ type: 'void', shot })
    }
  }
  function finish() {
    const d = g.drill
    d.state = 'done'
    d.record = d.score > g.bests.clock
    if (d.record) g.bests.clock = d.score
    save()
    g.revision++
    g.events.push({ type: 'finish', record: d.record })
  }

  g.tick = (dt) => {
    g.time += dt
    world.step(dt)
    for (const e of world.events) {
      const shot = g.live.get(e.ball)
      if (e.type === 'rim') {
        if (shot) shot.rim++
        g.events.push({ type: 'rim', speed: e.speed, x: e.x, z: e.z, ball: e.ball })
      } else if (e.type === 'hit') {
        if (e.surface === 'board' && shot) shot.board++
        if (e.surface === 'bracket' && shot) shot.rim++
        // Off the post, a prop or another ball is not a clean make.
        if ((e.surface === 'post' || e.surface === 'prop' || e.surface === 'ball') && shot) shot.other++
        if (e.surface !== 'rim') g.events.push({ type: 'bounce', surface: e.surface, speed: e.speed, ball: e.ball, x: e.x, y: e.y, z: e.z })
        if (e.surface === 'floor' && shot) settle(shot, missed(shot))
        if (e.surface === 'fence' && shot && !shot.rim && !shot.board) settle(shot, 'air')
      } else if (e.type === 'score') {
        g.events.push({ type: 'net', ball: e.ball, clean: shot ? !shot.rim && !shot.board && !shot.other : false })
        if (shot) settle(shot, shot.rim || shot.board || shot.other ? 'made' : 'swish')
      } else if ((e.type === 'rest' || e.type === 'lost') && shot) settle(shot, missed(shot))
    }
    world.events.length = 0
    for (const [, shot] of g.live) {
      shot.flight += dt
      if (shot.flight > 6) settle(shot, missed(shot))
    }
    // Loose balls find their way back to the rack.
    for (const b of g.balls) {
      // A racked ball knocked off its seat is a loose ball like any other.
      if (b.racked && !b.held && (!b.asleep || Math.hypot(b.v.x, b.v.y, b.v.z) > 0.05)) b.racked = false
      if (b.racked || b.held) continue
      b.idle = b.grounded || b.asleep ? b.idle + dt : b.idle + dt * 0.12
      if (b.idle > 1.7 && !g.live.has(b)) {
        seat(b)
        b.born = g.time
        g.events.push({ type: 'return', ball: b })
      }
    }
    if (g.trail.length && g.trail.ball) {
      const b = g.trail.ball
      const last = g.trail[g.trail.length - 1]
      if (b.held || b.racked || g.trail.length > 400) g.trail.ball = null
      else if (Math.hypot(b.p.x - last.x, b.p.y - last.y, b.p.z - last.z) > 0.06) g.trail.push({ ...b.p })
      if (!g.live.has(b) && b.grounded) g.trail.ball = null
    }
    g.trailAge += dt
    const d = g.drill
    if (d && d.state === 'run') {
      if (g.mode === 'clock') {
        d.time = Math.max(0, d.time - dt)
        if (d.time === 0) {
          // The game ends when the last ball already in the air comes down.
          d.state = 'buzzer'
          g.revision++
          g.events.push({ type: 'buzzer' })
        }
      } else d.time += dt
    }
    if (d && d.state === 'buzzer') {
      let flying = false
      for (const [, shot] of g.live) if (!shot.late) flying = true
      if (!flying) finish()
    }
  }
  g.go(0, true)
  return g
}
