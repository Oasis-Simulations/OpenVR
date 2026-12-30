import { seasonings } from './layout.js'
import { SET, canLiftSteak, ruined } from './cooking.js'

export const trackedInstructions = {
  cut: 'Raise the knife and bring its edge down through the guide.',
  stir: 'Lower the tip into the vessel and sweep across the bottom.',
  pour: 'Hold the opening over the vessel and tip your wrist.',
  flip: 'Touch the steak with the tongs, then roll your wrist.',
  crack: 'Tap down anywhere on the top rim. Lift for the next egg.',
  dip: 'Lower the utensil into the food before lifting.',
  probe: 'Insert the tip into the thickest part of the food.',
  baste: 'Dip into the butter at the pan edge and lift over the steak.',
}
export const instructions = {
  cut: 'Lift and slice down through the ingredient.',
  stir: 'Sweep the bottom or trace a wide circle inside the rim.',
  pour: 'Hold over the center, or drag down to tip.',
  flip: 'Lift and turn with an upward stroke.',
  crack: 'Tap the top rim or swipe down onto it.',
  dip: 'Dip down through the surface to lift a portion.',
  probe: 'Draw down to insert the probe into the center.',
  baste: 'Sweep the butter from the edge of the pan over the steak.',
}
export function gestureFor(g, id, hand = 0, options = {}) {
  const held = g.hands[hand],
    c = g.cook
  if (!held || !id || ruined(c)) return
  if (g.willPickUp(id, held, options)) return
  // The steak has its own hit volume above the tray. Either contact
  // must invoke the same technique once the meat is on the tray.
  if (id === 'steak' && g.loc(id) === 'rest') id = 'rest'
  if (held === 'knife' && (id === 'board' || (g.loc(id) === 'board' && !g.chopped(id)))) return 'cut'
  if (
    held === 'probe' &&
    ((id === 'pan' && g.loc('steak') === 'pan') || (id === 'sheet' && g.loc('salmon') === 'sheet'))
  )
    return 'probe'
  if (g.handsOn && held === 'spoon' && id === 'pan' && g.id === 'steak') return 'baste'
  if (held === 'eggs' && id === 'mix' && c.cracked < 3) return 'crack'
  if (held === 'whisk' && id === 'mix' && g.loc('eggs') === 'mix' && c.whisk < 5) return 'stir'
  if (held === 'spoon' && (id === 'pot' || id === 'pan')) return 'stir'
  if (held === 'ladle' && !g.load.ladle && id === 'pot') return 'dip'
  if (held === 'spatula' && !g.load.spatula) {
    if (id === 'pan' && g.loc('eggs') === 'pan') return c.eggPeak >= SET ? 'dip' : 'stir'
    if (id === 'sheet' && g.loc('salmon') === 'sheet') return 'dip'
  }
  if (held === 'tongs' && id === 'pan' && g.loc('steak') === 'pan' && !g.load.tongs)
    return canLiftSteak(c) ? 'dip' : 'flip'
  if (held === 'tongs' && id === 'rest' && !g.load.tongs) return 'dip'
  if (
    (seasonings.includes(held) && ['plate', 'mix', 'sheet', 'rest', 'pot', 'pan'].includes(id)) ||
    (held === 'mix' && id === 'pan') ||
    (held === 'ladle' && g.load.ladle && id === 'plate')
  )
    return 'pour'
}
