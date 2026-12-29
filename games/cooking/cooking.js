import { OVEN_SETTINGS } from './recipes.js'
import { clamp } from './layout.js'

export function newCook() {
  return {
    heat: { left: 0, right: 0 },
    degrees: { pan: 20, pot: 20, oven: 20 },
    dial: 0,
    foam: 0,
    egg: 6,
    folds: 0,
    whisk: 0,
    cracked: 0,
    onion: 0,
    garlic: 0,
    tomato: 0,
    stirs: 0,
    aromatics: 0,
    baseStirs: 0,
    boiled: false,
    simmer: 0,
    simmerStirs: 0,
    finish: 0,
    face: 0,
    sear: [0, 0],
    bastes: 0,
    core: 5,
    check: null,
    rest: 0,
    roast: 0,
    ovenTime: false,
    turned: false,
    plate: { tomato: 0, mozzarella: 0, soup: 0, main: false, sequence: [] },
    salt: 0,
    pepper: 0,
    oil: 0,
    stock: 0,
    burn: 0,
    hotSeconds: 0,
  }
}
export const READY = 63
const targets = [20, 111, 161, 218]
const approach = (x, y, t, seconds) => y + (x - y) * Math.exp(-t / seconds)
const inc = (g, n) => {
  g.cook.burn = clamp(g.cook.burn + n, 0, 180)
}

// All heat transfer uses the accelerated kitchen clock. Input, camera
// motion and hand trajectories always use real seconds.
export function cookStep(g, t) {
  const c = g.cook
  const { heat, degrees: d } = c
  const inPan = (id) => g.loc(id) === 'pan'
  const inPot = (id) => g.loc(id) === 'pot'
  const ovenOn = OVEN_SETTINGS[c.dial]
  const ovenTarget = g.open.oven ? 20 : ovenOn || 20
  d.oven = approach(d.oven, ovenTarget, t, g.open.oven ? 480 : ovenOn ? 124 : 510)
  if (Math.abs(ovenTarget - d.oven) < 2) d.oven = ovenTarget
  d.pan = approach(d.pan, targets[heat.left], t, heat.left === 0 ? 92 : 36)
  const watery = c.stock > 0
  const potTarget = watery ? [20, 94, 99, 102][heat.right] : targets[heat.right]
  d.pot = Math.min(
    watery ? 100 : 230,
    approach(d.pot, potTarget, t, heat.right === 0 ? 310 : watery ? 42 : 32),
  )
  if (g.id === 'eggs') {
    if (inPan('butter') && !inPan('eggs')) {
      c.foam = clamp(c.foam + (Math.max(0, d.pan - 36) * t) / 2700, 0, 1)
      if (d.pan > 149) inc(g, t * 0.27)
    }
    if (inPan('eggs') && !c.plate.main) {
      if (d.pan > c.egg) c.egg = approach(c.egg, d.pan, t, heat.left ? 147 : 210)
      if (c.egg >= 82 || d.pan > 152) inc(g, t * (0.28 + Math.max(0, d.pan - 130) * 0.006))
      if (heat.left > 1) c.hotSeconds += t
    }
  }
  if (g.id === 'soup' && inPot('onion')) {
    const f = clamp((d.pot - 56) / 62, 0, 1.3)
    c.onion += t * f
    if (inPot('garlic')) c.garlic += t * f
    if (inPot('tomato')) c.tomato += t * f
    if (!inPot('tomato') && (d.pot > 178 || c.garlic > 130)) inc(g, t * 0.35)
    if (watery) {
      if (d.pot >= 99.4) c.boiled = true
      if (c.boiled && d.pot >= 86 && d.pot <= 98.9 && heat.right === 1) c.simmer += t
      if (c.boiled && heat.right === 3) c.hotSeconds += t
      if (c.hotSeconds > 75 && d.pot >= 99.5) inc(g, t * 0.19)
    }
  }
  if (g.id === 'steak') {
    if (inPan('steak') && !c.plate.main && g.load.tongs !== 'steak') {
      const contact = clamp((d.pan - 119) / 78, 0, 1.42)
      c.sear[c.face] += contact * t
      const rate = clamp((d.pan - 45) / 143, 0.02, 1.2)
      if (heat.left > 0) c.core = approach(c.core, d.pan * 0.55 + 14, t, 622)
      if (inPan('butter') && d.pan > 168) inc(g, t * 0.36)
      if (c.sear[c.face] > 205 || c.core > 72) inc(g, t * rate * 0.29)
    }
    if (c.plate.main) c.rest += t
  }
  if (g.id === 'salmon' && g.loc('sheet') === 'oven') {
    if (d.oven > c.core && ovenOn) {
      c.core = approach(c.core, d.oven, t, 1800)
      c.roast += t
      if (c.core > 70) inc(g, t * 0.13)
    }
  }
  if (c.burn > 18 && !g.warned) {
    g.warned = true
    g.feedback('Too hot! Lower the heat to keep the food from scorching.', 'warn')
  }
}

export function cookingStatus(g) {
  const c = g.cook
  if (g.id === 'eggs' && g.loc('eggs') === 'pan')
    return c.egg >= 82
      ? 'Browning'
      : c.egg >= 71
        ? 'Set · no liquid'
        : c.egg > 49
          ? 'Soft curds'
          : 'Liquid eggs'
  if (g.id === 'soup' && g.loc('onion') === 'pot') {
    if (c.simmer >= 720 && !c.heat.right) return c.finish ? 'Ready to serve' : 'Off heat'
    if (c.stock > 0)
      return c.degrees.pot >= 99.4 ? 'Rolling boil' : c.degrees.pot >= 86 ? 'Simmering' : 'Warming broth'
    return g.loc('tomato') === 'pot'
      ? 'Softening tomatoes'
      : g.loc('garlic') === 'pot'
        ? 'Garlic sizzling'
        : c.onion >= 240
          ? 'Translucent onion'
          : 'Sweating onion'
  }
  if (g.id === 'steak' && g.loc('steak') === 'pan')
    return c.sear[c.face] >= 205 ? 'Dark crust' : c.sear[c.face] >= 78 ? 'Brown crust' : 'Searing'
  if (g.id === 'salmon' && g.loc('sheet') === 'oven') return c.core >= 60 ? 'Opaque flesh' : 'Baking'
  return ''
}
