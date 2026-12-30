import { fbm, noise, smooth } from './util.js'
import { CHUNK, TRACKS } from './routes.js'

// Species per biome: [sprite, share, nearest, farthest, smallest, largest scale]
// Tints pull the scans toward local color.
export const FLORA = {
  coast: {
    sprites: { palm_a: [0.6, 0.6, 0.5], palm_b: [0.55, 0.57, 0.5], palm_c: [0.6, 0.6, 0.52], oak: [0.90, 1.03, 0.86], pine_a: [3.4, 4.6, 3.1], scrub_b: [0.8, 0.95, 0.62], elm: [0.60, 0.72, 0.52], bush_c: [0.72, 0.85, 0.64], grass_b: [0.78, 1.09, 0.61], weed: [0.99, 1.12, 0.68] },
    trees: [['palm_a', 3, 9, 200, 0.8, 1.25], ['palm_b', 2.5, 8, 160, 0.8, 1.3], ['palm_c', 3, 10, 260, 0.8, 1.2], ['oak', 6, 13, 330, 0.9, 1.6], ['pine_a', 3, 22, 460, 1.6, 2.5], ['elm', 4, 12, 330, 1.4, 2.4], ['scrub_b', 9, 6, 90, 0.4, 0.95]],
    count: 1134, tufts: [['grass_b', 6, 1.0, 2.1], ['weed', 2, 0.9, 1.7], ['bush_c', 2, 0.9, 1.9]], grass: 6240, clump: 0.2,
  },
  highland: {
    sprites: { fir_a: [0.62, 0.74, 0.67], fir_b: [0.62, 0.74, 0.67], fir_c: [0.65, 0.78, 0.67], sapling: [0.81, 0.99, 0.87], birch: [0.90, 0.89, 0.58], scrub_b: [1.1, 0.95, 0.7], fern: [0.74, 0.74, 0.46], grass_b: [0.94, 0.97, 0.53], bush_c: [0.94, 0.61, 0.64] },
    trees: [['fir_a', 5, 15, 420, 0.7, 1.15], ['fir_b', 5, 15, 420, 0.7, 1.15], ['fir_c', 3, 14, 360, 0.7, 1.1], ['sapling', 5, 10, 220, 0.6, 1.3], ['birch', 4, 11, 200, 0.7, 1.15], ['scrub_b', 5, 7, 110, 0.25, 0.6]],
    count: 1080, tufts: [['grass_b', 6, 0.9, 1.8], ['fern', 2, 0.7, 1.3], ['bush_c', 2, 0.7, 1.4]], grass: 6240, clump: 0.12,
  },
  desert: {
    sprites: { quiver: [1, 1.05, 0.95], scrub_a: [1.8, 1.9, 1.3], scrub_b: [1.15, 1.15, 0.85], bush_d: [2.0, 1.9, 1.4], bush_c: [0.89, 0.81, 0.68], grass_b: [1.07, 0.86, 0.61], elm: [0.88, 0.91, 0.72] },
    trees: [['quiver', 2, 14, 260, 1.4, 2.6], ['scrub_a', 6, 9, 300, 0.4, 0.95], ['scrub_b', 7, 8, 300, 0.25, 0.6], ['bush_d', 6, 7, 160, 0.6, 1.3], ['elm', 1, 25, 260, 0.9, 1.3]],
    count: 648, tufts: [['grass_b', 4, 0.6, 1.2], ['bush_c', 3, 0.6, 1.4], ['bush_d', 1, 0.3, 0.6]], grass: 1920, clump: -0.2,
  },
  japan: {
    sprites: { fir_a: [0.53, 0.78, 0.60], fir_b: [0.53, 0.78, 0.60], sapling: [0.74, 1.05, 0.80], birch: [0.83, 0.99, 0.65], oak: [0.83, 1.09, 0.79], scrub_b: [0.95, 1.25, 0.8], grass_b: [0.78, 0.97, 0.61], bush_c: [0.68, 0.85, 0.59] },
    trees: [['fir_a', 6, 24, 460, 0.7, 1.15], ['fir_b', 5, 24, 460, 0.7, 1.1], ['sapling', 4, 16, 240, 0.8, 1.5], ['birch', 3, 16, 200, 0.7, 1.1], ['oak', 6, 18, 300, 1.0, 1.9], ['scrub_b', 4, 9, 80, 0.3, 0.6]],
    count: 1026, tufts: [['grass_b', 5, 0.8, 1.5], ['bush_c', 3, 0.8, 1.5]], grass: 4080, clump: 0.05,
  },
  alpine: {
    sprites: { fir_a: [0.56, 0.71, 0.64], fir_b: [0.56, 0.71, 0.64], fir_c: [0.59, 0.74, 0.67], sapling: [0.74, 0.99, 0.84], birch: [0.83, 0.96, 0.61], ash: [0.80, 1.00, 0.73], grass_b: [0.78, 1.05, 0.57], fern: [0.7, 0.76, 0.46], weed: [0.99, 1.18, 0.68] },
    trees: [['fir_a', 8, 15, 520, 0.8, 1.3], ['fir_b', 7, 15, 520, 0.8, 1.3], ['fir_c', 4, 15, 420, 0.7, 1.2], ['sapling', 6, 11, 260, 0.7, 1.5], ['birch', 2, 12, 160, 0.7, 1.1], ['ash', 2, 14, 180, 1, 1.5]],
    count: 1242, tufts: [['grass_b', 6, 0.8, 1.6], ['fern', 1, 0.6, 1.1], ['weed', 2, 0.8, 1.4]], grass: 6240, clump: 0.0,
  },
}

