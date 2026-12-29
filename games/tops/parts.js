// Indices in these catalogs are also the stable ids used by saved builds.
// The three modifiers are attack, defense and stamina, in workshop points.
export const wheels = [
  { name: 'Storm', teeth: 3, stats: [18, -9, -9], note: 'Three swept blades for hard counterattacks.' },
  { name: 'Dark', teeth: 6, stats: [5, 7, -12], note: 'Six heavy contact points absorb hard hits.' },
  { name: 'Poison', teeth: 12, stats: [9, -13, 4], note: 'Light, serrated teeth keep up the pressure.' },
  { name: 'Earth', teeth: 4, stats: [-12, 3, 9], note: 'Smooth shoulders glide past incoming attacks.' },
  { name: 'Burn', teeth: 8, stats: [-7, -10, 17], note: 'A slim, even rim conserves spin.' },
  { name: 'Rock', teeth: 6, stats: [-13, 19, -6], note: 'Wide, blunt blocks resist knockback.' },
  { name: 'Flame', teeth: 4, stats: [0, -4, 4], note: 'Four flared wings balance power and endurance.' },
  {
    name: 'Siphon',
    teeth: 5,
    stats: [-14, -13, -8],
    note: 'Steal spin at each hit. Soft pads trade armor for grip.',
  },
]

export const cores = [
  { name: 'Pegasus', stats: [6, -4, -2], note: 'Light winged ring for fast attacks.' },
  { name: 'Bull', stats: [2, 5, -7], note: 'Reinforced horns for close combat.' },
  { name: 'Wolf', stats: [4, -7, 3], note: 'Slim fangs give long, aggressive runs.' },
  { name: 'Serpent', stats: [-3, -4, 7], note: 'An even coil for longer spins.' },
  { name: 'Eagle', stats: [0, 0, 0], note: 'A neutral balance for any play style.' },
  { name: 'Fireblaze', stats: [5, -6, 1], note: 'Flame vanes favor sweeping attacks.' },
  { name: 'Leone', stats: [-5, 7, -2], note: 'A dense mane steadies the wheel.' },
  { name: 'Aquario', stats: [-6, 2, 4], note: 'Low drag for a stable orbit.' },
]

export const tracks = [
  { name: 'Low', height: 0.155, stats: [6, -2, -4], note: 'A low wheel gets under opposing rims.' },
  { name: 'Shield', height: 0.223, stats: [-4, 8, -4], note: 'A wide guard takes the edge off impacts.' },
  { name: 'High', height: 0.315, stats: [-2, -6, 8], note: 'Extra clearance delays scraping as you slow.' },
  { name: 'Wing', height: 0.255, stats: [3, 1, -4], note: 'Twin fins add bite on impact.' },
]

export const tips = [
  { name: 'Rubber flat', grip: 1, stats: [12, -2, -10], note: 'High grip for fast, wide attack runs.' },
  { name: 'Metal ball', grip: 0.33, stats: [-8, 12, -4], note: 'Hold the center and shrug off shoves.' },
  { name: 'Steel point', grip: 0.1, stats: [-6, -6, 12], note: 'A fine point minimizes energy loss.' },
  {
    name: 'Plastic flat',
    grip: 0.64,
    stats: [4, -2, -2],
    note: 'A steady orbit with quick changes of direction.',
  },
  { name: 'Bearing', grip: 0.22, stats: [-8, 1, 7], note: 'Free rotation reduces drag at low speed.' },
  {
    name: 'Rubber point',
    grip: 0.51,
    stats: [-2, 6, -4],
    note: 'Rubber bites the dish to recover after impacts.',
  },
  { name: 'Metal flat', grip: 0.8, stats: [7, -7, 0], note: 'Slide wide then cut across the arena.' },
  {
    name: 'Ceramic point',
    grip: 0.14,
    stats: [-10, 2, 8],
    note: 'A smooth, hard point for a tight, quiet orbit.',
  },
]

