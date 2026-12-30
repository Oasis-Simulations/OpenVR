import { autopilot, describe } from './input.js'
import { VIEWS } from './game.js'
import { clamp } from './util.js'

const RED = '#ff5533', CREAM = '#f3ecd9', AMBER = '#ffb52e', GREEN = '#57d68d', DIM = 'rgba(243,236,217,.55)'
/** Small DOM builder. */
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v)
    else if (k === 'class') e.className = v
    else if (k === 'style') e.style.cssText = v
    else if (k in e && k !== 'list' && typeof v !== 'object') e[k] = v
    else e.setAttribute(k, v === true ? '' : v)
  }
  e.append(...kids.flat().filter((k) => k != null && k !== false))
  return e
}
export const far = (m, unit) => {
  const v = Math.max(0, m)
  if (unit === 'mph') return v < 320 ? Math.round((v * 3.281) / (v < 60 ? 1 : 10)) * (v < 60 ? 1 : 10) + ' ft' : (v / 1609.34).toFixed(v < 16000 ? 1 : 0) + ' mi'
  return v < 1000 ? Math.round(v / (v < 60 ? 1 : 10)) * (v < 60 ? 1 : 10) + ' m' : (v / 1000).toFixed(1) + ' km'
}
/** Early or late in plain words. */
export function timing(v, task) {
  if (!task.time) return ''
  const left = task.time - v.clock
  if (v.phase !== 'run') return left > 1 ? 'Departs in ' + Math.ceil(left) + ' s' : 'Departure time'
  return (left >= 0 ? 'Due in ' : 'Late by ') + Math.floor(Math.abs(left) / 60) + ':' + String(Math.floor(Math.abs(left) % 60)).padStart(2, '0')
}
/** The most useful thing to press right now, for people learning. */
export function hint(app, keys = true) {
  const v = app.service, c = v.controls, d = v.dynamics, steam = v.train.traction === 'steam', k = (key, text) => (keys ? [key, text] : ['', text])
  if (app.session.auto) return k('P', 'Take over from the autopilot')
  if (v.alert > 0) return k('C', 'Acknowledge the alerter')
  if (c.emergency || d.penalty === 'emergency') return v.speed > 0.2 ? ['', 'Emergency brake applied'] : k('W', 'Release the emergency brake')
  if (d.penalty) return ['', 'Automatic brake applied']
  if (v.warning === 'signal') return k('S', 'Red signal ahead. Brake now')
  if (v.warning === 'speed') return k('S', 'Too fast. Slow down')
  if (v.warning === 'slow') return k('S', 'Lower limit ahead. Start braking')
  if (steam && d.steam.water < 0.28) return k('J', 'Water is low. Open the injector')
  if (!v.train.freight && v.phase === 'board') {
    if (v.boarding >= 1) return k('O', 'Close the doors')
    if (!v.doors) return k('O', 'Open the doors')
    return null
  }
  if (!v.speed && (v.phase === 'ready' || v.phase === 'depart' || v.phase === 'free' || v.phase === 'run')) return k('W', steam ? 'Open the regulator to set off' : 'Apply power to set off')
  if (v.phase === 'run' && !v.stop?.skip) {
    const gap = v.toMarker, need = d.brakingDistance(v.speed, 0)
    if (gap < need * 1.15 + 40 && v.speed > 3 && c.brake + c.dynamic < 0.1) return k('S', 'Brake for ' + v.stop.name)
    if (gap < 120 && v.speed < 3 && gap > 2) return ['', 'Creep to the marker. ' + far(gap, v.train.units) + ' to go']
  }
  const road = app.world.ringing
  if (road && road.gap > 0 && road.gap < 420 && v.speed > 4 && !c.horn) return k('Space', 'Sound the horn for the crossing')
  return null
}

