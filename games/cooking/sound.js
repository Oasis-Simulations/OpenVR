import kitchen from './assets/kitchen.mp3'
import garden from './assets/garden.mp3'
import chef from './assets/chef.mp3'
import { cookingLevels, textureBank } from './acoustics.js'

// The narration is a single local recording. Silence between sentences
// keeps individual cues independently playable on browsers and headsets.
const cues = [
  [0.08, 5.97],
  [6.67, 12.5],
  [13.25, 19.42],
  [20.14, 24.96],
  [25.65, 31.89],
  [32.55, 36.4],
  [37.05, 42.26],
  [42.96, 48.92],
  [49.56, 54.27],
  [55.09, 59.89],
  [60.52, 65.36],
  [66.09, 72.24],
  [72.96, 79.22],
  [79.84, 85.44],
  [86.05, 92.01],
  [92.65, 96.2],
  [97.44, 101.35],
  [101.91, 107.08],
]
export const captions = [
  "Welcome to my kitchen! I'm Chef Lucia. Choose a recipe, or let's make a salad.",
  'Curl your fingertips under and tuck your thumb back. Let the knife do the work.',
  'Match the thickness of the cheese to the tomato, so you taste both in every bite.',
  'Alternate the slices on the plate. Save the basil for the end.',
  'Chop the chives before you crack the eggs. Once the pan is hot, things move quickly.',
  'Whisk until there are no streaks of white left.',
  'Keep the heat low. Sweep across the bottom until the eggs are set.',
  'For a sweet soup, soften the onion gently. Add the garlic just before the tomatoes.',
  'See those big bubbles? Turn the heat down to a gentle simmer.',
  'Take the pot off the heat before you add the fresh basil.',
  'Pat the steak dry. Moisture turns to steam and slows down browning.',
  'Lower the heat before you add the butter. Spoon it over the steak as it foams.',
  'Check the thickest part with your thermometer. Give the steak at least three minutes to rest.',
  'Trim the woody ends off the asparagus. Spread the spears in a single layer.',
  'Use a dry oven mitt. Check the center of the salmon with a clean thermometer.',
  'Bring your dish to the counter and ring the bell.',
  "Beautiful work, chef! I'd be proud to serve that.",
  "Nice work. Let's look at what you can improve on the next plate.",
]

const between = (lo, hi) => lo + Math.random() * (hi - lo)
const unit = (n) => Math.max(0, Math.min(1, n))
const materials = {
  pan: 'iron',
  pot: 'iron',
  sheet: 'iron',
  tongs: 'steel',
  ladle: 'steel',
  knife: 'steel',
  whisk: 'wire',
  spoon: 'wood',
  pepper: 'wood',
  spatula: 'rub',
  mitt: 'rub',
  towel: 'leaves',
  plate: 'china',
  mix: 'china',
  salt: 'china',
  stoveSalt: 'china',
  oil: 'glass',
  searOil: 'glass',
  stoveOil: 'glass',
  stock: 'crunch',
  probe: 'steel',
  chives: 'leaves',
  basil: 'leaves',
  rosemary: 'leaves',
  asparagus: 'crunch',
}
const chops = [0.077, 1.115, 2.096, 3.096]

// Blend the tail into the lead-in before the first playback. No timer or
// second looping source is needed at the seam, even as playback rate changes.
function joinLoop(buffer, from, to) {
  const rate = buffer.sampleRate
  const n = Math.floor(0.075 * rate)
  const first = Math.round(from * rate)
  const end = Math.round(to * rate)
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel)
    for (let i = 0; i < n; i++) {
      const w = i / n
      samples[end - n + i] = samples[end - n + i] * Math.sqrt(1 - w) + samples[first + i] * Math.sqrt(w)
    }
  }
  return (first + n) / rate
}

