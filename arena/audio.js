// Short synthesized effects. The audio context only starts on user interaction.
export function sound() {
  let ctx, noise, bus, pan = 0
  function unlock() {
    if (!window.AudioContext) return
    if (!ctx) {
      ctx = new AudioContext()
      bus = ctx.createDynamicsCompressor()
      bus.connect(ctx.destination)
      noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
      const samples = noise.getChannelData(0)
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})
  }

  function voice(hz, end, life, volume, type = 'noise', delay = 0) {
    const t = ctx.currentTime + delay, mix = ctx.createGain()
    let source
    if (type === 'noise') {
      source = ctx.createBufferSource()
      source.buffer = noise
      const filter = ctx.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.setValueAtTime(hz, t)
      filter.frequency.exponentialRampToValueAtTime(end, t + life)
      source.connect(filter).connect(mix)
    } else {
      source = ctx.createOscillator()
      source.type = type
      source.frequency.setValueAtTime(hz, t)
      source.frequency.exponentialRampToValueAtTime(end, t + life)
      source.connect(mix)
    }
    mix.gain.setValueAtTime(.0001, t)
    mix.gain.exponentialRampToValueAtTime(volume, t + .004)
    mix.gain.exponentialRampToValueAtTime(.0001, t + life)
    if (pan && ctx.createStereoPanner) {
      const stereo = ctx.createStereoPanner()
      stereo.pan.value = Math.max(-1, Math.min(1, pan))
      mix.connect(stereo).connect(bus)
    } else mix.connect(bus)
    source.start(t)
    source.stop(t + life + .01)
  }
  function play(event, i, side = 0) {
    pan = side
    if (!ctx) return
    if (event === 'shot' || event === 'enemy') {
      const vol = event === 'enemy' ? .09 : i === 0 ? .24 : .43
      voice(i === 0 ? 2100 : 9600, 168, i === 2 ? .46 : .25, vol)
      voice(i === 2 ? 155 : 214, 43, .17, vol * .63, 'triangle')
      voice(3800, 1250, .08, vol * .31, 'noise', .052)
      voice(1150, 80, .42, vol * .16, 'noise', .084)
      if (event === 'shot') {
        voice(4600, 1800, .048, .055, 'noise', .095)
        voice(2600, 1760, .079, .012, 'sine', .66 + Math.random() * .11)
      }
    } else if (event === 'step') {
      voice(465, 55, .16, .12)
      voice(1800, 420, .09, .046, 'noise', .039)
    } else if (event === 'insert' || event === 'rack') {
      voice(4300, 500, .2, .2)
      voice(2200, 330, .092, .13, 'noise', .059)
    } else if (event === 'equip' || event === 'reload') {
      voice(6800, 950, .09, .17)
      voice(3100, 1300, .135, .19, 'noise', event === 'reload' ? .42 : .107)
    } else if (event === 'kill') {
      voice(480, 1140, .19, .105, 'sine')
      voice(930, 1720, .22, .07, 'sine', .07)
    } else if (event === 'ability') {
      voice(310, i > 2 ? 140 : 1300, .43, .1, 'triangle')
      voice(900, 3600, .4, .2)
    } else if (event === 'burn' || event === 'down') {
      voice(2700, 60, .91, .43)
      voice(170, 40, .42, .15, 'sine')
    } else if (event === 'burst') {
      voice(8000, 700, .46, .27)
      voice(1200, 960, .43, .038, 'sine')
    }
  }
  return {
    unlock, play,
    mute(value) { if (ctx) { bus.disconnect(); if (!value) bus.connect(ctx.destination) } },
    dispose() {
      if (!ctx) return
      bus.disconnect()
      ctx.close().catch(() => {})
      ctx = noise = bus = null
    },
  }
}
