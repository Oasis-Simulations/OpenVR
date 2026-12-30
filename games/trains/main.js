import { App } from './game.js'
import { createHud } from './hud.js'
import { createInput } from './input.js'
import { createMenu } from './menu.js'
import { createHeadset } from './headset.js'

const load = document.getElementById('load'), veil = document.getElementById('veil')
const progress = (v, text) => {
  load.hidden = false
  load.style.setProperty('--done', v)
  load.querySelector('span').textContent = text
  load.setAttribute('aria-valuenow', Math.round(v * 100))
}
async function start() {
  const app = new App(document.getElementById('view'))
  const headset = createHeadset(app)
  // Lets the browser tests read positions of levers and buttons.
  app.canvas.game = { app, get tablet() { return headset.tablet }, get hands() { return headset.hands } }
  const input = createInput(app), menu = createMenu(app, headset.enter)
  createHud(app, input)
  headset.ready.then(menu.setVR)
  app.on('vr', (note) => menu.setVR({ ok: true, note }))
  app.on('after', () => (veil.style.opacity = app.xr ? 0 : app.fade ** 0.7))
  app.on('reload', async () => {
    try {
      const work = app.loadRoute(progress)
      if (app.xr) headset.tablet.draw()
      await work
      if (app.xr) headset.tablet.draw()
      menu.render()
    } catch (error) {
      fail(error)
    }
    if (!app.busy) load.hidden = true
  })
  await app.start(progress)
  load.hidden = true
}
function fail(error) {
  console.error(error)
  load.hidden = false
  load.classList.add('failed')
  load.querySelector('span').textContent = /WebGL/i.test(error?.message) ? 'This browser could not start WebGL 2. Turn on hardware acceleration or try another browser.' : 'Something went wrong while loading. Reload the page to try again.'
}
start().catch(fail)
