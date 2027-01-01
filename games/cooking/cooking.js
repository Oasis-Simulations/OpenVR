import { OVEN_SETTINGS } from './recipes.js'
import { clamp } from './layout.js'
import { holdingStep, READY, SET } from './holding.js'

// Effective heat capacities in J/K. Recipe grams × approximate specific
// heat in J/(g K), including a thin layer on each face of the two proteins.
// The contact rates below are tuned for these portions and this cookware.
const PAN = 560
const SHEET = 360
const POT = 480
const VAPORIZATION = 2256 // J per gram of water at the boil
const ONION = POT + 60 * 3.8
const BASE = ONION + 320 * 3.9
const SOUP = BASE + 250 * 4.18
const BROTH_HEAT = 550 * VAPORIZATION // stock plus juices, per full pot
const burnerWatts = [0, 480, 810, 1480]
const sauteTargets = [20, 102, 127, 196]
const reduction = [0.12, 0.35, 1, 3.6]
const EGGS = 150 * 3.5
const EGG_LAYER = EGGS * 0.09
const SCRAMBLE_BUTTER = 14
const BASTING_BUTTER = 28
const BUTTER_HEAT = 2.4
const STEAK = { total: 340 * 3.3, face: 80, conduction: 0.72 }
const SALMON = { total: 170 * 3.5, face: 46, conduction: 0.72 }

export function newCook() {
  return {
    heat: { left: 0, right: 0 },
    degrees: { pan: 20, pot: 20, oven: 20, walls: 20, sheet: 20 },
    dial: 0,
    foam: 0,
    butterTemp: 6,
    butterWater: null,
    egg: 6,
    eggFloor: 6,
    eggPeak: 6,
    folds: 0,
    mixedFolds: 0,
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
    ladleTemp: null,
    residueBurn: 0,
    potLoad: POT,
    unstirred: 0,
    drying: 0,
    face: 0,
    sear: [0, 0],
    bastes: 0,
    core: 5,
    surface: [5, 5],
    surfacePeak: 5,
    surfaceWater: [1.5, 1.5],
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
    exposure: 0,
    holding: 0,
    servingTemp: 20,
    expired: false,
    smoke: 0,
    damage: '',
    alert: '',
    danger: 0,
    hotSeconds: 0,
  }
}
export { READY, SET }
// Guidance, physical actions and alerts share these gates. A hot pan
// takes time to cool, and badly drying aromatics may need liquid early.
export const coolButter = (c) => c.degrees.pan > (c.heat.left ? 133 : 118)
export const coolOil = (c) => c.hotOil > 80 && c.degrees.pan >= 205
export const garlicReady = (c) => c.garlic >= 30 && (c.aromatics > 0 || c.garlic >= 79)
export const stockReady = (c) => c.drying >= 315 || (c.tomato >= 180 && c.baseStirs >= 2)
export const FOLDS = [19, 28, 37, 47, 57]
export const LADLE = 0.13
// Total volume includes food already in the bowl or ladle. Those portions
// no longer gain energy from the pot, or lose water to the burner.
const detached = (c) => LADLE * (c.plate.soup + Number(c.ladleTemp !== null))
export const brothInPot = (c) => Math.max(0, c.liquid - detached(c))
export const searTarget = (c) => (c.hotOil > 80 && c.heat.left === 2 ? 160 : 181)
export function returnLadle(c) {
  if (c.ladleTemp === null) return
  c.degrees.pot += ((c.ladleTemp - c.degrees.pot) * LADLE) / (0.3 + brothInPot(c) + LADLE)
  c.ladleTemp = null
}
// Leave enough broth for the remaining simmer, or for both ladles
// once the pot has come off the heat.
export const needsBroth = (c) =>
  c.stock > 0 && c.plate.soup < 2 && c.liquid < (c.simmer < 720 ? 0.4 : 2 * LADLE)
