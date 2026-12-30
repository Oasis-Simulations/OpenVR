import { HORNS } from './catalog.js'
import { clamp, damp, random } from './util.js'

const note = (m) => 440 * 2 ** ((m - 69) / 12)
/** Every sound is synthesized, so there is nothing to download. */
export class Sound {
  constructor() {
    this.volume = 0.8
    this.ready = false
  }
  start() {
    if (this.ready) return this.ctx.resume()
    const C = window.AudioContext ?? window.webkitAudioContext
    if (!C) return
    const c = (this.ctx = new C({ latencyHint: 'interactive' }))
    this.ready = true
    this.master = c.createGain()
    this.master.gain.value = this.volume
    const comp = c.createDynamicsCompressor()
    comp.threshold.value = -16
    comp.ratio.value = 5
    this.master.connect(comp).connect(c.destination)
    // Outside sounds pass through the cab walls.
    this.wall = c.createBiquadFilter()
    this.wall.type = 'lowpass'
    this.wall.frequency.value = 900
    this.out = c.createGain()
    this.out.connect(this.wall).connect(this.master)
    this.echo = c.createConvolver()
    this.echo.buffer = this.impulse(2.4)
    this.wet = c.createGain()
    this.wet.gain.value = 0.12
    this.out.connect(this.echo).connect(this.wet).connect(this.wall)
    this.in = c.createGain()
    this.in.connect(this.master)
    this.white = this.noise(2, 0)
    this.brown = this.noise(5, 1)
    this.loops = {}
    this.beds()
  }
  setVolume(v) {
    this.volume = v
    if (this.ready) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05)
  }
  noise(seconds, brown) {
    const c = this.ctx, b = c.createBuffer(1, c.sampleRate * seconds, c.sampleRate), d = b.getChannelData(0)
    let s = 0
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1
      d[i] = brown ? (s = (s + 0.03 * w) / 1.02) * 5 : w
    }
    // Crossfade the ends so the loop is seamless.
    const n = Math.floor(c.sampleRate * 0.08)
    for (let i = 0; i < n; i++) d[i] = d[i] * (i / n) + d[d.length - n + i] * (1 - i / n)
    return b
  }
  impulse(t) {
    const c = this.ctx, b = c.createBuffer(2, c.sampleRate * t, c.sampleRate)
    for (let k = 0; k < 2; k++) {
      const d = b.getChannelData(k)
      let y = 0
      for (let i = 0; i < d.length; i++) {
        const u = i / d.length
        y += (Math.random() * 2 - 1 - y) * (0.7 - 0.6 * u)
        d[i] = y * (1 - u) ** 3.2
      }
    }
    return b
  }
  loop(buffer, { type = 'lowpass', freq = 400, q = 0.7, to = this.out, rate = 1 } = {}) {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain()
    s.buffer = buffer
    s.loop = true
    s.loopEnd = buffer.duration - 0.08
    s.playbackRate.value = rate
    f.type = type
    f.frequency.value = freq
    f.Q.value = q
    g.gain.value = 0
    s.connect(f).connect(g).connect(to)
    s.start(0, Math.random())
    return { s, f, g }
  }
  beds() {
    this.loops.roll = this.loop(this.brown, { freq: 220 })
    this.loops.rumble = this.loop(this.brown, { freq: 70, to: this.in, rate: 0.6 })
    this.loops.hum = this.loop(this.brown, { type: 'bandpass', freq: 430, q: 1.6 })
    this.loops.wind = this.loop(this.white, { type: 'bandpass', freq: 700, q: 0.5 })
    this.loops.rain = this.loop(this.white, { type: 'bandpass', freq: 3400, q: 0.4, to: this.in })
    this.loops.air = this.loop(this.white, { type: 'highpass', freq: 2600, to: this.in })
    this.loops.steam = this.loop(this.white, { type: 'bandpass', freq: 1900, q: 0.5 })
    this.loops.fire = this.loop(this.brown, { type: 'lowpass', freq: 260, to: this.in, rate: 0.8 })
    this.loops.pass = this.loop(this.brown, { type: 'lowpass', freq: 900 })
    this.loops.squeal = this.loop(this.white, { type: 'bandpass', freq: 2300, q: 38 })
    this.loops.squeal2 = this.loop(this.white, { type: 'bandpass', freq: 3150, q: 50 })
  }
  set(loop, gain, freq, rate, t = 0.08) {
    const n = this.ctx.currentTime, l = this.loops[loop]
    if (!l) return
    l.g.gain.setTargetAtTime(gain, n, t)
    if (freq) l.f.frequency.setTargetAtTime(freq, n, t)
    if (rate) l.s.playbackRate.setTargetAtTime(rate, n, t)
  }
  /** One second of idling prime mover, baked from uneven cylinder pulses. */
  prime(train) {
    const c = this.ctx, sr = c.sampleRate, fast = train.id === 'intercity', fire = fast ? 46 : train.id === 'coastliner' ? 38 : 24, seconds = 2, b = c.createBuffer(1, sr * seconds, sr), d = b.getChannelData(0), r = random(train.power)
    const n = fire * seconds, cyl = fast ? 12 : 16, level = Array.from({ length: cyl }, () => 0.72 + r() * 0.55), late = Array.from({ length: cyl }, () => (r() - 0.5) * 0.12)
    const modes = fast ? [[92, 26, 0.9], [184, 40, 0.5], [410, 60, 0.3], [1250, 120, 0.12]] : [[48, 12, 1.1], [83, 20, 0.8], [171, 34, 0.42], [390, 70, 0.2], [880, 130, 0.08]]
    for (let i = 0; i < n; i++) {
      const at = Math.floor(((i + late[i % cyl]) / fire) * sr), a = level[i % cyl]
      for (const [f, decay, g] of modes)
        for (let j = 0; j < sr * 0.12; j++) {
          const t = j / sr
          d[(at + j + d.length) % d.length] += a * g * Math.exp(-t * decay) * Math.sin(2 * Math.PI * f * t) * 0.22
        }
      for (let j = 0; j < sr * 0.018; j++) d[(at + j + d.length) % d.length] += a * (r() - 0.5) * 0.18 * Math.exp((-j / sr) * 170)
    }
    let peak = 0
    for (const v of d) peak = Math.max(peak, Math.abs(v))
    for (let i = 0; i < d.length; i++) d[i] *= 0.7 / peak
    return b
  }
  /** Prepares the voices for a train. Call after start(). */
  train(train, horn = train.horn) {
    this.type = train
    this.horn(false)
    this.hornType = horn
    if (!this.ready) return
    const c = this.ctx
    for (const n of this.voice ?? []) {
      try { n.stop() } catch {}
      n.disconnect()
    }
    this.voice = []
    this.osc = null
    this.beat = 0
    const osc = (type, to) => {
      const o = c.createOscillator(), g = c.createGain()
      o.type = type
      g.gain.value = 0
      o.connect(g).connect(to)
      o.start()
      this.voice.push(o)
      return { o, g }
    }
    if (train.traction === 'diesel') {
      const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain()
      s.buffer = this.prime(train)
      s.loop = true
      f.type = 'lowpass'
      f.frequency.value = 500
      g.gain.value = 0
      s.connect(f).connect(g).connect(this.out)
      s.start()
      this.voice.push(s)
      const f2 = c.createBiquadFilter()
      f2.type = 'bandpass'
      f2.frequency.value = 3000
      f2.connect(this.out)
      this.engine = { s, f, g, turbo: osc('triangle', f2), turbo2: osc('sine', f2) }
    } else this.engine = null
    if (train.traction === 'electric') {
      const f = c.createBiquadFilter()
      f.type = 'lowpass'
      f.frequency.value = 2400
      f.connect(this.out)
      this.motor = [osc('sawtooth', f), osc('square', f), osc('triangle', f), osc('sine', f)]
      this.fan = osc('sine', f)
    } else this.motor = null
  }
  burst(buffer, { type = 'bandpass', freq = 800, q = 0.8, gain = 0.4, attack = 0.004, decay = 0.12, at = 0, to = this.out, sweep = 1, rate = 1 }) {
    if (!this.ready) return
    const c = this.ctx, t = c.currentTime + at, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain()
    s.buffer = buffer
    s.playbackRate.value = rate
    f.type = type
    f.frequency.setValueAtTime(freq, t)
    f.frequency.exponentialRampToValueAtTime(freq * sweep, t + decay)
    f.Q.value = q
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(gain, t + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay)
    s.connect(f).connect(g).connect(to)
    s.start(t, Math.random() * 1.5, attack + decay + 0.05)
  }
  tone(freq, { type = 'sine', gain = 0.2, attack = 0.005, decay = 0.3, at = 0, to = this.in, bend = 1 } = {}) {
    if (!this.ready) return
    const c = this.ctx, t = c.currentTime + at, o = c.createOscillator(), g = c.createGain()
    o.type = type
    o.frequency.setValueAtTime(freq, t)
    if (bend !== 1) o.frequency.exponentialRampToValueAtTime(freq * bend, t + decay)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(gain, t + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay)
    o.connect(g).connect(to)
    o.start(t)
    o.stop(t + attack + decay + 0.05)
  }
  horn(on, bend = 1) {
    if (!this.ready || !this.type) return
    const c = this.ctx, t = c.currentTime
    if (on && !this.blow) {
      const kind = this.hornType, steam = kind === 'whistle' || kind === 'peep'
      const notes = { k5: [63, 66, 68, 71, 75], p3: [61, 64, 69], euro: [63, 66], whistle: [62, 66, 69, 72], peep: [84.3, 91.4], music: [69, 74] }[kind] ?? [63, 66]
      const g = c.createGain(), shape = c.createBiquadFilter()
      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(steam ? 0.26 : 0.34, t + (steam ? 0.16 : 0.07))
      shape.type = steam ? 'bandpass' : 'lowpass'
      shape.frequency.value = steam ? 900 : 2300
      shape.Q.value = steam ? 0.5 : 0.8
      shape.connect(g).connect(this.out)
      const oscs = notes.flatMap((m, i) => [0, 1].map((k) => {
        const o = c.createOscillator(), a = c.createGain(), f = note(m) * (1 + (k ? 0.0032 : -0.002) * (1 + i * 0.3))
        o.type = steam ? 'triangle' : 'sawtooth'
        o.frequency.setValueAtTime(f * (steam ? 0.9 : 0.955), t)
        o.frequency.exponentialRampToValueAtTime(f, t + (steam ? 0.22 : 0.11) + i * 0.012)
        a.gain.value = (steam ? 0.5 : 0.3) / Math.sqrt(notes.length)
        o.connect(a).connect(shape)
        o.start(t)
        o.f = f
        return o
      }))
      const s = c.createBufferSource(), nf = c.createBiquadFilter(), ng = c.createGain()
      s.buffer = this.white
      s.loop = true
      nf.type = 'bandpass'
      nf.frequency.value = steam ? 2600 : 1500
      ng.gain.value = steam ? 0.2 : 0.035
      s.connect(nf).connect(ng).connect(g)
      s.start(t)
      this.blow = { g, oscs, s }
    } else if (!on && this.blow) {
      const { g, oscs, s } = this.blow
      g.gain.cancelScheduledValues(t)
      g.gain.setTargetAtTime(0.0001, t, 0.07)
      for (const o of oscs) o.frequency.setTargetAtTime(o.f * 0.94, t, 0.08), o.stop(t + 0.5)
      s.stop(t + 0.5)
      this.blow = null
    } else if (on && bend !== this.bend) for (const o of this.blow.oscs) o.frequency.setTargetAtTime(o.f * bend, t, 0.06)
    this.bend = bend
  }
  click(kind = 'switch') {
    if (!this.ready) return
    if (kind === 'notch') this.burst(this.white, { freq: 1700, q: 2.5, gain: 0.32, decay: 0.028, to: this.in }), this.tone(180, { gain: 0.12, decay: 0.05 })
    else if (kind === 'clunk') this.burst(this.brown, { type: 'lowpass', freq: 420, gain: 0.8, decay: 0.12, to: this.in }), this.burst(this.white, { freq: 900, q: 3, gain: 0.25, decay: 0.05, to: this.in })
    else if (kind === 'ui') this.tone(620, { gain: 0.05, decay: 0.06 })
    else this.burst(this.white, { freq: 3100, q: 3, gain: 0.3, decay: 0.018, to: this.in }), this.burst(this.white, { freq: 1900, q: 3, gain: 0.18, decay: 0.02, at: 0.03, to: this.in })
  }
  hiss(gain = 0.25, decay = 0.7) {
    this.burst(this.white, { type: 'highpass', freq: 2200, gain, attack: 0.02, decay, to: this.in })
  }
  shovel() {
    this.burst(this.white, { freq: 1300, q: 0.6, gain: 0.35, attack: 0.08, decay: 0.32, sweep: 1.6, to: this.in })
    for (let i = 0; i < 7; i++) this.burst(this.white, { freq: 900 + Math.random() * 1400, q: 3, gain: 0.2, decay: 0.05, at: 0.62 + Math.random() * 0.2, to: this.in })
    this.tone(410, { gain: 0.07, decay: 0.25, at: 0.62 })
  }
  bell(at = 0, gain = 0.2, f = 640, to = this.out) {
    for (const [r, g, d] of [[1, 1, 0.9], [2.01, 0.55, 0.6], [2.74, 0.5, 0.45], [4.1, 0.28, 0.25], [5.4, 0.18, 0.15]]) this.tone(f * r, { gain: gain * g, decay: d, at, to })
  }
  chime(kind) {
    if (kind === 'open') [76, 72].forEach((m, i) => this.tone(note(m), { gain: 0.14, decay: 0.5, at: i * 0.28 }))
    else if (kind === 'close') for (let i = 0; i < 3; i++) this.tone(note(79), { gain: 0.11, decay: 0.13, at: i * 0.22, type: 'triangle' })
    else if (kind === 'ready') for (const i of [0, 0.32]) this.bell(i, 0.09, 1150, this.in)
    else if (kind === 'arrive') [67, 72, 76, 79].forEach((m, i) => this.tone(note(m), { gain: 0.1, decay: 0.9, at: i * 0.13 }))
    else if (kind === 'warn') [70, 65].forEach((m, i) => this.tone(note(m), { gain: 0.14, decay: 0.22, at: i * 0.18, type: 'triangle' }))
    else if (kind === 'clear') this.bell(0, 0.12, 980, this.in)
  }
  doors(open) {
    this.burst(this.white, { freq: 1500, q: 0.5, gain: 0.22, attack: 0.1, decay: 1.1, sweep: open ? 1.4 : 0.7 })
    this.burst(this.brown, { type: 'lowpass', freq: 300, gain: 0.7, decay: 0.16, at: 1.5 })
  }
  /** Runs every frame. `view` is cab, coach or outside. */
  update(dt, st, info) {
    if (!this.ready || !this.type) return
    const { t, c, d } = st, train = this.type, n = this.ctx.currentTime, v = st.service.speed, q = clamp(v / 55)
    const outside = info.outside, near = info.near ?? 1
    this.wall.frequency.setTargetAtTime(outside ? 14000 : info.open ? 6500 : 950 + 350 * q, n, 0.15)
    this.out.gain.setTargetAtTime(outside ? near : 0.95, n, 0.1)
    this.in.gain.setTargetAtTime(outside ? 0.12 : 1, n, 0.1)
    this.wet.gain.setTargetAtTime(info.tunnel ? 0.75 : outside ? 0.2 : 0.1, n, 0.3)
    const tun = info.tunnel ? 1.8 : 1, bridge = info.bridge ? 1.6 : 1
    this.set('roll', (0.05 + 0.42 * q ** 0.8) * clamp(v / 2) * tun, 170 + 700 * q)
    this.set('rumble', 0.55 * clamp(v / 9) * (0.4 + 0.6 * q) * bridge, 60 + 40 * q)
    this.set('hum', 0.2 * q * tun, 260 + v * 11)
    this.set('wind', 0.16 * clamp((v - 14) / 60) ** 1.5 * tun * (info.open ? 1.8 : 1), 500 + v * 14)
    this.set('rain', info.rain * (info.tunnel ? 0 : 1) * (outside ? 0.12 : 0.055), outside ? 3600 : 2100)
    this.set('pass', info.pass * 0.9, 500 + 900 * info.pass, 0, 0.04)
    // Air moving in the brake pipe.
    const flow = Math.abs(d.applied - (this.was ?? d.applied)) / Math.max(dt, 1e-3)
    this.was = d.applied
    this.set('air', clamp(flow * 0.16, 0, 0.13) + (d.emergency && d.applied < 1.25 ? 0.25 : 0), 2600)
    const bite = clamp(d.applied * 1.2) * clamp(v / 0.6) * clamp((9 - v) / 8), old = train.year < 1990 ? 1 : 0.4
    this.set('squeal', bite * 0.55 * old, 2250 + 120 * Math.sin(n * 1.7))
    this.set('squeal2', bite * 0.4 * old, 3120 + 160 * Math.sin(n * 2.3))
    if (this.engine) {
      const e = this.engine, r = d.rpm, l = d.load
      e.s.playbackRate.setTargetAtTime(0.72 + 1.75 * r, n, 0.1)
      e.f.frequency.setTargetAtTime(240 + 900 * r + 1100 * l, n, 0.1)
      e.g.gain.setTargetAtTime(0.42 + 0.35 * r + 0.42 * l, n, 0.1)
      const whine = train.id === 'intercity' ? 1.9 : 1
      e.turbo.o.frequency.setTargetAtTime((900 + 2300 * r) * (whine > 1 ? 1.25 : 1), n, 0.2)
      e.turbo.g.gain.setTargetAtTime(0.018 * whine * r * (0.35 + l), n, 0.2)
      e.turbo2.o.frequency.setTargetAtTime((1350 + 3500 * r) * 1.01, n, 0.2)
      e.turbo2.g.gain.setTargetAtTime(0.012 * whine * r * r, n, 0.2)
    }
    if (this.motor) {
      const pull = clamp(Math.max(d.load, c.dynamic * 0.8) * clamp(v / 0.3)), kmh = v * 3.6
      let f
      if (train.musical && kmh < 62) f = note(53 + [0, 2, 3, 5, 7, 8, 10, 12, 14, 15, 17, 19, 20, 22, 24][Math.min(14, Math.floor(kmh / 3.4))])
      else if (train.id === 'metro' && kmh < 40) f = [260, 330, 440, 560, 700][Math.min(4, Math.floor(kmh / 8))]
      else f = kmh < 46 && !train.unitTrain ? 420 : 180 + v * 9
      const g = train.id === 'metro' ? 0.075 : train.musical && kmh < 62 ? 0.085 : 0.035
      const m = this.motor
      m[0].o.frequency.setTargetAtTime(f, n, 0.012)
      m[1].o.frequency.setTargetAtTime(f * 2.003, n, 0.012)
      m[2].o.frequency.setTargetAtTime(60 + v * 21, n, 0.05)
      m[3].o.frequency.setTargetAtTime(120 + v * 34, n, 0.05)
      m[0].g.gain.setTargetAtTime(g * pull, n, 0.06)
      m[1].g.gain.setTargetAtTime(g * 0.4 * pull, n, 0.06)
      m[2].g.gain.setTargetAtTime(0.05 * pull * clamp(v / 8), n, 0.06)
      m[3].g.gain.setTargetAtTime(0.03 * clamp(v / 12) * (0.3 + pull), n, 0.06)
      this.fan.o.frequency.setTargetAtTime(196 + 20 * d.load, n, 0.3)
      this.fan.g.gain.setTargetAtTime(0.012, n, 0.3)
    }
    if (d.steam) {
      const s = d.steam
      this.set('steam', (s.safety ? 0.4 : 0) + (c.cocks && s.chest > 0.02 ? 0.28 : 0) + c.blower * 0.09 + (c.injector ? 0.05 : 0) + 0.012, s.safety ? 2600 : 1700)
      this.set('fire', 0.16 + 0.4 * s.heat * (c.firedoor ? 1.7 : 0.7) + s.draw * 0.3, c.firedoor ? 420 : 200)
      // Exhaust beats, timed from the driving wheels.
      const per = train.id === 'northumbrian' ? 6 : 4, beat = (d.wheelAngle / (Math.PI * 2)) * per, last = this.beat ?? beat
      this.beat = beat
      const hits = Math.floor(beat) - Math.floor(last)
      if (hits > 0 && hits < 5) {
        const rate = Math.max(0.5, (beat - last) / Math.max(dt, 1e-3)), pull = clamp(s.chest * 1.15), cut = c.cutoff
        for (let i = 0; i < hits; i++) {
          const late = ((Math.floor(last) + 1 + i - last) / rate) * 0.9, k = (Math.floor(last) + 1 + i) % per, a = [1, 0.8, 0.94, 0.84, 1, 0.86][k]
          const big = train.id === 'colossus' ? 1.3 : 1, len = clamp(0.9 / rate, 0.05, 0.26)
          this.burst(this.white, { freq: (train.id === 'terrier' ? 820 : 520) / big + 260 * (1 - cut), q: 0.7, gain: (0.06 + 0.62 * pull * (0.5 + cut)) * a * big, attack: 0.008, decay: len, sweep: 0.55, at: late })
          this.burst(this.brown, { type: 'lowpass', freq: 170, gain: 0.85 * pull * a * big, attack: 0.008, decay: len * 1.2, at: late })
          info.beat?.(k, pull)
        }
      }
    } else this.set('steam', 0), this.set('fire', 0)
    // Rail joints under each axle pair. Welded high-speed track stays quiet.
    const gap = train.vmax > 240 ? 0 : train.year < 1970 ? 18 : 25
    if (gap && v > 0.4) {
      const at = Math.floor(info.s / gap)
      if (at !== this.joint) {
        this.joint = at
        const g = clamp(0.1 + v / 45, 0, 0.55) * (train.year < 1970 ? 1 : 0.55), a = 2.5 / v, b = Math.min(1.4, 14 / v)
        for (const [w, k] of [[0, 1], [a, 0.85], [b, 0.9], [b + a, 0.75]]) this.burst(this.brown, { type: 'lowpass', freq: 260 + v * 9, gain: g * k * 1.6, attack: 0.002, decay: 0.07, at: w }), this.burst(this.white, { freq: 1100, q: 2, gain: g * k * 0.12, decay: 0.03, at: w })
      }
    }
    this.horn(c.horn, info.bend ?? 1)
    // Locomotive bell, level-crossing bell, alerter.
    this.t1 = (this.t1 ?? 0) - dt
    if (c.bell && this.t1 <= 0) (this.t1 = 0.52), this.bell(0, 0.26, train.traction === 'steam' ? 560 : 690)
    this.t2 = (this.t2 ?? 0) - dt
    if (info.crossing > 0.02 && this.t2 <= 0) (this.t2 = 0.34), this.bell(0, 0.5 * info.crossing, 1210)
    this.t3 = (this.t3 ?? 0) - dt
    if (t.alert > 0 && this.t3 <= 0) (this.t3 = Math.max(0.14, 0.6 - t.alert * 0.04)), this.tone(1480, { type: 'square', gain: 0.07, decay: 0.08 })
    if (t.warning === 'speed' && this.t3 <= 0) (this.t3 = 0.8), this.tone(880, { type: 'triangle', gain: 0.1, decay: 0.12 }), this.tone(660, { type: 'triangle', gain: 0.1, decay: 0.12, at: 0.14 })
  }
  /** Quiets everything while a menu is open. */
  hush(on) {
    if (this.ready) this.master.gain.setTargetAtTime(on ? this.volume * 0.35 : this.volume, this.ctx.currentTime, 0.2)
  }
}
export { HORNS, damp }
