export const COLUMNS = 13, ROWS = 9, CELL = 1.1, LIVES = 10
// Corners of the garden path, in cells. Snails enter on the left and leave on the right.
const CORNERS = [[-1, 1], [3, 1], [3, 5], [1, 5], [1, 7], [6, 7], [6, 2], [9, 2], [9, 6], [11, 6], [11, 3], [13, 3]]
export const FLOWERS = {
  thornbloom: { name: 'Thornbloom', cost: 25, range: 2.9, every: 0.75, damage: 2 },
  frostbell: { name: 'Frostbell', cost: 30, range: 2.2, every: 1.2, damage: 1 },
}
export const SNAILS = {
  garden: { health: 7, speed: 0.95, prize: 6 },
  racer: { health: 5, speed: 1.75, prize: 7 },
  spiked: { health: 26, speed: 0.62, prize: 14 },
}
const line = (kind, count, gap) => Array.from({ length: count }, () => [kind, gap])
export const WAVES = [
  line('garden', 7, 1.5),
  [...line('garden', 5, 1.2), ...line('racer', 5, 0.9)],
  [...line('garden', 6, 0.9), ...line('spiked', 3, 2.2), ...line('racer', 4, 0.7)],
  [...line('spiked', 3, 1.8), ...line('racer', 9, 0.6), ...line('garden', 8, 0.6), ...line('spiked', 3, 1.4)],
]

export const spot = (column, row) => ({ x: (column - (COLUMNS - 1) / 2) * CELL, z: (row - (ROWS - 1) / 2) * CELL })

export const road = new Set()
const legs = []
let total = 0
for (let i = 1; i < CORNERS.length; i++) {
  const [ax, ay] = CORNERS[i - 1], [bx, by] = CORNERS[i], steps = Math.abs(bx - ax) + Math.abs(by - ay)
  for (let k = 0; k <= steps; k++) road.add((ax + (bx - ax) * k / steps) + ',' + (ay + (by - ay) * k / steps))
  legs.push({ from: spot(ax, ay), to: spot(bx, by), start: total, length: steps * CELL })
  total += steps * CELL
}
export const PATH_LENGTH = total

/** Position and heading after travelling `distance` metres along the path. */
export function along(distance) {
  const leg = legs.find(l => distance <= l.start + l.length) ?? legs.at(-1)
  const t = Math.min(1, (distance - leg.start) / leg.length)
  return {
    x: leg.from.x + (leg.to.x - leg.from.x) * t, z: leg.from.z + (leg.to.z - leg.from.z) * t,
    yaw: Math.atan2(leg.from.x - leg.to.x, leg.from.z - leg.to.z),
  }
}
