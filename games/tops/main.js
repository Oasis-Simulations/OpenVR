import { Game, SETTINGS_KEY } from './game.js'
import { makeView } from './scene.js'
import { headset } from './headset.js'
import { inputs } from './input.js'
import { effectsAudio } from './sound.js'
import { createHUD } from './hud.js'

async function main() {
  const canvas = document.getElementById('arena')
  let save,
    storageWarning = false
  try {
    save = JSON.parse(localStorage.getItem(SETTINGS_KEY))
  } catch {}
  const g = new Game(save)
  const hud = createHUD(g, dispatch)
  const audio = effectsAudio(g)
  const view = await makeView(g, canvas, () => audio.feedback({ type: 'stamp' }))
  const controls = inputs(g, view, hud, dispatch, audio.unlock)
  const vr = headset(g, view, hud, dispatch, audio, controls)
  function pulse(amount, ms) {
    if (view.renderer.xr.isPresenting) vr.pulse(amount, ms)
    else controls.pulse(amount, ms)
  }
  function dispatch(verb) {
    if (verb === 'vr') {
      vr.enter()
      return
    }
    if (verb === 'back' || verb === 'retry' || verb === 'quit') controls.cancel()
    if (verb !== 'start' && verb !== 'strike' && verb !== 'upgrade') audio.click()
    if (verb === 'fullscreen') {
      if (!document.fullscreenEnabled) return
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
      else document.documentElement.requestFullscreen().catch(() => hud.notice('Fullscreen unavailable'))
    } else if (verb.startsWith('turn-')) view.display.spin(verb === 'turn-left' ? -0.79 : 0.79, 0)
    else g.action(verb)
  }
  function feedback(event) {
    view.event(event)
    audio.feedback(event)
    switch (event.type) {
      case 'save':
        try {
          localStorage.setItem(SETTINGS_KEY, JSON.stringify(g.snapshot()))
        } catch {
          if (!storageWarning) hud.notice('Storage unavailable. Changes last for this session.', 4200)
          storageWarning = true
        }
        break
      case 'short':
        hud.notice('Pull the handle a little farther', 1450)
        break
      case 'warning':
        pulse(0.3, 67)
        break
      case 'counter':
        pulse(0.92, 124)
        break
      case 'upgrade':
        pulse(0.45, 80)
        break
      case 'tooth':
        pulse(0.15 + event.power * 0.25, 14)
        break
      case 'rip':
        pulse(0.4 + 0.5 * event.power, 94)
        break
      case 'hit':
        pulse(event.impact * 0.74, 52 + event.impact * 34)
        break
      case 'wall':
        if (event.id === g.turn) pulse(event.impact * 0.4, 41)
        break
      case 'count':
        pulse(event.count ? 0.14 : 0.51, event.count ? 40 : 104)
        break
    }
  }
  let lost = false
  const load = document.getElementById('load')
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    lost = true
    controls.cancel()
    g.pause()
    audio.stop()
    delete canvas.dataset.ready
    load.querySelector('span').textContent = 'Restoring arena…'
    load.hidden = false
  })
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false
  })
  let then
  view.renderer.setAnimationLoop((ms, frame) => {
    const elapsed = Math.max(0, (ms - (then ?? ms)) / 1000)
    const dt = Math.min(0.1, elapsed)
    then = ms
    if (lost) return
    controls.update(ms, dt)
    vr.update(ms, frame, dt)
    // A slow renderer must not stretch the announcer's cadence. Still
    // bound long interruptions so no countdown number can be skipped.
    g.tick(g.phase === 'countdown' ? Math.min(0.8, elapsed) : dt)
    for (const event of g.events) feedback(event)
    audio.update()
    g.events.length = 0
    hud.update(view.renderer.xr.isPresenting)
    vr.draw(ms)
    view.draw(dt)
    if (g.phase === 'armed' && !g.pull && !view.renderer.xr.isPresenting) hud.placeHandle(view.combat.handle)
    view.renderer.render(view.scene, view.camera)
    if (!canvas.dataset.ready) {
      document.getElementById('load').hidden = true
      canvas.dataset.ready = 'true'
    }
  })
}
main().catch((error) => {
  console.error(error)
  document.getElementById('load').textContent = 'Could not load the arena. Enable WebGL 2 and reload.'
})