export function createHud(app, input) {
  const root = document.getElementById('hud'), dpr = () => Math.min(2, devicePixelRatio || 1)
  const canvas = h('canvas', { class: 'cluster', 'aria-hidden': 'true' })
  const title = h('b'), detail = h('span'), due = h('em'), bar = h('i'), marker = h('div', { class: 'marker', hidden: true }, bar)
  const job = h('section', { class: 'job', 'aria-live': 'polite' }, title, detail, due, marker)
  const rows = ['signal', 'limit', 'station'].map((id) => h('li', { class: id }, h('i'), h('span'), h('b')))
  const ahead = h('ul', { class: 'ahead', 'aria-label': 'Ahead on the line' }, rows)
  const toasts = h('div', { class: 'toasts', role: 'status' })
  const tip = h('div', { class: 'tip', hidden: true }, h('b'), h('span'))
  const cue = h('div', { class: 'cue', hidden: true }, h('kbd'), h('span'))
  const tool = (id, label, key, run) => h('button', { type: 'button', 'data-tool': id, title: key ? label + ' (' + key + ')' : label, onclick: () => (run(), app.canvas.focus()) }, h('span', {}, label), key && h('kbd', {}, key))
  const hornButton = tool('horn', 'Horn', 'Space', () => {})
  for (const [e, on] of [['pointerdown', true], ['pointerup', false], ['pointerleave', false], ['pointercancel', false]]) hornButton.addEventListener(e, () => app.session?.st && app.session.act('horn', on))
  const views = h('div', { class: 'views' }, VIEWS.map((v, i) => h('button', { type: 'button', 'data-view': v.id, title: v.name + ' (' + (i + 1) + ')', onclick: () => (app.setView(v.id), app.canvas.focus()) }, v.name)))
  const bar2 = h('nav', { class: 'tools', 'aria-label': 'Driving tools' },
    tool('doors', 'Doors', 'O', () => input.press('KeyO')), hornButton, tool('auto', 'Autopilot', 'P', () => autopilot(app)), tool('pause', 'Pause', 'Esc', () => app.pause(true)))
  const handle = h('i'), slide = h('div', { class: 'slide', role: 'slider', 'aria-label': 'Power and brake', 'aria-valuemin': '-100', 'aria-valuemax': '100', 'aria-valuenow': '0', tabIndex: 0 }, h('em', {}, 'Power'), h('em', {}, 'Brake'), handle)
  const move = (e) => {
    const r = slide.getBoundingClientRect(), v = clamp(1 - ((e.clientY - r.top) / r.height) * 2, -1, 1)
    app.session.drive(Math.abs(v) < 0.09 ? 0 : v)
  }
  slide.addEventListener('pointerdown', (e) => (slide.setPointerCapture(e.pointerId), app.sound.start(), move(e)))
  slide.addEventListener('pointermove', (e) => slide.hasPointerCapture(e.pointerId) && move(e))
  slide.addEventListener('keydown', (e) => {
    const dir = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]
    if (dir) app.session.nudge(dir), e.preventDefault(), e.stopPropagation()
  })
  const panel = h('div', { class: 'drive', hidden: true }, job, ahead, views, bar2, slide, cue, canvas, tip)
  root.append(panel, toasts)

  app.on('toast', (text, tone = '') => {
    if (app.mode === 'menu') return
    const e = h('p', { class: tone }, text)
    toasts.append(e)
    while (toasts.children.length > 3) toasts.firstChild.remove()
    setTimeout(() => e.classList.add('gone'), 4600)
    setTimeout(() => e.remove(), 5100)
  })
  app.on('mode', (m) => {
    panel.hidden = m !== 'drive' || app.xr
    if (m !== 'drive') toasts.replaceChildren()
  })
  let wait = 0
  const set = (e, text) => e.textContent !== text && (e.textContent = text)
  app.on('after', (dt) => {
    if (app.mode !== 'drive' || app.xr) return
    panel.hidden = false
    const hover = input.hover
    tip.hidden = !hover
    if (hover) {
      const [a, b] = describe(app, hover)
      set(tip.children[0], a)
      set(tip.children[1], b)
      tip.style.transform = `translate(${clamp(input.at.x + 18, 8, innerWidth - 230)}px, ${clamp(input.at.y + 20, 8, innerHeight - 60)}px)`
    }
    if ((wait -= dt) > 0) return
    wait = 0.05
    const v = app.service, t = app.session.st.t, task = v.task(), full = app.profile.settings.hud
    panel.classList.toggle('bare', !full)
    set(title, task.title)
    set(detail, task.gap != null ? far(task.gap, t.unit) + (task.gap > 0 ? ' to go' : ' past') : task.detail)
    set(due, timing(v, task))
    due.className = task.time && v.clock > task.time + 15 ? 'late' : ''
    marker.hidden = !(task.gap != null && task.gap < 200 && !v.stop?.skip) && task.progress == null
    bar.style.width = (task.progress != null ? task.progress : clamp(1 - task.gap / 200)) * 100 + '%'
    const [sig, lim, sta] = rows
    const near = t.signalAt < 6000 && v.mode === 'service'
    sig.hidden = !near
    if (near) (sig.dataset.aspect = t.aspect), set(sig.children[1], ['Stop', 'Caution', 'Clear'][t.aspect]), set(sig.children[2], far(t.signalAt, t.unit))
    const next = v.route.nextLimit(v.s)
    lim.hidden = !next || next.at - v.s > 9000
    if (!lim.hidden) set(lim.children[0], String(Math.round(Math.min(next.kmh, v.train.vmax) * v.unit))), set(lim.children[1], next.kmh < v.limit ? 'Slower' : 'Line speed'), set(lim.children[2], far(next.at - v.s, t.unit))
    const p = v.stop
    sta.hidden = !p || v.phase !== 'run'
    if (!sta.hidden) set(sta.children[1], p.name), set(sta.children[2], far(v.toMarker, t.unit))
    for (const b of views.children) b.setAttribute('aria-pressed', b.dataset.view === app.view), (b.hidden = b.dataset.view === 'coach' && !app.session.hasCoach)
    bar2.children[0].hidden = !!v.train.freight
    bar2.children[2].setAttribute('aria-pressed', app.session.auto)
    const q = app.profile.settings.hints ? hint(app, matchMedia('(pointer: fine)').matches) : null
    cue.hidden = !q
    if (q) set(cue.children[0], q[0]), (cue.children[0].hidden = !q[0]), set(cue.children[1], q[1])
    const c = v.controls, k = v.train.traction === 'steam' ? c.regulator : c.throttle, now = k > 0 ? k : -Math.max(c.brake, c.dynamic)
    handle.style.top = 50 - now * 50 + '%'
    slide.setAttribute('aria-valuenow', Math.round(now * 100))
    cluster(canvas, v, t, dpr())
  })
}

