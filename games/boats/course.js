import { CatmullRomCurve3, Vector3 } from 'three'
import { angle, clamp, mix, mod } from './catalog.js'
import { rampFixture } from './ramps.js'

const distance2 = (a, b) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2
export class Course {
  constructor(definition) {
    this.def = definition
    this.width = definition.width
    const path = new CatmullRomCurve3(
      definition.points.map(([x, z]) => new Vector3(x, 0, z)),
      true,
    )
    path.arcLengthDivisions = definition.points.length * 160
    this.length = path.getLength()
    const n = Math.ceil(this.length / 2.5)
    this.step = this.length / n
    const points = (this.points = Array.from({ length: n }, (_, i) => {
      const { x, z } = path.getPointAt(i / n)
      return { x, z }
    }))
    for (let i = 0; i < n; i++) {
      const p = points[i],
        a = points[mod(i - 1, n)],
        b = points[(i + 1) % n]
      p.heading = Math.atan2(b.x - a.x, a.z - b.z)
      p.dx = b.x - p.x
      p.dz = b.z - p.z
      p.inv = 1 / (p.dx ** 2 + p.dz ** 2)
    }
    for (let i = 0; i < n; i++) {
      const p = points[i]
      p.curve = angle(points[(i + 4) % n].heading - points[mod(i - 4, n)].heading) / (this.step * 8)
      p.width = Math.min(this.width, 0.8 / Math.max(0.001, Math.abs(p.curve)))
    }
    this.ramps = definition.ramps.map(([f, s]) => rampFixture(this.fixture(f, s, 'ramp')))
    this.fuel = definition.fuel.map(([f, s]) => this.fixture(f, s, 'fuel'))
    // The rock arch only fits where both feet clear every navigable lane.
    const span = 0.695 * this.length
    this.arch =
      !definition.theme &&
      [-1, 1].every((sign) => {
        const q = this.at(span, (this.width + 26) * sign)
        return !points.some((p) => distance2(p, q) < (p.width + 17) ** 2)
      })
        ? { ...this.at(span), d: span }
        : null
    this.cascades = this.arch
      ? [-1, 1].map((sign) => {
          const p = this.at(span, this.width * 0.69 * sign)
          p.x -= Math.sin(p.heading) * 29
          p.z += Math.cos(p.heading) * 29
          return p
        })
      : null
  }
  fixture(f, s, type) {
    const d = f * this.length
    return { ...this.at(d, s), d, s, type }
  }
  // Distance is continuous across the lap seam. Positive lateral offsets
  // always point starboard. Headings turn clockwise from negative Z.
  at(distance, side = 0, out = {}) {
    const points = this.points,
      v = mod(distance, this.length) / this.step,
      i = Math.floor(v) % points.length
    const t = v - Math.floor(v),
      a = points[i],
      b = points[(i + 1) % points.length]
    const heading = a.heading + angle(b.heading - a.heading) * t
    out.x = mix(a.x, b.x, t)
    out.z = mix(a.z, b.z, t)
    if (side) {
      out.x += Math.cos(heading) * side
      out.z += Math.sin(heading) * side
    }
    out.heading = heading
    out.curve = mix(a.curve, b.curve, t)
    out.width = mix(a.width, b.width, t)
    return out
  }
  // Project onto the actual segment, not a rounded waypoint. Restrict the
  // search when racing to prevent a shortcut onto a nearby parallel straight.
  nearest(x, z, from, out = {}, radius = 10) {
    const points = this.points,
      n = points.length
    const start = from === undefined ? 0 : Math.floor(from / this.step) - radius
    const end = from === undefined ? n : start + radius * 2 + 1
    let best = Infinity,
      d = 0
    for (let i = start; i < end; i++) {
      const a = points[mod(i, n)]
      const u = x - a.x,
        v = z - a.z
      const t = clamp((u * a.dx + v * a.dz) * a.inv)
      const r = (u - t * a.dx) ** 2 + (v - t * a.dz) ** 2
      if (r < best) {
        best = r
        d = (i + t) * this.step
      }
    }
    const p = this.at(d, 0, out)
    p.lateral = (x - p.x) * Math.cos(p.heading) + (z - p.z) * Math.sin(p.heading)
    p.d = d
    p.distance = Math.sqrt(best)
    return p
  }
  get bounds() {
    const xs = this.points.map((p) => p.x),
      zs = this.points.map((p) => p.z)
    const left = Math.min(...xs),
      top = Math.min(...zs)
    return { left, top, w: Math.max(...xs) - left, h: Math.max(...zs) - top }
  }
  // Rotated slightly in the arena picker. The live race map stays north up.
  outline() {
    const { left, top, w, h } = this.bounds
    const d = this.points
      .filter((_, i) => i % 8 === 0)
      .map((p) => Math.round(p.x) + ',' + Math.round(p.z))
      .join(' ')
    return (
      '<svg class="outline" viewBox="' +
      [left - 42, top - 42, w + 84, h + 84].join(' ') +
      '" aria-hidden="true"><polygon points="' +
      d +
      '" fill="none" stroke="currentColor" stroke-width="' +
      Math.max(w, h) * 0.042 +
      '" stroke-linejoin="round"/></svg>'
    )
  }
}

