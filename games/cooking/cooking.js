import { OVEN_SETTINGS } from './recipes.js'
import { clamp } from './layout.js'

export function newCook() {
  return {
    heat: { left: 0, right: 0 },
    degrees: { pan: 20, pot: 20, oven: 20, walls: 20, sheet: 20 },
    dial: 0,
    foam: 0,
    egg: 6,
    eggPeak: 6,
    folds: 0,
    sinceFold: 0,
    foldDelay: 0,
    hotButter: 0,
    hotOil: 0,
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
    lastSweep: -1,
    finish: 0,
    liquid: 0,
    unstirred: 0,
    drying: 0,
    face: 0,
    sear: [0, 0],
    bastes: 0,
    core: 5,
    peak: 5,
    carry: 0,
    panned: 0,
    basting: 0,
    lastBaste: -10,
    dry: 0,
    char: [0, 0],
    check: null,
    lastReading: null,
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
    smoke: 0,
    damage: '',
    alert: '',
    danger: 0,
    hotSeconds: 0,
  }
}
export const READY = 63
export const SET = 71
// Guidance, physical actions and alerts share these gates. A hot pan
// takes time to cool, and badly drying aromatics may need liquid early.
export const coolButter = (c) => c.degrees.pan > (c.heat.left ? 133 : 118)
export const coolOil = (c) => c.hotOil > 80 && c.degrees.pan >= 205
export const garlicReady = (c) => c.garlic >= 30 && (c.aromatics > 0 || c.garlic >= 79)
export const stockReady = (c) => c.drying >= 315 || (c.tomato >= 180 && c.baseStirs >= 2)
export const FOLDS = [19, 28, 37, 47, 57]
export const LADLE = 0.13
// Leave enough broth for the remaining simmer, or for both ladles
// once the pot has come off the heat.
export const needsBroth = (c) =>
  c.stock > 0 && c.plate.soup < 2 && c.liquid < (c.simmer < 720 ? 0.4 : 2 * LADLE)
// A brief opening releases hot air much faster than it cools the walls.
export const canLoadOven = (c) => c.dial === 3 && (c.degrees.oven >= 170 || c.degrees.walls >= 154)
export const canLiftSteak = (c) =>
  c.check >= READY && c.bastes >= 3 && Math.min(...c.sear) >= 78 && !c.heat.left
export const ruined = (c) => c.burn >= 100
export const browning = (c) => (c.burn >= 100 ? 4 : c.burn >= 57 ? 3 : c.burn >= 24 ? 2 : c.burn >= 5 ? 1 : 0)
export const steakFaces = (c) =>
  c.sear.map((side, i) =>
    side < 57
      ? 0
      : 1 +
        Number(c.char[i] > 4 || c.dry > 50) +
        Number(c.char[i] > 22 || c.dry > 180) +
        Number(c.char[i] > 57 || c.dry > 350),
  )
