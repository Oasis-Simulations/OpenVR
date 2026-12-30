import { clamp, clock } from './util.js'

const FONT = '"B612", monospace', UI = 'Overpass, sans-serif'
const SIGNAL = ['#ff4b38', '#ffb42a', '#3fdc7c']

/** Everything the gauges and screens read, in the train's own units. */
export function telemetry(st, out = {}) {
  const { service: v, d, c } = st, t = v.train, k = v.unit
  out.unit = t.units
  out.kmh = v.kmh
  out.speed = v.kmh * k
  out.limit = v.limit * k
  out.next = v.upcoming ? v.upcoming.kmh * k : null
  out.nextAt = v.upcoming?.at
  out.pipe = d.pipe
  out.cyl = d.cylinder
  out.res = d.reservoir
  out.effort = d.effort / 1000
  out.dynamic = (d.dynamicForce ?? 0) / 1000
  out.maxForce = t.force * d.engines
  out.load = d.load
  out.rpm = d.rpm
  out.power = d.power
  out.throttle = t.traction === 'steam' ? c.regulator : c.throttle
  out.notch = Math.round(out.throttle * (t.notches || 10))
  out.dynNotch = Math.round(c.dynamic * (t.notches || 10))
  out.gear = Math.sign(c.reverser)
  out.grade = Math.tan(v._pose?.pitch ?? 0) * 100
  out.accel = d.accel
  out.slip = d.slip
  out.warning = v.warning
  out.penalty = d.penalty
  out.alert = v.alert
  out.doors = v.doors
  const q = v.nextSignal
  out.aspect = q && q.at - v.s < 4000 ? q.aspect : 2
  out.signalAt = q ? q.at - v.s : Infinity
  const p = v.stop
  out.stop = p?.name
  out.gap = p ? v.toMarker : null
  out.arrive = p?.arrive
  out.depart = p?.depart
  out.clock = v.clock
  out.steam = d.steam
  out.boiler = t.boiler
  return out
}

const text = (x, s, a, b, size, color = '#fff', align = 'left', font = FONT, weight = 400) => {
  x.font = `${weight} ${size}px ${font}`
  x.textAlign = align
  x.textBaseline = 'middle'
  x.fillStyle = color
  x.fillText(s, a, b)
}
const bar = (x, a, b, w, h, v, color, back = '#1d2630') => {
  x.fillStyle = back
  x.fillRect(a, b, w, h)
  x.fillStyle = color
  x.fillRect(a, b, w * clamp(v), h)
}
export const far = (m, unit) => (unit === 'mph' ? (m > 320 ? (m / 1609.34).toFixed(1) + ' mi' : Math.max(0, Math.round((m * 3.28084) / 10) * 10) + ' ft') : m > 950 ? (m / 1000).toFixed(1) + ' km' : Math.max(0, Math.round(m / 10) * 10) + ' m')