export function kitchenAudio(g) {
  let ctx,
    master,
    effects,
    bank,
    recording,
    speech,
    current,
    pending,
    closed = false
  let muted = false,
    paused = false,
    nextBubble = 0,
    nextPop = 0,
    liftedUntil = 0
  const mix = {}
  const previous = { left: 0, right: 0, pot: 20, stroke: -1, vessel: null }
  const voices = new Set()
  const loops = new Map()
  const targets = new WeakMap()
  const hidden = () => !!globalThis.document?.hidden

  // Comparing against the previous target avoids queuing identical ramps
  // at headset frame rate while an AudioParam is still approaching it.
  function ramp(param, value, seconds = 0.065) {
    const last = targets.get(param)
    if (last === value || (value && Math.abs(last - value) < Math.abs(value) * 0.005)) return
    targets.set(param, value)
    param.setTargetAtTime(value, ctx.currentTime, seconds)
  }
  function gainTo(output, level) {
    const node = ctx.createGain()
    node.gain.value = level
    node.connect(output)
    return node
  }
  function loop(name, buffer, start = 0, end = buffer.duration) {
    const node = ctx.createBufferSource()
    const gain = gainTo(effects, 0)
    node.buffer = buffer
    node.loop = true
    node.loopStart = start
    node.loopEnd = end
    let filter
    if (name === 'fry' && ctx.createBiquadFilter) {
      filter = ctx.createBiquadFilter()
      filter.type = 'lowpass'
      filter.Q.value = -2
      node.connect(filter)
      filter.connect(gain)
    } else node.connect(gain)
    node.start(0, start)
    const layer = { node, gain, filter }
    loops.set(name, layer)
    return layer
  }
  function level(name, volume, rate = 1, cutoff) {
    let layer = loops.get(name)
    if (!layer && volume > 0 && (name === 'jet' || name === 'fan' || name === 'boil')) {
      layer = loop(name, bank(name === 'fan' ? 'jet' : name))
    }
    if (!layer) return
    ramp(layer.gain.gain, volume, volume ? 0.06 : 0.026)
    ramp(layer.node.playbackRate, rate, 0.14)
    if (layer.filter) ramp(layer.filter.frequency, cutoff)
  }
  function stop(voice) {
    if (voice === current) current = null
    const now = ctx.currentTime
    if (!closed && now > voice.start && voice.gain.cancelScheduledValues) {
      // Stop mid-word and mid-stroke without cutting the waveform at a
      // non-zero sample. Future layers can be discarded immediately.
      voice.gain.cancelScheduledValues(now)
      voice.gain.setTargetAtTime(0, now, 0.002)
      voice.node.stop(now + 0.012)
      return
    }
    voice.node.stop()
    voice.disconnect()
  }
  function play(buffer, volume, rate, delay, from = 0, to = buffer?.duration, priority = false) {
    const narration = buffer === speech
    // Leave two slots for a warning or timer during rapid utensil strokes.
    if (!buffer || volume <= 0 || (!narration && voices.size >= (priority ? 24 : 22))) return
    const node = ctx.createBufferSource()
    const gain = gainTo(narration ? master : effects, 0)
    const start = ctx.currentTime + delay
    const end = start + (to - from) / rate
    const voice = { node, start, gain: gain.gain, disconnect }
    node.buffer = buffer
    node.playbackRate.value = rate
    node.connect(gain)
    gain.gain.setValueAtTime(0, start)
    gain.gain.linearRampToValueAtTime(volume, start + 0.001)
    gain.gain.setValueAtTime(volume, end - Math.min(0.016, (end - start) / 4))
    gain.gain.linearRampToValueAtTime(0, end)
    voices.add(voice)
    function disconnect() {
      node.onended = null
      node.disconnect()
      gain.disconnect()
      voices.delete(voice)
      if (voice === current) current = null
    }
    node.onended = disconnect
    node.start(start, from, to - from)
    return voice
  }
  function clear(all) {
    for (const v of voices) if (all || v !== current) stop(v)
    if (all) pending = undefined
    nextBubble = nextPop = liftedUntil = 0
    previous.vessel = null
  }
  function syncPause() {
    // Pause can start in the same frame as a menu click or the service
    // bell. Cancel earlier strokes before scheduling those new sounds.
    if (g.paused && !paused) clear(false)
    paused = g.paused
  }
  function voice(index) {
    if (!g.voice || !cues[index]) return
    const [a, b] = cues[index]
    g.caption = { text: captions[index], until: performance.now() + (b - a + 0.26) * 1000, index }
    if (closed || !g.sound || hidden()) return
    if (!speech) {
      pending = index
      return
    }
    if (current) stop(current)
    current = play(speech, 2.15, 1, 0, a, b)
  }
  function unlock() {
    if (closed) return
    if (!ctx) {
      try {
        const Context = globalThis.AudioContext || globalThis.webkitAudioContext
        ctx = new Context()
        bank = textureBank(ctx)
        // Leave normal contacts linear and round off coincident peaks only.
        const ceiling = ctx.createWaveShaper?.()
        if (ceiling) {
          ceiling.curve = Float32Array.from({ length: 1025 }, (_, i) => {
            const x = i / 512 - 1
            return x / (1 + Math.max(0, Math.abs(x) - 0.7) ** 2)
          })
          ceiling.connect(ctx.destination)
        }
        master = gainTo(ceiling || ctx.destination, g.sound && !hidden() ? 0.82 : 0)
        effects = gainTo(master, 1)
        globalThis.document?.addEventListener('visibilitychange', update)
        // Some WebKit versions only have callbacks. Modern browsers can
        // deliver both a callback and a promise for the same decode.
        const decode = (bytes, ready) => {
          let done = false
          const accept = (b) => {
            if (closed || done) return
            done = true
            ready(b)
          }
          const result = ctx.decodeAudioData(bytes.slice().buffer, accept, () => {})
          result?.then(accept, () => {})
        }
        decode(kitchen, (b) => {
          recording = b
          const start = joinLoop(b, 19.01, 26.25)
          const water = joinLoop(b, 10.93, 12.56)
          loop('fry', b, start, 26.25)
          loop('tap', b, water, 12.56)
        })
        decode(garden, (b) => loop('room', b, joinLoop(b, 0.41, 23.6), 23.6))
        decode(chef, (b) => {
          speech = b
          if (pending !== undefined) voice(pending)
          pending = undefined
        })
      } catch {
        dispose()
        g.feedback('Sound isn’t available in this browser.')
        return
      }
    }
    if (ctx.state === 'suspended' || ctx.state === 'interrupted') ctx.resume().catch(() => {})
  }

  const hit = (name, volume, rate = 1, delay = 0) => play(bank(name), volume, rate, delay)
  const clip = (a, b, volume, rate = 1, delay = 0) => play(recording, volume, rate, delay, a, b)
  function splash(volume, rate, delay) {
    clip(10.373, 10.792, volume, rate, delay)
    hit('drop', 0.091 * volume, between(0.78, 1.15) * rate, delay + 0.042)
  }
  function steam(temp, volume, delay = 0) {
    const hot = unit((temp - 66) / 98)
    if (!hot) return
    clip(26.455, 27.35, 2.1 * Math.sqrt(hot) * volume, 0.81 + hot * 0.26, delay)
    hit('puff', 0.13 * hot * volume, 1.13 + hot, delay)
  }
  function cut(e, pitch) {
    const id = e.id
    const crush = id === 'garlic' && g.id === 'steak'
    const soft = id === 'mozzarella'
    const light = id === 'chives'
    const wet = id === 'tomato' || id === 'lemon'
    const speed = Number.isFinite(e.speed) ? Math.max(0, e.speed) : 0.55
    const draw = Number.isFinite(e.draw) && !crush ? unit(e.draw / 0.09) : 0
    const force = (0.57 + (0.86 * speed) / (speed + 0.55)) * (1 - 0.31 * draw)
    const start = e.physical ? 0 : 0.065
    const offset = chops[Math.floor(Math.random() * chops.length)]
    // First the skin or fibres give, then the edge meets the oak board.
    if (soft) hit('rub', 0.069, pitch * 1.43, start)
    else
      hit(
        light ? 'leaves' : 'crunch',
        (id === 'tomato' ? 0.048 : 0.106) * force,
        pitch * (light ? 2.2 : 1.3),
        start,
      )
    if (id === 'lemon') hit('shell', 0.064, pitch * 1.32, start)
    if (wet || soft) clip(10.381, 10.521, soft ? 0.51 : 1.04, pitch * (soft ? 0.73 : 1.42), start)
    if (draw) hit('scrape', draw * 0.073, pitch * (1.74 - 0.65 * draw), start)
    const contact = start + (e.physical ? 0.007 : 0.065)
    const weight = crush ? 1.12 : soft ? 0.42 : light ? 0.58 : 0.83
    clip(offset, offset + 0.28, force * weight, pitch * (crush ? 0.69 : light ? 1.36 : 1), contact)
    hit('wood', 0.095 * weight * force, pitch * (crush ? 0.69 : 1), contact + 0.016)
    if (crush || id === 'asparagus') hit('shell', 0.09, pitch * 0.63, start + 0.014)
  }
  function contact(e, pitch) {
    const grab = e.type === 'grab'
    const id = e.id
    const where = e.type === 'plate' ? 'plate' : e.place || g.loc(id)
    const material = materials[id] || 'thud'
    const heavy = id === 'sheet' || id === 'pot' || id === 'pan'
    const padded = heavy && (g.items[id].withMitt || g.cook.degrees[id] > 52)
    const level = (grab ? 0.044 : heavy ? 0.16 : 0.096) * (padded ? 0.68 : 1)
    if (id === 'pot' || id === 'mix') pitch *= 0.8
    if (id === 'sheet') pitch *= 1.24
    if (id === 'sheet' && (where === 'oven' || (g.cook.roast && !grab))) {
      hit('scrape', 0.114, pitch * 0.68)
      hit('steel', 0.087, pitch * 0.64, 0.131)
    }
    if (heavy || id === 'mix' || id === 'plate') {
      clip(4.435, 4.852, grab ? 0.23 : 0.54, pitch * (heavy ? 0.75 : 1.04))
    }
    if (id === 'tomato' || id === 'mozzarella') {
      const wet = id === 'tomato'
      clip(10.38, 10.524, (wet ? 0.81 : 0.45) * (grab ? 0.48 : 1), pitch * (wet ? 1.33 : 0.72))
      pitch *= wet ? 1.32 : 0.79
    }
    if (e.type === 'plate' && (id === 'spatula' || id === 'tongs')) {
      hit('thud', 0.11, pitch * (id === 'tongs' ? 0.8 : 1.2))
    }
    hit(material, level, pitch * (grab ? 1.19 : 1), heavy && !grab ? 0.095 : 0)
    if (grab) return
    if (where === 'plate' || where === 'rest' || where === 'prepMat') {
      if (material !== 'leaves') hit('china', material === 'thud' ? 0.024 : 0.067, pitch, 0.024)
    } else if (where === 'board' || (id === 'knife' && where === 'home')) {
      hit('wood', 0.082, pitch * 0.79, 0.011)
    } else if (where === 'pan' || where === 'pot') {
      const temp = id === 'tomato' ? previous.pot : g.cook.degrees[where]
      if (id !== 'basil') steam(e.temperature ?? temp, id === 'steak' ? 1.5 : 0.79)
    } else if (where === 'sheet') hit('iron', 0.05, pitch * 0.82, 0.018)
  }
  function stir(e, pitch) {
    const c = g.cook
    const start = e.physical ? 0 : 0.051
    // A quick return stroke compresses the swish and the two rim taps.
    if (e.physical && e.target === previous.vessel) {
      pitch *= 1 + 0.28 * unit((0.41 - (ctx.currentTime - previous.stroke)) / 0.32)
    }
    previous.stroke = ctx.currentTime
    previous.vessel = e.target
    if (e.target === 'mix') {
      // Wire loops chatter twice per circuit. As the whites break down
      // the wet strokes get lighter and faster.
      const speed = pitch * (1 + Math.min(c.whisk, 5) * 0.061)
      clip(7.563, 8.027, 0.87, 1.43 * speed, start)
      hit('wire', 0.081, speed, start)
      hit('china', 0.053, pitch * 0.9, start + 0.014)
      hit('wire', 0.066, speed * 0.89, start + 0.16 / speed)
      hit('scrape', 0.047, speed * 1.25, start + 0.078)
    } else if (e.target === 'pan') {
      const set = unit((c.eggPeak - 31) / 40)
      hit('rub', 0.068 + 0.055 * set, pitch * 0.91, start)
      clip(8.129, 8.544, 0.83 - set * 0.62, pitch, start)
      hit('thud', 0.043 + 0.056 * set, pitch * 1.34, start + 0.17)
    } else {
      const broth = c.stock ? unit((c.liquid - 0.06) / 0.78) : 0
      hit('wood', 0.084, pitch * 0.9, start)
      hit('iron', 0.072 - 0.031 * broth, pitch * 0.9, start + 0.017)
      hit('scrape', 0.096 - 0.055 * broth, pitch * 0.72, start)
      if (broth) splash(0.83 * broth, pitch * 0.92, start + 0.034)
      else clip(7.68, 8.04, 0.76, pitch * 0.98, start)
    }
  }
  function pour(e, pitch) {
    const start = e.physical ? 0 : 0.127
    const volume = Number.isFinite(e.portion) ? 0.63 + 0.43 * unit(e.portion) : 1
    switch (e.id) {
      case 'salt':
      case 'stoveSalt':
        hit('salt', 0.136 * volume, pitch, start)
        hit('salt', 0.081 * volume, pitch * 1.2, start + 0.17)
        break
      case 'pepper':
        hit('wood', 0.092, pitch * 1.21, start)
        hit('crunch', 0.132, pitch * 0.74, start)
        hit('crunch', 0.117, pitch * 0.63, start + 0.186)
        break
      case 'mix':
        clip(11.114, 11.592, 1.36, pitch * 0.78, start)
        hit('drop', 0.108, pitch * 0.61, start + 0.028)
        steam(g.cook.degrees.pan, 0.84, start + 0.041)
        break
      case 'ladle':
        hit('china', 0.073, pitch * (g.cook.plate.soup > 1 ? 0.84 : 1), start)
        splash(1.16, pitch * 0.86, start)
        hit('drop', 0.058, pitch * 1.24, start + 0.38)
        break
      case 'stock':
        clip(11.121, 12.351, 1.92 * volume, pitch * 1.36, start)
        hit('drop', 0.111, pitch * 0.58, start)
        hit('drop', 0.09, pitch * 0.68, start + 0.171)
        steam(e.temperature ?? previous.pot, 0.51, start)
        break
      default:
        // A narrow oil stream and the last viscous drop from the neck.
        clip(12.255, 12.839, 1.46 * volume, pitch * 1.28, start)
        hit('drop', 0.073, pitch * 0.79, start + 0.033)
        hit('drop', 0.051, pitch * 1.12, start + 0.362)
    }
  }
  function effect(e) {
    if (e.type === 'start') {
      clear(true)
      previous.left = previous.right = 0
      previous.pot = 20
      g.caption = null
      return
    }
    if (e.type === 'voice') return voice(e.index)
    if (!g.sound || !master || closed || hidden()) return
    syncPause()
    if (g.paused && e.type !== 'click' && e.type !== 'serve') return
    const pitch = between(0.93, 1.07)
    const c = g.cook
    switch (e.type) {
      case 'cut':
        return cut(e, pitch)
      case 'grab':
      case 'place':
      case 'plate':
        return contact(e, pitch)
      case 'stir':
        return stir(e, pitch)
      case 'pour':
        return pour(e, pitch)
      case 'crack':
        hit('china', 0.084, pitch * (1.14 - 0.054 * c.cracked))
        hit('shell', 0.193, pitch * 1.17)
        hit('shell', 0.127, pitch * 0.78, 0.074)
        clip(8.135, 8.309, 0.82, pitch * 1.28, 0.142)
        splash(0.96, pitch * 0.83, 0.328)
        break
      case 'scoop':
        if (e.id === 'ladle') {
          hit('iron', 0.106, pitch * 0.87)
          hit('steel', 0.076, pitch, 0.033)
          splash(0.89, pitch, 0.079)
          hit('drop', 0.046, pitch * 1.36, 0.397)
        } else if (e.id === 'tongs') {
          hit('steel', 0.128, pitch)
          hit('thud', 0.097, pitch * 0.87, 0.073)
        } else {
          hit('scrape', 0.096, pitch * 0.86)
          hit(e.target === 'sheet' ? 'iron' : 'rub', 0.061, pitch, 0.057)
        }
        break
      case 'baste':
        hit('wood', 0.093, pitch)
        clip(12.171, 12.571, 1.4, pitch * 1.25, 0.116)
        steam(c.degrees.pan, 0.83, 0.236)
        break
      case 'flip': {
        hit('steel', 0.129, pitch)
        clip(8.131, 8.422, 0.87, pitch * 1.15)
        const landing = 0.53
        liftedUntil = ctx.currentTime + landing
        hit('thud', 0.19, pitch * 0.81, landing)
        steam(c.degrees.pan, 1.28 - 0.7 * unit(c.sear[c.face] / 80), landing)
        break
      }
      case 'probe':
        hit('thud', 0.052, pitch * 1.55)
        hit('steel', 0.033, pitch * 1.64, e.physical ? 0.03 : 0.261)
        break
      case 'spill':
        splash(1.44, pitch * 0.75, 0)
        hit('drop', 0.068, pitch * 1.23, 0.241)
        break
      case 'water':
        splash(0.85, pitch * 1.34, 0)
        if (g.washing) hit('rub', 0.061, pitch, 0.127)
        break
      case 'wipe':
        hit('leaves', 0.074, pitch)
        hit('rub', 0.095, pitch, 0.116)
        break
      case 'door':
        hit(e.id === 'drawer' ? 'scrape' : 'rub', 0.079, pitch * 0.73)
        clip(5.884, 6.287, e.open ? 0.35 : 0.61, pitch * 0.69, e.open ? 0 : 0.172)
        if (e.id === 'oven') {
          hit('iron', 0.118, pitch * 0.71, 0.234)
          if (e.open) hit('puff', 0.098 * unit((c.degrees.oven - 45) / 135), 0.79, 0.083)
        } else hit(e.id === 'drawer' ? 'wood' : 'thud', 0.081, pitch, 0.21)
        break
      case 'click':
        clip(0.074, 0.254, 0.24, 1.71)
        break
      case 'switch':
        clip(1.116, 1.38, 0.43, 1.5)
        if (c.heat[e.id] && !(e.previous ?? previous[e.id])) hit('puff', 0.078, 1.12, 0.041)
        break
      case 'ready':
      case 'progress':
        clip(17.12, 17.43, 0.29, 1.47)
        break
      case 'serve':
        clip(17.12, 17.46, 1.08, 0.94)
        hit('bell', 0.147, 1, 0.027)
        break
      case 'alarm':
      case 'timer':
        play(recording, 1.07, 1.19, 0, 17.12, 17.43, true)
        if (e.type === 'alarm') play(recording, 1.07, 1.19, 0.251, 17.12, 17.43, true)
        break
      case 'warn':
        play(recording, 0.41, 0.67, 0, 1.11, 1.47, true)
        if (c.danger > 1) play(recording, 0.76, 0.82, 0, 17.12, 17.44, true)
        break
    }
  }
  function update() {
    if (!g.voice) g.caption = null
    if (!g.voice || !g.sound) {
      if (current) stop(current)
      pending = undefined
    }
    if (!master || closed) return
    previous.left = g.cook.heat.left
    previous.right = g.cook.heat.right
    previous.pot = g.cook.degrees.pot
    const silent = !g.sound || hidden()
    if (silent && !muted) clear(true)
    syncPause()
    muted = silent
    ramp(master.gain, silent ? 0 : 0.82, 0.012)
    ramp(effects.gain, current ? 0.58 : 1)
    level('room', paused ? 1.35 : 5.3)
    if (silent || paused) {
      for (const [name, layer] of loops) if (name !== 'room') ramp(layer.gain.gain, 0, 0.018)
      return
    }
    cookingLevels(g, mix)
    const now = ctx.currentTime
    const touching = now >= liftedUntil
    const { brightness, bubble, crackle } = mix
    level('jet', 0.028 * mix.flame, 0.63 + mix.flame * 0.48)
    level('fan', 0.023 * mix.fan, 0.43)
    level('tap', 1.71 * mix.tap, 1.11)
    level('fry', 6.2 * mix.hiss * (touching ? 1 : 0.13), 0.69 + brightness * 0.55, 2300 + brightness * 10800)
    level('boil', 0.084 * bubble ** 1.42, 0.72 + bubble * 0.4)
    // Time these in real audio seconds. Fast-forward changes the heat,
    // never the pitch or the number of events to catch up after a pause.
    if (bubble > 0.025 && now >= nextBubble) {
      hit('drop', 0.029 + 0.052 * bubble, between(0.74, 1.72) * (1.12 - 0.48 * bubble))
      nextBubble = now + between(0.39, 1.54) / (0.48 + 9 * bubble)
    }
    if (crackle > 0.025 && touching && now >= nextPop) {
      hit('pop', (0.018 + 0.069 * crackle) * between(0.48, 1), between(0.61, 1.44))
      nextPop = now + between(0.23, 1.61) / (0.24 + 10 * crackle)
    }
  }
  function dispose() {
    if (closed) return
    closed = true
    globalThis.document?.removeEventListener('visibilitychange', update)
    clear(true)
    for (const { node, filter, gain } of loops.values()) {
      node.stop()
      node.disconnect()
      filter?.disconnect()
      gain.disconnect()
    }
    loops.clear()
    master?.disconnect()
    effects?.disconnect()
    ctx?.close?.()?.catch(() => {})
    ctx = master = effects = bank = recording = speech = null
  }
  return { unlock, update, effect, voice, dispose }
}
