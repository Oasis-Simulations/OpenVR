import { group, box, ball, paint, shade, randomStream, PI, TAU, half, batch, add } from './geometry.js'
import { food, leaf, slice, boardSlice, diced } from './food.js'
import { plate } from './equipment.js'
import { browning, brothLevel, eggStage, fishStage, brothSurface, steakFinish, SET } from './cooking.js'
import { indexSurface } from './indexed.js'
import { drop, pool, season, streak, surfaceOf } from './dish-surfaces.js'

// Keep recent dishes in the cache without retaining every possible
// arrangement of slices, degree of scorching and sequence of missed folds.
// batch() owns the resulting buffers. Source food, maps and materials are
// shared, so only dispose the batched geometries when a stage ages out.
const stages = new Map()
let bytes = 0
function cached(key, build, dark = 0) {
  let stage = stages.get(key)
  if (stage) stages.delete(key)
  else {
    const model = group()
    build(model)
    batch(model)
    let size = 0
    for (const { geometry } of model.children) {
      indexSurface(geometry)
      for (const attribute of Object.values(geometry.attributes)) size += attribute.array.byteLength
      size += geometry.index?.array.byteLength || 0
    }
    if (dark) toast(model, dark)
    stage = { model, size }
    bytes += size
    while (stages.size && (stages.size >= 64 || bytes > 12 * 1024 * 1024)) {
      const oldest = stages.keys().next().value
      const expired = stages.get(oldest)
      stages.delete(oldest)
      bytes -= expired.size
      for (const mesh of expired.model.children) mesh.geometry.dispose()
    }
  }
  stages.set(key, stage)
  return stage.model.clone()
}

const fondStage = (c) => Math.min(3, Math.floor(Math.max(...c.sear) / 45))
const searStage = (c, side) => Math.min(3, Math.floor(c.sear[side] / 19))
const butterStage = (c) => (c.foam < 1 ? Math.ceil(c.foam * 6) : 7 + Number(c.butterWater === 0))

// Clock-driven changes between actions. The main render loop also watches
// the simulation's foam, egg, steak face, broth level and burn thresholds.
// Each branch returns a small integer, never a timer or a temperature.
export function dishStage(g) {
  const c = g.cook
  if (g.id === 'eggs') {
    if (g.loc('eggs') !== 'pan') return butterStage(c)
    if (c.eggPeak >= 19 || c.surfacePeak >= 58) return 2
    return c.surfacePeak >= 29 ? 1 : 0
  }
  if (g.id === 'soup') {
    if (c.stock) return c.boiled ? 1 + Math.min(3, Math.floor(c.simmer / 240)) : 0
    if (g.loc('tomato') === 'pot') return c.drying >= 315 ? 5 : Math.min(4, Math.floor(c.tomato / 45))
    if (g.loc('garlic') === 'pot') return Math.min(2, Math.floor(c.garlic / 15))
    if (g.loc('onion') === 'pot') return Math.min(4, Math.floor(c.onion / 60))
    return Number(c.oil && c.degrees.pot >= 100)
  }
  if (g.id === 'steak') {
    if (c.plate.main) return Math.min(3, Math.floor(c.rest / 60))
    if (g.loc('steak') === 'pan')
      return butterStage(c) * 64 + fondStage(c) * 16 + searStage(c, 0) * 4 + searStage(c, 1)
    return Number(c.oil && c.degrees.pan >= 181)
  }
  if (g.id === 'salmon') {
    const stage = fishStage(c)
    if (stage === 2) return 5
    if (stage === 1) return c.peak >= 55 ? 4 : 3
    return c.surfacePeak >= 46 || c.peak >= 33 ? 2 : c.surfacePeak >= 30 || c.peak >= 19 ? 1 : 0
  }
  return 0
}

const measure = (n) => (n > 1.45 ? 2 : n ? 1 : 0)
const seasoning = (c) => measure(c.oil) * 9 + measure(c.salt) * 3 + measure(c.pepper)

// Work in food coordinates before moving to a tool or plate. Preserve the
// same scorched patches on transfer and leave fresh toppings untouched.
function toast(p, grade) {
  for (const mesh of p.children) {
    const { position: pos, color } = mesh.geometry.attributes
    if (!color || mesh.material.transparent) continue
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        y = pos.getY(i),
        z = pos.getZ(i)
      const ridge = Math.cos(73 * x + 141 * z) + Math.sin(91 * z - 39 * x)
      const uneven =
        Math.sin(138 * x - 41 * z + 1.74 * ridge) +
        0.61 * Math.cos(269 * z + y * 207 + ridge) +
        0.37 * Math.cos(511 * x + 240 * z)
      const edge = Math.min(1, (x * x + z * z) * 76)
      const k = Math.max(0, Math.min(1, grade * (0.183 + edge * 0.053 + uneven * 0.034) + uneven * 0.08))
      const toasted = (1 - k) ** 1.44
      const ash = k ** 3
      color.setXYZ(
        i,
        color.getX(i) * toasted + 0.024 * ash,
        color.getY(i) * toasted * (1 - k * 0.76) + 0.013 * ash,
        color.getZ(i) * toasted * (1 - k * 0.46) + 0.009 * ash,
      )
    }
  }
}

