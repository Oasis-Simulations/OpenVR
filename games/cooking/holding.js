// The room is 20 °C. Count time out of cold storage separately from time
// on the pass. Cooking a fresh batch starts a new holding period, but
// putting a half-prepped ingredient back never erases its earlier exposure.
export const READY = 63
export const SET = 71
const TWO_HOURS = 2 * 60 * 60
const SOON = TWO_HOURS - 15 * 60

function exposed(g) {
  const c = g.cook
  switch (g.id) {
    case 'caprese':
      return g.items.tomato.cuts > 0 || g.loc('mozzarella') !== 'home'
    case 'eggs':
      if (g.loc('eggs') === 'pan') return c.egg < 60 && c.degrees.pan < 60
      return c.cracked > 0 || g.loc('eggs') !== 'home'
    case 'soup':
      if (g.loc('tomato') === 'pot') return c.degrees.pot < 60
      return g.items.tomato.cuts > 0 || g.items.onion.cuts > 0
    case 'salmon':
      return g.loc('salmon') !== 'home' && (g.loc('sheet') !== 'oven' || c.degrees.oven < 60)
    case 'steak':
      return g.loc('steak') !== 'home' && (g.loc('steak') !== 'pan' || c.degrees.pan < 60)
  }
}

export function holdingStep(g, seconds) {
  const c = g.cook
  if (c.burn >= 100 || c.expired) return
  const served =
    c.plate.main || c.plate.soup > 0 || g.load.spatula || g.load.tongs === 'steak' || g.load.ladle
  // Once cooked, cooling in a pan or on the tray counts toward the
  // same limit as cooling in a serving dish. Lifting must not reset it.
  const cooked =
    g.id === 'eggs'
      ? c.eggPeak >= SET
      : g.id === 'steak' || g.id === 'salmon'
        ? c.peak >= READY
        : g.id === 'soup' && c.simmer >= 720
  if (served || cooked) {
    const temperature = g.id === 'soup' ? c.degrees.pot : g.id === 'eggs' ? c.egg : c.core
    // Hot holding in the cookware suspends the cooked-food clock. It
    // never sends an already cooked portion back to the raw-food clock.
    if (served || temperature < 60) c.holding += seconds
    if (g.id === 'soup') c.servingTemp = 20 + (c.servingTemp - 20) * Math.exp(-seconds / 1260)
  } else if (exposed(g)) c.exposure += seconds
  const elapsed = served || cooked ? c.holding : c.exposure
  if (elapsed < SOON) c.holdWarning = false
  if (elapsed >= TWO_HOURS - 1e-6) {
    c.expired = true
    c.damage = 'Two hours out'
    g.hurry = false
  } else if (elapsed >= SOON && !c.holdWarning) {
    c.holdWarning = true
    g.feedback('Nearly two hours out. Perishable food needs refrigeration.', 'warn', 5)
  }
}

export function servingTemp(g) {
  const c = g.cook
  if (g.id === 'caprese' || (!c.plate.main && !c.plate.soup)) return
  return g.id === 'soup' ? c.servingTemp : g.id === 'eggs' ? c.egg : c.core
}