// A brief opening releases hot air much faster than it cools the walls.
export const canLoadOven = (c) => c.dial === 3 && (c.degrees.oven >= 170 || c.degrees.walls >= 154)
// Residual heat still scorches a dark face after the dial goes down.
export const protectCrust = (c) => Math.min(...c.sear) >= 78 && c.sear[c.face] > 185 && c.degrees.pan > 147
export const scrapeSoup = (c) => c.boiled && c.simmer < 720 && c.unstirred > 340 && c.degrees.pot > 65
export const canLiftSteak = (c) =>
  c.check >= READY && (c.bastes >= 3 || c.peak >= 68) && Math.min(...c.sear) >= 78 && !c.heat.left
export const ruined = (c) => c.burn >= 100 || c.expired === true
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
export const eggStage = (c) =>
  Math.max(Number(c.surfacePeak >= 65), Math.floor(clamp((c.eggPeak - 31) / (SET - 31), 0, 1) * 9))
export const fishStage = (c) => (c.peak >= READY ? 2 : c.surfacePeak >= 58 || c.peak >= 44 ? 1 : 0)
const targets = [20, 111, 161, 218]
const approach = (x, y, t, seconds) => y + (x - y) * Math.exp(-t / seconds)
const excess = (value, start, range) => clamp((value - start) / range, 0, 1)

// Joules flowing from a to b over t seconds. Solve the two-body exchange
// exactly so the same heat leaves one body and enters the other, even for
// a cold portion hitting hot metal during accelerated time.
function exchange(a, b, capacityA, capacityB, conductance, t) {
  const inverse = 1 / capacityA + 1 / capacityB
  return ((a - b) * -Math.expm1(-conductance * inverse * t)) / inverse
}

const evaporated = (temp, capacity, grams) =>
  Math.min(grams, (Math.max(0, temp - 100) * capacity) / VAPORIZATION)

function scorch(c, amount, cause, smokes = true) {
  if (amount <= 0) return
  if (!ruined(c)) c.damage = cause
  c.burn = Math.min(100, c.burn + amount)
  if (smokes) c.smoke = Math.min(1, c.smoke + amount * 0.14)
}
function butter(c, t, steak) {
  const grams = steak ? BASTING_BUTTER : SCRAMBLE_BUTTER
  const capacity = grams * BUTTER_HEAT
  const heat = exchange(c.degrees.pan, c.butterTemp, PAN, capacity, 7, t)
  c.degrees.pan -= heat / PAN
  c.butterTemp += heat / capacity
  // Butter is about 16% water. As it foams, steam takes up heat that
  // would otherwise raise the milk solids to browning temperature.
  c.butterWater ??= grams * 0.16
  const steam = evaporated(c.butterTemp, capacity, c.butterWater)
  c.butterWater -= steam
  c.butterTemp -= (steam * VAPORIZATION) / capacity
  const temp = c.butterTemp
  const melted = 0.7 * excess(temp, 30, 18)
  // A brief dip while basting keeps the butter usable. After cooling
  // completely it has to melt and heat up again before pouring or basting.
  c.foam = temp < 80 ? melted : Math.max(c.foam, melted + 0.3 * excess(temp, 80, 17))
  if (temp <= 99) return
  c.hotButter += t
  if (c.butterWater > 0) return
  const rate = excess(temp, 147, 50) * 0.85 + excess(c.hotButter, steak ? 1050 : 280, 170) * 0.19
  scorch(c, t * rate, 'Butter')
  if (temp > 146) c.hotSeconds += t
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
    c.eggFloor = c.egg
    return
  }
  // Only an accepted fold mixes the hot layer into the cooler liquid.
  // A fresh layer then has to warm up before another fold can help.
  if (c.mixedFolds !== c.folds) {
    c.egg += ((c.eggFloor - c.egg) * EGG_LAYER) / EGGS
    c.eggFloor = c.egg
    c.mixedFolds = c.folds
  }
  const input = exchange(c.degrees.pan, c.eggFloor, PAN, EGG_LAYER, 14, t)
  c.degrees.pan -= input / PAN
  const pan = c.degrees.pan
  if (pan > 75 && c.egg > 22) c.sinceFold += t
  c.foldDelay = Math.max(0, c.foldDelay - t)
  const sticking = excess(c.sinceFold, 66, 60)
  // Moist curds lose excess heat as steam. A stuck layer dries out and
  // heats beyond boiling while the bulk can still be runny.
  c.eggFloor = Math.min(100 + 40 * sticking, c.eggFloor + input / EGG_LAYER)
  const bulk = EGGS - EGG_LAYER
  const mixed = exchange(c.eggFloor, c.egg, EGG_LAYER, bulk, 3.5 - 0.25 * sticking, t)
  c.eggFloor -= mixed / EGG_LAYER
  c.egg = Math.min(100, c.egg + mixed / bulk)
  c.surfacePeak = Math.max(c.surfacePeak, c.eggFloor)
  c.eggPeak = Math.max(c.eggPeak, c.egg)
  if (c.heat.left > 1) c.hotSeconds += t
  const hot = excess(c.eggFloor, 80, 19)
  if (!hot) return
  c.dry += t * hot * excess(c.egg, 77, 12)
  const rate = 0.26 * excess(c.egg, 86, 9) + 0.21 * sticking + 0.98 * excess(pan, 139, 60)
  scorch(c, t * hot * rate, sticking > 0.5 ? 'Stuck eggs' : 'Eggs')
}
function heatBroth(c, t, front) {
  // Liquid volume is relative to one recipe. The pot and solids keep
  // their heat capacity even as the water boils away or gets topped up.
  const capacity = (SOUP * (0.3 + brothInPot(c))) / 1.3
  const pot = c.degrees.pot
  const loss = (pot - 20) * (front ? 3.6 : 4.8)
  const steam = 0.00017 * excess(pot, 60, 34) + 0.00016 * excess(pot, 94, 6)
  const energy = (burnerWatts[c.heat.right] - loss - steam * BROTH_HEAT) * t
  const next = pot + energy / capacity
  // Once boiling, additional input goes into vaporizing water. The
  // exposed metal can rise above 100°C only when the broth has gone.
  c.degrees.pot = Math.min(100, next)
  const boil = (Math.max(0, next - 100) * capacity) / BROTH_HEAT
  c.liquid = Math.max(detached(c), c.liquid - steam * t - boil)
}

