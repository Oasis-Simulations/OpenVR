export const WIDTH = 9, DEPTH = 7
const STEP = { right: [1, 0], left: [-1, 0] }

// Mirrors are [column, row, state]: 0 leans like "/", 1 like "\" on a map seen from above.
// `turns` leaves two or three spare over the shortest answer.
export const CHAMBERS = [
  {
    name: 'The Antechamber', turns: 6,
    lamps: [{ x: 0, y: 1, way: 'right', hue: 'gold' }],
    mirrors: [[3, 1, 0], [3, 3, 0], [7, 3, 0]],
    crystals: [{ x: 7, y: 5, hue: 'gold' }],
    pillars: [[2, 5]],
  },
  {
    name: 'The Crossing', turns: 7,
    lamps: [{ x: 0, y: 4, way: 'right', hue: 'gold' }, { x: 8, y: 4, way: 'left', hue: 'rose' }],
    mirrors: [[7, 1, 0], [7, 4, 1], [2, 4, 1], [4, 1, 1], [4, 3, 0]],
    crystals: [{ x: 2, y: 2, hue: 'gold' }, { x: 6, y: 3, hue: 'rose' }],
    pillars: [[5, 4], [1, 1]],
  },
  {
    name: 'The Heart', turns: 8,
    lamps: [{ x: 0, y: 1, way: 'right', hue: 'gold' }, { x: 8, y: 3, way: 'left', hue: 'rose' }],
    mirrors: [[5, 5, 1], [5, 3, 0], [7, 3, 1], [1, 1, 0], [1, 3, 0], [2, 5, 0]],
    crystals: [{ x: 2, y: 2, hue: 'gold' }, { x: 7, y: 1, hue: 'rose' }],
    pillars: [[4, 2]],
  },
]

/** Follow every lamp. Returns beam segments in cells and the crystals reached by their own colour. */
export function trace(chamber, states) {
  const segments = [], lit = new Set()
  for (const lamp of chamber.lamps) {
    let { x, y } = lamp, [dx, dy] = STEP[lamp.way], from = [x, y]
    const stop = () => segments.push({ from, to: [x, y], hue: lamp.hue })
    for (let i = 0; i < 80; i++) {
      x += dx
      y += dy
      if (x < 0 || y < 0 || x >= WIDTH || y >= DEPTH) { x -= dx * 0.55; y -= dy * 0.55; stop(); break }
      const mirror = chamber.mirrors.findIndex(m => m[0] === x && m[1] === y)
      if (mirror >= 0) {
        stop()
        from = [x, y];
        [dx, dy] = states[mirror] ? [dy, dx] : [-dy, -dx]
        continue
      }
      const crystal = chamber.crystals.findIndex(c => c.x === x && c.y === y)
      if (crystal >= 0) {
        stop()
        if (chamber.crystals[crystal].hue === lamp.hue) lit.add(crystal)
        break
      }
      if (chamber.pillars.some(p => p[0] === x && p[1] === y) || chamber.lamps.some(l => l.x === x && l.y === y)) { stop(); break }
    }
  }
  return { segments, lit }
}
