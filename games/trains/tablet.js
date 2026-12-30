import * as T from 'three'
import { autopilot } from './input.js'
import { VIEWS } from './game.js'
import { CARS, COLORS, HOURS, PATTERNS, ROUTES, TRAINS, WEATHERS } from './options.js'
import { far, hint, timing } from './hud.js'
import { art } from './thumbs.js'
import { liveryFor } from './catalog.js'

const CREAM = '#f3ecd9', INK = '#0c1613', RED = '#e8431f', DIM = '#b9b7a6', AMBER = '#ffb52e'
const W = 1200, H = 800, WIDE = 0.66
const images = new Map()
const picture = (src, loaded) => {
  if (!src) return null
  if (!images.has(src)) {
    const i = new Image()
    i.onload = loaded
    i.src = src
    images.set(src, i)
  }
  const i = images.get(src)
  return i.complete && i.naturalWidth ? i : null
}

/** The garage and pause menus as a panel you can touch or point at. */
export class Tablet {
  constructor(app, parent, act) {
    this.app = app
    this.act = act
    this.page = 'train'
    this.part = 'body'
    this.spots = []
    this.canvas = document.createElement('canvas')
    this.canvas.width = W
    this.canvas.height = H
    this.x = this.canvas.getContext('2d')
    this.map = new T.CanvasTexture(this.canvas)
    this.map.colorSpace = T.SRGBColorSpace
    this.map.anisotropy = 4
    this.mesh = new T.Mesh(new T.PlaneGeometry(WIDE, (WIDE * H) / W), new T.MeshBasicMaterial({ map: this.map, toneMapped: false, transparent: true, depthTest: false, depthWrite: false }))
    this.mesh.renderOrder = 90
    this.mesh.visible = false
    parent.add(this.mesh)
    // Small job card that stays in view while driving.
    this.card = document.createElement('canvas')
    this.card.width = 768
    this.card.height = 232
    this.cardMap = new T.CanvasTexture(this.card)
    this.cardMap.colorSpace = T.SRGBColorSpace
    this.note = new T.Mesh(new T.PlaneGeometry(0.36, (0.36 * 232) / 768), new T.MeshBasicMaterial({ map: this.cardMap, toneMapped: false, transparent: true, depthTest: false, depthWrite: false }))
    this.note.renderOrder = 80
    this.note.visible = false
    parent.add(this.note)
    this.wait = 0
    app.on('toast', (text, tone) => (this.toast = { text, tone, left: 5 }))
  }
  get open() {
    return this.mesh.visible
  }
  /** Pointer in panel pixels, or null when off the panel. */
  spot(u, v) {
    const x = (u + 0.5) * W, y = (0.5 - v) * H
    return this.spots.find((s) => !s.off && x > s.x && x < s.x + s.w && y > s.y && y < s.y + s.h) ?? null
  }
  press(s) {
    s.run()
    this.app.sound.click('switch')
    this.draw()
  }
  tile(x, y, w, h, label, on, run, o = {}) {
    const c = this.x, s = { x, y, w, h, run, off: o.off, label }, hot = this.hot && this.hot.label === label && this.hot.x === x && this.hot.y === y
    this.spots.push(s)
    c.globalAlpha = o.off ? 0.35 : 1
    c.fillStyle = o.fill ?? (on ? CREAM : hot ? 'rgba(243,236,217,.26)' : 'rgba(243,236,217,.12)')
    c.beginPath()
    c.roundRect(x, y, w, h, 14)
    c.fill()
    const img = picture(o.img, () => this.open && this.draw())
    if (img) {
      const k = Math.min((w - 16) / img.naturalWidth, (h - (label ? 48 : 16)) / img.naturalHeight)
      if (o.cover) {
        c.save()
        c.clip()
        const q = Math.max(w / img.naturalWidth, h / img.naturalHeight)
        c.drawImage(img, x + (w - img.naturalWidth * q) / 2, y + (h - img.naturalHeight * q) / 2, img.naturalWidth * q, img.naturalHeight * q)
        c.fillStyle = 'rgba(5,9,8,.35)'
        c.fillRect(x, y, w, h)
        c.restore()
      } else c.drawImage(img, x + (w - img.naturalWidth * k) / 2, y + h - (label ? 42 : 8) - img.naturalHeight * k, img.naturalWidth * k, img.naturalHeight * k)
    }
    if ((hot && !on) || (on && (o.fill || o.cover))) {
      c.strokeStyle = CREAM
      c.lineWidth = 5
      c.stroke()
    }
    if (label) this.text(label, x + w / 2, img && !o.cover ? y + h - 22 : y + h / 2 + 2, o.size ?? 26, o.ink ?? (on && !o.cover ? INK : CREAM), 'center', 700, w - 16)
    c.globalAlpha = 1
  }
  text(s, x, y, size, color = CREAM, align = 'left', weight = 600, max) {
    const c = this.x
    c.font = `${weight} ${size}px Overpass, sans-serif`
    c.textAlign = align
    c.textBaseline = 'middle'
    c.fillStyle = color
    c.fillText(s, x, y, max)
  }
  row(y, list, on, pick, h = 62, size = 25) {
    const gap = 12, w = (W - 80 - gap * (list.length - 1)) / list.length
    list.forEach(([id, name], i) => this.tile(40 + i * (w + gap), y, w, h, name, id === on, () => pick(id), { size }))
  }
  draw() {
    const { app, x } = this, menu = app.mode === 'menu'
    this.spots = []
    x.clearRect(0, 0, W, H)
    x.fillStyle = 'rgba(12,22,19,.95)'
    x.beginPath()
    x.roundRect(4, 4, W - 8, H - 8, 34)
    x.fill()
    if (app.busy) this.text('Travelling to ' + ROUTES.find((r) => r.id === app.profile.route).name, W / 2, H / 2, 44, CREAM, 'center', 800)
    else if (menu) this.garage()
    else this.driving()
    this.map.needsUpdate = true
  }
  save(run, how = 'dress') {
    return (id) => {
      run(id)
      this.app.save()
      this.act.change(how)
    }
  }
  garage() {
    const { app } = this, p = app.profile, t = app.train, b = app.build
    ;[['train', 'Train'], ['paint', 'Paint'], ['journey', 'Journey']].forEach(([id, name], i) => this.tile(40 + i * 186, 34, 174, 66, name, this.page === id, () => (this.page = id), { size: 30 }))
    this.tile(W - 300, 34, 260, 66, 'Drive', false, () => this.act.drive(), { fill: RED, size: 34 })
    const build = (key) => this.save((v) => (p.builds[t.id] = { ...p.builds[t.id], [key]: v }))
    if (this.page === 'train') {
      TRAINS.forEach((q, i) => this.tile(40 + (i % 4) * 283, 130 + Math.floor(i / 4) * 134, 271, 122, q.name, q === t, this.save(() => (p.train = q.id)), { img: art[q.id], size: 23 }))
      this.text(`${t.type}, ${t.year}. ${Math.round(t.units === 'mph' ? t.vmax / 1.609 : t.vmax)} ${t.units}.`, 40, 566, 28, CREAM, 'left', 700, 760)
      this.text(t.blurb, 40, 608, 23, DIM, 'left', 500, W - 80)
      const cars = [...(t.mixed ? [['mixed', 'Mixed']] : []), ...t.cars.map((id) => [id, CARS[id].name])].slice(0, 6)
      this.row(644, cars, b.car, build('car'), 54, 20)
      this.tile(40, 714, 70, 54, '−', false, () => build('count')(Math.max(t.unitTrain ? 1 : 0, b.count - 1)), { size: 36 })
      this.text(b.count + ' cars', 190, 742, 27, CREAM, 'center', 700)
      this.tile(270, 714, 70, 54, '+', false, () => build('count')(Math.min(t.freight ? 24 : 12, b.count + 1)), { size: 36 })
    } else if (this.page === 'paint') {
      const now = liveryFor(t, b)
      this.text('Livery', 40, 140, 26)
      this.row(164, t.liveries.map((l, i) => [i, l.name]), b.body || b.band || b.roof || b.line || b.pattern ? -1 : b.livery, (i) => this.save(() => (p.builds[t.id] = { ...p.builds[t.id], livery: i, body: null, roof: null, band: null, line: null, pattern: null }))())
      this.text('Color', 40, 268, 26)
      this.row(292, [['body', 'Body'], ['roof', 'Roof'], ['band', 'Band'], ['line', 'Stripe']], this.part, (id) => (this.part = id))
      COLORS.forEach((c, i) => this.tile(40 + (i % 10) * 113, 372 + Math.floor(i / 10) * 92, 101, 80, '', now[this.part] === c, () => build(this.part)(c), { fill: c }))
      if (t.traction !== 'steam') this.text('Pattern', 40, 582, 26), this.row(606, PATTERNS, now.pattern, build('pattern'), 60, 22)
      this.tile(40, 700, 360, 62, 'Restore factory finish', false, this.save(() => delete p.builds[t.id]), { size: 24 })
    } else {
      ROUTES.forEach((r, i) => this.tile(40 + (i % 3) * 377, 130 + Math.floor(i / 3) * 142, 365, 130, r.name, r.id === p.route, () => r.id !== p.route && this.save(() => ((p.route = r.id), (p.leg = 0)), 'route')(), { img: art['route-' + r.id], cover: true, size: 29 }))
      const route = ROUTES.find((r) => r.id === p.route)
      this.row(424, route.stations.slice(0, -1).map((s, i) => [i, s.name]), p.leg, (i) => this.save(() => (p.leg = i), 'route')())
      this.row(506, HOURS.map((h) => [h.id, h.name]), p.hour, (h) => this.save(() => (p.hour = h), 'air')())
      this.row(588, WEATHERS.map((h) => [h.id, h.name]), p.weather, (h) => this.save(() => (p.weather = h), 'air')())
      this.row(670, [['service', 'Timetable'], ['free', 'Free drive']], p.mode, (m) => this.save(() => (p.mode = m))())
    }
  }
  driving() {
    const { app } = this, over = app.mode === 'result', done = this.done
    if (over && done) {
      this.text(done.reason === 'arrived' ? 'Journey complete' : done.reason === 'spad' ? 'Signal passed at danger' : 'Run finished', 60, 100, 52, CREAM, 'left', 900)
      this.text(String(done.total), 60, 230, 150, CREAM, 'left', 900)
      this.text(done.medal ? done.medal + ' medal' : 'No medal this time', 340, 250, 40, AMBER, 'left', 700)
      done.stops.slice(0, 4).forEach((s, i) => this.text(`${s.name}: ${s.missed ? 'missed' : s.pass ? 'passed' : Math.abs(s.error).toFixed(1) + ' m from the marker'}`, 60, 370 + i * 48, 32, DIM))
      this.tile(60, 640, 500, 100, 'Drive again', false, () => this.act.drive(), { fill: RED, size: 36 })
      this.tile(600, 640, 500, 100, 'Back to the yard', false, () => this.act.yard(), { size: 34 })
      return
    }
    const task = app.service.task()
    this.text(task.title, 48, 78, 44, CREAM, 'left', 800, 760)
    this.text(task.detail, 48, 128, 27, DIM, 'left', 500, 800)
    this.tile(W - 300, 40, 260, 84, 'Close', false, () => this.act.close(), { fill: RED, size: 34 })
    this.text('View', 48, 196, 28)
    VIEWS.forEach((v, i) => this.tile(40 + (i % 3) * 377, 222 + Math.floor(i / 3) * 100, 365, 88, v.name, app.view === v.id, () => this.act.view(v.id), { off: v.id === 'coach' && !app.session.hasCoach, size: 28 }))
    const s = app.profile.settings, flip = (key) => () => ((s[key] = !s[key]), app.save())
    this.text('Help', 48, 462, 28)
    ;[['Autopilot', app.session.auto, () => autopilot(app)], ['Job card', s.hints, flip('hints')], ['Easy start', s.assist, flip('assist')]].forEach(([n, on, run], i) => this.tile(40 + i * 377, 488, 365, 82, n, on, run, { size: 28 }))
    ;[['Recenter', () => this.act.recenter()], ['Restart', () => this.act.drive()], ['Back to the yard', () => this.act.yard()], ['Leave VR', () => this.act.leave()]].forEach(([n, run], i) => this.tile(40 + i * 283, 660, 271, 96, n, false, run, { size: 26 }))
  }
  update(dt) {
    if (this.toast && (this.toast.left -= dt) < 0) this.toast = null
    if ((this.wait -= dt) > 0) return
    this.wait = 0.2
    if (this.open) this.draw()
    if (!this.note.visible) return
    const { app } = this, v = app.service, task = v.task(), x = this.card.getContext('2d'), keep = this.x, h = hint(app, false)
    this.x = x
    x.clearRect(0, 0, 768, 232)
    x.fillStyle = 'rgba(8,16,14,.82)'
    x.beginPath()
    x.roundRect(2, 2, 764, 228, 26)
    x.fill()
    this.text(task.title, 28, 48, 40, CREAM, 'left', 800, 500)
    this.text(timing(v, task), 740, 48, 28, task.time && v.clock > task.time + 15 ? '#ff6a47' : CREAM, 'right', 700, 210)
    this.text(task.gap != null ? far(task.gap, v.train.units) + ' to go' : task.detail, 28, 104, 30, DIM, 'left', 600, 700)
    const say = this.toast?.text ?? h?.[1]
    if (say) {
      x.fillStyle = this.toast ? 'rgba(243,236,217,.14)' : AMBER
      x.beginPath()
      x.roundRect(20, 146, 728, 66, 14)
      x.fill()
      this.text(say, 384, 181, 29, this.toast ? CREAM : INK, 'center', 700, 700)
    }
    this.x = keep
    this.cardMap.needsUpdate = true
  }
}
