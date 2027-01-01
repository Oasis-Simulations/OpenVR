import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { Script } from 'node:vm'
import { build } from 'esbuild'
import { Kitchen } from '../games/cooking/game.js'
import { cookStep } from '../games/cooking/cooking.js'
import { cookingLevels, textureBank } from '../games/cooking/acoustics.js'

// Exercise the shipping binary imports without a browser, audio device,
// timers, or changing another test's global AudioContext.
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('../games/cooking/sound.js', import.meta.url))],
  bundle: true,
  write: false,
  format: 'cjs',
  target: 'es2022',
  platform: 'node',
  loader: { '.mp3': 'binary' },
})
const script = new Script(outputFiles[0].text, { filename: 'cooking-audio.js' })

class Param {
  value = 0
  events = []
  setValueAtTime(value, time) {
    assert.ok(Number.isFinite(value) && Number.isFinite(time))
    this.value = value
    this.events.push({ value, time })
  }
  linearRampToValueAtTime(...args) {
    this.setValueAtTime(...args)
  }
  setTargetAtTime(value, time, tau) {
    assert.ok(tau > 0)
    this.setValueAtTime(value, time)
  }
  cancelScheduledValues(time) {
    this.events = this.events.filter((event) => event.time < time)
  }
}
class AudioNode {
  connect(node) {
    this.output = node
  }
  disconnect() {
    this.disconnected = true
  }
}
function samples(channels, frames, rate) {
  const pcm = Array.from({ length: channels }, () => new Float32Array(frames))
  return {
    numberOfChannels: channels,
    sampleRate: rate,
    duration: frames / rate,
    getChannelData: (i) => pcm[i],
  }
}
class Context {
  createBuffer = samples
  destination = new AudioNode()
  state = 'suspended'
  currentTime = 0
  sampleRate = 48000
  sources = []
  gains = []
  decodes = []
  createGain() {
    const node = Object.assign(new AudioNode(), { gain: new Param() })
    this.gains.push(node)
    return node
  }
  createWaveShaper() {
    return (this.ceiling = new AudioNode())
  }
  createBiquadFilter() {
    return Object.assign(new AudioNode(), { Q: new Param(), frequency: new Param() })
  }
  createBufferSource() {
    const node = new AudioNode()
    node.playbackRate = Object.assign(new Param(), { value: 1 })
    node.start = (time, from, length) => {
      assert.ok(time >= 0 && from >= 0 && node.playbackRate.value > 0)
      const to = node.loop ? node.loopEnd : from + length
      assert.ok(to > from && to <= node.buffer.duration, 'slice lies in its source buffer')
      Object.assign(node, { time, from, end: node.loop ? Infinity : time + length / node.playbackRate.value })
      this.sources.push(node)
    }
    node.stop = (when = this.currentTime) => {
      node.stopped = true
      node.end = when
    }
    return node
  }
  decodeAudioData(bytes, success, failure) {
    assert.ok(bytes.byteLength > 0)
    this.decodes.push({ success, failure })
  }
  ready() {
    this.decodes.forEach(({ success }, i) => {
      const duration = [32, 24, 108][i]
      const buffer = samples(i === 1 ? 2 : 1, duration * 8000, 8000)
      success(buffer)
    })
  }
  advance(seconds) {
    this.currentTime += seconds
    for (const s of this.sources) if (s.end <= this.currentTime) s.onended?.()
  }
  async resume() {
    this.state = 'running'
  }
  async close() {
    this.state = 'closed'
  }
}
function setup(index = 0, ready = true) {
  const module = {}
  const g = new Kitchen({}, index)
  const ctx = new Context()
  const document = new EventTarget()
  script.runInNewContext({
    module,
    Buffer,
    performance,
    document,
    webkitAudioContext: function () {
      return ctx
    },
  })
  const audio = module.exports.kitchenAudio(g)
  audio.update()
  assert.equal(ctx.decodes.length, 0)
  audio.unlock()
  assert.equal(ctx.state, 'running')
  if (ready) ctx.ready()
  return { g, ctx, document, audio }
}

