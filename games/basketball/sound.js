import foley from './assets/foley.mp3'
import park from './assets/park.mp3'

// Start and length of each clip in the foley strip, in seconds.
const CLIPS = {
  hard: [
    [0, 0.3],
    [0.42, 0.3],
    [0.84, 0.3],
    [1.26, 0.3],
  ],
  soft: [
    [1.68, 0.24],
    [2.04, 0.24],
  ],
  rim: [[2.4, 1.25]],
  board: [[3.77, 0.5]],
  swish: [
    [4.39, 0.23],
    [4.74, 0.27],
    [5.13, 0.21],
    [5.46, 0.28],
  ],
  chain: [[5.86, 0.9]],
}
const OVERLAP = 4

export function createSound(settings) {
  let ctx = null,
    master = null,
    strip = null,
    bed = null,
    timer = 0,
    turn = 0
  const bytes = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)

  function ambience() {
    if (!bed || !ctx) return
    // The recording overlaps itself so the park never audibly restarts.
    const source = ctx.createBufferSource(),
      gain = ctx.createGain()
    source.buffer = bed
    const now = ctx.currentTime,
      length = bed.duration
    gain.gain.setValueAtTime(0, now)
    gain.gain.linearRampToValueAtTime(0.5, now + OVERLAP)
    gain.gain.setValueAtTime(0.5, now + length - OVERLAP)
    gain.gain.linearRampToValueAtTime(0, now + length)
    source.connect(gain).connect(master)
    source.start(now)
    timer = setTimeout(ambience, (length - OVERLAP) * 1000)
  }

  const sound = {
    ready: false,
    // Browsers only allow audio after a click or a tap.
    async unlock() {
      if (ctx) {
        if (ctx.state === 'suspended') await ctx.resume().catch(() => {})
        return
      }
      const Ctx = window.AudioContext || window.webkitAudioContext
      if (!Ctx) return
      ctx = new Ctx()
      master = ctx.createGain()
      master.gain.value = settings.sound ? 1 : 0
      master.connect(ctx.destination)
      try {
        ;[strip, bed] = await Promise.all([ctx.decodeAudioData(bytes(foley)), ctx.decodeAudioData(bytes(park))])
        sound.ready = true
        ambience()
      } catch {
        // A browser without MP3 decoding still plays the game silently.
      }
    },
    mute(off) {
      if (master) master.gain.setTargetAtTime(off ? 0 : 1, ctx.currentTime, 0.05)
    },
    listen(p, forward, up) {
      if (!ctx) return
      const l = ctx.listener
      if (l.positionX) {
        const t = ctx.currentTime
        l.positionX.setValueAtTime(p.x, t)
        l.positionY.setValueAtTime(p.y, t)
        l.positionZ.setValueAtTime(p.z, t)
        l.forwardX.setValueAtTime(forward.x, t)
        l.forwardY.setValueAtTime(forward.y, t)
        l.forwardZ.setValueAtTime(forward.z, t)
        l.upX.setValueAtTime(up.x, t)
        l.upY.setValueAtTime(up.y, t)
        l.upZ.setValueAtTime(up.z, t)
      } else {
        l.setPosition(p.x, p.y, p.z)
        l.setOrientation(forward.x, forward.y, forward.z, up.x, up.y, up.z)
      }
    },
    play(name, at, volume = 1, rate = 1) {
      if (!sound.ready || volume < 0.02) return
      const list = CLIPS[name]
      const [start, length] = list[turn++ % list.length]
      const source = ctx.createBufferSource(),
        gain = ctx.createGain()
      source.buffer = strip
      source.playbackRate.value = rate
      gain.gain.value = Math.min(1.6, volume)
      let out = gain
      if (at) {
        const pan = ctx.createPanner()
        pan.panningModel = 'HRTF'
        pan.distanceModel = 'inverse'
        pan.refDistance = 2.2
        pan.rolloffFactor = 0.9
        if (pan.positionX) {
          pan.positionX.value = at.x
          pan.positionY.value = at.y
          pan.positionZ.value = at.z
        } else pan.setPosition(at.x, at.y, at.z)
        gain.connect(pan)
        out = pan
      }
      source.connect(gain)
      out.connect(master)
      source.start(0, start, length)
    },
    stop() {
      clearTimeout(timer)
      ctx?.close().catch(() => {})
      ctx = null
      sound.ready = false
    },
  }
  return sound
}

const vary = () => 0.95 + Math.random() * 0.11

// Turn what the game reports into what a court sounds like.
export function hear(sound, e, game) {
  switch (e.type) {
    case 'bounce': {
      const at = e
      if (e.surface === 'floor') sound.play(e.speed > 2.4 ? 'hard' : 'soft', at, Math.min(1.3, (e.speed / 5.5) ** 1.2), vary())
      else if (e.surface === 'board') sound.play('board', at, Math.min(1.3, e.speed / 4.5), vary())
      else if (e.surface === 'fence') sound.play('chain', at, Math.min(1, e.speed / 7), 1.25 * vary())
      else if (e.surface === 'ball') sound.play('soft', at, Math.min(0.8, e.speed / 5), 1.2)
      else sound.play('rim', at, Math.min(0.8, e.speed / 7), 0.72)
      break
    }
    case 'rim':
      sound.play('rim', { x: e.x, y: 3.05, z: e.z }, Math.min(1.4, e.speed / 3.6), (game.settings.rim === 'double' ? 0.86 : 1) * vary())
      break
    case 'net':
      if (game.settings.net === 'chain') sound.play('chain', { x: 0, y: 2.8, z: 0 }, 1.1, vary())
      else sound.play('swish', { x: 0, y: 2.8, z: 0 }, e.clean ? 1.5 : 1.1, vary())
      break
    case 'grab':
      sound.play('soft', e.ball.p, 0.22, 1.5)
      break
  }
}