// Off-center glaze marks make small turns visible even on an empty dish.
export function makerMark(p, r, y, green) {
  for (let i = -2; i <= 2; i++) {
    const a = 0.81 + i * 0.054
    ball(
      p,
      paint(i === 0 ? 0xce8c3c : green, 'ceramic'),
      Math.sin(a) * r,
      y,
      Math.cos(a) * r,
      i === 0 ? 0.0036 : 0.002,
      0.00145,
      i === 0 ? 0.0037 : 0.0048,
      9,
      [0, a + i * 0.56, 0],
    )
  }
}

function dampSurface(p, top, rx, rz, color, count = 12) {
  const rnd = randomStream(78)
  for (let i = 0; i < count; i++) {
    const x = (rnd() * 2 - 1) * rx,
      z = (rnd() * 2 - 1) * rz,
      y = top(x, z)
    if (y !== undefined) drop(p, color, x, y, z, 0.0018 + rnd() * 0.0021, 0.0012, 0.0022, i)
  }
}

function rawSteak(c, dry) {
  const spices = { salt: c.salt, pepper: c.pepper }
  return cached(['raw-steak', dry, seasoning(spices)].join('/'), (p) => {
    const beef = food('steak')
    p.add(beef)
    const top = surfaceOf(beef)
    if (!dry) dampSurface(p, top, 0.095, 0.043, 0x991f14)
    else season(p, spices, 0.105, 0.052, top, 215, 31)
  })
}

// The two peeled cloves flatten under the knife, then turn golden in butter.
function cloves(p, crushed, heat = 0, single = false) {
  const outer = [0xffebba, 0xf1c57d, 0xd39348, 0xb56b2e][heat]
  const m = group(p)
  if (crushed) m.scale.set(1.21, 0.59, 1.16)
  for (const side of single ? [0] : [-1, 1]) {
    const clove = group(m, side * 0.012, 0, side * 0.0018, single ? -half : side * 0.4)
    ball(clove, paint(outer, 'rind'), 0, 0.009, 0, 0.01, 0.009, 0.016, 10, [0.12, 0, 0])
    ball(clove, paint(outer, 'rind'), 0.001, 0.0105, -0.011, 0.0068, 0.0055, 0.011, 8, [0.33, 0.2, 0])
    if (crushed)
      ball(clove, heat ? 0x995725 : 0xe3bd7d, -0.002, 0.017, 0.003, 0.0022, 0.00081, 0.007, 6, 0.12)
  }
}

function butterPat(steak) {
  const pat = food('butter')
  // The steak recipe uses twice the butter of the scramble.
  pat.scale.setScalar(steak ? 0.89 : 0.71)
  return pat
}

export function itemModel(g, id, leftBehind = false) {
  const item = g.items[id],
    c = g.cook,
    p = c.plate
  const count = g.cutsNeeded(id)
  const inHand = g.held(id)
  const n = id === 'eggs' && !inHand ? 3 - c.cracked : 1
  if (id === 'butter') return butterPat(g.id === 'steak')
  if (id === 'steak' && item.place === 'rest') return rawSteak(c, item.dry)
  if ((id === 'tomato' || id === 'mozzarella') && g.id === 'caprese' && g.chopped(id)) {
    const single = inHand && !leftBehind
    const first = p[id] + Number(leftBehind)
    return cached([id, 'slices', first, single].join('/'), (obj) => {
      for (let i = first; i < (single ? first + 1 : 4); i++) {
        boardSlice(obj, id, i, first, single)
      }
    })
  }
  if (id === 'garlic' && item.place !== 'home') {
    return cached('cloves-' + g.id + '-' + item.cuts, (obj) => {
      if (g.id === 'steak') return cloves(obj, !!item.cuts)
      if (item.cuts < count) {
        const rest = group(obj, item.cuts * 0.006)
        rest.scale.x = 1 - item.cuts * 0.26
        cloves(rest, false, 0, true)
      }
      diced(obj, 'garlic', 8 * item.cuts, item.cuts < count ? -0.023 : 0, 0, 0.023 + 0.005 * item.cuts, 0)
    })
  }
  if (id === 'tomato' && g.id === 'soup') {
    // The first two guides cut the left tomato, the next three the right.
    // Keep both piles in place as the last chunk falls away.
    return cached('pair' + item.cuts, (obj) => {
      for (const side of [-1, 1]) {
        const cuts = side === -1 ? Math.min(2, item.cuts) : Math.max(0, item.cuts - 2)
        const t = cuts / (side === -1 ? 2 : 3)
        const portion = group(obj, side * 0.046, 0, 0)
        if (cuts) diced(portion, 'tomato', Math.ceil(18 * t), -0.019 * (1 - t), 0, 0.041, 0, 42 + side)
        if (t === 1) continue
        const one = food(id, { variant: side + 1 })
        one.scale.set(0.86 - 0.68 * t, 0.86 - 0.15 * t, 0.86)
        one.position.x = 0.025 * t
        portion.add(one)
      }
    })
  }
  return food(id, { cuts: item.cuts, total: count, n })
}

