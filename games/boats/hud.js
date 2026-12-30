import { clamp, angle, clock, colors } from './catalog.js'
import { canJump, jumpCost } from './handling.js'
import { icon } from './icons.js'
import { guidance, readField } from './instruments.js'
import { tool } from './menu.js'
import { Vector3 } from 'three'

const speedValue = (b, p) => Math.round(Math.abs(b.v) * (p.units ? 3.6 : 2.23694))
const controls = {
  keys: [
    ['W', 'Throttle'],
    ['A D', 'Steer'],
    ['S', 'Brake'],
    ['Space', 'Boost'],
    ['E', 'Jump'],
    ['C', 'View'],
  ],
  pad: [
    ['RT', 'Throttle'],
    ['L', 'Steer'],
    ['LT', 'Brake'],
    ['A', 'Boost'],
    ['LB', 'Jump'],
    ['Y', 'View'],
  ],
}
function dial() {
  const line = (a, r) => [110 + Math.cos(a) * r, 110 + Math.sin(a) * r].map((n) => n.toFixed(2)).join(' ')
  const start = 2.48,
    extent = 4.47
  const path = `M${line(start, 95)} A95 95 0 1 1 ${line(start + extent, 95)}`
  let ticks = ''
  for (let i = 0; i <= 50; i++) {
    const a = start + (i / 50) * extent
    ticks += `<path d="M${line(a, 86)} L${line(a, i % 5 ? 82 : 74)}" stroke-width="${i % 5 ? 1.2 : 2.5}" opacity="${i % 5 ? 0.63 : 0.99}"/>`
  }
  return `<svg viewBox="0 0 220 220" fill="none" stroke="#fff" aria-hidden="true">
    <path d="${path}" stroke="#ffffff55" stroke-width="8"/>
    <path class="needle" d="${path}" pathLength="100" stroke-width="8.5" stroke="var(--bolt)" stroke-dasharray="0 100"/>
    <path d="M${line(start, 103)} A103 103 0 1 1 ${line(start + extent, 103)}" stroke="#ffffff77" stroke-width="1"/>
    ${ticks}</svg>`
}

export function touchPanel() {
  const hold = (id, name, content) =>
    `<button data-hold="${id}" aria-label="${name}" class="press plate">${content}</button>`
  return `<div class="touchPanel">
    <div class="steering">${hold('left', 'Steer left', icon('left'))}${hold('right', 'Steer right', icon('right'))}${hold('jump', 'Jump', icon('jump'))}</div>
    <div class="pedals">${hold('brake', 'Brake', 'Brake')}${hold('boost', 'Boost', icon('bolt'))}${hold('gas', 'Throttle', icon('play'))}</div>
  </div>`
}