export function validateCourse(def, { course, locations } = {}) {
  // A chart can also request the exact places that triggered the error.
  const mark = (reason, ...places) => {
    locations?.push(...places)
    return reason
  }
  if (!def || typeof def.name !== 'string' || !def.name.trim() || def.name.length > 24)
    return 'Give your arena a name.'
  if (
    ![0, 1].includes(def.theme) ||
    !Number.isFinite(def.width) ||
    def.width < 27 ||
    def.width > 45 ||
    !Number.isFinite(def.chop) ||
    def.chop < 0.35 ||
    def.chop > 1.9
  )
    return 'Choose valid water and width settings.'
  if (!Array.isArray(def.points) || def.points.length < 5 || def.points.length > 28)
    return 'Use 5 to 28 bends for your circuit.'
  if (
    !def.points.every(
      (p) => Array.isArray(p) && p.length === 2 && p.every((n) => Number.isFinite(n) && Math.abs(n) <= 1400),
    )
  )
    return 'Keep bends on the chart.'
  for (let i = 0; i < def.points.length; i++) {
    const [x, z] = def.points[i],
      [a, b] = def.points[(i + 1) % def.points.length]
    if (Math.hypot(x - a, z - b) < 85) return mark('Move adjacent bends farther apart.', { x, z }, { x: a, z: b })
  }
  for (const kind of ['ramps', 'fuel'])
    if (
      !Array.isArray(def[kind]) ||
      def[kind].length > 24 ||
      !def[kind].every(
        (p) =>
          Array.isArray(p) &&
          p.length === 2 &&
          p.every(Number.isFinite) &&
          p[0] >= 0 &&
          p[0] < 1 &&
          Math.abs(p[1]) <= def.width - 6,
      )
    )
      return 'Keep ramps and fuel inside the course.'
  const c = course ?? new Course(def)
  if (c.length < 1000 || c.length > 6500) return 'Make the lap between 1 and 6.5 km.'
  const n = c.points.length
  const join = Math.ceil((def.width * 2 + 45) / c.step)
  for (let i = 0; i < n; i += 3) {
    const p = c.points[i]
    if (!Number.isFinite(p.curve) || Math.abs(p.curve) > 1 / 42)
      return mark('Soften sharp turns to leave room for boats.', p)
    for (let j = i + join; j < i + n - join; j += 4)
      if (distance2(p, c.points[j % n]) < (def.width * 2 + 12) ** 2)
        return mark('Separate crossing or overlapping lanes.', p, c.points[j % n])
  }
  const fixtures = [...c.ramps, ...c.fuel]
  for (let i = 0; i < fixtures.length; i++) {
    const f = fixtures[i]
    if (f.d < 30 || f.d > c.length - 63) return mark('Leave the starting grid clear.', f)
    if (Math.abs(f.s) > f.width - 5) return mark('Place items closer to the racing line.', f)
    if (f.type === 'ramp' && Math.abs(f.curve) > 0.014) return mark('Place ramps on straighter sections.', f)
    for (let j = 0; j < i; j++)
      if (distance2(f, fixtures[j]) < 25 ** 2)
        return mark('Leave a little more room between items.', f, fixtures[j])
  }
  return ''
}
