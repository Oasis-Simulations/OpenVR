import { WebGLRenderer } from 'three'
import { createTactical } from './main.js'

const load = document.querySelector('#load')

async function start() {
  await Promise.all([document.fonts.load('700 24px Condensed'), document.fonts.load('600 18px Barlow')])
  const view = document.querySelector('#view'), overlay = document.querySelector('#overlay')
  const renderer = new WebGLRenderer({ canvas: view, alpha: true, antialias: true, powerPreference: 'high-performance' })
  renderer.setSize(700, 213, false)
  function capture(scene, camera) {
    renderer.render(scene, camera)
    const color = document.createElement('canvas')
    color.width = 700; color.height = 213
    color.getContext('2d').drawImage(view, 0, 0)
    return color
  }
  const game = createTactical({ renderer, overlay, capture })
  renderer.setAnimationLoop((time, frame) => {
    game.frame(time, frame)
    load.hidden = true
  })
}
start().catch(err => {
  console.error(err)
  load.textContent = 'OpenVR Tactical could not start. Enable WebGL 2 and reload. ' + err.message
})
