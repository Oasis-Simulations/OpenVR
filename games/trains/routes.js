import { clamp, fbm, lerp, random, ridge, smooth } from './util.js'

/** Distance between track centers, and the spacing of precomputed samples. */
export const TRACKS = 4.3
export const STEP = 4
export const CHUNK = 200

// Every route is an original alignment inspired by a real railway. `lands`
// shapes the ground beside the track, in meters above or below the rails.
export const ROUTES = [
  {
    id: 'coast',
    name: 'Sunshine Coast',
    region: 'Florida, USA',
    blurb: 'Flat out beside the Atlantic. Grade crossings, long sea bridges and palm-lined platforms.',
    length: 26000,
    seed: 41,
    biome: 'coast',
    base: 6.5,
    vmax: 201,
    radius: [1700, 5200],
    straight: [500, 1700],
    grade: 1.2,
    side: -1,
    wires: false,
    sign: 'us',
    stations: [
      { name: 'Palmetto Beach', at: 500 },
      { name: 'Hibiscus Key', at: 7300 },
      { name: 'Coral Inlet', at: 15900 },
      { name: 'Port Cabana', at: 25200 },
    ],
    lands: [
      { from: 2600, to: 4300, right: -9, open: 'right' },
      { from: 5200, to: 5900, kind: 'bridge', both: -9.6 },
      { from: 9800, to: 13100, right: -9, open: 'right' },
      { from: 13600, to: 14500, kind: 'bridge', both: -9.8 },
      { from: 18600, to: 21400, right: -9, open: 'right' },
      { from: 22000, to: 22500, kind: 'bridge', both: -9.6 },
    ],
    crossings: [1500, 2250, 6500, 8600, 9350, 14900, 17100, 17900, 23100, 24200],
  },
  {
    id: 'highland',
    name: 'Glen Garrow Line',
    region: 'Scottish Highlands',
    blurb: 'Lochs, stone viaducts and a hard climb to the summit tunnel.',
    length: 24000,
    seed: 907,
    biome: 'highland',
    base: 42,
    vmax: 145,
    radius: [520, 1500],
    straight: [180, 620],
    grade: 11,
    side: -1,
    wires: false,
    sign: 'uk',
    stations: [
      { name: 'Inverlair', at: 450 },
      { name: 'Garrow Bridge', at: 6900 },
      { name: 'Strathmore Halt', at: 14200 },
      { name: 'Kyle of Arran', at: 23200 },
    ],
    lands: [
      { from: 1700, to: 3500, left: -8, right: 12, open: 'left', water: -9.5 },
      { from: 4300, to: 4840, kind: 'viaduct', both: -31, water: -33.5 },
      { from: 5200, to: 6200, both: 8 },
      { from: 8300, to: 9500, right: 16, left: -7 },
      { from: 10200, to: 10960, kind: 'viaduct', both: -44, water: -46 },
      { from: 11600, to: 12720, kind: 'tunnel', both: 34 },
      { from: 15600, to: 17700, right: -8, left: 14, open: 'right', water: -9.5 },
      { from: 18600, to: 19080, kind: 'tunnel', both: 26 },
      { from: 19900, to: 20440, kind: 'viaduct', both: -29, water: -31 },
      { from: 21000, to: 22300, left: -7, open: 'left', water: -9.5 },
    ],
    crossings: [7700, 13500],
  },
  {
    id: 'desert',
    name: 'Redrock Summit',
    region: 'Arizona, USA',
    blurb: 'Heavy freight over the divide. Long grades, sandstone cuts and one very tall trestle.',
    length: 28000,
    seed: 2203,
    biome: 'desert',
    base: 60,
    vmax: 127,
    radius: [620, 2100],
    straight: [350, 1500],
    grade: 14,
    side: -1,
    wires: false,
    sign: 'us',
    stations: [
      { name: 'Mesa Junction', at: 550 },
      { name: 'Coyote Wells', at: 9100 },
      { name: 'Summit', at: 17800 },
      { name: 'Painted Rock', at: 27100 },
    ],
    lands: [
      { from: 2200, to: 3300, both: 11 },
      { from: 5200, to: 6100, kind: 'bridge', both: -36 },
      { from: 7000, to: 8000, left: 19, right: -8 },
      { from: 10900, to: 12100, both: 15 },
      { from: 13200, to: 14240, kind: 'tunnel', both: 38 },
      { from: 15100, to: 15800, kind: 'bridge', both: -28 },
      { from: 19600, to: 21200, right: 20, left: -10 },
      { from: 22800, to: 23500, kind: 'bridge', both: -40 },
      { from: 24600, to: 25800, both: 9 },
    ],
    crossings: [1400, 4200, 9900, 18900, 26000],
  },
  {
    id: 'express',
    name: 'Eastern Express',
    region: 'Honshu, Japan',
    blurb: 'A dedicated high-speed line between city, sea and mountain. 300 km/h with room to use it.',
    length: 52000,
    seed: 5150,
    biome: 'japan',
    base: 15,
    vmax: 300,
    radius: [4600, 9000],
    straight: [1500, 4200],
    grade: 5,
    side: -1,
    wires: true,
    sign: 'jp',
    stations: [
      { name: 'Hamasaki', at: 700 },
      { name: 'Fujinomori', at: 20600 },
      { name: 'Shin-Kawabe', at: 50900 },
    ],
    lands: [
      { from: 1700, to: 5200, kind: 'viaduct', both: -8.5, city: 1 },
      { from: 6400, to: 9800, right: -9, open: 'right', water: -11 },
      { from: 10800, to: 13200, kind: 'tunnel', both: 42 },
      { from: 14600, to: 16600, kind: 'viaduct', both: -15, water: -17 },
      { from: 22500, to: 25400, kind: 'viaduct', both: -8.5 },
      { from: 27400, to: 30200, kind: 'tunnel', both: 48 },
      { from: 31800, to: 34600, kind: 'viaduct', both: -19, water: -21 },
      { from: 37500, to: 39300, both: 9 },
      { from: 41000, to: 42800, kind: 'tunnel', both: 36 },
      { from: 45600, to: 49800, kind: 'viaduct', both: -8.5, city: 1 },
    ],
    crossings: [],
  },
  {
    id: 'alpine',
    name: 'Alpine Main Line',
    region: 'Tyrol, Austria',
    blurb: 'Electric mountain railroading under big peaks, with long tunnels and tall stone viaducts.',
    length: 25000,
    seed: 733,
    biome: 'alpine',
    base: 90,
    vmax: 200,
    radius: [700, 2300],
    straight: [300, 1200],
    grade: 9,
    side: -1,
    wires: true,
    sign: 'eu',
    stations: [
      { name: 'Seefeld Süd', at: 500 },
      { name: 'Oberwald', at: 8200 },
      { name: 'Brennersee', at: 16100 },
      { name: 'St. Anton am Berg', at: 24200 },
    ],
    lands: [
      { from: 2000, to: 3700, right: -8, left: 13, open: 'right', water: -10 },
      { from: 4700, to: 5300, kind: 'viaduct', both: -38, water: -40 },
      { from: 5904, to: 7200, kind: 'tunnel', both: 44 },
      { from: 9700, to: 10800, left: 14, right: -9 },
      { from: 11700, to: 12420, kind: 'viaduct', both: -33, water: -35 },
      { from: 13304, to: 14320, kind: 'tunnel', both: 40 },
      { from: 17600, to: 19400, left: -8, right: 15, open: 'left', water: -10 },
      { from: 20300, to: 21020, kind: 'viaduct', both: -46, water: -48 },
      { from: 21904, to: 22704, kind: 'tunnel', both: 30 },
    ],
    crossings: [3950, 15100, 23200],
  },
]

