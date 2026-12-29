import { clamp, mod, pad } from './catalog.js'
import { Course, validateCourse } from './course.js'
import { btn, primary, sideOption, tool, escapeText } from './menu.js'
import { icon } from './icons.js'

const tools = ['points', 'ramps', 'fuel']
const options = [
  ['route', 'Bends'],
  ['bolt', 'Ramps'],
  ['fuel', 'Fuel'],
]
const hints = [
  'Drag a bend to move it. Tap the water to add a bend. The flag marks the start.',
  'Tap a straight to add a ramp. Drag a ramp to change its lane or position.',
  'Tap the course to add boost fuel. Drag a pickup to change its lane or position.',
]
const simple = (id, name, ico) => btn(id, name, icon(ico) + name, 'secondary plate')
const coordinates = ([x, z]) => x + ',' + z

function controls(def) {
  return (
    sideOption('theme', '', 'Setting', def.theme ? 'Harbor' : 'Tropical') +
    sideOption('width', '', 'Lane width', def.width * 2 + ' m') +
    sideOption('chop', '', 'Waves', Math.round(def.chop * 100) + '%')
  )
}

// Insert on the nearest edge, including the segment closing the circuit.
function insertion(points, x, z) {
  let best = Infinity,
    result = 0
  points.forEach(([a, b], i) => {
    const [tx, tz] = points[(i + 1) % points.length]
    const u = tx - a,
      v = tz - b
    const t = clamp(((x - a) * u + (z - b) * v) / Math.max(0.01, u * u + v * v))
    const d = (x - a - t * u) ** 2 + (z - b - t * v) ** 2
    if (d < best) {
      best = d
      result = i + 1
    }
  })
  return result
}