// Mix room-temperature produce or stock into the pot exactly once, at
// contact. The change depends on the heat stored in the pot and its food.
export function mixPot(c, ingredient) {
  const load = ingredient === 'onion' ? ONION : ingredient === 'tomato' ? BASE : SOUP
  if (load <= c.potLoad) return
  // The normal softening period is included in the recipe yield. Further
  // reduction removes water from the hot base before cold stock is added.
  const lost = ingredient === 'stock' ? 270 * excess(c.drying, 190, 360) : 0
  if (ingredient === 'stock') c.liquid = 1 - lost / 550
  const capacity = lost * 4.18
  c.degrees.pot = 20 + ((c.degrees.pot - 20) * (c.potLoad - capacity)) / (load - capacity)
  c.potLoad = load
}

function heatPot(g, c, t) {
  const front = g.loc('pot') === 'home'
  const right = c.heat.right
  const tomato = g.id === 'soup' && g.loc('tomato') === 'pot'
  const onion = g.id === 'soup' && g.loc('onion') === 'pot'
  const load = c.stock ? SOUP : tomato ? BASE : onion ? ONION : POT
  if (load === ONION) mixPot(c, 'onion')
  // An existing broth, including a topped-up soup, is already mixed.
  c.potLoad = load
  if (brothInPot(c) > 0) heatBroth(c, t, front)
  else {
    const target = (onion && !tomato ? sauteTargets : targets)[right]
    const seconds = target > c.degrees.pot ? 32 : right ? 60 : front ? 54 : 40
    const mass = c.stock ? POT : load
    c.degrees.pot = approach(c.degrees.pot, target, t, (seconds * mass) / POT)
    if (tomato && !c.stock) {
      // Juicy chunks hold the base near boiling until the liquid reduces.
      const ceiling = 100 + 118 * excess(c.drying, 385, 120)
      c.degrees.pot = Math.min(ceiling, c.degrees.pot)
    }
  }
}

