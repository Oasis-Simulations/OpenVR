import announcer from './assets/announcer.mp3'
import wave from './assets/wave.mp3'
import voltage from './assets/voltage.mp3'
import falls from './assets/falls.mp3'
import rotor from './assets/rotor.mp3'
import lagoon from './assets/lagoon.mp3'
import idle from './assets/idle.mp3'
import motor from './assets/motor.mp3'
import redline from './assets/redline.mp3'
import spray from './assets/spray.mp3'
import ignition from './assets/ignition.mp3'
import impact from './assets/impact.mp3'
import landing from './assets/landing.mp3'
import { clamp, damp, randomSource } from './catalog.js'

const files = {
  announcer,
  idle,
  motor,
  redline,
  spray,
  ignition,
  impact,
  landing,
  lagoon,
  falls,
  rotor,
  wave,
  voltage,
}
const calls = {
  3: [0.21, 0.73],
  2: [1.2, 0.78],
  1: [2.21, 0.83],
  0: [3.16, 1.04],
  last: [4.87, 1.42],
  lead: [7.11, 1.56],
  first: [9.45, 1.61],
  second: [11.86, 1.41],
  third: [13.95, 1.39],
  finish: [16.02, 1.54],
  record: [18.24, 2.46],
}
function set(param, value, t, delay = 0.038) {
  param.setTargetAtTime(value, t, delay)
}