export const BIOMES = {
  coast: { relief: 0.9, hill: 5, peak: 0, reach: 900, town: 1, sea: -0.7 },
  highland: { relief: 6, hill: 46, peak: 330, reach: 1700, town: 0.35 },
  desert: { relief: 5, hill: 26, peak: 190, reach: 1500, town: 0.2 },
  japan: { relief: 2.5, hill: 26, peak: 310, reach: 3000, town: 1, coastal: true },
  alpine: { relief: 7, hill: 60, peak: 820, reach: 2000, town: 0.5 },
}

const blur = (a, half) => {
  // Two running box filters give a smooth, cheap transition curve.
  for (let pass = 0; pass < 2; pass++) {
    const out = new Float64Array(a.length)
    let sum = 0,
      n = 0
    for (let i = -half; i < a.length; i++) {
      if (i + half < a.length) (sum += a[i + half]), n++
      if (i - half - 1 >= 0) (sum -= a[i - half - 1]), n--
      if (i >= 0) out[i] = sum / n
    }
    a = out
  }
  return a
}

export class Route {
  constructor(def) {
    this.def = def
    this.length = def.length
    this.biome = BIOMES[def.biome]
    const n = (this.count = Math.ceil(def.length / STEP) + 1)
    const rnd = random(def.seed)
    let curv = new Float64Array(n),
      slope = new Float64Array(n)
    const calm = (s) => def.stations.some((p) => Math.abs(p.at - s) < 480) || s < 1000 || s > def.length - 900
    const special = (s) => def.lands.some((l) => l.kind && s > l.from - 160 && s < l.to + 160)
    // Alternate straights and bends. Stations stay on straight, level track.
    let s = 0
    while (s < def.length) {
      s += lerp(...def.straight, rnd())
      const r = lerp(...def.radius, rnd() ** 1.4),
        turn = rnd() < 0.5 ? -1 : 1
      const angle = lerp(0.12, 0.62, rnd()),
        len = Math.min(r * angle, 2600)
      for (let i = Math.ceil(s / STEP); i < Math.min(n, (s + len) / STEP); i++) curv[i] = turn / r
      s += len
    }
    s = 0
    while (s < def.length) {
      const len = lerp(700, 2400, rnd()),
        g = (rnd() * 2 - 1) * def.grade * 0.001
      for (let i = Math.ceil(s / STEP); i < Math.min(n, (s + len) / STEP); i++) slope[i] = g
      s += len
    }
    // Keep the overall climb plausible: up to a summit past the middle.
    for (let i = 0; i < n; i++) {
      const at = i * STEP
      if (calm(at)) curv[i] = slope[i] = 0
      else {
        slope[i] += (at < def.length * 0.62 ? 0.42 : -0.5) * def.grade * 0.001
        if (special(at)) slope[i] *= 0.4
      }
    }
    curv = blur(curv, 13)
    slope = blur(slope, 26)
    const x = (this.x = new Float64Array(n)),
      y = (this.y = new Float64Array(n)),
      z = (this.z = new Float64Array(n)),
      h = (this.h = new Float64Array(n))
    y[0] = def.base
    for (let i = 1; i < n; i++) {
      h[i] = h[i - 1] + curv[i] * STEP
      x[i] = x[i - 1] + Math.sin((h[i] + h[i - 1]) / 2) * STEP
      z[i] = z[i - 1] - Math.cos((h[i] + h[i - 1]) / 2) * STEP
      y[i] = y[i - 1] + slope[i] * STEP
    }
    if (def.biome === 'coast') for (let i = 0; i < n; i++) y[i] = def.base + clamp(y[i] - def.base, -0.6, 1.8)
    this.curv = curv
    this.slope = Float64Array.from(slope, (v, i) => (i ? (y[i] - y[i - 1]) / STEP : 0))

    // Ground offsets on each side, whether hills are allowed there, structure
    // type and local water level.
    let left = new Float64Array(n),
      right = new Float64Array(n),
      hillL = new Float64Array(n).fill(1),
      hillR = new Float64Array(n).fill(1)
    this.kind = new Uint8Array(n) // 1 viaduct or bridge, 2 tunnel
    this.water = new Float32Array(n).fill(NaN)
    this.city = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const at = i * STEP,
        w = calm(at) ? 0 : 1
      left[i] = -0.9 + w * (1.4 + def.grade * 0.32) * fbm(at / 520, 3.7 + def.seed, 3) * 2
      right[i] = -0.9 + w * (1.4 + def.grade * 0.32) * fbm(at / 520, 71.3 + def.seed, 3) * 2
      const town = def.stations.reduce((m, p) => Math.max(m, 1 - smooth(500, 1500, Math.abs(p.at - at))), 0)
      this.city[i] = town * this.biome.town
    }
    for (const l of def.lands) {
      const a = Math.round(l.from / STEP),
        b = Math.round(l.to / STEP)
      for (let i = a; i <= b; i++) {
        left[i] = l.left ?? l.both ?? left[i]
        right[i] = l.right ?? l.both ?? right[i]
        if (l.open === 'left') hillL[i] = 0
        if (l.open === 'right') hillR[i] = 0
        if (l.kind === 'viaduct' || l.kind === 'bridge') {
          this.kind[i] = 1
          hillL[i] = hillR[i] = 0.25
        }
        if (l.kind === 'tunnel') this.kind[i] = 2
        if (l.water != null) this.water[i] = y[(a + b) >> 1] + l.water
        if (l.city) this.city[i] = 1
      }
    }
    this.left = blur(left, 9)
    this.right = blur(right, 9)
    this.hillL = blur(hillL, 40)
    this.hillR = blur(hillR, 40)
    this.structures = def.lands.filter((l) => l.kind)
    this.rivers = this.structures.filter((l) => l.kind !== 'tunnel' && l.water).map((l) => ({ ...l, at: (l.from + l.to) / 2 }))

