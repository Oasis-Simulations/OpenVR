import foley from './assets/foley.mp3'
import stands from './assets/stands.mp3'
import calls from './assets/calls.mp3'
import { clamp } from './parts.js'

// Offsets and lengths stay in source seconds, so changing the pitch of a
// collision never lets the adjacent sound into the mix.
const clips = {
  draw: [foley, 0.012, 0.68],
  clang: [foley, 1.86, 0.9],
  latch: [foley, 3.54, 0.31],
  crash: [foley, 5.02, 1.24],
  dash: [foley, 7.24, 0.96],
  roll: [foley, 8.75, 1.48],
  tick: [foley, 3.58, 0.076],
  cheer: [stands, 2.21, 6.64],
  start: [stands, 0, 5.84],
  3: [calls, 0.145, 0.68],
  2: [calls, 1.19, 0.65],
  1: [calls, 2.243, 0.69],
  0: [calls, 3.19, 1.01],
  'Ring out': [calls, 5.34, 0.97],
  'Spin finish': [calls, 7.265, 1.17],
  victory: [calls, 9.29, 1.43],
  drawGame: [calls, 11.295, 1.57],
}

function noiseLoop(context) {
  const noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate)
  const data = noise.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  const source = context.createBufferSource()
  source.buffer = noise
  source.loop = true
  return source
}

function airFlow(context, master) {
  const air = noiseLoop(context)
  const filter = context.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.value = 217
  filter.Q.value = 0.86
  const gain = context.createGain()
  gain.gain.value = 0
  air.connect(filter).connect(gain).connect(master)
  air.start()
  return gain
}

function engine(context, master) {
  const spin = noiseLoop(context)
  const scrape = context.createBiquadFilter()
  scrape.type = 'bandpass'
  scrape.Q.value = 1.55
  const motor = context.createOscillator()
  motor.type = 'triangle'
  const buzz = context.createGain(),
    friction = context.createGain()
  const pan = context.createStereoPanner()
  buzz.gain.value = friction.gain.value = 0
  spin.connect(scrape).connect(friction).connect(pan)
  motor.connect(buzz).connect(pan)
  pan.connect(master)
  let rolling = false
  return {
    set(p, side) {
      const now = context.currentTime
      if (!p || !p.rpm || p.out) {
        if (rolling) {
          buzz.gain.setTargetAtTime(0, now, 0.051)
          friction.gain.setTargetAtTime(0, now, 0.086)
          motor.frequency.setTargetAtTime(55, now, 0.18)
          rolling = false
        }
        return
      }
      rolling = true
      const amount = p.rpm / p.stats.maxRPM
      const travel = Math.hypot(p.vx, p.vz)
      const load = 0.84 + 0.16 * Math.sin(now * (8 + amount * 13))
      const volume = (0.26 + amount) * load
      const pitch = p.rpm / 60
      motor.frequency.setTargetAtTime(48 + pitch * 1.77, now, 0.051)
      buzz.gain.setTargetAtTime(0.016 * volume, now, 0.035)
      const grip = p.stats.grip
      scrape.frequency.setTargetAtTime(875 - 530 * grip + 8.4 * pitch + travel * 38, now, 0.052)
      friction.gain.setTargetAtTime(
        (0.036 + grip * 0.022 + travel * 0.003 + Math.min(0.12, p.wobble * 0.31)) * volume,
        now,
        0.04,
      )
      pan.pan.setTargetAtTime(clamp(side * p.x * 0.19, -1, 1), now, 0.038)
    },
    start() {
      spin.start()
      motor.start()
    },
  }
}

