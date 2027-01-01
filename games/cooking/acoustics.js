// The burner responds to the dial immediately. The food responds to the
// stored heat of the surface under it, even after the flame goes out.
const unit = (n) => Math.max(0, Math.min(1, n))
const rise = (n, low, high) => unit((n - low) / (high - low))

export function cookingLevels(g, out = {}) {
  const c = g.cook
  const { pan, pot, sheet, oven } = c.degrees
  const { left, right } = c.heat
  out.flame = unit(Math.hypot(left, right) / 3)
  out.fan = c.dial ? (g.open.oven ? 0.42 : 0.68) + 0.32 * rise(oven, 20, 200) : 0
  out.tap = g.water > 0 || g.washing > 0 ? 1 : 0
  let hiss = 0,
    crackle = 0,
    bubble = 0,
    brightness = 0
  const butter = g.loc('butter') === 'pan'
  // The last fraction of a gram of water leaves the milk solids hot
  // but nearly silent. A low flame can keep the same butter foaming longer.
  const foam = butter ? c.foam * rise(c.butterWater ?? 1, 0, 0.65) : 0
  const oilOnly =
    c.oil && (g.id === 'steak' ? g.loc('steak') !== 'pan' : g.id === 'soup' && g.loc('onion') !== 'pot')
  if (oilOnly) {
    // Shimmering oil has very little moisture. Keep it much quieter
    // than a wet ingredient hitting the same metal.
    const shimmer = g.id === 'steak' ? rise(pan, 143, 181) : rise(pot, 104, 151)
    hiss = shimmer * 0.087
    crackle = shimmer * (0.064 + 0.18 * rise(c.hotOil, 12, 95))
    brightness = shimmer
  } else if (g.id === 'soup' && c.plate.soup < 2 && g.loc('onion') === 'pot') {
    if (c.stock) {
      // A simmer has isolated bubbles. A rolling boil has a low, continuous
      // rumble too. As the broth disappears the exposed base starts spitting.
      const water = rise(c.liquid, 0.06, 0.31)
      const rolling = rise(pot, 98, 99.4) * (right > 1 ? 1 : 0.43)
      bubble = water * (0.38 * rise(pot, 82, 95) + 0.62 * rolling)
      const drying = (1 - water) * rise(pot, 92, 105)
      hiss = drying * (0.16 + 0.43 * rise(c.liquid, 0, 0.15))
      crackle = drying * 0.85
      brightness = rise(pot, 90, 120)
    } else {
      const tomato = g.loc('tomato') === 'pot'
      const garlic = g.loc('garlic') === 'pot'
      const wet = 1 - (tomato ? rise(c.drying, 150, 430) : rise(c.onion, 110, 470))
      const hot = rise(pot, 68, tomato ? 111 : 151)
      brightness = rise(pot, 84, 190) + (tomato ? hot * (1 - wet) * 0.4 : 0)
      hiss = hot * (0.28 + 0.39 * wet + (garlic && !tomato ? 0.16 : 0))
      crackle = hot * (0.36 + 0.37 * (1 - wet) + (garlic ? 0.18 : 0))
      if (tomato) bubble = 0.39 * wet * rise(pot, 83, 100)
    }
  } else if (g.id === 'eggs' && !c.plate.main && !g.load.spatula && butter) {
    brightness = rise(pan, 85, 154)
    if (g.loc('eggs') === 'pan') {
      const hot = rise(pan, 58, 108) * (0.49 + 0.51 * rise(c.eggFloor, 42, 86))
      const wet = 1 - rise(c.eggPeak, 32, 77)
      hiss = hot * (0.16 + 0.32 * wet + 0.36 * rise(pan, 113, 156))
      crackle = hot * (0.08 + 0.48 * brightness + 0.26 * rise(c.sinceFold, 42, 95))
      bubble = 0.17 * hot * wet
    } else {
      const hot = rise(c.butterTemp, 49, 99)
      hiss = hot * (0.09 + 0.38 * foam)
      crackle = hot * (0.12 + 0.18 * foam + 0.55 * rise(pan, 115, 154))
    }
  } else if (g.id === 'steak' && g.loc('steak') === 'pan' && !g.load.tongs && !c.plate.main) {
    // Turning the steak exposes a fresh, wet face. Turning back to a
    // browned face must not reset its crust or make the same rush of steam.
    const water = unit(c.surfaceWater[c.face] / 1.5)
    const wet = (1 - rise(c.sear[c.face], 3, 105)) * (1 - rise(c.dry, 0, 90))
    const froth = foam * rise(c.butterTemp, 48, 99)
    const hot = rise(pan, 74, 187)
    brightness = 0.53 * rise(pan, 91, 213) + 0.47 * rise(c.surface[c.face], 86, 183)
    hiss =
      hot * (0.33 + 0.39 * wet + 0.28 * water) + rise(pan, 65, 106) * (0.24 * froth + (0.2 * c.basting) / 40)
    crackle = hot * (0.43 + 0.39 * brightness + 0.18 * water) + 0.19 * froth
  } else if (g.id === 'salmon' && g.loc('salmon') === 'sheet' && !g.load.spatula && !c.plate.main) {
    const closed = g.loc('sheet') === 'oven' && !g.open.oven
    const hot = rise(sheet, 71, 182)
    const wet = 1 - rise(c.dry, 0, 150)
    hiss = hot * (0.25 + 0.34 * wet) * (closed ? 0.42 : 1)
    brightness = hot * (closed ? 0.07 : 0.68)
    crackle = hot * (closed ? 0.11 : 0.42)
  }
  out.hiss = unit(hiss)
  out.crackle = unit(crackle)
  out.bubble = unit(bubble)
  out.brightness = unit(brightness)
  return out
}