export function garnish(p, y, scale = 1) {
  const sub = group(p, 0, y, 0)
  sub.scale.setScalar(scale)
  const angles = [-0.48, 0.29, 1.35, 2.42, 3.04, 4.39]
  for (const [i, a] of angles.entries()) {
    const blade = group(sub, 0.009 * Math.sin(a), 0.001 * (i % 3), 0.009 * Math.cos(a), a)
    leaf(
      blade,
      0,
      0,
      0,
      0.055 + 0.009 * (i % 3),
      0.033 + 0.006 * (i % 2),
      [0x2b730a, 0x458c10, 0x60aa1e][i % 3],
      [-0.48 - (i % 3) * 0.051, 0, 0.16 * Math.sin(i)],
      true,
    )
  }
}

// Finish the soup in the same order as the recipe. Basil lands in a loose
// handful, then the final sweep draws smaller leaf tips into the broth.
function broth(p, r, stage, herbs, seed, dark) {
  const rnd = randomStream(seed)
  const tint = [0xfff4d1, 0xffedcf, 0xffe4c4, 0xffdcc0, 0xffdbba][stage]
  const cup = r < 0.06
  pool(p, paint(tint, 'broth'), 0, 0, 0, r, r, 0.008, 0, 0, cup ? 28 : 48)
  const n = cup ? 4 : 34
  if (stage < 3) {
    // Fresh stock slips between pieces of the softened tomato base.
    // Simmering submerges the larger pieces and disperses the stock.
    diced(p, 'tomato', 12, 0, 0, r * 0.78, -0.008 - stage * 0.005, 155)
    for (let i = 0; i < 3; i++)
      streak(p, 0xec862e, 0, r * (0.53 + 0.18 * i), i * 2.4, 1.65, 0.0034 - 0.0011 * stage)
  }
  for (let i = 0; i < n; i++) {
    const a = rnd() * TAU,
      d = Math.sqrt(rnd()) * (r - 0.014),
      x = Math.cos(a) * d,
      z = Math.sin(a) * d
    const rad = 0.005 + rnd() * 0.008
    const h = (0.005 + rnd() * 0.004) * (1 - stage * 0.106)
    const skin = [0xcc3910, 0xe04517, 0xe3531b, 0xb82508][i % 4]
    ball(p, paint(skin, 'skin'), x, -0.001, z, rad, h, rad * 0.68, 7, [0.12, a, -0.19])
    if (i % 3 === 0) box(p, paint(0xf19550, 'skin'), x + 0.006, 0, z, 0.008, 0.003, 0.004, 0, [0.18, a, 0])
  }
  if (dark) toast(batch(p), dark)
  for (let i = 0; i < (cup ? 2 : 16); i++) {
    const a = rnd() * TAU,
      d = (r - 0.01) * Math.sqrt(rnd())
    drop(p, 0xe48117, d * Math.cos(a), 0.0002, d * Math.sin(a), 0.002 + rnd() * 0.004, 0.00063, 0.0025, a)
  }
  if (!herbs) return
  const mixed = herbs === 2
  for (let i = 0; i < (cup ? 2 : mixed ? 13 : 6); i++) {
    const a = rnd() * TAU,
      d = Math.sqrt(rnd()) * (r - 0.031) * (mixed ? 1 : 0.36)
    const piece = group(p, d * Math.cos(a), mixed ? -0.0006 : 0.002, d * Math.sin(a), i * 2.4)
    const size = mixed ? 0.012 + rnd() * 0.02 : 0.041 + rnd() * 0.017
    leaf(piece, 0, 0, 0, size, size * 0.56, i % 2 ? 0x43851b : 0x5c9c17, [mixed ? -0.07 : -0.23, 0, 0.16])
  }
}

// Warm the vegetables, lemon rind and softened aromatics on their own new
// vertices. Vary the toast by position, never by frame or material instance.
function warm(p, t, red, green, blue) {
  if (!t) return
  batch(p)
  for (const child of p.children) {
    const { position, color } = child.geometry.attributes
    if (!color) continue
    for (let i = 0; i < color.count; i++) {
      const u = t * (0.81 + 0.19 * Math.cos(position.getX(i) * 171 + position.getZ(i) * 283))
      color.setXYZ(
        i,
        color.getX(i) * (1 + u * red),
        color.getY(i) * (1 + u * green),
        color.getZ(i) * (1 + u * blue),
      )
    }
  }
}