/** Line ahead: gradient profile, limits, signals and stations. */
export function line(x, w, h, st, span = 6000) {
  const v = st.service, r = v.route, u = w / 640
  x.fillStyle = '#070d14'
  x.fillRect(0, 0, w, h)
  const X = (m) => 34 * u + (m / span) * (w - 50 * u)
  text(x, 'LINE AHEAD', 14 * u, 20 * u, 15 * u, '#7f95a8')
  text(x, clock(v.clock), w - 14 * u, 20 * u, 17 * u, '#dfe8ee', 'right')
  // Terrain profile.
  const base = r.sample(r.y, v.s), mid = h * 0.7
  x.beginPath()
  x.moveTo(X(0), h)
  for (let i = 0; i <= 60; i++) {
    const m = (i / 60) * span
    x.lineTo(X(m), mid - clamp((r.sample(r.y, Math.min(r.length, v.s + m)) - base) / 60, -1, 1) * h * 0.18)
  }
  x.lineTo(X(span), h)
  x.closePath()
  x.fillStyle = '#12222e'
  x.fill()
  x.strokeStyle = '#3d6f87'
  x.lineWidth = 2 * u
  x.stroke()
  for (let i = 0; i <= 6; i++) {
    x.fillStyle = '#1e2f3b'
    x.fillRect(X((i / 6) * span), 40 * u, u, h)
  }
  // Limits as a stepped band.
  const top = h * 0.2, k = v.unit
  let from = 0, cur = r.limitAt(v.s)
  const steps = r.limits.filter((q) => q.at > v.s && q.at < v.s + span)
  for (const q of [...steps, { at: v.s + span, kmh: null }]) {
    const a = X(from), b = X(q.at - v.s)
    x.fillStyle = '#173a2a'
    x.fillRect(a, top, b - a - 2 * u, 30 * u)
    if (b - a > 40 * u) text(x, Math.round(cur * k), (a + b) / 2, top + 16 * u, 19 * u, '#9ff0bf', 'center')
    from = q.at - v.s
    cur = q.kmh
  }
  for (const q of v.signals) {
    const m = q.at - v.s
    if (m < 0 || m > span) continue
    x.fillStyle = '#41525e'
    x.fillRect(X(m) - u, h * 0.42, 2 * u, h * 0.2)
    x.fillStyle = SIGNAL[q.aspect]
    x.beginPath()
    x.arc(X(m), h * 0.42, 7 * u, 0, 7)
    x.fill()
  }
  for (const p of v.stops) {
    const m = p.marker - v.s
    if (m < -300 || m > span) continue
    x.fillStyle = p.skip ? '#54646f' : '#f1ead6'
    x.fillRect(X(Math.max(0, m - 270)), h * 0.66, Math.max(5 * u, X(m) - X(Math.max(0, m - 270))), 9 * u)
    text(x, p.name, clamp(X(m), 80 * u, w - 80 * u), h * 0.76, 17 * u, '#f1ead6', 'center', UI, 700)
  }
  x.fillStyle = '#ffb42a'
  x.beginPath()
  x.moveTo(X(0) - 12 * u, mid + 12 * u)
  x.lineTo(X(0), mid - 6 * u)
  x.lineTo(X(0) + 12 * u, mid + 12 * u)
  x.fill()
  text(x, 'GRADE ' + (st.t.grade >= 0 ? '+' : '') + st.t.grade.toFixed(1) + '%', 14 * u, h - 16 * u, 16 * u, '#9fb4c4')
  text(x, far(span, st.t.unit), w - 14 * u, h - 16 * u, 16 * u, '#5d7384', 'right')
}

