// A complete tilt dispenses one portion. The fill bar shows progress
// through that motion. Only a completed portion goes into the recipe.
const kinds = { stoveOil: 'oil', stoveSalt: 'salt', searOil: 'oil' }
export const seasoning = (id) => kinds[id] || id

function spoons(n) {
  const eighths = Math.round(n * 8)
  const whole = Math.floor(eighths / 8)
  const part = ['', '⅛', '¼', '⅜', '½', '⅝', '¾', '⅞'][eighths % 8]
  return (whole || '') + part + ' tsp'
}
export function measure(recipe, id, n = 1) {
  const kind = seasoning(id)
  if (kind === 'stock') return Math.round(250 * n) + ' ml'
  if (kind === 'oil') return Math.round(15 * n) + ' ml'
  if (kind === 'pepper') return spoons(n / 4)
  if (kind === 'salt') return recipe === 'steak' ? spoons(n / 2) : n === 1 ? '1 pinch' : n + ' pinches'
}

export function pourProgress(g, guide, visuals) {
  if (g.paused || !g.assist || !g.handsOn || guide.gesture !== 'pour') return
  const id = guide.with
  const hand = g.hands.indexOf(id)
  if (hand < 0) return
  const dose = measure(g.id, id)
  if (!dose) return
  const held = visuals.grip[hand] || visuals.gestures[hand]
  const fraction = held?.flowTarget === guide.target ? held.flow : 0
  const percent = Math.min(100, Math.max(0, Math.round((fraction || 0) * 20) * 5))
  return { dose, percent }
}