function cookSoup(g, c, t) {
  const pot = c.degrees.pot
  if (c.ladleTemp !== null) c.ladleTemp = approach(c.ladleTemp, 20, t, 320)
  if (c.plate.soup === 2) {
    // Heating the residue can ruin the pot, never a bowl on the pass.
    if (brothInPot(c) < 0.02 && pot > 100) {
      const burned = t * excess(pot, 100, 65)
      c.residueBurn = Math.min(100, c.residueBurn + burned)
      c.smoke = Math.min(1, c.smoke + burned * 0.08)
    }
    return
  }
  if (g.loc('onion') !== 'pot') {
    if (c.oil) oil(c, t, pot, false)
    return
  }
  const garlic = g.loc('garlic') === 'pot',
    tomato = g.loc('tomato') === 'pot'
  if (c.stock) {
    if (c.liquid && pot >= 99.4) c.boiled = true
    if (c.liquid && c.boiled && pot >= 86 && pot <= 98.9 && c.heat.right === 1) c.simmer += t
    if (c.boiled && c.heat.right > 1 && pot >= 98.9) c.hotSeconds += t
    if (pot > 78) {
      if (c.boiled) c.unstirred += t
      if (brothInPot(c) <= 0.2) scorch(c, t * excess(pot, 94, 14) * 0.6, 'Boiled dry')
      else if (c.unstirred > 410 && pot > 90)
        scorch(c, t * 0.055 * excess(c.unstirred, 410, 105), 'Stuck soup', false)
    }
    return
  }
  const hot = tomato ? excess(pot, 78, 20) : excess(pot, 91, 32)
  const f = clamp((pot - 56) / (tomato ? 40 : 62), 0, 1.08)
  if (tomato) c.tomato += t * f
  else if (garlic) c.garlic += t * f
  else c.onion += t * f
  if (!hot) return
  c.unstirred += t * hot
  if (tomato) {
    c.drying += t * hot * reduction[c.heat.right]
    const rate = 0.36 * excess(c.drying, 385, 120) + 0.2 * excess(c.unstirred, 235, 160)
    scorch(c, t * hot * rate, 'Tomatoes')
  } else {
    const rate = 0.64 * excess(pot, 174, 46) + 0.18 * excess(c.unstirred, 175, 125)
    const over = garlic ? 0.48 * excess(c.garlic, 115, 65) : 0.29 * excess(c.onion, 421, 150)
    scorch(c, t * hot * (rate + over), garlic ? 'Garlic' : 'Onion')
  }
}
function conduct(c, t, food) {
  // Both faces exchange heat with the same center, including after the
  // food is lifted. A cold plate or a cooling face can draw heat back out.
  const center = food.total - 2 * food.face
  let inward = 0
  for (let i = 0; i < 2; i++) {
    const heat = exchange(c.surface[i], c.core, food.face, center, food.conduction, t)
    c.surface[i] -= heat / food.face
    inward += heat
  }
  c.core = Math.min(100, c.core + inward / center)
  c.surfacePeak = Math.max(c.surfacePeak, c.surface[0], c.surface[1])
  // Potential rise if all stored heat equalized without further losses.
  // Only an actual center reading can satisfy the probe gate.
  const gradient = c.surface[0] + c.surface[1] - 2 * c.core
  c.carry = Math.max(0, (gradient * food.face) / food.total)
}
function temper(c, t, food, refrigerated) {
  const air = refrigerated ? 5 : 20
  if (c.core === air && c.surface[0] === air && c.surface[1] === air) return
  for (let i = 0; i < 2; i++) c.surface[i] = approach(c.surface[i], air, t, 255)
  conduct(c, t, food)
}
function cookSteak(g, c, t) {
  if (g.loc('steak') !== 'pan') {
    temper(c, t, STEAK, g.loc('steak') === 'home')
    if (c.oil) oil(c, t, c.degrees.pan, true)
    return
  }
  if (c.plate.main || g.load.tongs === 'steak') {
    if (c.plate.main) c.rest += t
    for (let i = 0; i < 2; i++) c.surface[i] = approach(c.surface[i], 20, t, 260)
    conduct(c, t, STEAK)
    return
  }
  c.panned += t
  if (g.loc('butter') === 'pan') butter(c, t, true)
  const bottom = c.face,
    top = 1 - bottom
  const input = exchange(c.degrees.pan, c.surface[bottom], PAN, STEAK.face, 26, t)
  c.degrees.pan -= input / PAN
  c.surface[bottom] += input / STEAK.face
  // Even a blotted steak releases some moisture. Each face must first
  // spend energy driving it off before the contact patch can brown.
  const water = evaporated(c.surface[bottom], STEAK.face, c.surfaceWater[bottom])
  c.surfaceWater[bottom] -= water
  c.surface[bottom] -= (water * VAPORIZATION) / STEAK.face
  // The exposed face sits in rising warm air above the skillet.
  c.surface[top] = approach(c.surface[top], (20 + c.degrees.pan) / 2, t, 195)
  if (c.basting > 0) {
    const capacity = BASTING_BUTTER * BUTTER_HEAT
    const heat = exchange(c.butterTemp, c.surface[top], capacity, STEAK.face, 4, Math.min(t, c.basting))
    c.butterTemp -= heat / capacity
    c.surface[top] += heat / STEAK.face
    c.basting = Math.max(0, c.basting - t)
  }
  conduct(c, t, STEAK)
  const contact = clamp((c.surface[bottom] - 130) / 55, 0, 1.42)
  c.sear[bottom] += contact * t
  const spot = t * contact * 0.57 * excess(c.sear[bottom], 185, 85)
  c.char[bottom] += spot
  scorch(c, spot, 'Steak crust')
  const dry = t * excess(c.surface[bottom], 88, 18) * excess(c.core, 71, 6)
  c.dry += dry
  scorch(c, dryDamage(dry), 'Dry steak', false)
}
function cookFish(g, c, t) {
  const onTray = !c.plate.main && g.load.spatula !== 'salmon'
  const baking = onTray && g.loc('sheet') === 'oven'
  if (!baking && !c.roast && g.loc('salmon') !== 'sheet')
    return temper(c, t, SALMON, g.loc('salmon') === 'home')
  const d = c.degrees
  const heat = baking ? 0.7 * d.oven + 0.3 * d.walls : 20
  if (baking && d.oven > 60) c.roast += t
  // The lined tray heats the skin, even on the counter after extraction.
  // The top is exposed to the oven air and walls, then to room air.
  if (onTray) {
    const input = exchange(d.sheet, c.surface[0], SHEET, SALMON.face, 0.22, t)
    d.sheet -= input / SHEET
    c.surface[0] += input / SALMON.face
  } else c.surface[0] = approach(c.surface[0], 20, t, 170)
  c.surface[1] = approach(c.surface[1], heat, t, baking ? SALMON.face / 0.195 : 170)
  for (let i = 0; i < 2; i++) c.surface[i] = Math.min(100, c.surface[i])
  conduct(c, t, SALMON)
  if (!baking || heat < 85) return
  const dry = excess(heat, 85, 90) * excess(c.core, 70, 11)
  c.dry += dry * t
  scorch(c, t * dry * 0.175, 'Dry salmon', false)
  scorch(c, t * excess(heat, 146, 55) * excess(c.dry, 155, 220) * 0.46, 'Roast')
}