/** Operating screen in the style of American cabs. */
export function operating(x, w, h, st) {
  const t = st.t, u = w / 640
  x.fillStyle = '#050a18'
  x.fillRect(0, 0, w, h)
  x.fillStyle = '#0e1a38'
  x.fillRect(0, 0, w, 40 * u)
  text(x, clock(t.clock), 14 * u, 21 * u, 20 * u, '#cfe0ff')
  text(x, st.service.train.name.toUpperCase(), w - 14 * u, 21 * u, 18 * u, '#88a2d8', 'right')
  text(x, 'SPEED', 26 * u, 66 * u, 17 * u, '#88a2d8')
  text(x, String(Math.round(t.speed)), 200 * u, 128 * u, 104 * u, t.warning === 'speed' ? '#ff5a45' : '#ffffff', 'right')
  text(x, t.unit.toUpperCase(), 212 * u, 158 * u, 20 * u, '#88a2d8')
  text(x, 'LIMIT', 326 * u, 66 * u, 17 * u, '#88a2d8')
  text(x, String(Math.round(t.limit)), 326 * u, 104 * u, 46 * u, '#ffcf4a')
  if (t.next != null) text(x, 'THEN ' + Math.round(t.next) + ' IN ' + far(t.nextAt, t.unit), 326 * u, 148 * u, 18 * u, '#ffb42a')
  const steam = !!t.steam
  text(x, 'THROTTLE', 486 * u, 66 * u, 17 * u, '#88a2d8')
  text(x, t.dynNotch ? 'B' + t.dynNotch : t.notch ? (steam ? '' : 'N') + t.notch : 'IDLE', 486 * u, 104 * u, 46 * u, t.dynNotch ? '#7cc4ff' : '#7fe3a1')
  const rows = [
    ['TRACTIVE EFFORT', t.effort / t.maxForce, Math.round(t.effort * 0.2248) + ' klbf', '#4fcf80'],
    ['DYNAMIC BRAKE', t.dynamic / Math.max(1, t.maxForce), Math.round(t.dynamic * 0.2248) + ' klbf', '#58aef2'],
    ['BRAKE PIPE', t.pipe / 120, Math.round(t.pipe) + ' psi', '#f0d06a'],
    ['BRAKE CYLINDER', t.cyl / 90, Math.round(t.cyl) + ' psi', '#ef7b5c'],
  ]
  rows.forEach(([name, v, s, color], i) => {
    const y = (196 + i * 40) * u
    text(x, name, 26 * u, y, 17 * u, '#a9bce4')
    bar(x, 230 * u, y - 10 * u, 250 * u, 19 * u, v, color)
    text(x, s, w - 20 * u, y, 19 * u, '#fff', 'right')
  })
  const y = h - 58 * u
  x.fillStyle = '#0b1530'
  x.fillRect(0, y, w, 58 * u)
  if (t.penalty) {
    x.fillStyle = '#c0271a'
    x.fillRect(0, y, w, 58 * u)
    text(x, 'PENALTY BRAKE', w / 2, y + 30 * u, 28 * u, '#fff', 'center')
  } else if (t.alert) {
    x.fillStyle = Math.floor(t.alert * 3) % 2 ? '#ffb42a' : '#5a3d00'
    x.fillRect(0, y, w, 58 * u)
    text(x, 'ALERTER. ACKNOWLEDGE', w / 2, y + 30 * u, 27 * u, '#140d00', 'center')
  } else {
    x.fillStyle = SIGNAL[t.aspect]
    x.beginPath()
    x.arc(30 * u, y + 29 * u, 12 * u, 0, 7)
    x.fill()
    text(x, t.signalAt < 4000 ? 'SIGNAL ' + far(t.signalAt, t.unit) : 'SIGNAL CLEAR', 54 * u, y + 30 * u, 18 * u, '#cfe0ff')
    if (t.stop) text(x, t.stop + '  ' + far(Math.max(0, t.gap), t.unit), w - 18 * u, y + 30 * u, 19 * u, '#fff', 'right', UI, 700)
  }
}