// The sheet, spatula and plate all use a clone of this exact roast. The
// spears stay where they were laid when the fish is added and seasoned.
function roasted(g) {
  const c = g.cook,
    step = dishStage(g),
    heat = step / 5,
    dark = browning(c),
    stage = fishStage(c)
  const fish = g.loc('salmon') === 'sheet',
    greens = g.loc('asparagus') === 'sheet',
    lemon = g.loc('lemon') === 'sheet',
    dry = !!g.items.salmon.dry
  const key = ['roast', fish, greens, lemon, dry, stage, step, dark, seasoning(c)].join('/')
  return cached(
    key,
    (p) => {
      if (greens) {
        const spears = food('asparagus', { cuts: 1, total: 1 })
        const side = group(p, -0.018, 0, 0.054)
        spears.scale.y = 1 - heat * 0.13
        season(side, c, 0.082, 0.04, surfaceOf(spears), 756, 17)
        warm(spears, heat, -0.17, -0.39, -0.63)
        side.add(spears)
      }
      if (!fish) return
      const fillet = food('salmon', { stage })
      const main = group(p, 0, 0, -0.046)
      main.scale.y = 1 - dark * 0.037
      const top = surfaceOf(fillet)
      if (!dry) dampSurface(main, top, 0.074, 0.034, 0xf69964)
      season(main, c, 0.08, 0.043, top, 614, 23)
      if (c.oil) {
        // Rendered fat collects along the edge of the skin. The thin belly
        // releases it sooner than the loin.
        for (const sign of [-1, 1]) {
          const reach = 0.006 + heat * (sign > 0 ? 0.009 : 0.005)
          pool(
            main,
            paint(heat > 0.5 ? 0xc88126 : 0xd4a62d, 'liquid'),
            -0.022 * sign,
            0.0012,
            0.043 * sign,
            0.036 + 0.014 * heat,
            reach,
            0.0012,
            0.19,
            sign * 0.07,
            24,
          )
        }
      }
      // Small beads of white albumin start at the hot, thin edges.
      for (let i = 0; i < Math.max(0, step - 1) * 3; i++) {
        const x = 0.071 * Math.sin(i * 7),
          z = (i % 2 ? 1 : -1) * (0.033 + 0.004 * Math.cos(i)),
          y = top(x, z)
        if (y !== undefined)
          ball(main, paint(0xffe1bf, 'skin'), x, y, z, i % 3 ? 0.002 : 0.004, 0.0016, 0.0021, 6)
      }
      if (lemon) {
        const rounds = group(main)
        for (let i = 0; i < 4; i++) {
          const x = (i - 1.5) * 0.038
          const z = -0.006 + Math.sin(i * 2) * 0.006
          const r = (i === 0 || i === 3 ? 0.026 : 0.031) * (1 - heat * 0.079)
          slice(rounds, 'lemon', x, top(x, z) - 0.0008, z, [0.09, i * 0.15, -0.186], r, 0.0058)
        }
        warm(rounds, heat, -0.04, -0.32, -0.48)
      }
      main.add(fillet)
    },
    dark,
  )
}

// The turning pivot always takes an unrotated strip, even while flipping.
// Attach pepper, rendered fat and basting to the correct physical face. On
// transfer, rotate that same portion once into the final serving pose.
export function steakInPan(g) {
  const c = g.cook,
    finish = steakFinish(c)
  const bastes = Math.min(3, c.bastes)
  const key = [
    'strip',
    ...finish.faces,
    finish.glaze,
    searStage(c, 0),
    searStage(c, 1),
    bastes,
    bastes ? c.face : 0,
    seasoning(c),
  ].join('/')
  return cached(
    key,
    (p) => {
      const stage = finish.faces.filter(Boolean).length
      const piece = food('steak', { stage, faces: finish.faces })
      for (const side of [1, 0]) {
        const sear = searStage(c, side)
        const face = side ? p : group(p, 0, 0.038, 0, [PI, 0, 0])
        const turned = side ? piece : add(null, piece.clone(), 0, 0.038, 0, [PI, 0, 0])
        const top = surfaceOf(turned)
        const spices = { salt: sear ? 0 : c.salt, pepper: c.pepper }
        season(face, spices, 0.105, 0.052, top, side ? 215 : 247, 31)
        if (bastes && side !== c.face) dampSurface(face, top, 0.091, 0.045, 0xb86a24, 5 * bastes)
        if (sear && !finish.faces[side]) {
          // The exposed edge loses its deep red before a full crust forms.
          for (const m of piece.children) {
            if (m.material.userData.finish !== 'beef') continue
            m.geometry = m.geometry.clone()
            const { color, position } = m.geometry.attributes
            for (let i = 0; i < position.count; i++) {
              const h = position.getY(i) - 0.019
              if (h > 0 !== !!side) continue
              const t = sear * (0.64 - 15 * Math.abs(h))
              color.setXYZ(
                i,
                color.getX(i) * (1 - 0.3 * t),
                color.getY(i) * (1 + 0.58 * t),
                color.getZ(i) * (1 + 0.2 * t),
              )
            }
          }
        }
      }
      p.add(piece)
    },
    finish.glaze,
  )
}

function steakPortion(g) {
  const serving = steakInPan(g)
  if (!g.cook.face) return serving
  add(null, serving, 0, 0.038, 0, [PI, 0, 0])
  return serving
}

