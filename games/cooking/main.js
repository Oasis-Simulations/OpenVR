import { createScene } from './scene.js'
import { targets } from './targets.js'
import { kitchenAudio } from './sound.js'
import { controls, loadGame, saveGame } from './controls.js'
import { presentation } from './presentation.js'
import { hud } from './hud.js'
import { desktopInput } from './inputs.js'
import { createXR } from './xr.js'
import { plateReview } from './photo.js'

const canvas = document.getElementById('kitchen')
const load = document.getElementById('load')
function failure(error) {
  console.error(error)
  load.querySelector('span').textContent =
    'This kitchen needs WebGL 2. Enable graphics acceleration, then reload.'
  load.querySelector('i').hidden = true
  load.hidden = false
}
async function start() {
  const g = loadGame()
  const view = await createScene(canvas)
  const { scene, camera, renderer } = view
  const volumes = targets(g)
  const visuals = presentation(view, g, volumes)
  const sound = kitchenAudio(g)
  const app = controls(g, volumes, sound)
  const status = hud(app, view, g, visuals)
  app.input = desktopInput(app, view, g, volumes, visuals)
  app.vr = createXR(app, view, g, volumes, visuals)
  const review = plateReview(view, g, app)
  let last = null,
    seconds = 0,
    failed = false
  function describe(guide) {
    // Expose the same state to an embedding OpenVR shell in either mode.
    const fields = {
      mode: app.vr.active ? 'vr' : 'flat',
      menu: g.menu,
      lesson: g.id,
      handsOn: g.handsOn,
      task: guide.target,
      right: g.hands[0] || '',
      left: g.hands[1] || '',
      score: g.completed?.score ?? '',
      phase: guide.wait ? 'wait' : 'act',
      step: guide.step + 1,
      station: app.currentStation(),
      heading: Math.round(((app.vr.active ? app.vr.heading() : view.pose.yaw) * 180) / Math.PI),
      progress: g.revision,
      cracked: g.cook.cracked,
      placement: visuals.placements[0]?.target || '',
      leftPlacement: visuals.placements[1]?.target || '',
      pace: g.hurry ? 48 : g.pace,
      damage: Math.round(g.cook.burn),
      danger: g.cook.danger,
      heat: [g.cook.heat.left, g.cook.heat.right, g.cook.dial].join(','),
      angle: Math.round((g.items.plate.yaw * 180) / Math.PI),
      handAngle: g.hands[0] ? Math.round((g.items[g.hands[0]].yaw * 180) / Math.PI) : '',
      gesture: visuals.gestures[0]?.kind || '',
      load: g.load[g.hands[0]] || '',
      doors: Object.keys(g.open)
        .filter((key) => g.open[key])
        .join(','),
    }
    for (const [k, value] of Object.entries(fields))
      if (canvas.dataset[k] !== String(value)) canvas.dataset[k] = String(value)
  }
  function render(timestamp, xrFrame) {
    if (failed) return
    const dt = last === null ? 0 : Math.max(0, Math.min((timestamp - last) * 0.001, 0.16))
    last = timestamp
    try {
      if (!document.hidden) g.tick(dt)
      if (!g.paused || g.menu === 'result') seconds += dt
      if (app.vr.active) app.vr.frame(xrFrame, dt, seconds)
      else app.input.frame(dt)
      const guide = g.guide()
      for (const e of g.events) {
        if (e.type === 'save') saveGame(g)
        visuals.action(e)
        sound.effect(e)
        if (app.vr.active) app.vr.action(e)
        else app.input.action(e)
      }
      g.events.length = 0
      const active = app.vr.active ? app.vr.activeTarget : app.input.active()
      const power = visuals.render(seconds, dt, active?.id, app.vr.active ? app.vr.head : camera.position)
      review()
      sound.update(power)
      status.frame(guide, active)
      describe(guide)
      renderer.render(scene, camera)
      if (!canvas.dataset.ready) {
        canvas.dataset.ready = 'true'
        load.hidden = true
      }
    } catch (error) {
      failed = true
      failure(error)
    }
  }
  document.addEventListener('visibilitychange', () => {
    last = null
    if (!app.vr.active && document.hidden && !g.menu && g.time > 1) app.open('pause')
  })
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    g.menu = 'pause'
    load.querySelector('span').textContent = 'Restoring the kitchen…'
    load.hidden = false
  })
  canvas.addEventListener('webglcontextrestored', () => {
    // The environment capture is GPU-only. Rebuild the assets from this
    // same standalone document rather than leaving a black kitchen.
    location.reload()
  })
  renderer.setAnimationLoop(render)
}
start().catch(failure)
