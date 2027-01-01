import { clamp, tools } from './layout.js'
import { eggStage } from './cooking.js'

// Phones have time alone to express a contact. A controller can deliver a
// short, sharp peak or spread the same effort over a longer stroke.
const pulse = (touch, strength, duration, both = false) => ({
  touch: typeof touch === 'number' ? Math.round(touch) : touch,
  strength,
  duration: Math.round(duration),
  both,
})
const unit = (n) => clamp(n, 0, 1)
const hot = (degrees) => unit((degrees - 70) / 120)

// Touch ms, controller strength and ms for a straight cut at 0.55 m/s.
const cuts = {
  chives: [13, 0.39, 25],
  mozzarella: [17, 0.43, 44],
  tomato: [23, 0.61, 50],
  lemon: [21, 0.57, 42],
  onion: [25, 0.67, 39],
  garlic: [19, 0.58, 30],
  asparagus: [24, 0.65, 34],
}
const crush = [27, 0.71, 56]
function cut(g, e) {
  const profile = g.id === 'steak' && e.id === 'garlic' ? crush : cuts[e.id]
  if (!Array.isArray(profile)) return
  const [touch, strength, duration] = profile
  // Saturate tracking spikes. Drawing the edge along the food spreads
  // the impulse, and a glancing cut meets slightly less resistance.
  const speed = Number.isFinite(e.speed) ? Math.max(0, e.speed) : 0.55
  const force = speed / (speed + 0.55) - 0.5
  const draw = Number.isFinite(e.draw) ? unit(e.draw / 0.09) : 0
  const accuracy = Number.isFinite(e.accuracy) ? unit(e.accuracy) : 1
  const impact = 1 + 0.54 * force - 0.18 * draw - 0.07 * (1 - accuracy)
  return pulse(
    // Keep the familiar 23 ms tomato tap through the last slice.
    e.id === 'tomato' ? touch : touch + 9 * force - 3 * draw,
    strength * impact,
    duration + 6 * force + 9 * draw + (e.done ? 2 : 0),
  )
}

function handle(g, e) {
  const { id, hand, place } = e
  const down = e.type === 'place'
  // Swapping tools automatically returns the old one before the new grab.
  if (down && !place && g.hands[hand]) return
  if (id === 'pan' || id === 'pot' || id === 'sheet') {
    // The game returns the mitt to its hook before the landing event.
    const padded = g.items[id].withMitt || g.hands[hand] === 'mitt' || (down && g.cook.degrees[id] > 52)
    const weight = (id === 'sheet' ? 0.72 : 1) * (padded ? 0.64 : 1) * (down ? 1 : 0.73)
    return pulse(6 + 13 * weight, 0.1 + 0.3 * weight, 16 + 23 * weight)
  }
  if (place === 'pan' || place === 'pot') {
    const heat = hot(e.temperature ?? g.cook.degrees[place])
    if (id === 'steak') return pulse(15 + 6 * heat, 0.32 + 0.14 * heat, 32 + 13 * heat)
    return pulse(7 + 5 * heat, 0.12 + 0.1 * heat, 17 + 12 * heat)
  }
  if (id === 'plate' || id === 'mix') return down ? pulse(14, 0.32, 25) : pulse(10, 0.23, 23)
  if (id === 'oil' || id === 'stoveOil' || id === 'searOil')
    return down ? pulse(12, 0.27, 20) : pulse(9, 0.2, 19)
  if (id === 'mitt' || id === 'towel' || id === 'chives' || id === 'basil' || id === 'rosemary')
    return pulse(5, 0.08, 15)
  if (id === 'knife' || id === 'tongs' || id === 'ladle')
    return down ? pulse(13, 0.3, 23) : pulse(10, 0.24, 21)
  if (tools.includes(id)) return down ? pulse(10, 0.2, 21) : pulse(8, 0.16, 18)
  if (place === 'board' || place === 'prepMat') return pulse(8, 0.15, 23)
  return down ? pulse(11, 0.21, 26) : pulse(9, 0.17, 21)
}

const isAlert = (e) => e.type === 'warn' || e.type === 'alarm'
const hasHand = (e) => e.hand !== undefined

// The game dispatches a frame's events together. A new vibration interrupts
// the last one, so leave alerts clear and let contact take priority over a
// simultaneous readiness cue. Chapter changes and spills need no extra tap.
export function tactileEvent(g, e) {
  if (!g.haptics) return
  if (g.events?.length > 1) {
    const alert = g.events.find(isAlert)
    if (alert && alert !== e && g.events.includes(e)) return
    if (e.type === 'ready' && g.events.some(hasHand) && g.events.includes(e)) return
  }
  const { id, target } = e
  const c = g.cook
  switch (e.type) {
    case 'grab':
    case 'place':
      return handle(g, e)
    case 'cut':
      return cut(g, e)
    case 'crack':
      return pulse(34, 0.5, 34)
    case 'stir': {
      if (target === 'mix') {
        const blended = unit(c.whisk / 5)
        return pulse(6, 0.1 - 0.025 * blended, 15 - 3 * blended)
      }
      // Drag builds as the curds set or the broth boils away.
      if (target === 'pan') {
        const set = eggStage(c) / 9
        return pulse(7 + 4 * set, 0.11 + 0.07 * set, 18 + 10 * set)
      }
      const drag = 1 - unit(c.liquid)
      return pulse(7 + 3 * drag, 0.12 + 0.06 * drag, 21 + 6 * drag)
    }
    case 'flip': {
      const heat = hot(c.degrees.pan)
      return pulse(17 + 4 * heat, 0.36 + 0.1 * heat, 35 + 10 * heat)
    }
    case 'baste':
      return pulse(9, 0.15 + 0.06 * hot(c.degrees.pan), 22)
    case 'scoop':
      if (id === 'tongs') return pulse(15, 0.32, 31)
      if (id === 'ladle') return pulse(12, 0.19, 35)
      return target === 'sheet' ? pulse(13, 0.24, 28) : pulse(10, 0.17, 24)
    case 'plate':
      return id === 'tongs' || id === 'spatula' ? pulse(13, 0.25, 26) : pulse(7, 0.12, 19)
    case 'pour':
      if (id === 'salt' || id === 'stoveSalt') return pulse(6, 0.11, 14)
      if (id === 'pepper') return pulse(12, 0.24, 24)
      if (id === 'stock' || id === 'mix' || id === 'ladle') return pulse(13, 0.18, 33)
      return pulse(10, 0.14, 25)
    case 'probe':
      return pulse(8, target === 'pan' ? 0.19 : 0.14, 18)
    case 'water':
    case 'wipe':
      return pulse(6, 0.08, 21)
    case 'switch':
      return pulse(7, 0.17, 19, true)
    case 'door':
      if (id === 'drawer') return pulse(10, 0.16, 22, true)
      return e.open ? pulse(13, 0.19, 28, true) : pulse(16, 0.26, 36, true)
    case 'ready':
      return pulse(12, 0.22, 42, true)
    case 'serve':
      return pulse(19, 0.34, 64, true)
    case 'warn':
      return pulse([34, 44, 34], 0.52, 138, true)
    case 'alarm':
      return pulse([80, 64, 80], 0.34, 156, true)
  }
}