export class Editor {
  constructor(ui, courses, index, edit) {
    this.ui = ui
    this.index = index
    this.edit = edit
    this.courses = courses
    this.def = structuredClone(courses[index].def)
    this.used = (name) =>
      courses.some((c, i) => (!edit || i !== index) && c.def.name.toLowerCase() === name.trim().toLowerCase())
    if (!edit) {
      let n = 1
      do this.def.name = 'Custom ' + pad(n++)
      while (this.used(this.def.name))
    }
    this.history = []
    this.tool = 0
    this.selected = -1
    ui.innerHTML = `<div class="editor">
      <header>${tool('cancel', 'back', 'Exit arena builder')}<h2>Arena builder</h2>
        <div class="chartActions">
          ${tool('undo', 'undo', 'Undo change')}${btn('clear', 'Clear chart', icon('bin') + '<span>Clear chart</span>', 'secondary plate')}
          ${simple('trial', 'Test lap', 'play')}
        </div>
      </header>
      <div class="blueprint">
        <div class="mapArea">
          <svg class="chart" aria-label="Circuit editor" xmlns="http://www.w3.org/2000/svg"></svg>
          <b class="scale"></b>
          <div class="compass">▲<br>N</div>
          <div class="mapInfo" role="status"></div>
        </div>
        <aside>
          <label for="trackName">Arena name</label>
          <input id="trackName" maxlength="24" autocomplete="off" spellcheck="false" value="${escapeText(this.def.name)}">
          <div class="options"></div>
          <div class="drawTools">${options.map(([ico, name], i) => btn('brush:' + i, name, icon(ico) + name, 'plate')).join('')}</div>
          <p class="hint"></p>
          <div class="editTools">${simple('erase', 'Remove', 'bin')}${simple('reverse', 'Reverse', 'rotate')}</div>
          ${primary('saveCourse', 'Save & select', 'check')}
        </aside>
      </div>
    </div>`
    this.root = ui.firstElementChild
    this.get = (s) => this.root.querySelector(s)
    this.svg = this.get('.chart')
    this.field = this.get('#trackName')
    this.field.addEventListener('input', () => {
      this.def.name = this.field.value
      this.update()
    })
    this.field.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.field.blur()
    })
    this.svg.addEventListener('pointerdown', (e) => this.start(e))
    this.svg.addEventListener('pointermove', (e) => this.drag(e))
    for (const type of ['pointerup', 'pointercancel'])
      this.svg.addEventListener(type, (e) => {
        if (e.pointerId !== this.grab?.id) return
        this.grab = null
        this.update()
      })
    this.fit()
    this.refresh()
  }
  fit() {
    const xs = this.def.points.map((p) => p[0]),
      zs = this.def.points.map((p) => p[1])
    const left = Math.min(...xs),
      top = Math.min(...zs)
    const w = Math.max(...xs) - left,
      h = Math.max(...zs) - top
    const box = xs.length >= 3 ? [left - 146, top - 113, w + 292, h + 226] : [-260, -486, 1160, 1046]
    this.svg.setAttribute('viewBox', box.join(' '))
  }
  remember() {
    if (this.history.length === 48) this.history.shift()
    this.history.push(structuredClone(this.def))
  }
  get kind() {
    return tools[this.tool]
  }
  action(key, n) {
    const d = this.def
    if (key === 'brush') {
      this.tool = n
      this.selected = -1
    } else if (key === 'undo') {
      if (!this.history.length) return
      this.def = { ...this.history.pop(), name: d.name }
      this.selected = -1
      this.fit()
    } else if (key === 'erase') {
      if (this.selected < 0) return
      this.remember()
      d[this.kind].splice(this.selected, 1)
      this.selected = -1
      if (d.points.length < 3) {
        d.ramps = []
        d.fuel = []
      }
    } else if (key === 'clear') {
      this.remember()
      d.points = []
      d.ramps = []
      d.fuel = []
      this.tool = 0
      this.selected = -1
      this.fit()
    } else if (key === 'reverse') {
      if (d.points.length < 3) return
      this.remember()
      d.points = [d.points[0], ...d.points.slice(1).reverse()]
      for (const k of ['ramps', 'fuel']) d[k] = d[k].map(([t, s]) => [1 - t, -s])
      this.selected = -1
    } else if (['theme', 'width', 'chop'].includes(key)) {
      this.remember()
      if (key === 'theme') d.theme = 1 - d.theme
      if (key === 'width') {
        d.width = 27 + mod(d.width - 27 + n * 2, 20)
        for (const f of d.fuel.concat(d.ramps)) f[1] = clamp(f[1], -d.width + 6, d.width - 6)
      }
      if (key === 'chop') d.chop = (4 + mod(Math.round(d.chop * 10) - 4 + n, 16)) / 10
    }
    this.refresh()
  }
  refresh() {
    const opts = this.get('.options')
    const focus =
      opts.contains(document.activeElement) &&
      document.activeElement.matches(':focus-visible') &&
      document.activeElement.dataset.action
    opts.innerHTML = controls(this.def)
    if (focus) this.get('[data-action="' + focus + '"]')?.focus()
    this.get('.hint').textContent = hints[this.tool]
    this.ui.querySelectorAll('.drawTools button').forEach((button, i) => {
      button.setAttribute('aria-pressed', String(i === this.tool))
    })
    this.update()
  }
  update() {
    const def = this.def
    const ready = def.points.length >= 3 && new Set(def.points.map(coordinates)).size >= 3
    const c = (this.course = ready ? new Course(def) : null)
    const locations = []
    const error =
      validateCourse(def, { course: c, locations }) || (this.used(def.name) ? 'Use a different arena name.' : '')
    const info = this.get('.mapInfo')
    info.classList.toggle('invalid', !!error)
    info.textContent = error || 'Ready to race'
    this.get('.scale').textContent = (c ? (c.length / 1000).toFixed(2) + ' km  ·  ' : '') + def.points.length + ' bends'
    this.get('[data-action="saveCourse"]').disabled = !!error
    this.get('[data-action="trial"]').disabled = !!error
    this.get('[data-action="erase"]').disabled = this.selected < 0
    this.get('[data-action="undo"]').disabled = !this.history.length
    this.get('[data-action="reverse"]').disabled = !ready
    this.get('[data-action="clear"]').disabled = !def.points.length
    this.get('[data-action="brush:1"]').disabled = !ready
    this.get('[data-action="brush:2"]').disabled = !ready
    let svg = ''
    const scale = clamp(1 / this.svg.getScreenCTM().a, 1.12, 5)
    const radius = scale * 9.8
    if (c) {
      const path = c.points
        .filter((_, i) => i % 3 === 0)
        .map((p) => p.x.toFixed(1) + ',' + p.z.toFixed(1))
        .join(' ')
      const route = (color, w, extra = '') =>
        `<polygon points="${path}" stroke-linejoin="round" fill="none" stroke="${color}" stroke-width="${w}" ${extra}/>`
      svg +=
        route('#73cbce', 2 * def.width + 3) +
        route('#136379', 2 * def.width) +
        route('#aeedf3a3', 1.9 * scale, 'stroke-dasharray="12 14"')
      for (let i = 1; i < 8; i++) {
        const p = c.at((i * c.length) / 8)
        svg += `<path transform="translate(${p.x} ${p.z}) rotate(${(p.heading * 180) / Math.PI}) scale(${scale})" d="m-5 4 5-7 5 7" fill="none" stroke="#f6ffff" stroke-width="2.5"/>`
      }
    } else if (def.points.length)
      svg += `<polyline points="${def.points.map(coordinates).join(' ')}" stroke="#8ff" stroke-width="3" fill="none"/>`
    const order = [0, 1, 2].filter((i) => i !== this.tool).concat(this.tool)
    for (const k of order) {
      const group = k === 0 ? def.points : (c?.[tools[k]] ?? []).map((f) => [f.x, f.z])
      const active = k === this.tool
      for (const [i, [x, z]] of group.entries()) {
        const r = active ? radius : radius * 0.69
        const shape =
          k === 0
            ? `<circle r="${r}" fill="#123954" stroke="#eaf7ff" stroke-width="${scale * 2.3}"/>`
            : k === 1
              ? `<path d="M0 -11 10 8H-10Z" fill="#efff29" stroke="#132c3a" stroke-width="1.8" transform="scale(${r / 9.5})"/>`
              : `<rect x="${-r}" y="${-r}" width="${r * 2}" height="${r * 2}" rx="${r * 0.25}" fill="#22effe" stroke="#023449" stroke-width="2"/>`
        svg += `<g transform="translate(${x} ${z})" opacity="${active || (k === 0 && !i) ? 1 : 0.77}">
          ${active && i === this.selected ? `<circle r="${r * 1.51}" stroke="#efff29" stroke-width="${scale * 2}" fill="none"/>` : ''}${shape}
          ${!k && !i ? `<path transform="scale(${scale})" d="M-4 5V-19H16L12-13 16-7H-4" fill="#efff29" stroke="#efff29" stroke-width="2"/>` : ''}
          ${active ? `<circle data-handle="${i}" r="${radius * 1.64}" fill="transparent"/>` : ''}</g>`
      }
    }
    for (const { x, z } of locations) {
      svg += `<circle class="problem" cx="${x}" cy="${z}" r="${radius * 1.94}" stroke="#ff9165" fill="#ff554536" stroke-width="${scale * 2.4}" pointer-events="none"/>`
    }
    this.svg.innerHTML = svg
  }
  point(e) {
    const box = this.svg.getBoundingClientRect()
    const p = new DOMPoint(
      clamp(e.clientX, box.left + 9, box.right - 9),
      clamp(e.clientY, box.top + 9, box.bottom - 9),
    ).matrixTransform(this.svg.getScreenCTM().inverse())
    return [clamp(Math.round(p.x), -1400, 1400), clamp(Math.round(p.y), -1400, 1400)]
  }
  position(x, z) {
    if (!this.tool) return [x, z]
    const p = this.course.nearest(x, z)
    const f = mod(p.d / this.course.length, 1)
    const edge = this.def.width - 6
    return [Math.min(0.99999, Math.round(f * 1e5) / 1e5), clamp(Math.round(p.lateral), -edge, edge)]
  }
  start(e) {
    if (e.button !== 0 || this.grab || (this.tool && !this.course)) return
    e.preventDefault()
    const [x, z] = this.point(e)
    let i = e.target.dataset.handle
    const list = this.def[this.kind]
    const adding = i === undefined
    if (adding) {
      if (list.length >= (this.tool ? 24 : 28)) {
        this.get('.mapInfo').textContent = 'Remove an item before adding more.'
        return
      }
      this.remember()
      i = this.tool || list.length < 5 ? list.length : insertion(list, x, z)
      list.splice(i, 0, this.position(x, z))
    }
    this.selected = Number(i)
    const { x: a, z: b } = this.tool && !adding ? this.course[this.kind][i] : { x: list[i][0], z: list[i][1] }
    this.grab = { id: e.pointerId, x, z, px: adding ? x : a, pz: adding ? z : b, saved: adding }
    this.svg.setPointerCapture(e.pointerId)
    this.update()
  }
  drag(e) {
    const g = this.grab
    if (!g || e.pointerId !== g.id) return
    const [x, z] = this.point(e)
    if (!g.saved) {
      if (Math.hypot(g.x - x, g.z - z) < 4) return
      this.remember()
      g.saved = true
    }
    const pos = this.position(clamp(g.px + x - g.x, -1400, 1400), clamp(g.pz + z - g.z, -1400, 1400))
    this.def[this.kind][this.selected] = pos
    this.update()
  }
  result() {
    if (validateCourse(this.def) || this.used(this.def.name)) return null
    return { ...this.def, name: this.def.name.trim() }
  }
}