    // Speed limits come from the tightest curve in each stretch, so the
    // boards along the line always agree with the geometry.
    const cap = new Float32Array(n)
    const lateral = def.vmax > 250 ? 1.55 : 1.18
    for (let i = 0; i < n; i++) cap[i] = Math.min(def.vmax, Math.sqrt(lateral / Math.max(1e-6, Math.abs(curv[i]))) * 3.6)
    const mph = def.sign === 'us' || def.sign === 'uk'
    this.limits = []
    const block = Math.round(400 / STEP)
    let last = 0
    for (let i = 0; i < n; i += block) {
      let low = def.vmax
      for (let j = Math.max(0, i - 6); j < Math.min(n, i + block + 6); j++) low = Math.min(low, cap[j])
      if (i * STEP < 1000 || i * STEP > def.length - 1300) low = Math.min(low, def.vmax > 250 ? 170 : 112)
      const unit = mph ? 1.609344 * 5 : 10
      const v = Math.max(mph ? 40.2336 : 40, Math.floor((low + 0.6) / unit) * unit)
      if (Math.abs(v - last) > 0.1) this.limits.push({ at: i * STEP, kmh: v })
      last = v
    }
    // Drop very short blips upward. Drivers would brake again right away.
    for (let i = this.limits.length - 2; i > 0; i--) {
      const a = this.limits[i - 1],
        b = this.limits[i],
        c = this.limits[i + 1]
      if (b.kmh > a.kmh && b.kmh > c.kmh && c.at - b.at < def.vmax * 6) {
        this.limits.splice(i, 1)
        if (Math.abs(c.kmh - a.kmh) < 0.1) this.limits.splice(i, 1)
      }
    }
    // Coarse samples for landscape far from the line.
    this.coarse = []
    for (let i = 0; i < n; i += 40) this.coarse.push(i)
  }
  limitAt(s) {
    let kmh = this.limits[0].kmh
    for (const l of this.limits) {
      if (l.at > s) break
      kmh = l.kmh
    }
    return kmh
  }
  nextLimit(s) {
    return this.limits.find((l) => l.at > s)
  }
  sample(array, s) {
    const f = clamp(s / STEP, 0, this.count - 1.001),
      i = Math.floor(f)
    return array[i] + (array[i + 1] - array[i]) * (f - i)
  }
  /** Position and orientation on the track, `d` meters right of its center. */
  pose(s, d = 0, out = {}) {
    const f = clamp(s / STEP, 0, this.count - 1.001),
      i = Math.floor(f),
      t = f - i
    const over = s - clamp(s, 0, (this.count - 1.001) * STEP)
    const h = this.h[i] + (this.h[i + 1] - this.h[i]) * t
    out.h = h
    out.x = this.x[i] + (this.x[i + 1] - this.x[i]) * t + Math.cos(h) * d + Math.sin(h) * over
    out.z = this.z[i] + (this.z[i + 1] - this.z[i]) * t + Math.sin(h) * d - Math.cos(h) * over
    out.y = this.y[i] + (this.y[i + 1] - this.y[i]) * t
    out.pitch = Math.atan(this.slope[i] + (this.slope[i + 1] - this.slope[i]) * t)
    out.curv = this.curv[i] + (this.curv[i + 1] - this.curv[i]) * t
    // Lean into the curve. Real cant tops out around 150–180 mm.
    out.roll = clamp(out.curv * 95, -0.105, 0.105)
    return out
  }
  /** Height change across a canted track, `d` meters right of the line. */
  cant(d, roll) {
    const other = this.def.side * TRACKS
    const from = Math.abs(d) < Math.abs(d - other) ? 0 : other
    return -clamp(d - from, -1.6, 1.6) * Math.tan(roll)
  }
  kindAt(s) {
    return this.kind[clamp(Math.round(s / STEP), 0, this.count - 1)]
  }
  nearest(x, z) {
    let best = Infinity,
      at = 0,
      wy = 0,
      ws = 0
    for (const i of this.coarse) {
      const dx = x - this.x[i],
        dz = z - this.z[i],
        q = dx * dx + dz * dz
      const w = 1 / (q + 60000) ** 2
      wy += w * this.y[i]
      ws += w
      if (q < best) (best = q), (at = i)
    }
    // Refine with the local tangent. Bends are gentle over 160 m.
    let i = at
    for (let k = 0; k < 3; k++) {
      const h = this.h[i]
      const along = (x - this.x[i]) * Math.sin(h) - (z - this.z[i]) * Math.cos(h)
      i = clamp(Math.round(i + along / STEP), 0, this.count - 1)
    }
    const h = this.h[i]
    const d = (x - this.x[i]) * Math.cos(h) + (z - this.z[i]) * Math.sin(h)
    const along = (x - this.x[i]) * Math.sin(h) - (z - this.z[i]) * Math.cos(h)
    return { s: i * STEP + clamp(along, -STEP, STEP), d, y: wy / ws, far: Math.sqrt(best), past: Math.abs(along) }
  }
  /** Ground height for a point `d` meters right of the running line. */
  ground(s, d, x, z, regional) {
    const b = this.biome,
      f = clamp(s / STEP, 0, this.count - 1.001),
      i = Math.floor(f),
      t = f - i
    const at = (a) => a[i] + (a[i + 1] - a[i]) * t
    // Both running lines sit on one formation. The second track is on
    // `def.side`, so the flat zone extends further that way.
    const lo = Math.min(0, this.def.side * TRACKS) - 4,
      hi = Math.max(0, this.def.side * TRACKS) + 4
    const e = d < lo ? lo - d : d > hi ? d - hi : 0
    const track = at(this.y)
    const kind = this.kind[t < 0.5 ? i : i + 1]
    const mid = d < (lo + hi) / 2
    let g = mid ? at(this.left) : at(this.right)
    let hill = mid ? at(this.hillL) : at(this.hillR)
    // Lochs have a far shore. The sea does not.
    if (b.peak && !b.coastal && hill < 1) hill = lerp(hill, 1, smooth(520, 1300, e))
    let y
    if (kind) {
      // Ground passes under a viaduct and over a tunnel.
      const c = (d - lo) / (hi - lo)
      g = lerp(at(this.left), at(this.right), clamp(c))
      y = g
      if (kind === 2) {
        // Hillsides rise gradually behind a tunnel mouth.
        const bore = this.structures.find((l) => s >= l.from - 8 && s <= l.to + 8 && l.kind === 'tunnel')
        if (bore) y = Math.min(y, lerp(10.2 + 0.62 * Math.max(0, Math.min(s - bore.from, bore.to - s)), y, smooth(4, 30, e)))
      }
      const river = this.rivers.find((r) => s > r.from && s < r.to)
      if (river) y -= 6 * (1 - smooth(20, 46, Math.abs(s - river.at + 45 * Math.sin(d / 170))))
    } else {
      const run = Math.abs(g + 0.9) * (g > 0 ? 1.15 : 1.75) + 2.5
      y = lerp(-0.9, g, e <= 0 ? 0 : clamp(e / run) ** (g > 0 ? 0.85 : 1))
    }
    const grow = kind ? smooth(-12, 40, e) * 0.8 + 0.2 : smooth(3, 70, e)
    const calm = lerp(1, 0.25, this.city[i])
    y += b.relief * calm * grow * fbm(x / 95, z / 95, 4)
    y += b.relief * 0.12 * grow * fbm(x / 11, z / 11, 2)
    if (hill > 0.001 && e > 20) {
      const out = smooth(30, b.reach, e)
      y += b.hill * hill * calm * smooth(25, 420, e) * (0.55 + fbm(x / 430, z / 430, 4))
      if (b.peak) y += b.peak * hill * out * out * ridge(x / 1500 + 5, z / 1500, 5) * 1.35
    }
    if (hill < 0.5 && e > 40 && !kind) y -= (1 - hill * 2) * smooth(40, 160, e) * 6
    return lerp(track, regional ?? track, smooth(150, 700, e)) + y
  }
  height(x, z) {
    const n = this.nearest(x, z)
    return this.ground(n.s, n.d, x, z, n.y)
  }
}