// In guided mode a player can step away from the clock to use a tool.
// Slow the shared clock in short windows where a few seconds of real
// reach time would otherwise stand for a minute beside a hot pan.
export function handsBusy(g) {
  const c = g.cook
  if (ruined(c) || c.plate.main || c.plate.soup === 2) return false
  if (g.id === 'eggs') {
    if (g.loc('eggs') === 'pan') return !g.load.spatula && c.heat.left <= 1
    return c.foam >= 1 && c.heat.left === 1
  }
  if (g.id === 'soup' && c.simmer >= 720) return true
  if (g.id === 'soup' && c.heat.right) {
    if (!c.stock)
      return (
        g.loc('onion') === 'pot' &&
        (c.stirs < 3 || c.onion >= 240) &&
        (g.loc('tomato') !== 'pot' || c.tomato >= 180)
      )
    return (c.boiled && c.heat.right > 1) || scrapeSoup(c) || needsBroth(c)
  }
  if (g.id === 'steak' && g.loc('steak') !== 'home') {
    if (g.loc('steak') !== 'pan') return !!c.oil && c.degrees.pan >= searTarget(c)
    if (g.load.tongs) return false
    return (
      c.sear[c.face] >= 78 && (Math.min(...c.sear) < 78 || c.heat.left > 1 || c.bastes < 3 || c.core >= 60)
    )
  }
  if (g.id === 'salmon') return g.open.oven || (g.loc('sheet') === 'oven' && c.core >= 60)
  return false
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
  const tray = d.sheet
  d.sheet = approach(tray, baking ? 0.7 * d.oven + 0.3 * d.walls : 20, t, baking ? 42 : 172)
  if (baking) d.oven -= (d.sheet - tray) * 0.08
  d.oven = approach(d.oven, ovenTarget, t, g.open.oven ? 164 : ovenOn ? 124 : 458)
  if (!baking && Math.abs(ovenTarget - d.oven) < 2) d.oven = ovenTarget
  const panTarget = targets[heat.left]
  d.pan = approach(
    d.pan,
    panTarget,
    t,
    panTarget > d.pan ? 36 : heat.left ? 56 : g.loc('pan') === 'home' ? 51 : 38,
  )
  heatPot(g, c, t)
  c.smoke *= Math.exp(-t / 25)
  if (g.id === 'eggs') cookEggs(g, c, t)
  if (g.id === 'soup') cookSoup(g, c, t)
  if (g.id === 'steak') cookSteak(g, c, t)
  if (g.id === 'salmon') cookFish(g, c, t)
  c.peak = Math.max(c.peak, c.core)
  holdingStep(g, t)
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
    if (c.plate.soup === 2 && heat.right)
      warn(brothInPot(c) <= 0.2 ? 'Pot almost dry · Turn off the heat' : 'Bowl served · Turn off the heat', 2)
    else if (needsBroth(c) && heat.right) warn('Almost dry · Turn off the heat', 2)
    else if (c.boiled && heat.right > 1 && d.pot >= 98.9)
      warn('Rolling boil · Turn to low', c.hotSeconds > 40 ? 2 : 1)
    else if (c.stock && heat.right && scrapeSoup(c)) warn('Sticking · Scrape the bottom', 2)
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
      else if (c.sinceFold > (c.folds < FOLDS.length ? 44 : 66)) warn('Curds sticking · Fold now', 2)
    } else if (g.loc('butter') === 'pan') {
      if (coolButter(c))
        warn(
          c.butterTemp >= 147 ? 'Butter browning · Turn off the heat' : 'Pan too hot · Turn off the heat',
          2,
        )
      else if (c.hotButter > 230 && c.foam === 1) warn('Butter hot · Add eggs soon', 2)
    }
  } else if (g.id === 'steak' && !c.plate.main && !g.load.tongs) {
    if (g.loc('steak') === 'pan') {
      if (protectCrust(c) && heat.left) warn('Crust scorching · Turn off the heat', 2)
      else if (c.core >= READY && heat.left && c.bastes >= 3) {
        const probe = g.probeDirty ? 'Wash probe · Check again' : 'Check the center now'
        warn(c.check >= READY ? 'Checked · Turn off the heat' : probe, c.core > 68 ? 2 : 1)
      } else if (c.core >= READY && heat.left && c.bastes < 3 && Math.min(...c.sear) >= 78) {
        warn(
          c.peak >= 68
            ? 'Steak drying · Turn off the heat'
            : heat.left > 1
              ? 'Crust ready · Turn to low'
              : 'Center hot · Finish basting now',
          2,
        )
      } else if (heat.left > 1 && Math.min(...c.sear) >= 78)
        warn('Crust ready · Turn to low', c.sear[c.face] > 142 ? 2 : 1)
      else if (c.sear[c.face] >= 78 && heat.left > 1) {
        const dirty = c.peak >= READY && g.tongsDirty
        warn(dirty ? 'Wash tongs before flipping' : 'Crust ready · Flip now', c.sear[c.face] > 142 ? 2 : 1)
      }
    } else if (coolOil(c) && heat.left > 2) warn('Oil smoking · Lower the heat', 2)
  } else if (g.id === 'salmon' && g.loc('sheet') === 'oven' && c.core >= READY)
    warn('Time to check · Use the mitt', c.core > 68 ? 2 : 1)
  if (c.smoke > 0.15 && !ruined(c) && danger < 2 && c.plate.soup < 2) {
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

function butterStatus(c) {
  if (c.foam < 1) return c.butterTemp < 48 ? 'Melting butter' : 'Warming butter'
  return c.butterWater === 0 ? 'Hot butter' : 'Butter foaming'
}

export function cookingStatus(g) {
  const c = g.cook
  if (c.alert) return c.alert
  if (c.burn >= 5)
    return c.damage + (c.burn >= 57 ? ' · Heavily scorched' : c.burn >= 24 ? ' · Scorched' : ' · Overdone')
  if (g.id === 'eggs') {
    if (g.loc('eggs') === 'pan') {
      if (c.eggPeak >= SET) return 'Set · no liquid'
      if (c.eggPeak >= FOLDS[c.folds] && !c.foldDelay && c.degrees.pan > 65) return 'Sweep and fold'
      if (c.eggPeak > 49) return 'Soft curds'
      return c.surfacePeak >= 65 ? 'Edges setting' : 'Liquid eggs'
    }
    if (g.loc('butter') === 'pan') return butterStatus(c)
  }
  if (g.id === 'soup' && g.loc('onion') === 'pot') {
    if (c.simmer >= 720 && !c.heat.right) return c.finish ? 'Ready to serve' : 'Off heat'
    if (c.stock > 0) {
      let stage = c.heat.right ? 'Warming' : 'Off heat'
      if (c.liquid && c.degrees.pot >= 99.4) stage = 'Boiling'
      else if (c.boiled && c.heat.right === 1 && c.degrees.pot >= 86)
        stage = c.degrees.pot <= 98.9 ? 'Simmering' : 'Boil settling'
      return stage + ' · ' + Math.round(c.liquid * 100) + '% broth'
    }
    if (g.loc('tomato') === 'pot') return stockReady(c) ? 'Juices pooling · Add stock' : 'Softening tomatoes'
    if (g.loc('garlic') === 'pot') return 'Garlic sizzling'
    return c.onion >= 240 ? 'Translucent onion' : 'Sweating onion'
  }
  if (g.id === 'steak') {
    if (g.loc('steak') === 'pan') {
      if (c.check >= READY) return 'Center checked'
      if (c.basting) return 'Basting the top'
      if (c.bastes >= 3) return 'Crust formed · Center warming'
      if (g.loc('butter') === 'pan') return butterStatus(c)
      if (Math.min(...c.sear) >= 78 && c.degrees.pan > 147) return 'Too hot for butter'
      return c.sear[c.face] >= 185 ? 'Dark crust' : c.sear[c.face] >= 78 ? 'Brown crust' : 'Searing'
    }
    if (c.oil && c.degrees.pan >= 181 && !coolOil(c)) return 'Oil shimmering'
  }
  if (g.id === 'salmon' && !c.plate.main && !g.load.spatula) {
    if (g.loc('sheet') === 'oven') {
      if (g.open.oven) return 'Door open · Losing heat'
      return fishStage(c) ? 'Opaque edges · Center warming' : 'Baking'
    }
    if (c.check >= READY) return 'Center checked'
    if (c.roast && c.core < READY) return 'Return tray to oven'
    if (c.roast) return g.probeDirty ? 'Wash probe · Check again' : 'Probe the thickest part'
  }
  return ''
}