/** Driver machine interface with a circular speed gauge and planning strip. */
export function etcs(x, w, h, st) {
  const t = st.t, u = h / 480, vmax = st.service.train.vmax * st.service.unit * 1.1
  x.fillStyle = '#031122'
  x.fillRect(0, 0, w, h)
  const R = 172 * u, cx = 250 * u, cy = 222 * u, a = (v) => ((-234 + (clamp(v / vmax) * 288)) * Math.PI) / 180
  x.lineWidth = 11 * u
  x.strokeStyle = '#5b6877'
  x.beginPath()
  x.arc(cx, cy, R, a(0), a(t.limit))
  x.stroke()
  if (t.next != null) {
    x.strokeStyle = '#ffcf4a'
    x.beginPath()
    x.arc(cx, cy, R, a(t.next), a(t.limit))
    x.stroke()
  }
  if (t.speed > t.limit) {
    x.strokeStyle = '#ff4b38'
    x.lineWidth = 19 * u
    x.beginPath()
    x.arc(cx, cy, R - 4 * u, a(t.limit), a(t.speed))
    x.stroke()
  }
  const step = vmax > 250 ? 50 : 20
  for (let v = 0; v <= vmax; v += step / 5) {
    const big = v % step === 0, q = a(v)
    x.strokeStyle = '#e8edf2'
    x.lineWidth = (big ? 3.5 : 1.6) * u
    x.beginPath()
    x.moveTo(cx + Math.cos(q) * (R - 12 * u), cy + Math.sin(q) * (R - 12 * u))
    x.lineTo(cx + Math.cos(q) * (R - (big ? 34 : 24) * u), cy + Math.sin(q) * (R - (big ? 34 : 24) * u))
    x.stroke()
    if (big) text(x, String(v), cx + Math.cos(q) * (R - 54 * u), cy + Math.sin(q) * (R - 54 * u), 19 * u, '#e8edf2', 'center')
  }
  const color = t.warning === 'speed' ? '#ff4b38' : t.warning ? '#ffb42a' : t.next != null ? '#ffcf4a' : '#d5dce3', q = a(t.speed)
  x.strokeStyle = color
  x.lineWidth = 11 * u
  x.beginPath()
  x.moveTo(cx, cy)
  x.lineTo(cx + Math.cos(q) * (R - 62 * u), cy + Math.sin(q) * (R - 62 * u))
  x.stroke()
  x.lineWidth = 4 * u
  x.lineTo(cx + Math.cos(q) * (R - 16 * u), cy + Math.sin(q) * (R - 16 * u))
  x.stroke()
  x.fillStyle = color
  x.beginPath()
  x.arc(cx, cy, 50 * u, 0, 7)
  x.fill()
  text(x, String(Math.round(t.speed)), cx, cy + 3 * u, 46 * u, '#031122', 'center')
  text(x, t.unit, cx, cy + 82 * u, 17 * u, '#9fb0c2', 'center')
  // Target distance.
  if (t.next != null) {
    const len = clamp(Math.log10(Math.max(10, t.nextAt)) / 4) * 230 * u
    x.fillStyle = '#c8d1da'
    x.fillRect(26 * u, 330 * u - len, 14 * u, len)
    text(x, String(Math.round(t.nextAt / 10) * 10), 33 * u, 78 * u, 15 * u, '#c8d1da', 'center')
  }
  // Planning area.
  const px = 470 * u, pw = w - px - 18 * u, top = 46 * u, bottom = 330 * u, Y = (m) => bottom - (Math.sqrt(clamp(m / 8000)) * (bottom - top))
  x.fillStyle = '#0b2138'
  x.fillRect(px, top, pw, bottom - top)
  for (const m of [500, 1000, 2000, 4000, 8000]) {
    x.fillStyle = '#29425c'
    x.fillRect(px, Y(m), pw, u)
    text(x, String(m), px - 6 * u, Y(m), 12 * u, '#8fa3b8', 'right')
  }
  const v = st.service
  for (const l of v.route.limits) {
    const m = l.at - v.s
    if (m < 0 || m > 8000) continue
    text(x, (l.kmh < v.limit ? '▼ ' : '▲ ') + Math.round(l.kmh * v.unit), px + pw - 8 * u, Y(m), 15 * u, l.kmh < v.limit ? '#ffcf4a' : '#b7c4d2', 'right')
  }
  for (const s of v.signals) {
    const m = s.at - v.s
    if (m < 0 || m > 8000) continue
    x.fillStyle = SIGNAL[s.aspect]
    x.fillRect(px + 10 * u, Y(m) - 5 * u, 12 * u, 10 * u)
  }
  for (const s of v.stops) {
    const m = s.marker - v.s
    if (m < 0 || m > 8000) continue
    text(x, s.name, px + 30 * u, Y(m), 15 * u, '#fff', 'left', UI, 700)
  }
  // Status row.
  text(x, clock(t.clock), px, 24 * u, 20 * u, '#e8edf2')
  text(x, 'GRADE ' + t.grade.toFixed(1) + '%', px + pw, 24 * u, 15 * u, '#8fa3b8', 'right')
  const ry = 420 * u
  bar(x, 26 * u, ry - 10 * u, 200 * u, 20 * u, t.effort / t.maxForce, '#4fcf80')
  bar(x, 240 * u, ry - 10 * u, 200 * u, 20 * u, Math.max(t.dynamic / t.maxForce, t.cyl / 80), '#58aef2')
  text(x, 'TRACTION', 26 * u, ry - 24 * u, 14 * u, '#8fa3b8')
  text(x, 'BRAKE', 240 * u, ry - 24 * u, 14 * u, '#8fa3b8')
  if (t.stop) {
    text(x, t.stop, px, 368 * u, 24 * u, '#fff', 'left', UI, 800)
    text(x, far(Math.max(0, t.gap), t.unit) + (t.arrive ? '   ' + clock(t.arrive) : ''), px, 398 * u, 18 * u, '#c8d1da')
  }
  const msg = t.penalty ? ['BRAKE INTERVENTION', '#ff4b38'] : t.alert ? ['VIGILANCE', '#ffb42a'] : t.warning === 'signal' ? ['STOP SIGNAL AHEAD', '#ff4b38'] : t.doors > 0 ? ['DOORS OPEN', '#ffcf4a'] : null
  if (msg) {
    x.fillStyle = msg[1]
    x.fillRect(26 * u, 444 * u, w - 44 * u, 28 * u)
    text(x, msg[0], w / 2, 459 * u, 18 * u, '#031122', 'center')
  }
}