const dryDamage = (dry) => dry * 0.135
// Carry the same face, fat cap and local char marks from pan to tongs
// to plate. Only damage from the oil or butter affects both sides alike.
export function steakFinish(c) {
  const faces = steakFaces(c)
  const glaze = browning({ burn: c.burn - c.char[0] - c.char[1] - dryDamage(c.dry) })
  return { faces, glaze, key: [c.face, ...faces, glaze].join('/'), turned: !!c.face }
}
export const brothLevel = (c) => clamp(Math.ceil(c.liquid * 8), 0, 10)
export const brothSurface = (c, ladled) => 0.022 + Math.max(0, 0.01325 * brothLevel(c) - 0.017 * ladled)
export const eggStage = (c) => Math.floor(clamp((c.eggPeak - 31) / 40, 0, 1) * 9)
export const fishStage = (c) => (c.peak >= 63 ? 2 : c.peak >= 44 ? 1 : 0)
const targets = [20, 111, 161, 218]
const approach = (x, y, t, seconds) => y + (x - y) * Math.exp(-t / seconds)
const excess = (value, start, range) => clamp((value - start) / range, 0, 1)
function scorch(c, amount, cause, smokes = true) {
  if (amount <= 0) return
  if (!ruined(c)) c.damage = cause
  c.burn = Math.min(100, c.burn + amount)
  if (smokes) c.smoke = Math.min(1, c.smoke + amount * 0.14)
}
function butter(c, t, steak) {
  const pan = c.degrees.pan
  c.foam = clamp(c.foam + (Math.max(0, pan - 36) * t) / (steak ? 1750 : 2700), 0, 1)
  if (pan <= 99) return
  c.hotButter += t
  // Sustained heat boils away the water in butter. The remaining milk
  // solids brown faster in a hot skillet than in a gentle one.
  const rate = excess(pan, 147, 50) * 0.85 + excess(c.hotButter, steak ? 1050 : 280, 170) * 0.19
  scorch(c, t * rate, 'Butter')
  if (pan > 146) c.hotSeconds += t
}
function oil(c, t, temp, highHeat) {
  if (temp < (highHeat ? 211 : 175)) return
  c.hotOil += t
  scorch(c, t * excess(c.hotOil, highHeat ? 110 : 35, 65) * 0.47, 'Oil')
}
function cookEggs(g, c, t) {
  if (g.loc('eggs') !== 'pan') {
    if (g.loc('butter') === 'pan') butter(c, t, false)
    return
  }
  if (c.plate.main || g.load.spatula === 'scramble') {
    c.egg = approach(c.egg, 20, t, 540)
    return
  }
  const pan = c.degrees.pan
  // A sweep brings cooler liquid to the pan floor. Missed sweeps leave
  // a layer of set egg sitting against the metal.
  if (pan > 75 && c.egg > 22) c.sinceFold += t
  c.foldDelay = Math.max(0, c.foldDelay - t)
  const sticking = excess(c.sinceFold, 66, 60)
  c.egg = approach(c.egg, Math.min(102, pan), t, (pan > c.egg ? 168 : 340) * (1 + sticking * 0.16))
  c.eggPeak = Math.max(c.eggPeak, c.egg)
  if (c.heat.left > 1) c.hotSeconds += t
  const hot = excess(pan, 88, 21)
  if (!hot) return
  c.dry += t * hot * excess(c.egg, 77, 12)
  const rate = 0.26 * excess(c.egg, 86, 9) + 0.21 * sticking + 0.98 * excess(pan, 139, 60)
  scorch(c, t * hot * rate, sticking > 0.5 ? 'Stuck eggs' : 'Eggs')
}
function cookSoup(g, c, t) {
  if (c.plate.soup === 2) return
  const pot = c.degrees.pot
  if (g.loc('onion') !== 'pot') {
    if (c.oil) oil(c, t, pot, false)
    return
  }
  const garlic = g.loc('garlic') === 'pot',
    tomato = g.loc('tomato') === 'pot'
  const hot = excess(pot, 91, 32)
  if (c.stock) {
    if (pot >= 99.4) c.boiled = true
    if (c.boiled && pot >= 86 && pot <= 98.9 && c.heat.right === 1) c.simmer += t
    if (c.boiled && c.heat.right > 1 && pot >= 98.9) c.hotSeconds += t
    // Remaining broth fraction. Boiling carries away water much faster
    // than a gentle simmer. The pot bottom heats above boiling when dry.
    if (pot > 78) {
      const rate = [0.000055, 0.00018, 0.00042, 0.00096][c.heat.right]
      c.liquid = Math.max(0, c.liquid - t * rate * excess(pot, 78, 15))
      if (c.boiled) c.unstirred += t
      if (c.liquid <= 0.2) scorch(c, t * excess(pot, 94, 14) * 0.6, 'Boiled dry')
      else if (c.unstirred > 410 && pot > 90)
        scorch(c, t * 0.055 * excess(c.unstirred, 410, 105), 'Stuck soup', false)
    }
    return
  }
  const f = clamp((pot - 56) / 62, 0, 1.08)
  if (tomato) c.tomato += t * f
  else if (garlic) c.garlic += t * f
  else c.onion += t * f
  if (!hot) return
  c.unstirred += t * hot
  if (tomato) {
    c.drying += t * hot * (1 + excess(pot, 165, 45) * 2.5)
    const rate = 0.36 * excess(c.drying, 385, 120) + 0.2 * excess(c.unstirred, 235, 160)
    scorch(c, t * hot * rate, 'Tomatoes')
  } else {
    const rate = 0.64 * excess(pot, 174, 46) + 0.18 * excess(c.unstirred, 175, 125)
    const over = garlic ? 0.48 * excess(c.garlic, 115, 65) : 0.29 * excess(c.onion, 421, 150)
    scorch(c, t * hot * (rate + over), garlic ? 'Garlic' : 'Onion')
  }
}
function offHeat(c, t) {
  // Stored surface heat moves into the center after removal, then both
  // cool. Peak doneness stays recorded even once the serving has cooled.
  const next = c.carry * Math.exp(-t / 81)
  c.core = approach(c.core, 20, t, 2200) + c.carry - next
  c.carry = next
}
function cookSteak(g, c, t) {
  const pan = c.degrees.pan
  if (g.loc('steak') !== 'pan') {
    if (c.oil) oil(c, t, pan, true)
    return
  }
  if (c.plate.main || g.load.tongs === 'steak') {
    if (c.plate.main) c.rest += t
    offHeat(c, t)
    return
  }
  c.panned += t
  const contact = clamp((pan - 119) / 78, 0, 1.42)
  c.sear[c.face] += contact * t
  const target = pan * 0.55 + 14
  const heating = target > c.core
  c.core = approach(c.core, Math.min(106, target), t, heating ? (c.basting ? 486 : 622) : 1540)
  c.carry = clamp((pan - c.core) * 0.071, 0, 5)
  c.basting = Math.max(0, c.basting - t)
  if (g.loc('butter') === 'pan') butter(c, t, true)
  const spot = t * contact * 0.57 * excess(c.sear[c.face], 185, 85)
  c.char[c.face] += spot
  scorch(c, spot, 'Steak crust')
  const dry = t * excess(pan, 88, 23) * excess(c.core, 71, 6)
  c.dry += dry
  scorch(c, dryDamage(dry), 'Dry steak', false)
}
function cookFish(g, c, t) {
  if (c.plate.main || g.load.spatula === 'salmon' || g.loc('sheet') !== 'oven') {
    if (c.roast) offHeat(c, t)
    return
  }
  const heat = c.degrees.oven
  if (heat > 60) c.roast += t
  c.core = approach(c.core, Math.min(heat, 225), t, heat > c.core ? 2020 : 2300)
  c.carry = clamp((heat - c.core) * 0.027, 0, 4) * excess(c.roast, 15, 280)
  if (heat < 85) return
  const dry = excess(heat, 85, 90) * excess(c.core, 70, 11)
  c.dry += dry * t
  scorch(c, t * dry * 0.175, 'Dry salmon', false)
  scorch(c, t * excess(heat, 146, 55) * excess(c.roast, 1050, 330) * 0.46, 'Roast')
}