export class AudioMix {
  constructor(profile) {
    this.p = profile
    this.buffers = {}
    this.loops = {}
    this.channels = Array.from({ length: 4 }, (_, i) => ({ name: 'opponent' + i, boat: null }))
    this.distances = new Float32Array(11)
    this.lastMix = -10
    this.rpm = 0
    this.lastBoost = -10
    this.phase = 'lobby'
    this.musicalTime = 0
  }
  unlock() {
    if (!window.AudioContext) return
    if (!this.ctx) {
      try {
        this.create()
      } catch {
        this.ctx = null
        return
      }
    }
    if (this.ctx.state !== 'running' && !this.resuming) {
      this.resuming = true
      this.ctx
        .resume()
        .catch(() => {})
        .finally(() => (this.resuming = false))
    }
  }
  create() {
    const ctx = (this.ctx = new AudioContext({ latencyHint: 'interactive' }))
    const limiter = ctx.createDynamicsCompressor()
    limiter.threshold.value = -8
    limiter.knee.value = 8
    limiter.ratio.value = 9
    limiter.attack.value = 0.003
    limiter.release.value = 0.19
    limiter.connect(ctx.destination)
    this.master = this.gain(limiter, 0)
    this.bed = this.gain(this.master, 1)
    this.fx = this.gain(this.bed, 1)
    this.music = this.gain(this.bed, 0)
    this.voice = this.gain(this.master, 0)
    const echo = ctx.createDelay()
    echo.delayTime.value = 0.093
    this.voice.connect(echo).connect(this.gain(this.master, 0.14))
    this.announcements = new Set()
    this.tunnel = this.gain(null, 0)
    const impulse = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 1.25), ctx.sampleRate)
    const random = randomSource(159)
    for (let ch = 0; ch < 2; ch++) {
      const samples = impulse.getChannelData(ch)
      for (let i = 0; i < samples.length; i++)
        samples[i] = (random() * 2 - 1) * Math.exp(-i / (0.227 * ctx.sampleRate))
    }
    const reverb = ctx.createConvolver()
    reverb.buffer = impulse
    this.tunnel.connect(reverb).connect(this.fx)
    const motorBus = this.gain(this.fx, 1)
    motorBus.connect(this.tunnel)
    this.motorBus = motorBus
    // Intake and exhaust firing harmonics follow RPM continuously, even
    // when crossing between the recorded idle and high-load samples.
    const engine = this.gain(motorBus, 0)
    const src = ctx.createOscillator()
    const imag = Float32Array.from([
      0, 0.42, 0.1, 0.17, 0.69, 0.059, 0.17, 0.11, 0.32, 0.06, 0.03, 0.05, 0.17, 0.015, 0.04, 0.03, 0.081,
    ])
    const tone = ctx.createPeriodicWave(new Float32Array(imag.length), imag)
    src.setPeriodicWave(tone)
    src.connect(engine)
    src.start()
    this.pistons = { gain: engine.gain, rate: src.frequency }
    const noise = ctx.createBuffer(1, 3 * ctx.sampleRate, ctx.sampleRate)
    const a = noise.getChannelData(0)
    for (let i = 0; i < a.length; i++) a[i] = random() * 2 - 1
    const wind = ctx.createBiquadFilter()
    wind.type = 'lowpass'
    wind.Q.value = 0.31
    wind.connect(this.fx)
    this.wind = wind
    this.buffers.wind = noise
    this.loop('wind', 'wind', wind)
    // A narrow band of air follows pump pressure and the speed of the
    // slipstream. It fades away continuously on lift-off.
    this.intake = ctx.createBiquadFilter()
    this.intake.type = 'bandpass'
    this.intake.Q.value = 3.3
    this.intake.connect(motorBus)
    this.loop('intake', 'wind', this.intake)
    // Low, resonant vibration from the textured deck running under the keel.
    this.runners = ctx.createBiquadFilter()
    this.runners.type = 'bandpass'
    this.runners.Q.value = 1.8
    this.runners.connect(motorBus)
    this.loop('deck', 'wind', this.runners)
    this.volume()
    this.pending = new Map()
    const cues = Object.keys(files).filter(
      (name) => typeof files[name] !== 'string' || (name !== 'wave' && name !== 'voltage'),
    )
    this.ready = Promise.all(cues.map((name) => this.load(name)))
    if (this.track) this.load(this.track)
  }
  load(name) {
    if (!this.ctx || this.buffers[name]) return
    if (!this.pending.has(name))
      this.pending.set(
        name,
        this.decode(name).finally(() => this.pending.delete(name)),
      )
    return this.pending.get(name)
  }
  async decode(name) {
    const ctx = this.ctx
    try {
      const file = files[name]
      let data
      if (typeof file === 'string') {
        const response = await fetch(file)
        if (!response.ok) throw Error(String(response.status))
        data = await response.arrayBuffer()
      } else data = file.slice().buffer
      this.buffers[name] = await ctx.decodeAudioData(data)
      if (['idle', 'motor', 'redline', 'spray', 'lagoon', 'rotor', 'falls'].includes(name)) {
        const spatial = ['spray', 'rotor', 'falls'].includes(name)
        this.loop(name, name, spatial || name === 'lagoon' ? this.fx : this.motorBus, spatial)
        if (name === 'spray') this.loop('pass', 'spray', this.fx, true)
        if (name === 'motor') for (let j = 0; j < 4; j++) this.loop('opponent' + j, 'motor', this.motorBus, true)
      }
      if (name === this.track) this.playTrack()
      if (name === 'announcer' && this.pendingCall?.expires > ctx.currentTime) this.say(this.pendingCall.name)
    } catch {
      console.warn('Could not decode ' + name)
    }
  }
  gain(out, initial = 0) {
    const g = this.ctx.createGain()
    g.gain.value = initial
    if (out) g.connect(out)
    return g
  }
  loop(id, name, out, spatial = false) {
    const source = this.ctx.createBufferSource()
    const pan = spatial ? this.ctx.createStereoPanner() : null
    if (pan) pan.connect(out)
    const volume = this.gain(pan ?? out)
    source.buffer = this.buffers[name]
    source.loop = true
    source.connect(volume)
    source.start(0, spatial ? Math.random() * source.buffer.duration : 0)
    this.loops[id] = { volume: volume.gain, source, pan: pan?.pan }
  }
  volume() {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    set(this.master.gain, this.p.master && !document.hidden ? 0.89 : 0, t, 0.017)
    set(this.fx.gain, this.p.effects / 100, t)
    set(this.voice.gain, (this.p.voice / 100) * 1.19, t)
    set(
      this.music.gain,
      (this.p.music / 100) * (this.phase === 'race' ? 0.93 : this.phase === 'results' ? 0.53 : 0),
      t,
      0.11,
    )
  }
  phaseChange(phase, theme = 0) {
    if (phase === this.phase) return
    this.phase = phase
    this.volume()
    this.lastMix = -10
    this.rotorDistance = 0
    this.nextAssign = 0
    const next = theme ? 'voltage' : 'wave'
    if (phase === 'countdown' || phase === 'race') this.load(next)
    if ((phase === 'race' || phase === 'results') && this.track !== next) {
      this.track = next
      this.playTrack()
    } else if (!['race', 'results'].includes(phase)) {
      this.pendingCall = null
      if (this.ctx) {
        for (const clip of this.announcements) clip.stop()
        this.announcements.clear()
        this.bed.gain.cancelScheduledValues(this.ctx.currentTime)
        set(this.bed.gain, 1, this.ctx.currentTime)
      }
      if (this.musicSource) {
        const { source, at } = this.musicSource
        this.musicalTime = (this.ctx.currentTime - at) % source.buffer.duration
        source.stop(this.ctx.currentTime + 0.18)
        this.musicSource = null
      }
      this.track = null
      if (phase === 'countdown') {
        this.lastBoost = -10
        this.musicalTime = 0
        this.rpm = 0
      }
    }
  }
  playTrack() {
    if (!this.track || !this.buffers[this.track]) return
    const source = this.ctx.createBufferSource()
    source.buffer = this.buffers[this.track]
    source.loop = true
    source.connect(this.music)
    source.start(0, this.musicalTime)
    this.musicSource = { source, at: this.ctx.currentTime - this.musicalTime }
  }
  say(name, delay = 0) {
    if (!this.ctx || !this.p.master || !this.p.voice) return
    const ctx = this.ctx,
      t = ctx.currentTime + delay
    if (!this.buffers.announcer) {
      this.pendingCall = { name, expires: t + 0.29 }
      return
    }
    const [start, duration] = calls[name]
    const src = ctx.createBufferSource()
    src.buffer = this.buffers.announcer
    src.connect(this.voice)
    src.start(t, start, duration)
    this.announcements.add(src)
    src.onended = () => this.announcements.delete(src)
    const bed = this.bed.gain
    bed.cancelScheduledValues(t)
    set(bed, 1 - (0.32 * this.p.voice) / 100, t, 0.027)
    set(bed, 1, t + duration - 0.22, 0.124)
  }
  sound(name, level = 1, rate = 1, pan = 0) {
    if (!this.ctx || !this.buffers[name] || !this.p.master) return
    const src = this.ctx.createBufferSource()
    src.buffer = this.buffers[name]
    src.playbackRate.value = rate
    const stereo = this.ctx.createStereoPanner()
    stereo.pan.value = clamp(pan, -1, 1)
    stereo.connect(this.fx)
    src.connect(this.gain(stereo, level))
    src.start()
  }
  beep(freq, end, duration, level, wave = 'sine', delay = 0) {
    if (!this.ctx || !this.p.master) return
    const ctx = this.ctx,
      t = ctx.currentTime + delay,
      src = ctx.createOscillator()
    const amp = this.gain(this.fx)
    src.type = wave
    src.frequency.setValueAtTime(freq, t)
    src.frequency.exponentialRampToValueAtTime(end, t + duration)
    amp.gain.setValueAtTime(0.0001, t)
    amp.gain.linearRampToValueAtTime(level, t + 0.006)
    amp.gain.exponentialRampToValueAtTime(0.0001, t + duration)
    src.connect(amp)
    src.start(t)
    src.stop(t + duration + 0.005)
  }
  cue(type, info = {}) {
    if (!this.ctx) return
    if (type === 'select') {
      this.beep(780, 1420, 0.115, 0.081)
      this.beep(315, 110, 0.095, 0.18, 'triangle')
    } else if (type === 'back') this.beep(880, 266, 0.139, 0.089, 'triangle')
    else if (type === 'lead') {
      if (!this.announcements.size) this.say('lead')
    } else if (type === 'count') {
      this.say(info.n)
      const f = info.n ? 539 : 1080
      this.beep(f, f, info.n ? 0.36 : 0.79, this.p.voice ? 0.146 : 0.21, 'triangle')
      this.beep(f * 2, f * 2, info.n ? 0.22 : 0.58, 0.054)
    } else if (type === 'boost') {
      if (this.ctx.currentTime - this.lastBoost > 0.94) this.sound('ignition', 0.82, 1.14)
      this.lastBoost = this.ctx.currentTime
      this.beep(118, 49, 0.31, 0.27, 'sine')
    } else if (type === 'hit') {
      this.sound('impact', 0.67 + 0.84 * info.amount, 0.84 + Math.random() * 0.37, info.dir * 0.5)
      this.sound('landing', 0.32 * info.amount, 1.43, info.dir * 0.53)
    } else if (type === 'deck') {
      this.sound('impact', 0.24 + info.amount * 0.55, 1.63)
      this.beep(172, 51, 0.17, 0.18 + 0.13 * info.amount)
    } else if (type === 'land') {
      this.sound('landing', info.amount * 1.03, 1.22 - info.amount * 0.24)
      this.beep(106, 36, 0.24, 0.28 * info.amount)
    } else if (type === 'jump') {
      if (info.manual) {
        this.beep(137, 42, 0.27, 0.28)
        this.sound('ignition', 0.58, 1.58)
      }
      this.beep(290, 1180, 0.47, 0.043, 'triangle')
    } else if (type === 'fuel') {
      this.beep(810, 1640, 0.22, 0.165)
      this.beep(1570, 2380, 0.39, 0.109, 'triangle', 0.092)
    } else if (type === 'lap' || type === 'finish') {
      this.beep(1220, 1240, 0.35, 0.19, 'triangle')
      this.beep(1650, 1680, 0.49, 0.21, 'triangle', 0.13)
      if (type === 'lap' && info.lap === this.p.laps) this.say('last', 0.17)
      if (type === 'finish') {
        this.say(info.trial ? 'finish' : (['', 'first', 'second', 'third'][info.position] ?? 'finish'), 0.27)
        this.sound('ignition', 0.58, 0.79)
        this.beep(2100, 2110, 0.72, 0.14, 'triangle', 0.26)
      }
    }
  }
  listen(name, amp, rate = 1, pan = 0) {
    const track = this.loops[name]
    if (!track) return
    const t = this.ctx.currentTime
    if (track.level === undefined || Math.abs(amp - track.level) >= 0.001 || (amp === 0 && track.level)) {
      set(track.volume, amp, t, 0.052)
      track.level = amp
    }
    if (!amp) return
    if (track.pitch === undefined || Math.abs(rate - track.pitch) >= 0.001) {
      set(track.source.playbackRate, rate, t, 0.055)
      track.pitch = rate
    }
    if (track.pan && (track.side === undefined || Math.abs(track.side - pan) >= 0.006)) {
      set(track.pan, pan, t, 0.051)
      track.side = pan
    }
  }
  // Keep a given engine on the same stereo channel through an overtake.
  // Only a substantially closer boat may take its place.
  neighbors(race, active, t, yaw) {
    const b = race?.player
    if (active && (this.field !== race || t >= this.nextAssign)) {
      const distances = this.distances
      for (const o of race.boats)
        if (!o.player) distances[o.id] = o.retired ? Infinity : (o.x - b.x) ** 2 + (o.z - b.z) ** 2
      let assigned = 0
      for (const c of this.channels) {
        const o = c.boat
        if (this.field === race && o && distances[o.id] < 84 * 84) assigned |= 1 << o.id
        else c.boat = null
      }
      for (const o of race.boats) {
        if (o.player || distances[o.id] >= 78 * 78 || assigned & (1 << o.id)) continue
        let far = 0
        for (const c of this.channels) {
          if (!c.boat) {
            far = c
            break
          }
          if (!far || distances[c.boat.id] > distances[far.boat.id]) far = c
        }
        if (!far.boat || distances[o.id] * 1.23 < distances[far.boat.id]) far.boat = o
      }
      this.nextAssign = t + 0.066
      this.field = race
    }
    const sin = Math.sin(yaw),
      cos = Math.cos(yaw)
    let wash = 0,
      pan = 0,
      rate = 0
    const vx = active ? Math.sin(b.travel) * b.v : 0,
      vz = active ? -Math.cos(b.travel) * b.v : 0
    for (const channel of this.channels) {
      const o = channel.boat
      if (!active || !o) {
        this.listen(channel.name, 0)
        if (!active) channel.boat = null
        continue
      }
      const dx = o.x - b.x,
        dz = o.z - b.z,
        d = Math.sqrt(dx * dx + dz * dz)
      const side = dx * cos + dz * sin
      const closing = ((vx - Math.sin(o.travel) * o.v) * dx + (vz + Math.cos(o.travel) * o.v) * dz) / Math.max(2, d)
      const doppler = 1 + clamp(closing / 343, -0.24, 0.24)
      const detune = [1, 0.91, 1.09, 0.83][o.build.id]
      const rev = race.time < 0 ? o.spool : o.launch * 0.66
      const pitch = (0.58 + o.v * 0.012 + o.burn * 0.125 + 0.32 * rev) * doppler * detune
      const amp = (clamp(1 - d / 81) * (0.27 + 0.095 * o.throttle + 0.13 * o.burn)) / (1 + 0.00195 * d * d)
      const direction = clamp(side / Math.max(7, d * 0.78), -1, 1)
      this.listen(channel.name, amp, pitch, direction)
      if (!o.air && !o.ramp && d < 27) {
        const amount = (1 - d / 27) ** 2 * clamp(o.v / 54) * (0.4 + clamp(Math.abs(closing) / 27))
        wash += amount
        pan += direction * amount
        rate += amount * doppler
      }
    }
    this.listen(
      'pass',
      Math.min(0.48, wash * 0.59),
      (1.32 * rate) / Math.max(0.001, wash),
      pan / Math.max(0.001, wash),
    )
    if (!active) this.field = null
  }
  scenery(b, course, flight, dt, tunnel, yaw) {
    const sin = Math.sin(yaw),
      cos = Math.cos(yaw)
    if (b && flight) {
      const x = flight.x - b.x,
        z = flight.z - b.z,
        dist = Math.sqrt(x * x + z * z + flight.y ** 2)
      const rate = (this.rotorDistance || dist) - dist
      const doppler = clamp(rate / Math.max(0.004, dt) / 343, -0.15, 0.15)
      this.rotorDistance = dist
      this.listen(
        'rotor',
        ((clamp(1 - dist / 169) * 2.32) / (1 + 0.00038 * dist * dist)) * (1 - tunnel * 0.88),
        1 + doppler,
        clamp((x * cos + z * sin) / Math.max(30, dist), -0.96, 0.96),
      )
    } else this.listen('rotor', 0)
    let roar = 0,
      pan = 0
    if (b && course.cascades)
      for (const p of course.cascades) {
        const x = p.x - b.x,
          z = p.z - b.z,
          d = Math.sqrt(x * x + z * z)
        const loud = clamp(1 - d / 137) / (1 + 0.00089 * d * d)
        roar += loud
        pan += loud * clamp((x * cos + z * sin) / Math.max(d, 13), -1, 1)
      }
    this.listen('falls', Math.min(3.1, roar * 2.87), 0.96, pan / Math.max(0.01, roar))
  }
  update(race, dt, tunnel = 0, flight = null, yaw = 0) {
    if (!this.ctx || this.ctx.state !== 'running') return
    const t = this.ctx.currentTime
    const active = race && (this.phase === 'race' || this.phase === 'countdown')
    const elapsed = t - this.lastMix
    if (elapsed < (active ? 1 / 72 : 0.1)) return
    this.lastMix = t
    if (elapsed < 0.12) dt = elapsed
    this.listen('lagoon', active ? 0.114 : this.phase === 'pause' ? 0.081 : 0.72)
    const b = race?.player,
      load = active && b ? b.throttle : 0
    const speed = active ? clamp(Math.abs(b.v) / b.props.speed, 0, 1.42) : 0
    const air = active && b.air > 0
    const deck = active && b.ramp > 0
    const model = b?.build.id ?? 0
    const start = active && race.time < 0
    const loadChange = active ? Math.min(1, Math.abs(b.rate)) * 0.041 : 0
    const turbulence = active
      ? speed * (b.wake * 0.08 + b.wash * 0.042 + Math.sin(17 * t) * 0.004 + Math.sin(t * 4.18 + b.steer) * 0.007)
      : 0
    const target = start
      ? 0.094 + b.spool * (0.48 + 0.034 * Math.sin(21 * t))
      : 0.125 +
        speed * 0.555 +
        load * 0.19 +
        (active ? b.burn * 0.13 + b.draft * 0.046 - b.wake * 0.18 : 0) +
        (air ? 0.19 : deck ? 0.085 : 0) +
        (active ? b.launch * 0.26 : 0) -
        loadChange +
        turbulence
    this.rpm = damp(this.rpm, clamp(target, 0.09, 1.18), target > this.rpm ? 7 : 4, dt)
    const rpm = this.rpm,
      detune = [1, 0.9, 1.116, 0.81][model] * [1, 0.92, 1.08][b?.build.engine ?? 0]
    set(this.tunnel.gain, tunnel * 0.55, t, 0.14)
    set(this.pistons.rate, (18 + rpm * 104 + Math.sin(t * 27) * 0.6) * detune, t)
    set(this.pistons.gain, active ? 0.06 + load * 0.062 + speed * 0.043 : 0, t)
    this.listen('idle', active ? 0.73 * clamp(1 - speed * 1.8) : 0.0, 0.85 + rpm * 1.49)
    this.listen('motor', active ? 0.41 + load * 0.27 : 0, (0.54 + 0.91 * rpm) * detune)
    this.listen('redline', active ? clamp(rpm - 0.37) * 0.75 : 0, (0.44 + 0.81 * rpm) * detune)
    this.listen(
      'spray',
      air || deck
        ? 0
        : start
          ? 0.28 * b.spool
          : speed * clamp(0.51 + Math.abs(b?.rate || 0) * 0.25 + 0.39 * (b?.wake || 0) + 0.28 * (b?.wash || 0)),
      0.73 + speed * 0.487,
      active ? clamp(-b.rate * 0.21 - b.skid * 0.46, -0.54, 0.54) : 0,
    )
    const draft = active ? b.draft : 0,
      burn = active ? b.burn : 0
    this.listen('wind', speed * (0.129 + (air ? 0.107 : 0) - draft * 0.046), 0.8 + 0.37 * speed)
    set(this.wind.frequency, 352 + speed * 1190 + burn * 645 + (air ? 560 : 0), t)
    this.listen('intake', speed * (0.15 * draft + 0.161 * burn), 0.75 + speed * 0.34)
    set(this.intake.frequency, 510 + rpm * 978 + draft * 940 + burn * 1680, t)
    const rumble = deck ? clamp(speed) * (0.63 + 0.25 * Math.cos(b.ramp * 71)) : 0
    this.listen('deck', rumble, 0.76 + speed * 0.45)
    if (deck) set(this.runners.frequency, 86 + speed * 165 + 70 * b.rampSide ** 2, t, 0.035)
    this.neighbors(race, active, t, yaw)
    this.scenery(active ? b : null, race?.course, flight, dt, tunnel, yaw)
  }
}