/** Traction and brake status with a car-by-car diagram. */
export function systems(x, w, h, st) {
  const t = st.t, u = w / 640, v = st.service
  x.fillStyle = '#06131a'
  x.fillRect(0, 0, w, h)
  text(x, 'TRAIN STATUS', 18 * u, 26 * u, 18 * u, '#8fb3bf')
  text(x, Math.round(v.dynamics.mass) + ' t   ' + Math.round(v.dynamics.length) + ' m', w - 18 * u, 26 * u, 17 * u, '#8fb3bf', 'right')
  const n = v.consist.length, cw = Math.min(70 * u, (w - 40 * u) / n)
  v.consist.forEach((c, i) => {
    const a = 20 * u + i * cw
    x.fillStyle = t.doors > 0 && !c.train ? '#d99a1c' : c.train ? '#2c6b84' : '#24475a'
    x.fillRect(a, 60 * u, cw - 4 * u, 38 * u)
    if (i === 0) {
      x.fillStyle = '#06131a'
      x.beginPath()
      x.moveTo(a, 60 * u)
      x.lineTo(a + 14 * u, 60 * u)
      x.lineTo(a, 80 * u)
      x.fill()
    }
    x.fillStyle = t.cyl > 6 ? '#ef7b5c' : '#4fcf80'
    x.fillRect(a, 104 * u, cw - 4 * u, 6 * u)
  })
  text(x, t.doors > 0 ? 'DOORS OPEN' : 'DOORS CLOSED', 20 * u, 134 * u, 16 * u, t.doors > 0 ? '#ffb42a' : '#7fe3a1')
  text(x, t.cyl > 6 ? 'BRAKES APPLIED' : 'BRAKES RELEASED', w - 20 * u, 134 * u, 16 * u, t.cyl > 6 ? '#ef7b5c' : '#7fe3a1', 'right')
  const cols = [['EFFORT', t.effort / t.maxForce, Math.round(t.effort) + ' kN', '#4fcf80'], ['REGEN', t.dynamic / t.maxForce, Math.round(t.dynamic) + ' kN', '#58aef2'], ['POWER', t.power / (v.train.power * v.dynamics.engines), Math.round(t.power) + ' kW', '#f0d06a'], ['PIPE', t.pipe / 120, (t.pipe * 0.0689).toFixed(1) + ' bar', '#c9d6dc']]
  cols.forEach(([name, val, s, color], i) => {
    const a = (40 + i * 150) * u, y0 = 176 * u, H = h - 250 * u
    x.fillStyle = '#10262f'
    x.fillRect(a, y0, 64 * u, H)
    x.fillStyle = color
    x.fillRect(a, y0 + H * (1 - clamp(val)), 64 * u, H * clamp(val))
    text(x, name, a + 32 * u, y0 + H + 22 * u, 15 * u, '#8fb3bf', 'center')
    text(x, s, a + 32 * u, y0 + H + 46 * u, 17 * u, '#fff', 'center')
  })
}

