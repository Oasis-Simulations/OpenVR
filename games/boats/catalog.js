export const TAU = Math.PI * 2
export const clamp = (n, a = 0, b = 1) => Math.min(b, Math.max(a, n))
export const mix = (a, b, t) => a + (b - a) * t
export const damp = (a, b, k, dt) => mix(a, b, 1 - Math.exp(-k * dt))
export const mod = (a, n) => (a >= 0 && a < n ? a : a - n * Math.floor(a / n))
export const angle = (a) => (a >= -Math.PI && a < Math.PI ? a : mod(a + Math.PI, TAU) - Math.PI)
export const randomSource = (seed) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
export const pad = (n) => String(n).padStart(2, '0')
export function clock(seconds) {
  if (!Number.isFinite(seconds)) return '—:––.––'
  const t = Math.floor(Math.max(seconds, 0) * 100)
  return Math.floor(t / 6000) + ':' + pad(Math.floor(t / 100) % 60) + '.' + pad(t % 100)
}

export const hulls = [
  { name: 'Vortex', type: 'Catamaran', number: 7, paint: 0, stats: [8, 7, 8], mass: 1.05, jets: 2 },
  { name: 'Mako', type: 'Deep V', number: 24, paint: 1, stats: [9, 6, 7], mass: 1.21, jets: 2 },
  { name: 'Specter', type: 'Hydroplane', number: 86, paint: 3, stats: [7, 9, 9], mass: 0.83, jets: 1 },
  { name: 'Titan', type: 'Trimaran', number: 42, paint: 5, stats: [10, 7, 5], mass: 1.32, jets: 3 },
]
export const colors = [
  ['Volt', '#f9e615'],
  ['Flare', '#ff3826'],
  ['Cobalt', '#1267fb'],
  ['Lagoon', '#01eccf'],
  ['Glacier', '#f0f5f6'],
  ['Ultraviolet', '#9d58fb'],
  ['Blaze', '#ff8519'],
  ['Candy', '#ff3880'],
  ['Kiwi', '#9bfd25'],
  ['Carbon', '#3b4351'],
]
export const kits = [
  {
    label: 'Engine',
    key: 'engine',
    options: [
      ['Twin turbo', 'Even pull through the rev range.', [0, 0, 0]],
      ['Supercharged', 'Stronger starts and faster recovery after turns.', [-1, 2, 0]],
      ['Turbine', 'More speed on long straights.', [1, -1, 0]],
    ],
  },
  {
    label: 'Fins',
    key: 'fins',
    options: [
      ['Sport', 'Balanced steering and drag.', [0, 0, 0]],
      ['Deep cut', 'Bite into tight corners with deeper fins.', [-1, 0, 2]],
      ['Low drag', 'Less resistance and wider turns.', [1, 0, -1]],
    ],
  },
  {
    label: 'Fuel cell',
    key: 'tank',
    options: [
      ['Standard', '100 L of boost fuel.', [0, 0, 0]],
      ['Lightweight', '75 L of boost fuel. Quicker off the line.', [0, 1, 0]],
      ['Endurance', '140 L of boost fuel for extended burns.', [0, -1, 0]],
    ],
  },
]
export const patterns = ['Team', 'Pulse', 'Stealth']
export const difficulties = ['Easy', 'Normal', 'Hard']
export const stats = ['Top speed', 'Acceleration', 'Handling']
export function stock(id) {
  const h = hulls[id]
  return { id, number: h.number, paint: h.paint, pattern: 0, engine: 0, fins: 0, tank: 0 }
}
export function performanceOf(build) {
  const h = hulls[build.id]
  const ratings = h.stats.map((s, i) => kits.reduce((n, k) => n + k.options[build[k.key]][2][i], s))
  return {
    ratings,
    // Hull dimensions in metres, including the nozzles aft of the transom.
    length: [9.25, 9.78, 9.07, 9.25][build.id],
    keel: [0.59, 0.81, 0.55, 0.63][build.id],
    beam: [1.94, 1.71, 2.39, 2.27][build.id],
    speed: 47 + 2.08 * ratings[0],
    power: 7 + 1.77 * ratings[1],
    steering: 0.58 + 0.098 * ratings[2],
    grip: 2.4 + ratings[2] * 0.34,
    mass: h.mass + [0, -0.06, 0.09][build.tank],
    capacity: [100, 75, 140][build.tank],
  }
}
export const venues = [
  {
    name: 'Palm Bay',
    theme: 0,
    width: 37,
    chop: 1,
    points: [
      [0, 165],
      [0, -90],
      [64, -250],
      [235, -268],
      [414, -379],
      [574, -301],
      [555, -120],
      [409, -18],
      [422, 110],
      [529, 260],
      [446, 425],
      [263, 384],
      [98, 398],
      [2, 307],
    ],
    ramps: [
      [0.079, 8],
      [0.314, 10],
      [0.59, -9],
      [0.844, 6],
    ],
    fuel: [
      [0.048, 9],
      [0.195, 7],
      [0.278, 12],
      [0.45, -8],
      [0.553, -10],
      [0.72, 0],
      [0.81, 6],
      [0.943, -10],
    ],
  },
  {
    name: 'Neon Harbor',
    theme: 1,
    width: 33,
    chop: 0.78,
    points: [
      [0, 145],
      [0, -185],
      [79, -319],
      [281, -323],
      [344, -191],
      [298, -90],
      [320, -2],
      [422, 46],
      [540, -85],
      [578, -282],
      [711, -308],
      [824, -222],
      [819, 63],
      [700, 188],
      [478, 180],
      [386, 273],
      [362, 465],
      [193, 512],
      [17, 422],
    ],
    ramps: [
      [0.067, 6],
      [0.195, 6],
      [0.42, 2],
      [0.614, 9],
      [0.89, -9],
    ],
    fuel: [
      [0.041, 9],
      [0.155, 0],
      [0.226, 6],
      [0.333, -8],
      [0.396, 0],
      [0.516, 12],
      [0.59, 9],
      [0.743, -8],
      [0.858, 0],
      [0.954, -5],
    ],
  },
]

export const STORE = 'openvr.wakerush.v1'
export function freshProfile() {
  return {
    boat: 0,
    builds: hulls.map((_, i) => stock(i)),
    venue: 0,
    courses: [],
    difficulty: 1,
    laps: 3,
    opponents: 7,
    records: {},
    cups: 0,
    trophies: 0,
    master: true,
    music: 66,
    effects: 85,
    voice: 82,
    quality: 0,
    assist: 1,
    camera: 0,
    units: 0,
    motion: true,
    auto: false,
  }
}