function scramble(c) {
  const dark = browning(c),
    folds = Math.min(5, c.folds)
  return cached(
    'curds/' + folds + '/' + dark,
    (obj) => {
      const eggs = food('scramble')
      // Missed folds leave a flatter layer. Prolonged heat dries the curds.
      eggs.scale.set(1.1 - 0.02 * folds, (0.63 + folds * 0.092) * (1 - dark * 0.074), 1)
      obj.add(eggs)
    },
    dark,
  )
}

function salad(g, p, basil) {
  const c = g.cook,
    sequence = c.plate.sequence
  const placed = { tomato: 0, mozzarella: 0 }
  for (let i = 0; i < sequence.length; i++) {
    const id = sequence[i],
      n = placed[id]++,
      pose = c.plate.layout?.[i],
      angle = (i * PI) / 4 + (pose?.shift || 0),
      radius = pose?.radius ?? 0.069
    const x = Math.sin(angle) * radius,
      z = Math.cos(angle) * radius
    const sub = group(p, x, 0.029, z, angle)
    shade(sub, 0, -0.013, 0, 0.128, 0.128, 0.48)
    const tilted = group(sub, 0, 0, 0, [0.023 * Math.cos(i * 2), 0, -0.28])
    const r = n === 0 || n === 3 ? 0.043 : 0.047
    const s = slice(tilted, id, 0, 0, 0, i * 0.93 + (pose?.spin || 0), r, 0.011)
    season(s, c, r * 0.9, r * 0.9, () => 0.0114, 173 + i * 439, 8)
  }
  if (basil) garnish(p, 0.022, 1.06)
}

function chives(p, eggs) {
  const top = surfaceOf(eggs)
  const herbs = group(p)
  diced(herbs, 'chives', 44, 0, 0, 0.082, 0, 635)
  for (const stem of [...herbs.children]) {
    const y = top(stem.position.x, stem.position.z)
    if (y === undefined) herbs.remove(stem)
    else stem.position.y = y + 0.0018
  }
}

export function plateModel(g) {
  const c = g.cook,
    contents = c.plate,
    basil = g.loc('basil') === 'plate',
    herbs = g.loc('chives') === 'plate',
    deep = g.id === 'soup'
  // Broth rides on its own moving surface. An empty plate doesn't change
  // every time oil goes into the pan or the next piece of food browns.
  let key = deep ? 'bowl' : 'plain'
  if (g.id === 'caprese' && contents.sequence.length)
    key = [contents.sequence.join(''), basil, seasoning(c), contents.layoutKey].join('/')
  if (contents.main) {
    if (g.id === 'eggs') key = ['eggs', herbs, Math.min(c.folds, 5), browning(c)].join('/')
    if (g.id === 'steak')
      key = [
        'steak',
        steakFinish(c).key,
        Math.min(c.bastes, 3),
        seasoning(c),
        g.loc('rosemary'),
        g.loc('garlic'),
      ].join('/')
    if (g.id === 'salmon') key = ['salmon', seasoning(c), dishStage(g), browning(c)].join('/')
  }
  const visual = cached('plate/' + key, (p) => {
    plate(p, 0, 0, 0, 0.157, deep)
    makerMark(p, 0.145, deep ? 0.0894 : 0.034, 0x296756)
    if (g.id === 'caprese') salad(g, p, basil)
    if (!contents.main) return
    shade(p, 0, 0.016, 0, 0.28, 0.236, 0.43)
    if (g.id === 'eggs') {
      const serving = group(p, 0, 0.018, 0)
      const eggs = scramble(c)
      if (herbs) chives(serving, eggs)
      serving.add(eggs)
    }
    if (g.id === 'steak') {
      const s = group(p, 0, 0.018, 0, -0.36)
      s.add(steakPortion(g))
      if (g.loc('rosemary') === 'pan') {
        const sprig = add(s, food('rosemary'), 0.017, 0.031, -0.011, 0.53)
        sprig.scale.setScalar(0.67)
      }
      if (g.loc('garlic') === 'pan') cloves(group(s, 0.045, 0, 0.075, -0.34), true, 3)
    }
    if (g.id === 'salmon') add(p, roasted(g), 0, 0.018, 0, -0.25)
  })
  if (g.id === 'steak' && contents.main && c.bastes) {
    // Only the liquid spreads during the rest. Batch it with the basting
    // droplets in one pass and reuse the original steak and garnishes.
    const beads = visual.children.find((mesh) => mesh.material.userData.finish === 'liquid')
    const rest = dishStage(g)
    const juice = cached('juice/' + key + '/' + rest, (p) => {
      if (beads) p.add(beads.clone())
      const s = group(p, 0, 0.018, 0, -0.36)
      pool(
        s,
        paint(0x8c421a, 'liquid'),
        -0.033,
        -0.0005,
        0.062,
        0.033 + rest * 0.005,
        0.009 + rest * 0.003,
        0.0014,
        0.23,
        0.18,
      )
    })
    if (beads) visual.remove(beads)
    visual.add(...juice.children)
  }
  if (g.id === 'caprese') {
    visual.rotation.y = contents.angle || 0
    visual.scale.x = contents.dir || 1
  }
  return visual
}