// Modal frequencies (Hz) and approximate decay time (seconds). Render
// short impulses once, so a rattling whisk costs just a few buffer sources.
const impacts = {
  wood: [0.11, 239, 421, 784, 1641],
  iron: [0.25, 349, 789, 1528, 2437, 4364],
  steel: [0.18, 1064, 1876, 3139, 4891, 6583],
  wire: [0.086, 2377, 2763, 4411, 5137, 6432],
  china: [0.32, 1335, 2694, 3243, 5080],
  glass: [0.33, 1850, 3287, 4991, 6840],
  thud: [0.129, 112, 201, 358, 829],
  bell: [0.86, 1691, 1701, 3496, 5014],
}
// Length, number of grains, grain width and noise colour. A negative
// coefficient emphasises high frequencies, a positive one softens them.
const textures = {
  shell: [0.097, 17, 0.007, -0.76],
  crunch: [0.115, 26, 0.014, 0.49],
  salt: [0.234, 46, 0.004, -0.87],
  leaves: [0.188, 23, 0.032, -0.19],
  rub: [0.278, 28, 0.054, 0.87],
  scrape: [0.234, 36, 0.028, 0.62],
  puff: [0.377, 34, 0.104, 0.93],
}

// A small, lazy mono bank. No worklets, per-frame sample generation or
// additional audio files. Playback-rate variation breaks up repeated hits.
export function textureBank(ctx) {
  const cache = new Map()
  const random = Math.random
  return (name) => {
    if (cache.has(name)) return cache.get(name)
    // These two long textures only contain low-frequency detail. Keep
    // their first-use synthesis and memory cost down on mobile headsets.
    const rate = Math.min(ctx.sampleRate, name === 'boil' ? 12000 : name === 'jet' ? 24000 : 32000)
    const impact = impacts[name]
    const texture = textures[name]
    const length = impact?.[0] ?? texture?.[0] ?? { jet: 1.9, boil: 2.73, drop: 0.094, pop: 0.042 }[name]
    const sample = ctx.createBuffer(1, Math.ceil(rate * length), rate)
    const data = sample.getChannelData(0)
    // A collapsing air pocket rises in pitch. Solid impacts have fixed,
    // inharmonic resonances. Both decay rapidly after the initial impulse.
    function pulse(start, seconds, hz, volume, sweep = 0) {
      const offset = Math.floor(start * rate)
      const n = Math.min(Math.floor(seconds * rate), data.length - offset)
      let phase = 0
      const decay = Math.exp(-5.6 / n)
      const step = (2 * Math.PI * hz) / rate
      for (let i = 0; i < n; i++) {
        data[offset + i] += Math.sin(phase) * volume
        phase += step * (1 + (sweep * i) / n)
        volume *= decay
      }
    }
    function noise(start, seconds, volume, colour) {
      const offset = Math.floor(start * rate)
      const n = Math.min(Math.floor(seconds * rate), data.length - offset)
      let last = 0
      for (let i = 0; i < n; i++) {
        last = colour * last + random() * 2 - 1
        const u = i / n
        data[offset + i] += last * volume * 4 * u * (1 - u)
      }
    }
    if (impact) {
      noise(0, 0.007, 0.43, 0.19)
      for (let i = 1; i < impact.length; i++) {
        pulse(0, length / (1 + (i - 1) * 0.26), impact[i], 1 / Math.sqrt(i))
      }
    } else if (texture) {
      const [, grains, width, colour] = texture
      for (let i = 0; i < grains; i++) {
        const t = (i + random()) / grains
        noise(t * (length - width), width * (0.25 + 0.75 * random()), (1 - t * 0.55) * random(), colour)
      }
    } else if (name === 'drop' || name === 'pop') {
      const wet = name === 'drop'
      pulse(0, length, wet ? 324 : 1637, 1, wet ? 1.72 : 0.41)
      pulse(0.003, length * 0.57, wet ? 731 : 3861, 0.38, 0.7)
      noise(0, length * 0.41, wet ? 0.13 : 0.57, wet ? 0.78 : -0.33)
    } else {
      // Continuous gas turbulence and a cloud of small overlapping
      // bubbles. Larger, less frequent bubbles are added live at the stove.
      let low = 0,
        body = 0
      for (let i = 0; i < data.length; i++) {
        low = low * 0.976 + random() - 0.5
        body = 0.83 * body + 0.17 * low
        data[i] = (low - 0.79 * body) * (name === 'jet' ? 1 : 0.18)
      }
      if (name === 'boil') {
        for (let i = 0; i < 236; i++) {
          pulse(random() * length, 0.042 + 0.09 * random(), 95 + random() ** 2 * 791, random(), 0.76)
        }
      }
    }
    let peak = 0,
      energy = 0
    for (let i = 0; i < data.length; i++) {
      peak = Math.max(peak, Math.abs(data[i]))
      energy += data[i] ** 2
    }
    // Normalise the noise beds by energy too, so a single random bubble
    // cannot set the perceived level of a whole simmer.
    const rms = name === 'boil' ? 0.175 : 0.24
    const scale = Math.max(peak, Math.sqrt(energy / data.length) / rms) || 1
    for (let i = 0; i < data.length; i++) {
      const edge = Math.min(1, i / 6, (data.length - i - 1) / 40)
      data[i] *= edge / scale
    }
    cache.set(name, sample)
    return sample
  }
}