test('a burner, hot oil, searing a wet face, a crust and basting sound different', () => {
  const g = new Kitchen({}, 3)
  const c = g.cook
  c.heat.left = 3
  assert.equal(cookingLevels(g).flame, 1)
  assert.equal(cookingLevels(g).hiss, 0)
  c.degrees.pan = 210
  c.oil = 1
  const oil = cookingLevels(g)
  g.items.steak.place = 'pan'
  const fresh = cookingLevels(g)
  for (let i = 0; i < 20; i++) cookStep(g, 0.5)
  const searing = cookingLevels(g)
  assert.ok(c.surfaceWater[0] < c.surfaceWater[1])
  assert.ok(fresh.hiss > searing.hiss && searing.hiss > oil.hiss)
  c.sear[0] = 99
  const crust = cookingLevels(g)
  assert.ok(crust.hiss < searing.hiss)
  c.face = 1
  assert.ok(cookingLevels(g).hiss > crust.hiss)
  c.face = 0
  c.heat.left = 0
  assert.equal(cookingLevels(g).hiss, crust.hiss)
  g.items.butter.place = 'pan'
  Object.assign(c, { basting: 40, foam: 1, butterTemp: 101 })
  assert.ok(cookingLevels(g).hiss > crust.hiss)
  g.load.tongs = 'steak'
  assert.equal(cookingLevels(g).hiss, 0)
})

test('butter, hot curds and a fresh fold respond to the contacting layer', () => {
  const g = new Kitchen({}, 1)
  const c = g.cook
  g.items.butter.place = 'pan'
  c.degrees.pan = 110
  assert.equal(cookingLevels(g).hiss, 0)
  c.foam = 1
  c.butterTemp = 99
  c.butterWater = 1.6
  const foam = cookingLevels(g)
  c.butterWater = 0
  assert.ok(foam.hiss > cookingLevels(g).hiss)
  g.items.eggs.place = 'pan'
  c.eggFloor = 90
  const runny = cookingLevels(g)
  c.eggFloor = 32
  assert.ok(cookingLevels(g).hiss < runny.hiss)
  Object.assign(c, { eggFloor: 90, eggPeak: 71, sinceFold: 96 })
  const set = cookingLevels(g)
  assert.ok(set.hiss < runny.hiss && set.crackle > runny.crackle)
  c.degrees.pan = 170
  assert.ok(cookingLevels(g).brightness > set.brightness)
  g.load.spatula = 'scramble'
  assert.equal(cookingLevels(g).hiss, 0)
})

test('sauté, tomato reduction, simmer, boil and the last broth respond to heat and moisture', () => {
  const g = new Kitchen({}, 2)
  const c = g.cook
  g.items.onion.place = 'pot'
  c.degrees.pot = 142
  const onion = cookingLevels(g)
  g.items.garlic.place = 'pot'
  assert.ok(cookingLevels(g).crackle > onion.crackle)
  g.items.tomato.place = 'pot'
  c.degrees.pot = 100
  const juicy = cookingLevels(g)
  c.drying = 400
  assert.ok(juicy.bubble > cookingLevels(g).bubble)
  c.stock = c.liquid = 1
  c.heat.right = 1
  c.degrees.pot = 94
  const simmer = cookingLevels(g)
  c.heat.right = 3
  c.degrees.pot = 100
  const boil = cookingLevels(g)
  assert.ok(boil.bubble > 2 * simmer.bubble && simmer.bubble > 0)
  c.liquid = 0.04
  const dry = cookingLevels(g)
  assert.equal(dry.bubble, 0)
  assert.ok(dry.crackle > boil.crackle)
  c.plate.soup = 2
  assert.equal(cookingLevels(g).crackle, 0)
})

test('hot salmon is muffled behind the oven door and keeps sizzling on the extracted tray', () => {
  const g = new Kitchen({}, 4)
  g.items.salmon.place = 'sheet'
  g.items.sheet.place = 'oven'
  g.cook.degrees.sheet = 192
  const shut = cookingLevels(g)
  g.open.oven = true
  const open = cookingLevels(g)
  assert.ok(open.hiss > shut.hiss && open.brightness > shut.brightness)
  g.items.sheet.place = 'home'
  g.open.oven = false
  assert.equal(cookingLevels(g).hiss, open.hiss)
  g.cook.dry = 180
  assert.ok(cookingLevels(g).hiss < open.hiss)
  g.cook.plate.main = true
  assert.equal(cookingLevels(g).hiss, 0)
})

test('procedural impulses have bounded, tapered PCM and reuse one mono buffer per texture', () => {
  const bank = textureBank(new Context())
  for (const name of ['wood', 'china', 'iron', 'wire', 'drop', 'pop', 'jet', 'boil', 'crunch', 'puff']) {
    const sample = bank(name)
    assert.equal(sample, bank(name))
    const data = sample.getChannelData(0)
    assert.equal(sample.numberOfChannels, 1)
    assert.ok(sample.sampleRate <= 32000)
    assert.ok(data[0] === 0 && data.at(-1) === 0)
    assert.ok(data.every((v) => Math.abs(v) <= 1))
    assert.ok(data.some((v) => Math.abs(v) > 0.25))
  }
})

