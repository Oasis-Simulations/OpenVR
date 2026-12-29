import calls from './assets/calls.mp3'
import foley from './assets/foley.mp3'
import { clamp, SPEED } from './race.js'

// Cues in the two local recording reels, in seconds.
const green = [2.36, 8.76, 15, 21.26]
const red = [4.45, 10.71, 17, 23.31]
const footfalls = [
  [10.44, 0.36],
  [11, 0.32],
  [11.45, 0.38],
  [11.94, 0.38],
  [12.34, 0.33],
]

export function createSound() {
  let context,
    master,
    speech,
    effects,
    loading,
    muted = false
  let wind,
    left,
    right,
    lastShot = -1,
    previousStep = -1
  const playing = new Set()

  function volume() {
    if (master) master.gain.setTargetAtTime(muted ? 0 : 0.8, context.currentTime, 0.015)
  }
  function enable() {
    if (!window.AudioContext) return
    if (!context) {
      try {
        context = new AudioContext()
      } catch {
        return
      }
      master = context.createGain()
      const limiter = context.createDynamicsCompressor()
      limiter.threshold.value = -9
      limiter.ratio.value = 8
      master.connect(limiter).connect(context.destination)
      volume()
      loading = Promise.all([
        context.decodeAudioData(calls.slice().buffer),
        context.decodeAudioData(foley.slice().buffer),
      ])
        .then((buffers) => {
          ;[speech, effects] = buffers
          wind = loop(0.49, 8.32)
          left = loop(14.9, 17.55, -0.68, 0.98)
          right = loop(15.36, 17.31, 0.68, 1.13)
        })
        .catch(() => {
          /* The visible signals still work on browsers without an MP3 decoder. */
        })
    }
    if (context.state === 'suspended') context.resume().catch(() => {})
  }

  function loop(from, to, pan = 0, rate = 1) {
    const source = context.createBufferSource()
    const gain = context.createGain()
    gain.gain.value = 0
    source.buffer = effects
    source.loop = true
    source.loopStart = from
    source.loopEnd = to
    const stereo = context.createStereoPanner()
    stereo.pan.value = pan
    source.playbackRate.value = rate
    source.connect(gain).connect(stereo).connect(master)
    source.start(0, from)
    return { gain: gain.gain }
  }

  function clip(buffer, from, length, level, delay = 0, pan = 0, rate = 1) {
    if (!buffer) return
    const source = context.createBufferSource()
    const gain = context.createGain()
    const stereo = context.createStereoPanner()
    stereo.pan.value = pan
    source.buffer = buffer
    source.playbackRate.value = rate
    source.connect(gain).connect(stereo).connect(master)
    const t = context.currentTime + delay
    gain.gain.setValueAtTime(level, t)
    gain.gain.setValueAtTime(level, t + length / rate - 0.08)
    gain.gain.linearRampToValueAtTime(0, t + length / rate)
    source.start(t, from, length)
    playing.add(source)
    source.onended = () => playing.delete(source)
  }
  function say(from, duration, delay = 0) {
    clip(speech, from, duration, 3.45, delay)
    clip(speech, from, duration, 0.55, delay + 0.134, -0.5)
    clip(speech, from, duration, 0.29, delay + 0.253, 0.5)
  }
  function cue(event, race, yaw) {
    // A gamepad can be the only input. Try audio on its first movement, then
    // let the document gesture listeners unlock it if autoplay is restricted.
    if (event.type === 'green' && !context) enable()
    if (!context || muted) return
    if (context.state === 'suspended') return
    if (!speech) {
      if (event.type === 'green')
        loading.then(() => {
          if (speech && race.phase === 'green' && !race.paused) say(green[0], 1.1, 0.06)
        })
      return
    }
    const n = (race.cycle - 1) % 4
    if (event.type === 'green') say(green[n], 1.1)
    // Start "red light" during the warning so a listener can stop on the
    // first syllable. The signal locks only after the full call.
    if (event.type === 'warning') say(red[n], 1.07)
    if (event.type === 'hit' && lastShot - context.currentTime < 0.22) {
      const dx = event.runner.x - race.player.x,
        ds = event.runner.s - race.player.s
      const distance = Math.hypot(dx, ds)
      const pan = clamp((dx * Math.cos(yaw) + ds * Math.sin(yaw)) / (distance + 0.1), -0.93, 0.93)
      // Stagger a volley. Keep the direction and delay consistent for the
      // crack, its lower echo and the softer impact in the grass.
      lastShot = Math.max(context.currentTime, lastShot + 0.056 + Math.random() * 0.051)
      const delay = lastShot - context.currentTime
      const level = 1 / (1 + distance * 0.13)
      clip(effects, 22.14, 1.66, 2.75 * level, delay, pan, 0.81 + Math.random() * 0.28)
      clip(effects, 18.94, 1.86, 1.66 * level, delay + 0.02, pan * 0.69, 0.52 + Math.random() * 0.26)
      clip(effects, 11.98, 0.4, 6.3 * level, delay + 0.75, pan, 0.53)
    }
    if (event.type === 'shot') {
      clip(effects, 18.95, 2.5, 3.46)
      clip(effects, 18.95, 2.4, 1.53, 0.018, 0, 0.57)
      say(6.56, 1.53, 0.75)
    }
    if (event.type === 'timeout') say(12.93, 1.6)
    if (event.type === 'won') say(25.49, 1.19, 0.16)
  }
  function target(link, value, now, fade) {
    if (link.level === value) return
    link.level = value
    link.gain.setTargetAtTime(value, now, fade)
  }
  function update(race) {
    if (!wind) return
    const now = context.currentTime
    const player = race.player
    const speed = player.speed / SPEED
    const step = Math.floor(player.steps * 2)
    if (!race.paused && speed > 0 && step !== previousStep && context.state === 'running') {
      const [from, length] = footfalls[step % footfalls.length]
      clip(
        effects,
        from,
        length,
        3.8 + 5 * speed,
        0,
        step % 2 ? 0.13 : -0.13,
        0.77 + 0.29 * speed + Math.random() * 0.17,
      )
      previousStep = step
    }
    let l = 0,
      r = 0
    if (!race.paused && race.active) {
      for (const p of race.people) {
        if (!p.speed) continue
        const x = p.x - player.x,
          s = p.s - player.s
        const gain = p.speed / (3 + x * x + s * s)
        if (x < 0) l += gain
        else r += gain
      }
    }
    target(left, Math.round(Math.min(4.6, l * 0.52) * 10) * 0.1, now, 0.09)
    target(right, Math.round(Math.min(4.6, r * 0.52) * 10) * 0.1, now, 0.09)
    target(wind, race.paused ? 0 : 21, now, 0.17)
  }
  function hush() {
    for (const source of playing) source.stop()
    playing.clear()
    previousStep = lastShot = -1
  }
  return {
    enable,
    cue,
    update,
    hush,
    get muted() {
      return muted
    },
    get blocked() {
      return context?.state === 'suspended'
    },
    toggle() {
      const unlock = context?.state === 'suspended'
      enable()
      muted = !unlock && !muted
      volume()
    },
  }
}