/** Speed dial, handle position, brakes and gradient. */
function cluster(canvas, v, t, dpr) {
  const W = 372, H = 196
  if (canvas.width !== W * dpr) (canvas.width = W * dpr), (canvas.height = H * dpr)
  const x = canvas.getContext('2d')
  x.setTransform(dpr, 0, 0, dpr, 0, 0)
  x.clearRect(0, 0, W, H)
  const cx = 272, cy = 100, r = 84, top = Math.ceil((v.train.vmax * v.unit * 1.06) / 20) * 20, rad = (s) => ((-225 + (clamp(s / top) * 270)) * Math.PI) / 180
  const text = (s, a, b, size, color = CREAM, align = 'left', weight = 700) => {
    x.font = `${weight} ${size}px Overpass, sans-serif`
    x.textAlign = align
    x.textBaseline = 'middle'
    x.fillStyle = color
    x.fillText(s, a, b)
  }
  const arc = (a, b, width, color, rr = r) => {
    x.beginPath()
    x.arc(cx, cy, rr, a, b)
    x.lineWidth = width
    x.strokeStyle = color
    x.stroke()
  }
  x.beginPath()
  x.arc(cx, cy, r + 9, 0, 7)
  x.fillStyle = 'rgba(8,16,14,.62)'
  x.fill()
  arc(rad(0), rad(top), 7, 'rgba(243,236,217,.16)')
  const hot = t.speed > t.limit + 1
  if (t.speed > 0.3) arc(rad(0), rad(t.speed), 7, hot ? RED : CREAM)
  arc(rad(t.limit), rad(top), 3, RED, r + 6.5)
  if (t.next != null) arc(rad(t.next) - 0.025, rad(t.next) + 0.025, 12, AMBER, r + 2)
  const step = top > 260 ? 80 : top > 150 ? 40 : 20
  for (let s = 0; s <= top; s += step) text(String(s), cx + Math.cos(rad(s)) * (r - 17), cy + Math.sin(rad(s)) * (r - 17), 10.5, DIM, 'center', 600)
  text(String(Math.round(t.speed)), cx, cy - 1, 46, hot ? RED : CREAM, 'center', 800)
  text(t.unit, cx, cy + 27, 12, DIM, 'center', 600)
  text('Limit ' + Math.round(t.limit), cx, cy + 57, 12.5, hot ? RED : CREAM, 'center', 700)
  // Left block
  x.fillStyle = 'rgba(8,16,14,.62)'
  x.beginPath()
  x.roundRect(4, 62, 178, 130, 12)
  x.fill()
  const steam = v.train.traction === 'steam', c = v.controls
  const line = (label, value, y, color = CREAM, frac = null, tone = CREAM) => {
    text(label, 16, y, 12, DIM, 'left', 600)
    text(value, 116, y, 13, color, 'right')
    if (frac != null) {
      x.fillStyle = 'rgba(243,236,217,.16)'
      x.fillRect(124, y - 4, 46, 6)
      x.fillStyle = tone
      x.fillRect(124, y - 4, 46 * clamp(frac), 6)
    }
  }
  const pull = steam ? c.regulator : c.throttle
  if (c.dynamic > 0) line(v.train.traction === 'electric' ? 'Regen' : 'Dynamic', t.dynNotch + '', 80, AMBER, c.dynamic, AMBER)
  else line(steam ? 'Regulator' : 'Power', steam ? Math.round(pull * 100) + '%' : pull ? t.notch + '' : 'Idle', 80, CREAM, pull, GREEN)
  line('Brake', c.emergency || v.dynamics.penalty === 'emergency' ? 'Emerg.' : c.brake < 0.02 ? 'Off' : Math.round(c.brake * 100) + '%', 101, c.brake > 0.02 || c.emergency ? AMBER : CREAM, v.dynamics.applied, RED)
  if (steam) {
    line('Steam', Math.round(t.steam.pressure) + ' psi', 122, t.steam.pressure < t.boiler * 0.6 ? AMBER : CREAM, t.steam.pressure / t.boiler)
    line('Water', Math.round(t.steam.water * 100) + '%', 143, t.steam.water < 0.28 ? RED : CREAM, t.steam.water, '#6db7e8')
  } else {
    line('Pipe', Math.round(t.pipe) + ' psi', 122, CREAM, t.pipe / 110)
    line('Cylinder', Math.round(t.cyl) + ' psi', 143, CREAM, t.cyl / 75, RED)
  }
  const dir = ['Reverse', 'Neutral', 'Forward'][Math.sign(c.reverser) + 1]
  text(steam && c.reverser ? dir + ' ' + Math.round(c.cutoff * 100) + '%' : dir, 16, 172, 12, c.reverser ? CREAM : AMBER)
  // Gradient wedge
  const g = clamp(t.grade, -4, 4), gx = 118, gy = 176
  x.beginPath()
  x.moveTo(gx, gy)
  x.lineTo(gx + 20, gy)
  x.lineTo(g >= 0 ? gx + 20 : gx, gy - 3 - Math.abs(g) * 4)
  x.fillStyle = g > 0.05 ? AMBER : g < -0.05 ? '#6db7e8' : DIM
  x.fill()
  text(Math.abs(t.grade).toFixed(1) + '%', 172, 172, 12, CREAM, 'right')
}