function drivingControls(device) {
  if (device === 'touch') return touchPanel()
  return `<div class="hints">${controls[device].map(([k, s]) => `<span><kbd>${k}</kbd>${s}</span>`).join('')}</div>`
}
export class Hud {
  constructor(ui, race, p, device) {
    this.race = race
    this.ui = ui
    this.p = p
    this.device = device
    this.novice = !race.trial && !Object.values(p.records).some((record) => record.runs)
    this.field = { left: 0, right: 0, gap: '' }
    this.lastRead = -Infinity
    ui.innerHTML = `<section class="racing ${device === 'touch' ? 'touch' : ''}">
      <div class="edge"></div>
      <div class="timing">
        <div><label>Time</label><b class="time">0:00.00</b></div>
        <div><label>Lap</label><b class="lap">1</b><em>/ ${race.laps}</em></div>
        ${race.round ? '<small>' + race.round + '</small>' : ''}
        ${race.laps > 1 ? '<div class="lapTime" hidden><label>Lap time</label><b></b></div>' : ''}
      </div>
      <div class="raceTools"><span class="split" hidden></span>${tool('camera', 'camera', 'Change camera')}${tool('pause', 'pause', 'Pause')}</div>
      <div class="rank"><label>Position</label><b></b><em>/ ${race.boats.length}</em></div>
      <div class="markers">${race.boats
        .slice(0, -1)
        .map((b) => `<span style="--boat:${colors[b.build.paint][1]}" hidden><b></b>${b.name}<i></i></span>`)
        .join('')}</div>
      <div class="traffic port" hidden aria-hidden="true">${icon('left')}</div>
      <div class="traffic starboard" hidden aria-hidden="true">${icon('right')}</div>
      <div class="coach" hidden><strong></strong><div><i></i></div></div>
      <div class="cue" hidden></div>
      <div class="turn" hidden><b>❯❯</b><span></span></div>
      <div class="callout" hidden></div>
      <div class="radar"><canvas width="380" height="380" aria-label="Course map"></canvas></div>
      <section class="instruments">
        <div class="draft" hidden>Draft<div><i></i></div></div>
        <div class="dial">${dial()}<div><b class="speed">0</b><label>${p.units ? 'km/h' : 'mph'}</label></div></div>
        <div class="fuel">
          <label>${icon('fuel')} Boost fuel <b></b></label>
          <div class="tank"><i></i></div>
        </div>
      </section>
      <div class="driveControls">${drivingControls(device)}</div>
    </section>`
    this.nodes = {}
    for (const n of [
      'racing',
      'time',
      'lap',
      'lapTime b',
      'rank b',
      'speed',
      'draft',
      'draft i',
      'needle',
      'tank i',
      'fuel b',
      'cue',
      'turn',
      'turn span',
      'callout',
      'hints',
      'split',
      'traffic.port',
      'traffic.starboard',
      'coach',
      'coach strong',
      'coach i',
    ]) {
      this.nodes[n] = ui.querySelector('.' + n)
    }
    this.markers = [...ui.querySelectorAll('.markers span')]
    this.pos = new Vector3()
    this.ahead = {}
    this.labels = race.views.slice(0, -1)
    this.used = new Float32Array(8)
    this.labelByDistance = (a, b) => Math.abs(a.d - race.view.d) - Math.abs(b.d - race.view.d)
    this.ctx = ui.querySelector('.radar canvas').getContext('2d')
    const { left, top, w, h } = race.course.bounds
    const scale = 291 / Math.max(w, h, Math.hypot(w, h) * 0.86)
    this.project = (p) => [190 + (p.x - left - w / 2) * scale, 190 + (p.z - top - h / 2) * scale]
    const poly = new Path2D()
    for (const pt of race.course.points) poly.lineTo(...this.project(pt))
    poly.closePath()
    this.track = poly
    this.chart = this.bakeChart()
    this.noticeEnd = -10
    this.lastCue = ''
    this.lastMap = -10
    this.lastSpeed = -1
  }
  message(text, duration = 1.35) {
    const el = this.nodes.callout
    el.textContent = text
    el.hidden = false
    this.noticeEnd = this.race.time + duration
    el.getAnimations().forEach((a) => a.cancel())
    el.animate(
      [
        { transform: 'translate(-50%,14px) scale(.87)', opacity: 0 },
        { transform: 'translate(-50%,0)', opacity: 1 },
      ],
      { duration: 180 },
    )
  }
  bakeChart() {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 380
    const ctx = canvas.getContext('2d'),
      r = this.race
    ctx.lineJoin = 'round'
    ctx.lineWidth = 27
    ctx.strokeStyle = '#072235'
    ctx.stroke(this.track)
    ctx.lineWidth = 18
    ctx.strokeStyle = '#a5c2ce'
    ctx.stroke(this.track)
    ctx.lineWidth = 11
    ctx.strokeStyle = '#698599'
    ctx.stroke(this.track)
    for (const ramp of r.course.ramps) {
      ctx.save()
      ctx.translate(...this.project(ramp))
      ctx.rotate(ramp.heading)
      ctx.fillStyle = '#ffdc30'
      ctx.strokeStyle = '#403100'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(0, -9)
      ctx.lineTo(8, 6)
      ctx.lineTo(-8, 6)
      ctx.closePath()
      ctx.stroke()
      ctx.fill()
      ctx.restore()
    }
    const [start, top] = this.project(r.course.at(0))
    ctx.save()
    ctx.translate(start, top)
    ctx.rotate(r.course.points[0].heading)
    ctx.fillStyle = 'white'
    ctx.fillRect(-14, -3, 28, 6)
    ctx.restore()
    return canvas
  }
  map() {
    const ctx = this.ctx,
      r = this.race
    ctx.clearRect(0, 0, 380, 380)
    ctx.drawImage(this.chart, 0, 0)
    ctx.save()
    for (let i = 0; i < r.course.fuel.length; i++) {
      const f = r.course.fuel[i]
      if (Math.round((r.player.d - f.d) / r.course.length) === r.player.taken[i]) continue
      const [x, y] = this.project(f)
      ctx.fillStyle = '#00ffff'
      ctx.fillRect(x - 5, y - 5, 10, 10)
    }
    for (const b of r.views) {
      if (b.finish !== null && !b.player) continue
      const [x, y] = this.project(b)
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(b.yaw)
      ctx.beginPath()
      if (b.player) {
        ctx.moveTo(0, -21)
        ctx.lineTo(16, 14)
        ctx.lineTo(0, 9)
        ctx.lineTo(-16, 14)
        ctx.closePath()
        ctx.fillStyle = '#edff22'
      } else {
        ctx.arc(0, 0, 8, 0, Math.PI * 2)
        ctx.fillStyle = '#ffffff'
      }
      ctx.strokeStyle = '#051426'
      ctx.lineWidth = 4
      ctx.stroke()
      ctx.fill()
      ctx.restore()
    }
    ctx.restore()
  }
  tags(camera) {
    camera.updateMatrixWorld()
    const v = this.pos
    const used = this.used,
      b = this.race.view
    let count = 0
    this.labels.sort(this.labelByDistance)
    const margin = Math.min(118, Math.max(78, innerWidth * 0.065)) + 12
    for (const a of this.labels) {
      const node = this.markers[a.id]
      const d2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2
      if (a.finish !== null || d2 > 83 ** 2 || d2 < 10 ** 2 || count === used.length || this.race.time < -0.91) {
        if (!node.hidden) node.hidden = true
        continue
      }
      v.set(a.x, a.y + 3.5, a.z).project(camera)
      const x = (v.x * 0.5 + 0.5) * innerWidth,
        y = (0.5 - v.y * 0.5) * innerHeight
      let occluded = v.z >= 1 || v.z < 0 || Math.abs(v.x) > 0.88 || v.y > 0.48 || v.y < -0.28
      for (let k = 0; k < count && !occluded; k += 2)
        occluded = Math.abs(used[k] - x) < margin && Math.abs(used[k + 1] - y) < 29
      if (occluded) {
        if (!node.hidden) node.hidden = true
        continue
      }
      if (node.hidden) node.hidden = false
      if (node.place !== a.position) {
        node.place = a.position
        node.firstElementChild.textContent = a.position
      }
      node.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px) translate(-50%,-120%)'
      node.style.opacity = clamp((88 - Math.sqrt(d2)) / 33, 0.35, 0.94).toFixed(2)
      used[count++] = x
      used[count++] = y
    }
  }
  useDevice(device) {
    if (this.device === device || this.race.done) return
    this.device = device
    this.nodes.racing.classList.toggle('touch', device === 'touch')
    const panel = this.ui.querySelector('.driveControls')
    panel.innerHTML = drivingControls(device)
    this.nodes.hints = panel.querySelector('.hints')
  }
  finish() {
    const b = this.race.player
    this.ui.innerHTML = `<section class="flagShot">
      <h1>${icon('flag')}Finish</h1>
      <div><b>${b.position} / ${this.race.boats.length}</b>${clock(b.finish)}</div>
      <button class="plate" data-action="skip">Results ${icon('right')}</button>
    </section>`
  }
  instruments(device) {
    const r = this.race,
      n = this.nodes,
      field = this.field
    if (r.time - this.lastRead >= 1 / 20 || field.position !== r.player.position) {
      field.position = r.player.position
      this.lastRead = r.time
      readField(r, this.p.units, field)
      if (n.split.textContent !== field.gap) {
        n.split.textContent = field.gap
        n.split.hidden = !field.gap
        n.split.classList.toggle('lead', field.lead)
      }
      const port = n['traffic.port'],
        starboard = n['traffic.starboard']
      port.hidden = field.left < 0.1
      starboard.hidden = field.right < 0.1
      if (!port.hidden) port.classList.toggle('close', field.left > 0.57)
      if (!starboard.hidden) starboard.classList.toggle('close', field.right > 0.57)
    }
    let tip = guidance(r, device, this.novice)
    const launch = r.time < 0
    if (!launch && (r.time < this.noticeEnd || r.player.wrong || this.turnDirection)) tip = ''
    if (this.tip !== tip) {
      this.tip = tip
      n.coach.hidden = !tip
      n['coach strong'].textContent = tip
      n.coach.classList.toggle('launching', launch)
      n.coach.classList.toggle('charged', launch && r.player.spool >= 0.9)
    }
    if (launch) n['coach i'].style.transform = 'scaleX(' + r.player.spool.toFixed(3) + ')'
  }
  update(camera) {
    const r = this.race,
      b = r.player,
      n = this.nodes,
      t = r.time
    const speed = speedValue(b, this.p)
    if (this.clock !== r.elapsed) {
      this.clock = r.elapsed
      n.time.textContent = clock(r.elapsed)
      if (n['lapTime b'] && b.lap > 1) n['lapTime b'].textContent = clock(r.elapsed - b.lapStart)
    }
    if (this.lap !== b.lap) {
      this.lap = b.lap
      n.lap.textContent = b.lap
      if (n['lapTime b']) n['lapTime b'].parentNode.hidden = b.lap === 1
    }
    if (this.rank !== b.position) {
      this.rank = b.position
      n['rank b'].textContent = b.position
    }
    if (this.lastSpeed !== speed) {
      n.speed.textContent = speed
      this.lastSpeed = speed
      n.needle.setAttribute('stroke-dasharray', clamp(Math.abs(b.v) / 91) * 100 + ' 100')
    }
    if (this.fuel !== b.fuel) {
      n['tank i'].style.transform = 'scaleX(' + b.fuel / b.props.capacity + ')'
      if (Math.ceil(this.fuel) !== Math.ceil(b.fuel)) n['fuel b'].textContent = Math.ceil(b.fuel) + ' L'
      n.racing.classList.toggle('empty', b.fuel < jumpCost)
      this.fuel = b.fuel
    }
    if (this.burn !== b.boost) {
      this.burn = b.boost
      n.racing.classList.toggle('burn', b.boost)
    }
    if (this.device === 'touch') n.racing.classList.toggle('jumpReady', canJump(b))
    const drafting = b.draft > 0.17 && !b.air
    if (n.draft.hidden === drafting) n.draft.hidden = !drafting
    if (drafting) n['draft i'].style.transform = 'scaleX(' + b.draft.toFixed(2) + ')'
    const cue = t < 0 ? String(Math.ceil(-t)) : t < 0.83 ? 'Go!' : b.wrong ? 'Wrong way' : ''
    if (cue !== this.lastCue) {
      this.lastCue = cue
      n.cue.hidden = !cue
      n.cue.classList.toggle('wrong', b.wrong)
      n.cue.textContent = cue
      if (cue && !b.wrong)
        n.cue.animate(
          [
            { transform: 'translate(-50%,-50%) scale(1.49)', opacity: 0.1 },
            { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 },
          ],
          { duration: 218, easing: 'ease-out' },
        )
    }
    const ahead = r.course.at(b.d + clamp(b.v * 1.57, 42, 138), 0, this.ahead)
    const delta = angle(ahead.heading - b.travel)
    const turn = !!cue || Math.abs(delta) < 0.58 || b.v < 15
    this.turnDirection = turn ? 0 : Math.sign(delta)
    if (n.turn.hidden !== turn) n.turn.hidden = turn
    if (!n.turn.hidden) {
      n.turn.classList.toggle('port', delta < 0)
      const sharp = Math.abs(delta) > 1.41
      if (sharp !== this.sharp) n['turn span'].textContent = sharp ? 'Sharp turn' : ''
      this.sharp = sharp
    }
    this.instruments(camera ? this.device : 'vr')
    const silent = t >= this.noticeEnd || !!cue
    if (n.callout.hidden !== silent) n.callout.hidden = silent
    const hide = t > (this.novice ? 4.6 : 0) && b.progress > 0
    if (n.hints && n.hints.hidden !== hide) n.hints.hidden = hide
    if (t - this.lastMap > 1 / 40) {
      this.lastMap = t
      this.map()
    }
    if (camera) this.tags(camera)
  }
}