export function platedBroth(g) {
  const portions = g.cook.plate.soup
  if (!portions) return null
  const dark = browning(g.cook)
  return cached('served-broth/' + portions + '/' + dark, (p) => {
    broth(p, 0.116 + 0.009 * portions, 4, 2, 12, dark)
  })
}

export function trayContents(g) {
  if (g.cook.plate.main || g.load.spatula === 'salmon') return null
  if (g.id !== 'salmon') return group()
  const tray = roasted(g)
  tray.position.y = 0.0195
  return tray
}

export function mixture(g, cracked) {
  const c = g.cook
  if (!cracked || g.loc('eggs') === 'pan') return group()
  const step = Math.min(5, c.whisk),
    salted = !step && !!c.salt
  return cached(['mix', cracked, step, salted].join('/'), (obj) => {
    const y = 0.047 + cracked * 0.006,
      r = 0.087 + cracked * 0.005
    const color = [0xe7ddb2, 0xf4d981, 0xfad35d, 0xffce3e, 0xffc72a, 0xffbe20][step]
    pool(obj, paint(color, 'liquid'), 0, y, 0, r, r, 0.013)
    for (let i = 0; i < cracked; i++) {
      const a = (i * TAU) / 3
      if (step < 3) {
        const x = Math.cos(a) * 0.039,
          z = Math.sin(a) * 0.039
        const yolk = paint(0xff9405, 'liquid')
        if (step === 2 || (step === 1 && i === 1))
          pool(obj, yolk, x, y + 0.0018, z, 0.034, 0.019, 0.003, 0.18, half - a, 24)
        else ball(obj, yolk, x, y + 0.002, z, 0.023 + step * 0.007, 0.016 - step * 0.006, 0.022, 16, half - a)
      }
      if (i < 5 - step) {
        streak(
          obj,
          step > 2 ? 0xffe392 : 0xffedbe,
          y,
          0.076 - i * 0.015,
          a,
          1.3 + step * 0.42,
          0.0033 - step * 0.00059,
        )
        if (step)
          streak(obj, 0xf6a30c, y, 0.037 + i * 0.014, a + 0.2, 1.4 + step * 0.41, 0.0044 - step * 0.0008)
      }
    }
    if (salted) season(obj, { salt: 1 }, 0.079, 0.079, () => y, 512)
    if (step) foam(obj, r * 0.85, y, 4 * step, 0xffde7a)
  })
}

export function inTool(g, id) {
  const load = g.load[id]
  if (!load) return null
  const c = g.cook
  if (load === 'soup') {
    // Match the cup's tilted axis and actual base in equipment.utensil.
    const dark = browning(c)
    const soup = cached('ladle/' + dark, (p) => broth(p, 0.043, 4, 2, 32, dark))
    add(null, soup, 0, 0.178, -0.016, [1.92, 0, 0])
    return soup.translateY(0.033)
  }
  const serving =
    load === 'steak'
      ? steakPortion(g)
      : load === 'raw'
        ? rawSteak(c, true)
        : load === 'scramble'
          ? scramble(c)
          : roasted(g)
  const height = id === 'tongs' ? -0.019 : 0.007
  serving.position.set(0, 0.15, height + serving.position.y)
  serving.rotation.x += half
  return serving
}

// Small, uneven clusters of air held in the whites or in foaming butter.
// Transient bubbles, steam and smoke are animated separately in effects.js.
function foam(p, r, y, count, tint) {
  const rnd = randomStream(880)
  for (let i = 0; i < count; i++) {
    const a = Math.floor(i / 5) * 2.4 + rnd() * 0.42
    const d = (0.77 + rnd() * 0.25) * r
    const size = 0.0012 + 0.0028 * rnd() ** 2
    drop(p, tint, Math.cos(a) * d, y, Math.sin(a) * d, size, size * 0.54, size)
  }
}

function butter(p, step, steak, bastes) {
  // The heat model spends the first 70% melting the pat. Foaming begins
  // later, when the water in the already liquid butter is hot enough.
  const melt = Math.min(1, step / 5)
  const x = steak ? -0.047 : 0,
    z = steak ? 0.081 : 0
  if (melt > 0) {
    const r = 0.029 + melt * (steak ? 0.033 : 0.079)
    const liquid = group(p, x * (1 - melt * 0.5), 0, z * (1 - melt * 0.27))
    const y = steak ? 0.006 : 0.004
    // The readiness flag remains set after the water has boiled away.
    // Let the foam collapse and reveal the golden milk solids underneath.
    const dry = step === 8
    const color = steak ? (dry ? 0x934d13 : 0xb05c17) : dry ? 0xd6942a : 0xe8ae38
    pool(liquid, paint(color, 'liquid'), 0, y, 0, r, r * 0.91, y, 0.11, 0.31)
    if (dry) foam(liquid, r * 0.88, y, 9, 0xc37520)
    else if (step > 5) foam(liquid, r * 0.88, y, (step - 5) * 19, 0xffecad)
    if (steak && bastes) {
      const side = group(p, 0, 0.0046, 0, -0.183)
      for (let i = 0; i < bastes; i++) streak(side, 0xcf8429, 0, 0.086 + 0.009 * i, 0.92, 1.39, 0.0018)
    }
  }
  if (melt < 1) {
    const pat = add(p, butterPat(steak), x, steak ? 0.005 : 0.0004, z, 0.158)
    pat.scale.x *= 1 - 0.61 * melt
    pat.scale.y *= 1 - 0.91 * melt
    pat.scale.z *= 1 - 0.5 * melt
  }
}