const pickFrom = (list, rnd) => {
  let sum = 0
  for (const t of list) sum += t[1]
  let v = rnd() * sum
  for (const t of list) if ((v -= t[1]) < 0) return t
  return list[0]
}

/** Scatters trees and ground cover for one chunk. */
export function scatter(x, names, density) {
  const { route, from, rnd, origin } = x, def = route.def, f = FLORA[def.biome]
  const lo = Math.min(0, def.side * TRACKS) - 4, hi = Math.max(0, def.side * TRACKS) + 4
  const q = {}, trees = [], tufts = []
  const city = route.sample(route.city, from + CHUNK / 2)
  const level = (s) => {
    const w = route.water[Math.max(0, Math.min(route.count - 1, Math.round(s / 4)))]
    return Number.isNaN(w) ? (def.biome === 'coast' ? route.biome.sea + 0.5 : -1e9) : w + 0.5
  }
  const road = (s, near) => def.crossings.some((c) => Math.abs(c - s) < near)
  const add = (list, t, s, e, side, scale) => {
    const d = side < 0 ? lo - e : hi + e
    if (e < 28 && def.stations.some((p) => s > p.at - 112 && s < p.at + 188)) return
    const kind = route.kindAt(s)
    if (kind === 1 && e < 10) return
    if (kind === 2 && e < 14 && (route.kindAt(s - 24) !== 2 || route.kindAt(s + 24) !== 2)) return
    // Keep sight lines to approach signals and crossings clear.
    if (road(s, e > 18 ? 5.5 + scale * 1.6 : 16)) return
    route.pose(s, d, q)
    const y = route.ground(s, d, q.x, q.z, e > 140 ? route.nearest(q.x, q.z).y : undefined)
    if (y < level(s)) return
    if (def.wires && e < 5 && scale > 0.5 && list === trees) return
    for (const a of x.avoid) if (!a[3] && Math.abs(a[0] - s) < a[2] + 3 && Math.hypot(a[0] - s, a[1] - d) < a[2] + (list === trees ? 2.5 : 0)) return
    // Skip cliffs.
    if (list === trees && Math.abs(route.ground(s, d + 2.5, q.x + Math.cos(q.h) * 2.5, q.z + Math.sin(q.h) * 2.5, undefined) - route.ground(s, d - 2.5, q.x - Math.cos(q.h) * 2.5, q.z - Math.sin(q.h) * 2.5, undefined)) > 6.5) return
    const tone = 0.78 + rnd() * 0.4, warm = (rnd() - 0.5) * 0.14 + noise(q.x / 70, q.z / 70) * 0.08
    list.push([q.x - origin.x, y - origin.y - 0.06 * scale, q.z - origin.z, names.indexOf(t), scale, rnd() * 6.283, tone * (1 + warm), tone, tone * (1 - warm), rnd() < 0.5 ? -1 : 1])
  }
  const n = f.count * density * (1 - city * 0.45)
  for (let i = 0; i < n * 2.2; i++) {
    const t = pickFrom(f.trees, rnd), s = from + rnd() * CHUNK, side = rnd() < 0.5 ? -1 : 1
    const e = t[2] + rnd() ** 1.75 * (t[3] - t[2])
    route.pose(s, side < 0 ? lo - e : hi + e, q)
    // Woods and clearings.
    if (fbm(q.x / 105 + 40, q.z / 105, 3) + f.clump + (e < 45 ? 0.12 : 0) < rnd() * 0.42 - 0.12) continue
    add(trees, t[0], s, e, side, t[4] + rnd() ** 1.5 * (t[5] - t[4]))
    if (trees.length > n) break
  }
  const g = f.grass * density
  for (let i = 0; i < g; i++) {
    const t = pickFrom(f.tufts, rnd), s = from + rnd() * CHUNK, side = rnd() < 0.5 ? -1 : 1
    const e = 0.9 + rnd() ** 2.1 * 34
    route.pose(s, side < 0 ? lo - e : hi + e, q)
    if (noise(q.x / 7, q.z / 7) + smooth(0, 4, e) * 0.4 < rnd() * 0.75 - 0.2) continue
    add(tufts, t[0], s, e, side, t[2] + rnd() * (t[3] - t[2]))
  }
  return { trees, tufts }
}
