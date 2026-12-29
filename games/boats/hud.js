import { clamp, angle, clock, colors } from './catalog.js'
import { icon } from './icons.js'
import { tool } from './menu.js'
import { Vector3 } from 'three'

const speedValue = (b, p) => Math.round(Math.abs(b.v) * (p.units ? 3.6 : 2.23694))
const controls = {
  keys: [
    ['W', 'Throttle'],
    ['A D', 'Steer'],
    ['S', 'Brake'],
    ['Space', 'Boost'],
    ['C', 'View'],
  ],
  pad: [
    ['RT', 'Throttle'],
    ['L', 'Steer'],
    ['LT', 'Brake'],
    ['A', 'Boost'],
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
    <div class="steering">${hold('left', 'Steer left', icon('left'))}${hold('right', 'Steer right', icon('right'))}</div>
    <div class="pedals">${hold('boost', 'Boost', icon('bolt'))}${hold('brake', 'Brake', 'Brake')}${hold('gas', 'Throttle', icon('play'))}</div>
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
    ui.innerHTML = `<section class="racing ${device === 'touch' ? 'touch' : ''}">
      <div class="edge"></div>
      <div class="timing">
        <div><label>Time</label><b class="time">0:00.00</b></div>
        <div><label>Lap</label><b class="lap">1</b><em>/ ${race.laps}</em></div>
        ${race.round ? '<small>' + race.round + '</small>' : ''}
        ${race.laps > 1 ? '<div class="lapTime" hidden><label>Lap time</label><b></b></div>' : ''}
      </div>
      <div class="raceTools">${tool('camera', 'camera', 'Change camera')}${tool('pause', 'pause', 'Pause')}</div>
      <div class="rank"><label>Position</label><b></b><em>/ ${race.boats.length}</em></div>
      <div class="markers">${race.boats
        .slice(0, -1)
        .map((b) => `<span style="--boat:${colors[b.build.paint][1]}" hidden><b></b>${b.name}<i></i></span>`)
        .join('')}</div>
      <div class="cue" hidden></div>
      <div class="turn" hidden><b>❯❯</b><span></span></div>
      <div class="callout" hidden></div>
      <div class="radar"><canvas width="380" height="380" aria-label="Course map"></canvas></div>
      <section class="instruments">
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
      'needle',
      'tank i',
      'fuel b',
      'cue',
      'turn',
      'turn span',
      'callout',
      'hints',
    ]) {
      this.nodes[n] = ui.querySelector('.' + n)
    }
    this.markers = [...ui.querySelectorAll('.markers span')]
    this.pos = new Vector3()
    this.ctx = ui.querySelector('.radar canvas').getContext('2d')
    const { left, top, w, h } = race.course.bounds
    const scale = 291 / Math.max(w, h, Math.hypot(w, h) * 0.86)
    this.project = (p) => [190 + (p.x - left - w / 2) * scale, 190 + (p.z - top - h / 2) * scale]
    const poly = new Path2D()
    for (const pt of race.course.points) poly.lineTo(...this.project(pt))
    poly.closePath()
    this.track = poly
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
  map() {
    const ctx = this.ctx,
      r = this.race
    ctx.clearRect(0, 0, 380, 380)
    ctx.save()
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
    const [start, top] = this.project(r.course.at(0))
    ctx.save()
    ctx.translate(start, top)
    ctx.rotate(r.course.points[0].heading)
    ctx.fillStyle = 'white'
    ctx.fillRect(-14, -3, 28, 6)
    ctx.restore()
    for (let i = 0; i < r.course.fuel.length; i++) {
      const f = r.course.fuel[i]
      if (Math.round((r.player.d - f.d) / r.course.length) === r.player.taken[i]) continue
      const [x, y] = this.project(f)
      ctx.fillStyle = '#00ffff'
      ctx.fillRect(x - 5, y - 5, 10, 10)
    }
    for (const b of r.boats) {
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
    const used = []
    const objects = this.race.boats.filter((o) => !o.player)
    const b = this.race.player
    objects.sort((a, c) => Math.abs(a.d - b.d) - Math.abs(c.d - b.d))
    for (const a of objects) {
      const node = this.markers[a.id]
      const distance = Math.hypot(b.x - a.x, b.z - a.z)
      if (a.finish !== null || distance > 83 || distance < 10 || used.length > 3 || this.race.time < -0.91) {
        node.hidden = true
        continue
      }
      v.set(a.x, a.y + 3.5, a.z).project(camera)
      const x = (v.x * 0.5 + 0.5) * innerWidth,
        y = (0.5 - v.y * 0.5) * innerHeight
      const occluded = used.some(
        (p) => Math.abs(p.x - x) < Math.min(118, Math.max(78, innerWidth * 0.065)) + 12 && Math.abs(p.y - y) < 29,
      )
      if (occluded || v.z >= 1 || v.z < 0 || Math.abs(v.x) > 0.88 || v.y > 0.48 || v.y < -0.28) {
        node.hidden = true
        continue
      }
      node.hidden = false
      node.firstElementChild.textContent = a.position
      node.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px) translate(-50%,-120%)`
      node.style.opacity = clamp((88 - distance) / 33, 0.35, 0.94)
      used.push({ x, y })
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
  update(camera) {
    const r = this.race,
      b = r.player,
      n = this.nodes,
      t = r.time
    const speed = speedValue(b, this.p)
    n.time.textContent = clock(r.elapsed)
    if (n['lapTime b']) {
      n['lapTime b'].parentNode.hidden = b.lap === 1
      n['lapTime b'].textContent = clock(r.elapsed - b.lapStart)
    }
    if (this.lastSpeed !== speed) {
      n.speed.textContent = speed
      this.lastSpeed = speed
      n.needle.setAttribute('stroke-dasharray', clamp(Math.abs(b.v) / 91) * 100 + ' 100')
    }
    n.lap.textContent = b.lap
    n['rank b'].textContent = b.position
    n['tank i'].style.transform = 'scaleX(' + b.fuel / b.props.capacity + ')'
    n['fuel b'].textContent = Math.ceil(b.fuel) + ' L'
    n.racing.classList.toggle('burn', b.boost)
    n.racing.classList.toggle('empty', b.fuel < 12)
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
    const ahead = r.course.at(b.d + clamp(b.v * 1.57, 42, 138))
    const delta = angle(ahead.heading - b.travel)
    n.turn.hidden = !!cue || Math.abs(delta) < 0.58 || b.v < 15
    if (!n.turn.hidden) {
      n.turn.classList.toggle('port', delta < 0)
      n['turn span'].textContent = Math.abs(delta) > 1.41 ? 'Sharp turn' : ''
    }
    n.callout.hidden = t >= this.noticeEnd || !!cue
    if (n.hints) n.hints.hidden = t > 4.6 && b.progress > 0
    if (t - this.lastMap > 1 / 40) {
      this.lastMap = t
      this.map()
    }
    if (camera) this.tags(camera)
  }
}
