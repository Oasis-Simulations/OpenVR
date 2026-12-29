import {
  group,
  box,
  ball,
  ring,
  cylinder,
  paint,
  shade,
  randomStream,
  PI,
  TAU,
  half,
  batch,
  add,
} from './geometry.js'
import { food, leaf, slice, diced, curds } from './food.js'
import { plate } from './equipment.js'
import { browning, brothLevel, eggStage, fishStage, brothSurface, steakFinish } from './cooking.js'

// Cache the generated meshes by preparation stage. A reset or a new recipe
// can reuse them. Do not reallocate food geometry on animation frames.
const stages = new Map()
function cached(key, build) {
  if (!stages.has(key)) {
    const p = group()
    build(p)
    batch(p)
    stages.set(key, p)
  }
  return stages.get(key).clone()
}
// The food generator reuses geometry and materials. Work only on the new,
// batched vertices for this stage. A burnt serving must never tint the next
// fresh ingredient, the utensil carrying it, or its porcelain plate.
function toast(p, grade) {
  if (!grade) return
  batch(p)
  for (const mesh of p.children) {
    const { position: pos, color } = mesh.geometry.attributes
    if (!color || mesh.material.transparent) continue
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        y = pos.getY(i),
        z = pos.getZ(i)
      const uneven =
        Math.sin(138 * x - 41 * z) + 0.61 * Math.cos(269 * z + y * 207) + 0.37 * Math.cos(511 * x + 240 * z)
      const k = Math.max(0, Math.min(1, grade * 0.231 + uneven * 0.126))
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

export function itemModel(g, id, leftBehind = false) {
  const item = g.items[id],
    c = g.cook,
    p = c.plate
  const count = g.cutsNeeded(id)
  const inHand = g.held(id)
  const n = id === 'eggs' && !inHand ? 3 - c.cracked : 1
  if ((id === 'tomato' || id === 'mozzarella') && g.id === 'caprese' && g.chopped(id)) {
    const remaining = leftBehind ? 3 - p[id] : inHand ? 1 : 4 - p[id]
    return cached(id + '-slices-' + remaining, (obj) => {
      for (let i = 0; i < remaining; i++) {
        const x = (i - 0.5 * (remaining - 1)) * 0.033
        shade(obj, x, 0, 0, 0.156, 0.148, 0.45)
        slice(obj, id, x, 0.004 + i * 0.0035, 0, [0.032, i * 0.932, 0.181], 0.047, 0.011)
      }
    })
  }
  if (id === 'tomato' && g.id === 'soup' && g.chopped(id)) {
    return cached('pieces', (obj) => diced(obj, 'tomato', 35, 0, 0, 0.078, 0))
  }
  if (id === 'garlic' && item.place !== 'home') {
    return cached('cloves-' + g.id + '-' + item.cuts, (obj) => {
      if (!item.cuts) {
        obj.add(food('cloves'))
        return
      }
      if (g.id === 'steak') {
        const f = food('cloves')
        f.scale.set(1.4, 0.51, 1.3)
        obj.add(f)
      } else diced(obj, 'garlic', 10 + item.cuts * 5, 0, 0, 0.039, 0)
    })
  }
  if (id === 'tomato' && g.id === 'soup') {
    return cached('pair' + item.cuts, (obj) => {
      for (const side of [-1, 1]) {
        const cuts = side === -1 ? Math.min(2, item.cuts) : Math.max(0, item.cuts - 2)
        const portion = group(obj, side * 0.046, 0, 0)
        if (cuts) diced(portion, 'tomato', 9 * cuts, -0.023, 0, 0.041, 0)
        if (side === -1 && cuts >= 2) continue
        const one = food(id, { variant: side + 1 })
        one.scale.set(0.86 - 0.26 * cuts, 0.86 - 0.09 * cuts, 0.86)
        one.position.x = 0.014 * cuts
        portion.add(one)
      }
    })
  }
  return food(id, { cuts: item.cuts, total: count, n })
}

function dress(p, oil, salt, r = 0.102, y = 0.022, seed = 123) {
  const rnd = randomStream(seed)
  if (oil)
    for (let i = 0; i < 9; i++) {
      const a = rnd() * TAU,
        d = Math.sqrt(rnd()) * r
      const rx = 0.0018 + rnd() * 0.004
      ball(
        p,
        paint(i % 2 ? 0xc39214 : 0xa7900d, 'liquid'),
        d * Math.sin(a),
        y,
        d * Math.cos(a),
        rx,
        0.0007,
        0.002 + rnd() * 0.004,
        7,
      )
    }
  if (salt)
    for (let i = 0; i < 12; i++) {
      const a = rnd() * TAU,
        d = Math.sqrt(rnd()) * r
      box(
        p,
        r > 0.05 && i % 4 === 0 ? 0x484031 : 0xfffae8,
        d * Math.sin(a),
        y + 0.0012,
        d * Math.cos(a),
        0.00175,
        0.0012,
        0.002,
        0,
        [0.31, a, 0],
      )
    }
}
export function garnish(p, y, scale = 1) {
  const sub = group(p, 0, y, 0)
  sub.scale.setScalar(scale)
  for (let i = 0; i < 5; i++)
    leaf(
      sub,
      0,
      0.003,
      0,
      0.057 + 0.006 * (i % 2),
      0.037,
      [0x2b730a, 0x458c10, 0x60aa1e][i % 3],
      [-0.26 - (i % 3) * 0.074, i * 1.256, 0.047 * i],
      true,
    )
}
function soup(p, y, r, herbs, seed) {
  cylinder(p, paint(0xffe4d7, 'broth'), 0, y - 0.008, 0, r, 0.017, r, 48)
  const rnd = randomStream(seed)
  for (let i = 0; i < 38; i++) {
    const a = rnd() * TAU,
      d = Math.sqrt(rnd()) * (r - 0.013)
    const radius = 0.004 + rnd() * 0.013
    ball(
      p,
      paint([0xd8470e, 0xcf3213, 0xe43f0e, 0xae2208][i % 4], 'skin'),
      Math.cos(a) * d,
      y,
      Math.sin(a) * d,
      radius,
      0.002 + rnd() * 0.004,
      radius * 0.7,
      8,
      [0, a, 0],
    )
  }
  if (herbs) garnish(p, y + 0.006, 0.78)
}
function roasted(p, stage, lemon) {
  const m = group(p, 0, 0, 0)
  const fish = food('salmon', { stage })
  fish.position.z = -0.046
  m.add(fish)
  const green = food('asparagus', { cuts: 1, total: 1 })
  green.position.set(-0.018, 0, 0.051)
  m.add(green)
  if (lemon)
    for (let i = 0; i < 3; i++)
      slice(m, 'lemon', i * 0.039 - 0.058, 0.047 + i * 0.001, -0.056, [0.026, i * 0.12, -0.142], 0.031, 0.006)
  return m
}
function addSteak(parent, finish) {
  const piece = food('steak', { stage: 2, faces: finish.faces })
  if (finish.turned) {
    piece.rotation.x = PI
    piece.position.y = 0.038
  }
  parent.add(piece)
  toast(parent, finish.glaze)
}

export function plateModel(g) {
  const { plate: contents, oil, salt } = g.cook
  const deep = g.id === 'soup',
    dark = browning(g.cook)
  const steak = contents.main && g.id === 'steak' ? steakFinish(g.cook) : null
  const key = [
    'plate',
    g.id,
    steak?.key ?? dark,
    contents.main,
    contents.soup,
    contents.sequence.join(''),
    +(g.loc('basil') === 'plate'),
    +(g.loc('chives') === 'plate'),
    !!oil,
    !!salt,
  ].join('/')
  const visual = cached(key, (p) => {
    plate(p, 0, 0, 0, 0.157, deep)
    makerMark(p, 0.145, deep ? 0.0894 : 0.034, 0x296756)
    if (g.id === 'caprese') {
      for (let i = 0; i < contents.sequence.length; i++) {
        const angle = (i * PI) / 4
        const x = Math.sin(angle) * 0.069,
          z = Math.cos(angle) * 0.069
        const sub = group(p, x, 0.029, z, angle)
        shade(sub, 0, -0.013, 0, 0.128, 0.128, 0.48)
        const s = slice(sub, contents.sequence[i], 0, 0, 0, [0, 0, -0.281], 0.048, 0.013)
        dress(s, oil, salt, 0.041, 0.0137, 173 + i * 439)
      }
      if (g.loc('basil') === 'plate') garnish(p, 0.036, 1.17)
    }
    if (!contents.main) return
    shade(p, 0, 0.016, 0, 0.28, 0.236, 0.43)
    if (g.id === 'eggs') {
      const scrambled = group(p)
      curds(group(scrambled, 0, 0.02, 0), 1.16, 0.085)
      curds(group(scrambled, 0, 0.033, 0), 0.32, 0.045, 157)
      toast(scrambled, dark)
      if (g.loc('chives') === 'plate') diced(p, 'chives', 44, 0, 0, 0.072, 0.046)
    }
    if (g.id === 'steak') {
      const s = group(p, 0, 0.023, 0, -0.36)
      addSteak(s, steak)
      const butter = group(s, 0, 0.04, 0, 0.24)
      butter.scale.set(0.62, 0.39, 0.84)
      butter.add(food('butter'))
      const sprig = add(s, food('rosemary'), 0.022, 0.051, -0.011, 0.56)
      sprig.scale.setScalar(0.66)
      add(s, food('cloves', { stage: 1 }), 0.043, -0.002, 0.076, -0.34)
      dress(s, true, true, 0.054, 0.038)
    }
    if (g.id === 'salmon') toast(roasted(group(p, 0, 0.021, 0, -0.25), 2, true), dark)
  })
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
  return cached('served-broth/' + portions + '/' + dark, (broth) => {
    soup(broth, 0, 0.109 + 0.014 * portions, true, 12)
    toast(broth, dark)
  })
}
export function trayContents(g) {
  if (g.cook.plate.main || g.load.spatula === 'salmon') return null
  const has = (id) => g.loc(id) === 'sheet',
    stage = fishStage(g.cook),
    dark = browning(g.cook)
  return cached(
    ['tray', has('salmon'), has('lemon'), has('asparagus'), stage, dark, !!g.cook.oil, !!g.cook.salt].join(
      '/',
    ),
    (obj) => {
      const p = group(obj, 0, 0.02, 0)
      if (has('salmon')) {
        toast(roasted(p, stage, has('lemon')), dark)
        dress(p, g.cook.oil, g.cook.salt, 0.064, 0.044)
      } else if (has('asparagus')) add(p, food('asparagus', { cuts: 1 }), 0, 0, 0.06)
    },
  )
}
export function mixture(g, cracked) {
  const c = g.cook
  return cached(['mix', cracked, Math.min(c.whisk, 5), g.loc('eggs') === 'pan'].join('/'), (obj) => {
    if (cracked === 0 || g.loc('eggs') === 'pan') return
    const y = 0.041 + cracked * 0.006
    cylinder(obj, paint(c.whisk < 3 ? 0xffdf91 : 0xffb713, 'liquid'), 0, y, 0, 0.083, 0.012, 0.09, 32)
    for (let i = 0; i < cracked; i++) {
      const a = (i * TAU) / 3
      if (c.whisk < 4)
        ball(
          obj,
          paint(0xff8e02, 'liquid'),
          Math.cos(a) * 0.039,
          y + 0.009,
          Math.sin(a) * 0.039,
          0.023 + 0.005 * c.whisk,
          0.016 - c.whisk * 0.004,
          0.023,
          20,
        )
      if (c.whisk > 0) ring(obj, 0xffdb49, 0, y + 0.006, 0, 0.028 + i * 0.016, 0.0012)
    }
  })
}
export function inTool(g, id) {
  const load = g.load[id]
  if (!load) return null
  const dark = load === 'raw' ? 0 : browning(g.cook)
  const steak = load === 'steak' ? steakFinish(g.cook) : null
  return cached('on-' + id + load + (steak?.key ?? dark), (obj) => {
    const end = group(obj, 0, 0.15, 0, [half, 0, 0])
    if (steak) return addSteak(end, steak)
    if (load === 'soup') soup(end, 0.014, 0.04, false, 32)
    if (load === 'scramble') curds(end, 0.72, 0.052)
    if (load === 'salmon') roasted(end, 2, true)
    if (load === 'raw') end.add(food('steak'))
    toast(end, dark)
  })
}
export function panContents(g) {
  const c = g.cook,
    here = (id) => g.loc(id) === 'pan'
  const egg = here('eggs') && !c.plate.main && !g.load.spatula
  const curd = eggStage(c),
    dark = browning(c)
  const searing = here('steak') && !c.plate.main && !g.load.tongs
  const oil = !!c.oil && g.id === 'steak'
  return cached(
    [
      'pan',
      oil,
      here('butter'),
      here('garlic'),
      here('rosemary'),
      Math.ceil(c.foam * 6),
      egg,
      curd,
      searing,
      dark,
      c.foam === 1,
    ].join('/'),
    (obj) => {
      const p = group(obj, 0, 0.018, 0)
      if (oil || here('butter'))
        cylinder(
          p,
          paint(dark > 1 ? 0x783308 : here('butter') ? 0xf39923 : 0xb1921d, 'liquid'),
          0,
          0.002,
          0,
          0.122,
          0.004,
          0.122,
          40,
        )
      if (here('butter') && g.id === 'eggs' && c.foam < 1) {
        const butter = food('butter')
        butter.scale.setScalar(1 - (0.8 * Math.ceil(c.foam * 6)) / 6)
        add(p, butter, 0, 0.005, 0)
      }
      if (searing) {
        if (here('garlic')) add(p, food('cloves', { stage: 1 }), -0.021, 0.006, 0.092, -0.12)
        if (here('rosemary')) add(p, food('rosemary'), 0.003, 0.05, 0.007, -0.22)
        if (here('butter') && c.foam < 1) {
          const b = food('butter')
          b.scale.set(0.72, 0.38, 0.64).multiplyScalar(1 - (0.8 * Math.ceil(c.foam * 6)) / 6)
          add(p, b, 0.002, 0.007, -0.087, 0.158)
        }
      }
      if (egg) {
        const m = group(p, 0, 0.01, 0)
        cylinder(m, paint(curd > 5 ? 0xffc832 : 0xffac13, 'liquid'), 0, 0.003, 0, 0.125, 0.01, 0.123, 36)
        curds(group(m, 0, 0.007, 0), curd / 7, 0.111)
      }
      toast(p, dark)
    },
  )
}
export function potContents(g) {
  const c = g.cook,
    here = (id) => g.loc(id) === 'pot'
  const ladled = c.plate.soup + (g.load.ladle ? 1 : 0)
  return cached(
    [
      'pot',
      g.id,
      c.oil > 0,
      here('onion'),
      here('garlic'),
      here('tomato'),
      c.stock > 0,
      here('basil'),
      c.onion > 210,
      ladled,
      browning(c),
      brothLevel(c),
    ].join('/'),
    (obj) => {
      if (g.id !== 'soup') return
      const p = group(obj, 0, 0.02, 0)
      if (c.stock) {
        const y = brothSurface(c, ladled) - 0.02
        if (y > 0.007) soup(p, y, 0.131, here('basil'), 88)
        else diced(p, 'tomato', 45, 0, 0, 0.114, 0.008)
      } else {
        if (c.oil) cylinder(p, paint(0xe7a825, 'liquid'), 0, 0.002, 0, 0.117, 0.004, 0.117, 36)
        if (here('onion')) {
          const onions = group(p)
          diced(onions, 'onion', 44, 0, 0, 0.104, 0.004)
          if (c.onion > 210) {
            onions.scale.y = 0.64
            batch(onions)
            for (const node of onions.children) {
              const rgb = node.geometry.attributes.color
              if (!rgb) continue
              for (let i = 0; i < rgb.count; i++)
                rgb.setXYZ(i, 0.22 + rgb.getX(i) * 0.72, 0.19 + rgb.getY(i) * 0.57, 0.11 + rgb.getZ(i) * 0.35)
            }
          }
        }
        if (here('garlic')) diced(p, 'garlic', 26, 0, 0, 0.096, 0.012)
        if (here('tomato')) {
          diced(p, 'tomato', 53, 0, 0, 0.106, 0.019)
          cylinder(p, paint(0xb33110, 'liquid'), 0, 0.018, 0, 0.123, 0.021, 0.125, 36)
        }
      }
      toast(p, browning(c))
    },
  )
}