export const colors = [
  { name: 'Cobalt', color: '#0760f9', light: '#29e4ff', dark: '#101679' },
  { name: 'Crimson', color: '#f41225', light: '#ff832d', dark: '#83041f' },
  { name: 'Amethyst', color: '#8736e1', light: '#f481ff', dark: '#390e78' },
  { name: 'Jade', color: '#00ab68', light: '#85ffb4', dark: '#004b42' },
  { name: 'Ember', color: '#ff5820', light: '#ffdd44', dark: '#b6190d' },
  { name: 'Lagoon', color: '#00bfc9', light: '#a2fcff', dark: '#005381' },
  { name: 'Midnight', color: '#2c324e', light: '#adb8d5', dark: '#0b0c1b' },
  { name: 'Rose', color: '#fc3073', light: '#ffa1e9', dark: '#851553' },
  { name: 'Frost', color: '#e1f7ff', light: '#ffffff', dark: '#6a95bc' },
  { name: 'Solar', color: '#ffc800', light: '#fff99b', dark: '#c64700' },
]

export const metals = [
  { name: 'Chrome', color: '#e3eaf5' },
  { name: 'Steel', color: '#757f95' },
  { name: 'Gold', color: '#ffbf4d' },
  { name: 'Copper', color: '#fb916c' },
]

export const catalog = { core: cores, wheel: wheels, track: tracks, tip: tips, color: colors, metal: metals }
export const partLabels = {
  core: 'Core',
  wheel: 'Casing',
  track: 'Track',
  tip: 'Tip',
  color: 'Crystal',
  metal: 'Metal',
}
export const pieces = ['core', 'wheel', 'track', 'tip']
export const upgradePrices = [80, 160, 280]
export const maxRank = upgradePrices.length + 1
export const upgradeBonus = {
  core: [2, 1, 1],
  wheel: [2, 2, 0],
  track: [0, 3, 1],
  tip: [1, 0, 3],
}

export const presets = [
  // Core, wheel, track, tip, crystal and metal finish.
  [0, 0, 0, 0, 0, 0],
  [1, 1, 3, 3, 1, 0],
  [2, 1, 2, 3, 6, 1],
  [3, 2, 3, 1, 3, 0],
  [4, 3, 1, 3, 2, 0],
  [5, 4, 2, 2, 4, 2],
  [6, 5, 1, 1, 5, 0],
  [7, 0, 1, 4, 0, 1],
  [2, 6, 0, 4, 8, 2],
  [0, 6, 2, 1, 7, 3],
  [3, 7, 0, 5, 2, 1],
  [7, 3, 3, 7, 8, 0],
].map(([core, wheel, track, tip, color, metal]) => ({ core, wheel, track, tip, color, metal }))

export const nameOf = (build) => wheels[build.wheel].name + ' ' + cores[build.core].name
export const axleHeight = (build) => 0.467 + tracks[build.track].height
export const clamp = (n, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n))
export const wrap = (n, size) => ((n % size) + size) % size

export function readBuild(saved, fallback) {
  const build = { ...fallback }
  for (const [key, list] of Object.entries(catalog)) {
    const i = saved?.[key]
    if (Number.isInteger(i) && list[i]) build[key] = i
  }
  return build
}

export function attributes(build) {
  const [attack, defense, stamina] = [0, 1, 2].map((i) =>
    pieces.reduce((n, type) => {
      const level = build.levels?.[type] ?? 1
      return n + catalog[type][build[type]].stats[i] + (level - 1) * upgradeBonus[type][i]
    }, 54),
  )
  const tuning = pieces.reduce((n, key) => n + (build.levels?.[key] ?? 1) - 1, 0)
  return {
    attack,
    defense,
    stamina,
    steal: build.wheel === 7 ? 0.019 + ((build.levels?.wheel ?? 1) - 1) * 0.003 : 0,
    mass: 0.62 + defense * 0.007,
    grip: tips[build.tip].grip,
    radius: 0.64 + wheels[build.wheel].stats[1] * 0.0018,
    // A light wheel responds faster to the same rip. High stamina reduces
    // running losses, while defense reduces spin lost in a collision.
    maxRPM: Math.round((9080 + attack * 7 - defense * 5 + tuning * 18) / 10) * 10,
  }
}