export function effectsAudio(g) {
  let ctx,
    total,
    echo,
    voices,
    quiet,
    ambience,
    air,
    unavailable = false
  const samples = new Map(),
    active = new Set()
  function unlock() {
    if (unavailable) return
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {})
      return
    }
    try {
      ctx = new AudioContext({ latencyHint: 'interactive' })
      total = ctx.createGain()
      total.gain.value = g.muted ? 0 : 0.86
      const limiter = ctx.createDynamicsCompressor()
      limiter.threshold.value = -6
      limiter.ratio.value = 6
      limiter.knee.value = 5
      limiter.attack.value = 0.003
      limiter.release.value = 0.18
      total.connect(limiter).connect(ctx.destination)
      echo = ctx.createDelay(0.3)
      echo.delayTime.value = 0.127
      const bounce = ctx.createGain()
      bounce.gain.value = 0.15
      echo.connect(bounce).connect(total)
      voices = [engine(ctx, total), engine(ctx, total)]
      voices.forEach((voice) => voice.start())
      air = airFlow(ctx, total)
      for (const source of [foley, stands, calls]) {
        ctx
          .decodeAudioData(source.slice().buffer)
          .then((buffer) => samples.set(source, buffer))
          .catch(() => {})
      }
      ctx.resume().catch(() => {})
    } catch {
      unavailable = true
      ctx = null
    }
  }

  function play(name, gain = 1, rate = 1, pan = 0, late = 0) {
    if (!ctx || g.muted || !clips[name]) return
    const [source, offset, length] = clips[name]
    const buffer = samples.get(source)
    if (!buffer) return
    const tone = ctx.createBufferSource(),
      env = ctx.createGain(),
      position = ctx.createStereoPanner()
    const start = ctx.currentTime + late
    const end = start + length / rate
    tone.buffer = buffer
    tone.playbackRate.value = rate
    position.pan.value = clamp(pan, -1, 1)
    tone.connect(env).connect(position).connect(total)
    if (source === calls) position.connect(echo)
    env.gain.setValueAtTime(0, start)
    env.gain.linearRampToValueAtTime(gain, start + (source === stands ? 0.3 : 0.002))
    env.gain.setValueAtTime(gain, end - Math.min(source === stands ? 0.9 : 0.052, (length / rate) * 0.37))
    env.gain.linearRampToValueAtTime(0, end)
    tone.onended = () => active.delete(tone)
    active.add(tone)
    tone.start(start, offset, length)
  }

  // Short, inharmonic resonances of the metal rim after the recorded
  // impact. Two closely spaced modes give hard strikes a beating tail.
  function ring(impact, pan) {
    if (!ctx || g.muted) return
    const out = ctx.createStereoPanner()
    out.pan.value = clamp(pan, -1, 1)
    out.connect(total)
    const t = ctx.currentTime + 0.017
    const pitch = 0.89 + 0.29 * Math.random()
    for (const [hz, amplitude, decay] of [
      [1297, 0.071, 0.31],
      [1311, 0.051, 0.28],
      [2793, 0.038, 0.18],
      [4127, 0.014, 0.14],
    ]) {
      const osc = ctx.createOscillator(),
        gain = ctx.createGain()
      osc.frequency.value = hz * pitch
      osc.connect(gain).connect(out)
      gain.gain.setValueAtTime(0, t)
      gain.gain.linearRampToValueAtTime(amplitude * impact, t + 0.002)
      gain.gain.exponentialRampToValueAtTime(0.00001, t + decay)
      osc.start(t)
      osc.stop(t + decay + 0.008)
    }
  }

  function stop() {
    for (const voice of active) voice.stop()
    active.clear()
  }
  function feedback(event) {
    const { type, impact, power, count, reason, winner } = event
    const side = g.turn ? -1 : 1
    const pan = side * (event.x ?? 0) * 0.175
    if (type === 'lock') {
      stop()
      play('latch', 0.81)
      if (g.phase === 'countdown') play('start', 1.04)
    }
    if (type === 'count') play(count, 1.35)
    if (type === 'grab') play('latch', 0.54, 1.32, 0.28)
    if (type === 'tooth') play('tick', 0.18 + 0.24 * power, 1.1 + power * 0.81, 0.32)
    if (type === 'cancel') play('draw', 0.38, 1.76, 0.17)
    if (type === 'rip') {
      play('draw', 0.93, 0.91 + 0.64 * power, 0.31)
      play('dash', 0.34 + 0.32 * power, 1.24, 0, 0.04)
    }
    if (type === 'land') play('latch', 0.54 + power * 0.54, 0.68 + power * 0.15, pan)
    if (type === 'hit') {
      ring(impact, pan)
      play('clang', 0.58 + impact * 0.48, 0.87 + Math.random() * 0.3, pan)
      if (impact > 0.81) play('crash', 0.31 * impact, 1.2, pan)
    }
    if (type === 'wall') ring(impact * 0.34, pan)
    if (type === 'wall') play('clang', 0.23 + impact * 0.29, 1.35 + Math.random() * 0.32, pan)
    if (type === 'warning') {
      play('tick', 0.91, 0.73, 0.56)
      play('tick', 0.94, 1.25, 0.56, 0.21)
    }
    if (type === 'strike') play('dash', 0.72, 1.23, pan)
    if (type === 'counter') play('crash', 0.61, 0.74, pan, 0.042)
    if (type === 'steal') play('roll', 0.3, 2.32, pan)
    if (type === 'upgrade') {
      play('latch', 1.12, 0.89)
      play('clang', 0.63, 1.7, 0, 0.126)
    }
    if (type === 'stamp') {
      play('latch', 0.28, 0.61, -0.48)
      play('clang', 0.12, 0.7, -0.43, 0.04)
      play('dash', 0.15, 0.77, -0.39, 0.14)
    }
    if (type === 'finish') {
      if (reason === 'Ring out') play('crash', 0.95, 0.94)
      else play('roll', 0.84)
      if (g.mode !== 'solo') {
        play(winner === null ? 'drawGame' : reason, 1.39, 1, 0, 0.14)
        play('cheer', 1.78)
      }
    }
    if (type === 'result' && g.mode === 'cpu' && g.finished && g.battle.result.winner === 0)
      play('victory', 1.48)
    if (type === 'pause') stop()
  }
  function update() {
    if (!ctx) return
    const muted = g.muted || (!!g.menu && g.active) || document.hidden
    if (muted !== quiet) {
      total.gain.setTargetAtTime(muted ? 0 : 0.86, ctx.currentTime, 0.021)
      quiet = muted
      if (muted) stop()
    }
    if (samples.has(stands) && !ambience) {
      const bg = ctx.createBufferSource()
      bg.buffer = samples.get(stands)
      bg.loop = true
      bg.loopStart = 0.12
      bg.loopEnd = 8.72
      ambience = ctx.createGain()
      ambience.gain.value = 0
      bg.connect(ambience).connect(total)
      bg.start()
    }
    const workshop = g.menu === 'warehouse'
    if (ambience) ambience.gain.setTargetAtTime(workshop ? 0 : g.active ? 0.43 : 0.22, ctx.currentTime, 0.3)
    const flow = 0.067 + 0.011 * Math.sin(ctx.currentTime * 12.6)
    air.gain.setTargetAtTime(workshop ? flow : 0, ctx.currentTime, workshop ? 0.082 : 0.26)
    for (const [i, voice] of voices.entries()) {
      const top = !muted && g.active ? g.battle?.tops[i] : null
      voice.set(top?.drop.landed ? top : null, g.turn ? -1 : 1)
    }
  }
  return {
    unlock,
    feedback,
    update,
    stop,
    click() {
      play('latch', 0.42, 1.63)
    },
  }
}