// All heat transfer uses the kitchen clock. Camera and hand trajectories
// always use real seconds. Each step is at most 600 ms of kitchen time.
export function cookStep(g, t) {
  const c = g.cook,
    { heat, degrees: d } = c
  const ovenOn = OVEN_SETTINGS[c.dial]
  const ovenTarget = g.open.oven ? 20 : ovenOn || 20
  d.walls = approach(d.walls, d.oven, t, g.open.oven ? 315 : 96)
  const baking = g.loc('sheet') === 'oven'
  d.sheet = approach(d.sheet, baking ? d.oven : 20, t, baking ? 42 : 172)
  d.oven = approach(d.oven, ovenTarget, t, g.open.oven ? 164 : ovenOn ? 124 : 458)
  if (Math.abs(ovenTarget - d.oven) < 2) d.oven = ovenTarget
  const panTarget = targets[heat.left]
  d.pan = approach(
    d.pan,
    panTarget,
    t,
    panTarget > d.pan ? 36 : heat.left ? 56 : g.loc('pan') === 'home' ? 51 : 38,
  )
  const watery = c.liquid > 0.06
  const potTarget = watery ? [20, 94, 99, 102][heat.right] : targets[heat.right]
  const tau =
    potTarget > d.pot
      ? watery
        ? 42
        : 32
      : watery
        ? heat.right
          ? 290
          : g.loc('pot') === 'home'
            ? 275
            : 234
        : heat.right
          ? 60
          : g.loc('pot') === 'home'
            ? 54
            : 40
  d.pot = Math.min(watery ? 100 : 230, approach(d.pot, potTarget, t, tau))
  c.smoke *= Math.exp(-t / 25)
  if (g.id === 'eggs') cookEggs(g, c, t)
  if (g.id === 'soup') cookSoup(g, c, t)
  if (g.id === 'steak') cookSteak(g, c, t)
  if (g.id === 'salmon') cookFish(g, c, t)
  c.peak = Math.max(c.peak, c.core)
}