function foldingEggs(c, pour) {
  const stage = eggStage(c),
    butterStep = pour < 2 ? butterStage(c) : 0,
    folds = Math.min(5, c.folds),
    dark = browning(c)
  if (c.eggPeak >= SET) return add(null, scramble(c), 0, 0.017, 0)
  return cached(
    ['fold', stage, folds, pour, dark, butterStep].join('/'),
    (p) => {
      const t = stage / 9
      const radius = 0.117 - 0.052 * t * t - (2 - pour) * 0.024
      const y = 0.029 - 0.009 * t
      const color = stage < 3 ? 0xffbe20 : stage < 6 ? 0xffca35 : 0xffd352
      if (butterStep) butter(group(p, 0, 0.0165, 0), butterStep, false, 0)
      pool(
        p,
        paint(color, 'liquid'),
        0,
        y,
        0,
        radius,
        radius * 0.98,
        y - 0.016,
        0.036 + 0.062 * t,
        0.29 * folds,
      )
      if (stage < 5) foam(p, radius * 0.91, y, 20 - 4 * stage, 0xffdf79)
      // The thin outer layer sets first. Leave wet pockets between folds and
      // pull the curds inward with each accepted sweep, retaining their shape.
      if (stage) {
        const eggs = add(p, food('scramble'), 0, 0.017, 0)
        const spread = 1.13 - 0.026 * folds
        eggs.scale.set(spread, (0.62 + 0.47 * t) * (0.6 + 0.08 * folds), 1.09 - 0.09 * t)
        for (const mesh of eggs.children) {
          const geo = mesh.geometry.clone()
          mesh.geometry = geo
          const pos = geo.attributes.position
          for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i),
              z = pos.getZ(i)
            const ridges =
              0.24 * Math.sin(79 * x + 18 * z + Math.sin(34 * z + 0.68)) +
              0.16 * Math.cos(113 * z - 72 * x + 1.25 * Math.sin(37 * x + 51 * z))
            const start = Math.max(0, Math.min(0.89, 0.586 - 5.4 * Math.hypot(x, z) + ridges))
            const set = Math.max(0, Math.min(1, (t - start) / (0.26 - 0.17 * start)))
            pos.setY(i, pos.getY(i) * (0.055 + 0.945 * set))
          }
          geo.computeVertexNormals()
        }
      }
      for (let i = 0; i < 3; i++)
        streak(p, 0xffdc6f, y, radius * (0.83 - i * 0.16), 2.4 * i - 0.39 * folds, 1.91, 0.001 + t * 0.003)
    },
    dark,
  )
}

function fond(p, stage) {
  const rnd = randomStream(381)
  const edge = group(p, 0, 0.0044, 0, -0.183)
  for (let i = 0; i < stage * 11; i++) {
    const x = 0.18 * rnd() - 0.09,
      z = (0.057 + rnd() * 0.021) * (i % 2 ? 1 : -1)
    drop(
      edge,
      i % 3 ? 0x783715 : 0xa5551e,
      x,
      0,
      z,
      0.001 + rnd() * 0.004,
      0.00085,
      0.001 + rnd() * 0.0016,
      rnd(),
    )
  }
}