test('hand contacts follow tool and material, knife draw softens the strike, egg lands after shell', () => {
  const { ctx, audio } = setup()
  const hit = (type, props = {}) => {
    ctx.advance(2)
    const start = ctx.sources.length
    audio.effect({ type, ...props })
    const shots = ctx.sources.slice(start)
    assert.ok(shots.length)
    return shots
  }
  const signature = (type, props) => hit(type, props).map((s) => s.buffer.duration)
  const whisk = signature('stir', { target: 'mix' })
  const spoon = signature('stir', { target: 'pot' })
  const spatula = signature('stir', { target: 'pan' })
  const ladle = signature('scoop', { id: 'ladle' })
  assert.equal(new Set([whisk, spoon, spatula, ladle].map(String)).size, 4)
  assert.notDeepEqual(signature('place', { id: 'mix' }), signature('place', { id: 'pot' }))
  assert.notDeepEqual(signature('pour', { id: 'stoveSalt' }), signature('pour', { id: 'stock' }))
  assert.notDeepEqual(signature('pour', { id: 'pepper' }), signature('pour', { id: 'salt' }))
  const strike = (props) => {
    const s = hit('cut', { id: 'onion', physical: true, ...props }).find((n) => n.buffer.duration === 32)
    assert.ok(s.time - ctx.currentTime < 0.02)
    return Math.max(...s.output.gain.events.map((event) => event.value))
  }
  assert.ok(strike({ speed: 1 }) > strike({ speed: 0.12 }))
  assert.ok(strike({ speed: 1 }) > strike({ speed: 1, draw: 0.09 }))
  const egg = hit('crack')
  assert.ok(egg.at(-1).time - egg[0].time > 0.3)
  audio.dispose()
})

test('bounded voices, continuous water, pause, hidden tab, mute and recipe restart', () => {
  const { g, audio, ctx, document } = setup(2)
  g.items.onion.place = 'pot'
  Object.assign(g.cook, { stock: 1, liquid: 1 })
  g.cook.degrees.pot = 100
  g.cook.heat.right = 3
  g.washing = 20
  audio.update()
  const loops = ctx.sources.filter((s) => s.loop)
  const kitchen = loops.filter((s) => s.buffer.duration !== 24)
  const gain = (s) => (s.output.gain || s.output.output.gain).value
  assert.ok(kitchen.filter((s) => gain(s) > 0).length >= 3)
  const initial = ctx.gains.reduce((n, s) => n + s.gain.events.length, 0)
  for (let i = 0; i < 200; i++) audio.update()
  assert.equal(
    ctx.gains.reduce((n, s) => n + s.gain.events.length, 0),
    initial,
  )
  for (let i = 0; i < 160; i++) audio.effect({ type: 'crack' })
  const active = () => ctx.sources.filter((s) => !s.loop && !s.disconnected)
  const before = active().length
  audio.effect({ type: 'alarm' })
  assert.equal(active().length, before + 2)
  assert.ok(active().length <= 24)
  assert.ok(ctx.ceiling.curve.every((v) => Math.abs(v) < 1))
  g.menu = 'pause'
  audio.update()
  assert.equal(active().length, 0)
  assert.ok(kitchen.every((s) => gain(s) === 0))
  g.menu = ''
  g.washing = 0
  audio.update()
  assert.ok(kitchen.some((s) => gain(s) > 0))
  document.hidden = true
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(ctx.gains[0].gain.value, 0)
  document.hidden = false
  document.dispatchEvent(new Event('visibilitychange'))
  assert.ok(ctx.gains[0].gain.value > 0)
  audio.effect({ type: 'crack' })
  audio.effect({ type: 'start' })
  assert.equal(active().length, 0)
  g.sound = false
  audio.update()
  audio.effect({ type: 'alarm' })
  assert.equal(active().length, 0)
  assert.equal(ctx.gains[0].gain.value, 0)
  audio.dispose()
  audio.dispose()
  assert.equal(ctx.state, 'closed')
  assert.ok(ctx.sources.every((s) => s.disconnected))
})

