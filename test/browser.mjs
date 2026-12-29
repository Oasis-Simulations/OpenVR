import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { serve } from '../scripts/serve.mjs'

const browser = await chromium.launch()
const errors = []
const servers = []
let directory
try {
  const start = async options => {
    const server = await serve({ ...options, port: 0 })
    servers.push(server)
    return 'http://localhost:' + server.address().port
  }
  const url = await start()
  const page = await browser.newPage({ viewport: { width: 1220, height: 820 } })
  page.setDefaultTimeout(12000)
  page.on('pageerror', error => { errors.push(error.message); console.error(error.message) })
  const button = name => page.getByRole('button', { name, exact: true })
  const ready = () => page.waitForFunction(() => window.viewer?.panel?.mesh.visible)
  await page.goto(url)
  assert.equal(await page.title(), 'OpenVR · WebXR demo')
  assert.equal(await page.locator('.wordmark').innerText(), 'OpenVR')
  await button('Preview in 3D').click()
  await ready()
  await page.waitForTimeout(350)
  const paints = await page.evaluate(() => viewer.panel.paints)
  await page.waitForTimeout(350)
  assert.equal(await page.evaluate(() => viewer.panel.paints), paints, 'static HTML repainted')

  // Locate an actual page button in the perspective preview and click the 3D canvas.
  const pos = await page.evaluate(() => {
    const key = document.querySelector('.tuning button:last-child').getBoundingClientRect()
    const rect = document.querySelector('#synth').getBoundingClientRect()
    const { mesh } = viewer.panel
    const pixels = innerHeight / (2 * Math.tan(55 * Math.PI / 360) *
      Math.max(mesh.scale.y, mesh.scale.x * innerHeight / innerWidth) * 1.28)
    return [innerWidth / 2 + ((key.x + key.width / 2 - rect.x) / rect.width - 0.5) * mesh.scale.x * pixels,
      innerHeight / 2 + ((key.y + key.height / 2 - rect.y) / rect.height - 0.5) * mesh.scale.y * pixels]
  })
  await page.mouse.click(...pos)
  await page.waitForFunction(previous => viewer.panel.paints > previous, paints)
  assert.equal(await page.locator('output').textContent(), '3 Hz')
  await page.mouse.move(...pos)
  await page.mouse.down()
  await page.mouse.move(pos[0] - 80, pos[1], { steps: 5 })
  await page.mouse.up()
  assert.equal(await page.locator('output').textContent(), '3 Hz')
  assert.ok(await page.evaluate(() => viewer.panel.mesh.rotation.y < 0))
  await button('Reset view').click()
  await page.mouse.move(...pos)
  await page.mouse.down()
  await page.mouse.move(pos[0] - 80, pos[1], { steps: 5 })
  await page.mouse.move(...pos, { steps: 5 })
  await page.mouse.up()
  assert.equal(await page.locator('output').textContent(), '3 Hz', 'drag back to origin clicked')
  await page.keyboard.press('Escape')
  assert.equal(await page.evaluate(() => viewer.panel), undefined)
  await button('Live canvas').click()
  await button('Preview in 3D').click()
  await ready()
  await page.mouse.click(610, 410)
  assert.equal(await page.evaluate(() => playing), false)
  await page.locator('#close').click()
  await button('HTML panel').click()
  assert.equal(await page.locator('output').textContent(), '3 Hz')
  console.log('Desktop HTML, idle paints, drag, state, canvas and cleanup passed.')

  // A layered card with a negative stacking order and a generated overlay.
  const pixels = await page.evaluate(async () => {
    const style = document.createElement('style')
    style.textContent = '#card::after{content:"";position:absolute;inset:0 0 0 50%;background:blue}'
    const card = document.createElement('div')
    card.id = 'card'
    card.style.cssText = 'position:relative;isolation:isolate;width:100px;height:100px'
    const image = new Image()
    image.style.cssText = 'width:100%;height:100%;position:absolute;inset:0;z-index:-1'
    const swatch = document.createElement('canvas')
    const ctx = swatch.getContext('2d')
    ctx.fillStyle = 'red'
    ctx.fillRect(0, 0, swatch.width, swatch.height)
    image.src = swatch.toDataURL()
    await image.decode()
    card.append(image)
    document.body.append(style, card)
    const panel = OpenVR.createPanel(card, { scale: 1 })
    panel.update()
    for (let i = 0; i < 120 && !panel.mesh.visible; i++) await new Promise(requestAnimationFrame)
    const texture = panel.mesh.material.map.image.getContext('2d')
    const result = [25, 75].map(x => Array.from(texture.getImageData(x, 50, 1, 1).data))
    panel.dispose()
    card.remove()
    style.remove()
    return result
  })
  assert.deepEqual(pixels, [[255, 0, 0, 255], [0, 0, 255, 255]])
  console.log('Isolated card, inline image and generated overlay passed.')

  // Use a same-page stream so the test doesn't download a video or camera input.
  const video = await page.evaluate(async () => {
    const el = document.createElement('video')
    const frames = document.querySelector('#scope').captureStream(10)
    el.srcObject = frames
    el.muted = true
    document.body.append(el)
    const panel = OpenVR.createPanel(el)
    drawCanvas()
    await el.play()
    panel.update()
    const result = [panel.mesh.material.map.isVideoTexture, panel.mesh.visible,
      panel.mesh.scale.x / panel.mesh.scale.y]
    panel.dispose()
    frames.getTracks().forEach(track => track.stop())
    el.remove()
    return result
  })
  assert.ok(video[0] && video[1] && Math.abs(video[2] - 1200 / 736) < 0.001)
  console.log('Direct video texture and aspect ratio passed.')

  directory = await mkdtemp(join(tmpdir(), 'openvr-site-'))
  await writeFile(join(directory, 'index.html'), `<!doctype html><title>Static</title>
    <main style="background:white;width:400px;height:180px;display:grid">
    <button style="background:#1177dd" onclick="this.textContent=String(Number(this.textContent)+1)">0</button></main>`)
  const site = await start({ directory })
  await page.goto(site)
  await page.evaluate(() => {
    window.activations = 0
    document.addEventListener('click', () => window.activations++)
  })
  await button('Preview in 3D').click()
  await page.waitForTimeout(600)
  await page.mouse.click(610, 410)
  assert.equal(await page.locator('main button').textContent(), '1')
  assert.equal(await page.evaluate(() => window.activations), 1, 'viewer leaked its own clicks')
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('[data-openvr-ui]').count(), 1)
  console.log('Static site with an injected script and no app changes passed.')

  await page.addInitScript({ path: join(import.meta.dirname, '../node_modules/iwer/build/iwer.min.js') })
  await page.addInitScript(() => {
    delete Navigator.prototype.xr
    const device = new IWER.XRDevice(IWER.metaQuest3, { stereoEnabled: true })
    device.installRuntime()
    device.position.set(0, 1.6, 0)
    device.primaryInputMode = 'controller'
    window.device = device
  })
  await page.goto(url)
  // Refused access must leave the app usable for the next real request.
  await page.evaluate(() => {
    const request = navigator.xr.requestSession.bind(navigator.xr)
    navigator.xr.requestSession = async () => {
      navigator.xr.requestSession = request
      throw new DOMException('Headset access denied', 'NotAllowedError')
    }
  })
  await button('Enter VR').click()
  await page.getByText('Headset access denied').waitFor()
  assert.equal(await page.evaluate(() => viewer.panel), undefined)
  for (const mode of ['vr', 'ar']) {
    await button(mode === 'vr' ? 'Enter VR' : 'In my room').click()
    await ready()
    const result = await page.evaluate(async () => {
      const { session, panel } = viewer
      async function wait(frames) {
        for (let i = 0; i < frames; i++) await new Promise(resolve => session.requestAnimationFrame(resolve))
      }
      const rect = document.querySelector('#synth').getBoundingClientRect()
      const key = document.querySelector('.tuning button:last-child').getBoundingClientRect()
      const { position, scale } = panel.mesh
      const x = position.x + ((key.x + key.width / 2 - rect.x) / rect.width - 0.5) * scale.x
      const y = 1.6 + position.y + (0.5 - (key.y + key.height / 2 - rect.y) / rect.height) * scale.y
      const readings = []
      const controller = device.controllers.right
      controller.position.set(x, y, -0.08)
      controller.quaternion.set(0, 0, 0, 1)
      await wait(5)
      controller.updateButtonValue('trigger', 1)
      await wait(5)
      controller.updateButtonValue('trigger', 0)
      await wait(4)
      readings.push(document.querySelector('output').value)
      device.primaryInputMode = 'hand'
      const hand = device.hands.right
      hand.position.set(x, y, -0.08)
      hand.quaternion.set(0, 0, 0, 1)
      await wait(6)
      hand.updatePinchValue(1)
      await wait(5)
      hand.updatePinchValue(0)
      await wait(4)
      readings.push(document.querySelector('output').value)
      for (const depth of [0.08, 0.025, 0.003, -0.08, -0.03, 0.013, 0.08]) {
        hand.setPin({ anchor: 'index-tip', target: [x + (depth === -0.03 ? 0.012 : 0), y, position.z + depth], wristRotation: [0, 0, 0, 1] })
        await wait(4)
      }
      readings.push(document.querySelector('output').value)
      const blend = session.environmentBlendMode
      const background = panel.mesh.parent.background
      return { readings, blend, room: background == null }
    })
    assert.deepEqual(result, { readings: ['3 Hz', '4 Hz', '5 Hz'], blend: mode === 'vr' ? 'opaque' : 'alpha-blend', room: mode === 'ar' })
    await page.evaluate(() => viewer.session.end())
    await page.waitForFunction(() => !viewer.panel)
    assert.equal(await page.locator('output').textContent(), '5 Hz')
    for (let i = 0; i < 3; i++) await button('Decrease frequency').click()
    await page.evaluate(() => { device.primaryInputMode = 'controller' })
    console.log('Emulated Quest 3 ' + mode.toUpperCase() + ', controller, pinch, tap, exit and state passed.')
  }
  await page.goto(url + '/scene.html')
  await page.locator('canvas').click()
  await button('Start fan').waitFor()
  await page.evaluate(() => {
    const request = navigator.xr.requestSession.bind(navigator.xr)
    navigator.xr.requestSession = async (...args) => {
      window.fanSession = await request(...args)
      return window.fanSession
    }
  })
  await button('Enter VR').click()
  await page.waitForFunction(() => !!window.fanSession?.renderState?.baseLayer)
  await page.evaluate(async () => {
    const step = () => new Promise(resolve => fanSession.requestAnimationFrame(resolve))
    for (let i = 0; i < 5; i++) await step()
    device.controllers.right.updateButtonValue('trigger', 1)
    for (let i = 0; i < 5; i++) await step()
    device.controllers.right.updateButtonValue('trigger', 0)
    await step()
    await fanSession.end()
  })
  await button('Stop fan').waitFor()
  await page.locator('canvas').click()
  await button('Start fan').waitFor()
  console.log('Native Three.js renderer, motor state across XR and desktop input passed.')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  for (const server of servers) server.close()
  if (directory) await rm(directory, { recursive: true, force: true })
}