// Warnings describe the action that will stop further damage. Off heat,
// a cool pan does not sound an alarm just because its contents are dark.
export function heatAlert(g) {
  const c = g.cook,
    { heat, degrees: d } = c
  let danger = 0,
    alert = ''
  const warn = (message, level = 1) => {
    alert = message
    danger = level
  }
  if (ruined(c)) warn(c.damage + ' · Batch ruined', 3)
  else if (g.id === 'soup') {
    if (needsBroth(c) && heat.right) warn('Almost dry · Turn off the heat', 2)
    else if (c.boiled && heat.right > 1) warn('Rolling boil · Turn to low', c.hotSeconds > 40 ? 2 : 1)
    else if (c.stock && heat.right && c.unstirred > 340) warn('Sticking · Scrape the bottom', 2)
    else if (c.stock && c.simmer >= 720 && heat.right) warn('Simmer complete · Turn off the heat')
    else if (!c.stock && d.pot > 174 && heat.right > 2 && c.oil) warn('Too hot · Turn down the burner', 2)
    else if (!c.stock && heat.right) {
      if (g.loc('tomato') === 'pot' && c.drying >= 315) warn('Juices reducing · Add stock', 2)
      else if (g.loc('tomato') === 'pot' && c.unstirred > 182) warn('Tomatoes sticking · Stir now', 2)
      else if (g.loc('tomato') !== 'pot' && g.loc('garlic') === 'pot' && c.garlic >= 30)
        warn(
          garlicReady(c) ? 'Garlic fragrant · Add tomatoes' : 'Garlic fragrant · Stir now',
          c.garlic >= 79 ? 2 : 1,
        )
      else if (c.unstirred > 155 && g.loc('garlic') !== 'pot') warn('Onions sticking · Stir now', 2)
    }
  } else if (g.id === 'eggs' && heat.left && !c.plate.main && !g.load.spatula) {
    if (g.loc('eggs') === 'pan') {
      if (c.eggPeak >= SET) warn('Eggs set · Turn off the heat', c.egg > 80 ? 2 : 1)
      else if (heat.left > 1) warn('Too hot · Turn to low', 2)
      else if (c.sinceFold > 44) warn('Curds sticking · Fold now', 2)
    } else if (g.loc('butter') === 'pan') {
      if (coolButter(c)) warn('Butter browning · Turn off the heat', 2)
      else if (c.hotButter > 230) warn('Butter foaming · Add eggs soon', 2)
    }
  } else if (g.id === 'steak' && !c.plate.main && !g.load.tongs) {
    if (g.loc('steak') === 'pan') {
      if (c.core >= READY && heat.left && c.bastes >= 3)
        warn(c.check >= READY ? 'Checked · Turn off the heat' : 'Check the center now', c.core > 68 ? 2 : 1)
      else if (heat.left > 1 && Math.min(...c.sear) >= 78)
        warn('Crust ready · Turn to low', c.sear[c.face] > 142 ? 2 : 1)
      else if (c.sear[c.face] >= 78 && heat.left > 1)
        warn('Crust ready · Flip now', c.sear[c.face] > 142 ? 2 : 1)
    } else if (coolOil(c) && heat.left > 2) warn('Oil smoking · Lower the heat', 2)
  } else if (g.id === 'salmon' && g.loc('sheet') === 'oven' && c.core >= READY)
    warn('Time to check · Use the mitt', c.core > 68 ? 2 : 1)
  if (c.smoke > 0.15 && !ruined(c) && danger < 2) {
    const activeHeat = g.id === 'soup' ? heat.right : g.id === 'salmon' ? c.dial : heat.left
    if (!activeHeat || (c.damage === 'Oil' && heat.left < 3)) warn(c.damage + ' · Cooling down', 1)
    else warn(c.damage + ' scorching · Remove from heat', 2)
  }
  if (alert && (danger > c.danger || c.alert !== alert)) {
    g.emit(danger > 1 ? 'warn' : 'ready')
    if (danger >= 2) g.hurry = false
  }
  c.danger = danger
  c.alert = alert
}

export function cookingStatus(g) {
  const c = g.cook
  if (c.alert) return c.alert
  if (c.burn >= 5)
    return c.damage + (c.burn >= 57 ? ' · Heavily scorched' : c.burn >= 24 ? ' · Scorched' : ' · Overdone')
  if (g.id === 'eggs' && g.loc('eggs') === 'pan')
    return c.eggPeak >= SET ? 'Set · no liquid' : c.eggPeak > 49 ? 'Soft curds' : 'Liquid eggs'
  if (g.id === 'soup' && g.loc('onion') === 'pot') {
    if (c.simmer >= 720 && !c.heat.right) return c.finish ? 'Ready to serve' : 'Off heat'
    if (c.stock > 0)
      return (
        (c.degrees.pot >= 99.4 ? 'Boiling' : c.degrees.pot >= 86 ? 'Simmering' : 'Warming') +
        ' · ' +
        Math.round(c.liquid * 100) +
        '% broth'
      )
    return g.loc('tomato') === 'pot'
      ? 'Softening tomatoes'
      : g.loc('garlic') === 'pot'
        ? 'Garlic sizzling'
        : c.onion >= 240
          ? 'Translucent onion'
          : 'Sweating onion'
  }
  if (g.id === 'steak' && g.loc('steak') === 'pan')
    return c.sear[c.face] >= 185 ? 'Dark crust' : c.sear[c.face] >= 78 ? 'Brown crust' : 'Searing'
  if (g.id === 'salmon' && g.loc('sheet') === 'oven') return c.peak >= 60 ? 'Opaque flesh' : 'Baking'
  return ''
}