/** Platform camera panel used when the doors are released. */
export function doorView(x, w, h, st) {
  const t = st.t, u = w / 320
  x.fillStyle = '#0a0d0f'
  x.fillRect(0, 0, w, h)
  const g = x.createLinearGradient(0, 0, 0, h)
  g.addColorStop(0, '#2b3336')
  g.addColorStop(1, '#14191b')
  x.fillStyle = g
  x.fillRect(0, 0, w, h)
  const side = st.service.platformSide
  x.save()
  if (side < 0) x.translate(w, 0), x.scale(-1, 1)
  x.fillStyle = '#5a6468'
  x.beginPath(); x.moveTo(0, h); x.lineTo(w * 0.52, h * 0.3); x.lineTo(w * 0.55, h * 0.3); x.lineTo(w * 0.62, h); x.fill()
  x.fillStyle = '#7d888c'
  x.beginPath(); x.moveTo(w * 0.62, h); x.lineTo(w * 0.55, h * 0.3); x.lineTo(w, h * 0.42); x.lineTo(w, h); x.fill()
  x.fillStyle = '#d6b13a'
  x.beginPath(); x.moveTo(w * 0.66, h); x.lineTo(w * 0.555, h * 0.3); x.lineTo(w * 0.56, h * 0.3); x.lineTo(w * 0.71, h); x.fill()
  if (t.speed < 1 && t.gap != null && Math.abs(st.service.stops.reduce((m, p) => Math.min(m, Math.abs(p.marker - st.service.s)), 1e9)) < 80)
    for (let i = 0; i < 6; i++) {
      const q = (i * 0.37 + st.service.boarding * 1.4) % 1, a = w * (0.66 + q * 0.28), s = (0.35 + q * 0.6) * u
      x.fillStyle = '#20282b'
      x.beginPath(); x.arc(a, h * (0.4 + q * 0.2), 9 * s, 0, 7); x.fill()
      x.fillRect(a - 10 * s, h * (0.4 + q * 0.2) + 8 * s, 20 * s, 46 * s)
    }
  x.restore()
  text(x, 'CAM ' + (side > 0 ? 'R' : 'L') + '1', 10 * u, 16 * u, 14 * u, '#e8edf2')
  text(x, t.doors > 0 ? 'DOORS OPEN' : 'LOCKED', w - 10 * u, 16 * u, 14 * u, t.doors > 0 ? '#ffb42a' : '#7fe3a1', 'right')
}

/** Small amber dot-matrix style readout. */
export const readout = (get, color = '#ffb42a') => (x, w, h, st) => {
  x.fillStyle = '#0a0704'
  x.fillRect(0, 0, w, h)
  const s = get(st)
  let size = h * 0.6
  text(x, '', 0, 0, size)
  size *= Math.min(1, (w * 0.9) / x.measureText(s).width)
  text(x, s, w / 2, h * 0.54, size, color, 'center')
}
/** Vertical cab-signal display. */
export function aspects(x, w, h, st) {
  const t = st.t
  x.fillStyle = '#08090a'
  x.fillRect(0, 0, w, h)
  SIGNAL.slice().reverse().forEach((c, i) => {
    const on = t.aspect === 2 - i
    x.fillStyle = on ? c : '#1c2022'
    x.beginPath()
    x.arc(w / 2, h * (0.2 + i * 0.3), w * 0.27, 0, 7)
    x.fill()
  })
}