test('deferred narration, ducking, captions and stale decode after disposal', () => {
  const { g, ctx, audio } = setup(0, false)
  audio.voice(0)
  audio.voice(3)
  assert.equal(g.caption.index, 3)
  audio.unlock()
  assert.equal(ctx.decodes.length, 3)
  ctx.ready()
  audio.update()
  const [first] = ctx.sources.filter((s) => !s.loop)
  assert.equal(first.from, 20.14)
  assert.ok(ctx.gains[1].gain.value < 1)
  ctx.advance(8)
  audio.update()
  assert.equal(ctx.gains[1].gain.value, 1)
  assert.ok(first.disconnected && first.output.disconnected)
  audio.voice(4)
  ctx.advance(0.3)
  g.voice = false
  audio.update()
  assert.equal(g.caption, null)
  const spoken = ctx.sources.at(-1)
  assert.ok(spoken.stopped && spoken.end > ctx.currentTime)
  ctx.advance(0.02)
  assert.ok(spoken.disconnected)
  g.voice = true
  g.sound = false
  audio.voice(6)
  assert.equal(g.caption.index, 6)
  audio.dispose()
  const late = setup(0, false)
  late.audio.voice(0)
  late.audio.dispose()
  late.ctx.ready()
  assert.equal(late.ctx.sources.length, 0)
})

test('all five guided recipes share a bounded graph, including the bell and result narration', () => {
  const { g, ctx, audio } = setup()
  const heard = new Set()
  const frame = (seconds) => {
    g.tick(seconds)
    ctx.advance(seconds)
    for (const event of g.events) {
      const before = ctx.sources.length
      audio.effect(event)
      if (ctx.sources.length > before) heard.add(event.type)
    }
    g.events.length = 0
    audio.update()
  }
  for (let i = 0; i < 5; i++) {
    g.start(i)
    frame(0)
    for (let n = 0; n < 180 && !g.completed; n++) {
      const guide = g.guide()
      if (g.menu === 'timer') {
        g.setTimer(g.timerPreset())
        g.menu = ''
      } else if (guide.wait) {
        g.hurry = true
        for (let j = 0; j < 370 && g.guide().wait; j++) frame(0.1)
      } else assert.ok(g.use(guide.target), g.notice)
      frame(0.28)
    }
    assert.ok(g.completed, g.id)
    assert.ok(g.caption.index === 16 || g.caption.index === 17)
    assert.ok(ctx.sources.some((s) => s.buffer.duration === 108 && !s.disconnected))
    ctx.advance(10)
    assert.ok(ctx.sources.every((s) => s.loop || (s.disconnected && s.output.disconnected)))
  }
  for (const name of ['cut', 'plate', 'crack', 'pour', 'scoop', 'stir', 'flip', 'baste', 'probe', 'serve']) {
    assert.ok(heard.has(name), name)
  }
  assert.ok(ctx.sources.filter((s) => s.loop).length <= 6)
  assert.equal(ctx.decodes.length, 3)
  audio.dispose()
})

test('promise decoding and callback decoding cannot double-play a cue or duplicate loops', async () => {
  const module = {}
  const ctx = new Context()
  let n = 0
  ctx.decodeAudioData = (bytes, ready) => {
    const index = n++
    const buffer = samples(1, [32, 24, 108][index] * 8000, 8000)
    if (index < 2) ready(buffer)
    return Promise.resolve(buffer)
  }
  const g = new Kitchen()
  script.runInNewContext({
    module,
    Buffer,
    performance,
    AudioContext: function () {
      return ctx
    },
  })
  const audio = module.exports.kitchenAudio(g)
  audio.unlock()
  audio.voice(1)
  await Promise.resolve()
  audio.update()
  assert.equal(ctx.sources.filter((s) => s.loop).length, 3)
  assert.equal(ctx.sources.filter((s) => !s.loop).length, 1)
  audio.dispose()
})

test('unavailable audio and an interrupted mobile context preserve caption controls', () => {
  const module = {}
  const g = new Kitchen()
  script.runInNewContext({ module, Buffer, performance })
  const unsupported = module.exports.kitchenAudio(g)
  unsupported.unlock()
  unsupported.voice(2)
  assert.equal(g.caption.index, 2)
  g.voice = false
  unsupported.update()
  assert.equal(g.caption, null)

  const { ctx, audio } = setup()
  ctx.state = 'interrupted'
  audio.unlock()
  assert.equal(ctx.state, 'running')
  assert.equal(ctx.decodes.length, 3)
  audio.dispose()
})
