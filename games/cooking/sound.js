import kitchen from './assets/kitchen.mp3'
import garden from './assets/garden.mp3'
import chef from './assets/chef.mp3'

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
export function kitchenAudio(g) {
  let ctx, master, buffer, ambience, speech, current, pending, stove, boil, room
  const on = (source, name) => {
    source.connect(name)
    return source
  }
  function start(src, start, end, volume = 1, rate = 1, loop = false, delay = 0) {
    if (!src || !master) return null
    const node = ctx.createBufferSource(),
      gain = on(ctx.createGain(), master)
    gain.gain.value = volume
    node.buffer = src
    node.playbackRate.value = rate
    on(node, gain)
    node.loop = loop
    if (loop) {
      node.loopStart = start
      node.loopEnd = end
      node.start(0, start)
    } else node.start(ctx.currentTime + delay, start, Math.max(0.01, end - start))
    return {
      node,
      gain: gain.gain,
      stop: () => {
        try {
          node.stop()
        } catch {}
      },
    }
  }
  function voice(index) {
    if (!g.voice) return
    const [a, b] = cues[index]
    g.caption = { text: captions[index], until: performance.now() + (b - a + 0.26) * 1000, index }
    if (!g.sound) return
    if (!speech) {
      pending = index
      return
    }
    current?.stop()
    current = start(speech, a, b, 2.25)
  }
  function unlock() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {})
      return
    }
    try {
      ctx = new AudioContext()
      master = on(ctx.createGain(), ctx.destination)
      master.gain.value = g.sound ? 0.84 : 0
      const decode = (bytes) => ctx.decodeAudioData(bytes.slice().buffer)
      decode(kitchen)
        .then((b) => {
          buffer = b
          stove = start(b, 26.35, 31.56, 0, 1, true)
          boil = start(b, 19.38, 23.81, 0, 0.93, true)
        })
        .catch(() => {})
      decode(garden)
        .then((b) => {
          ambience = b
          room = start(ambience, 0.41, 23.6, 6.0, 1, true)
        })
        .catch(() => {})
      decode(chef)
        .then((b) => {
          speech = b
          if (pending !== undefined) {
            voice(pending)
            pending = undefined
          }
        })
        .catch(() => {})
    } catch {
      g.feedback('Sound isn’t available in this browser.')
    }
  }
  function effect(e) {
    if (e.type === 'start') {
      current?.stop()
      pending = undefined
      g.caption = null
    }
    if (e.type === 'voice') return voice(e.index)
    if (!g.sound) return
    if (!buffer) return
    const play = (a, b, v, r = 1) => start(buffer, a, b, v, r)
    switch (e.type) {
      case 'cut':
        play(0.04, 0.56, 0.82, 0.87 + Math.random() * 0.3)
        break
      case 'grab':
        play(1.044, 1.46, 0.23, 1.28)
        break
      case 'click':
      case 'switch':
        play(0.044, 0.26, 0.26, 1.69)
        break
      case 'place':
      case 'plate':
        play(4.3, 4.99, 0.49, 1.04)
        break
      case 'scoop':
      case 'stir':
      case 'baste':
        play(7.51, 8.13, 1.29, 0.99 + Math.random() * 0.12)
        break
      case 'crack':
        // Two close shell snaps, then the wet drop as the halves open.
        play(8.19, 8.33, 1.42, 1.34)
        start(buffer, 8.19, 8.37, 0.95, 1.78, false, 0.048)
        start(buffer, 10.32, 10.63, 0.75, 1.36, false, 0.24)
        break
      case 'flip':
        play(8.19, 8.67, 1.64, 1.17)
        break
      case 'spill':
        play(10.32, 10.85, 1.39, 0.77)
        break
      case 'water':
        play(10.02, 11.84, 1.71, 1.26)
        break
      case 'pour':
        play(10.13, 11.11, e.id === 'salt' || e.id === 'pepper' ? 0.31 : 1.24, 1.45)
        break
      case 'wipe':
        play(7.96, 8.31, 0.49, 1.38)
        break
      case 'door':
        play(2.05, 2.49, 0.95, 0.51)
        play(5.98, 6.69, 0.41, 0.59)
        break
      case 'ready':
      case 'progress':
        play(17.05, 17.9, 0.31, 1.51)
        break
      case 'serve':
      case 'alarm':
      case 'timer':
        play(16.98, 18.05, 1.28, e.type === 'serve' ? 0.95 : 1.24)
        break
      case 'warn':
        play(1.06, 1.49, 0.41, 0.64)
        if (g.cook.danger > 1) play(16.98, 17.72, 0.77, 0.82)
        break
    }
  }
  function update(power) {
    if (!g.voice) g.caption = null
    if (!g.voice || !g.sound) {
      current?.stop()
      current = null
      pending = undefined
    }
    if (!master) return
    const ramp = (param, n) => {
      if (param && Math.abs(param.value - n) > 0.001) param.setTargetAtTime(n, ctx.currentTime, 0.09)
    }
    ramp(master.gain, g.sound ? 0.84 : 0)
    ramp(room?.gain, g.paused ? 1.4 : 6)
    ramp(stove?.gain, g.paused ? 0 : power.panPower * 2.6)
    ramp(boil?.gain, g.paused ? 0 : power.potPower * 2.4)
  }
  return { unlock, update, effect, voice }
}