export function panContents(g) {
  const c = g.cook,
    here = (id) => g.loc(id) === 'pan',
    steak = g.id === 'steak'
  if (!steak && g.id !== 'eggs') return group()
  if (here('eggs') && !c.plate.main && !g.load.spatula) return foldingEggs(c, dishStage(g))
  const searing = here('steak') && !c.plate.main && !g.load.tongs
  const residue = here('eggs') || (here('steak') && !searing)
  const butterStep = butterStage(c)
  const stage = residue ? 3 : searing ? fondStage(c) : dishStage(g),
    bastes = Math.min(3, c.bastes),
    dark = browning(c)
  const key = [
    'pan',
    steak,
    !!c.oil,
    here('butter'),
    here('garlic'),
    here('rosemary'),
    searing,
    residue,
    stage,
    butterStep,
    bastes,
    dark,
  ].join('/')
  return cached(
    key,
    (obj) => {
      const p = group(obj, 0, 0.0165, 0)
      if (steak && c.oil) {
        const hot = stage || searing
        const r = hot ? 0.113 : 0.089
        pool(
          p,
          paint(hot ? 0x694921 : 0x745829, 'liquid'),
          0,
          0.0038,
          0,
          r,
          r * 0.946,
          0.0038,
          hot ? 0.071 : 0.19,
          0.34,
        )
        if (searing || residue) fond(p, stage)
      }
      if (here('butter') && !residue) butter(p, butterStep, steak, bastes)
      if (residue) {
        pool(
          p,
          paint(steak ? 0x9f5718 : 0xe8ac3b, 'liquid'),
          -0.028,
          0.0042,
          0.071,
          0.045,
          0.022,
          0.004,
          0.19,
          0.31,
        )
      }
      if (!searing) return
      // The steak itself is on presentation's independent flip pivot.
      shade(p, 0, 0.0041, 0, 0.274, 0.173, 0.53, -0.183)
      if (here('garlic')) {
        const heat = Math.floor((2 * butterStep) / 7) + Number(bastes > 0)
        cloves(group(p, 0.029, 0.004, 0.092, -0.12), true, heat)
      }
      if (here('rosemary')) {
        const sprig = add(p, food('rosemary'), 0.009, 0.001, -0.09, -0.18)
        sprig.scale.set(0.85, 0.7, 0.84)
        warm(sprig, Math.min(1, butterStep / 7), 0.04, -0.31, -0.33)
      }
    },
    dark,
  )
}

function vegetables(p, stage, { onion, garlic, tomato, stirs, salt, mixed, pressed }) {
  if (onion) {
    const t = garlic ? 1 : stage / 4
    const onions = group(p, 0, 0.002, 0)
    diced(onions, 'onion', 44, 0, 0, 0.076 + stirs * 0.009, 0)
    onions.scale.y = 1 - t * 0.42
    warm(onions, t, -0.08, -0.23, -0.54)
    if (salt && !garlic && !stirs) season(p, { salt: 1 }, 0.068, 0.068, surfaceOf(onions), 711)
  }
  if (garlic) {
    const minced = group(p, mixed ? 0 : -0.024, mixed ? 0.006 : 0.009, 0)
    diced(minced, 'garlic', 26, 0, 0, mixed ? 0.092 : 0.045, 0, 56)
    warm(minced, tomato ? 1 : stage / 2, -0.09, -0.31, -0.66)
  }
  if (!tomato) return
  const t = Math.min(1, stage / 4)
  // The spoon breaks down the softening pieces and draws juice out
  // across the base of the pot, even between changes in temperature.
  const r = 0.052 + t * 0.049 + pressed * 0.006
  const level = stage === 5 ? 0.013 : 0.008 + 0.016 * t
  pool(p, paint(stage === 5 ? 0xa1280c : 0xcd3611, 'liquid'), 0, level, 0, r, r, level, 0.08)
  const flesh = group(p, 0, 0.012 + 0.006 * t, 0)
  diced(flesh, 'tomato', 43, 0, 0, 0.073 + t * 0.021 + pressed * 0.005, 0, 41)
  flesh.scale.y = (1 - t * 0.39) * (1 - pressed * 0.091)
  warm(flesh, t, -0.28, -0.17, -0.055)
}

export function potContents(g) {
  if (g.id !== 'soup') return group()
  const c = g.cook,
    here = (id) => g.loc(id) === 'pot'
  const ladled = c.plate.soup + (g.load.ladle ? 1 : 0)
  const stage = dishStage(g),
    dark = browning(c),
    herbs = here('basil') ? (c.finish ? 2 : 1) : 0
  if (c.stock) {
    const y = brothSurface(c, ladled)
    const key = ['pot', 'stock', stage, brothLevel(c), ladled, herbs, dark].join('/')
    return cached(key, (obj) => {
      if (y > 0.027) {
        const r = 0.124 + (y - 0.025) * 0.077
        broth(group(obj, 0, y, 0), r, stage, herbs, 88, dark)
      } else {
        const pulp = group(obj, 0, 0.0165, 0)
        diced(pulp, 'tomato', 43, 0, 0, 0.104, 0, 41)
        pulp.scale.y = 0.49
        if (dark) toast(batch(pulp), dark)
      }
    })
  }
  const base = {
    onion: here('onion'),
    garlic: here('garlic'),
    tomato: here('tomato'),
    stirs: Math.min(3, c.stirs),
    salt: !!c.salt,
    mixed: !!c.aromatics || !!c.baseStirs,
    pressed: Math.min(2, c.baseStirs),
  }
  const key = ['pot', 'base', !!c.oil, stage, dark, ...Object.values(base)].join('/')
  return cached(
    key,
    (obj) => {
      const p = group(obj, 0, 0.0165, 0)
      if (c.oil) {
        const r = base.onion || stage ? 0.11 : 0.087
        pool(p, paint(0xb89c48, 'liquid'), 0, 0.003, 0, r, r * 0.966, 0.003, 0.089, 0.27)
      }
      vegetables(p, stage, base)
    },
    dark,
  )
}
