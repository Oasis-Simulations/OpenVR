import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { installThreeBridge } from '../scripts/three-bridge.mjs'

async function setup({ webgpu, target }) {
  if (webgpu && !await navigator.gpu?.requestAdapter()) return null
  const T = await import(webgpu ? '/three.webgpu.js' : '/three.module.js')
  const renderer = webgpu ? new T.WebGPURenderer() : new T.WebGLRenderer()
  if (webgpu) {
    await renderer.init()
    if (!renderer.backend.isWebGPUBackend) throw Error('Unexpected WebGPU fallback')
  }
  renderer.setSize(innerWidth, innerHeight)
  document.body.append(renderer.domElement)

  // A rotated, translated parent makes camera-local vs. world-space mistakes visible.
  const scene = new T.Scene(), rig = new T.Group()
  scene.background = new T.Color(0x050910)
  rig.position.set(5, 2, -1)
  rig.rotation.y = 0.65
  const camera = new T.PerspectiveCamera(55, 2, 0.05, 200)
  camera.position.set(0.2, 0.7, 0.4)
  camera.rotation.y = -0.1
  rig.add(camera)
  scene.add(rig)
  function tile(color, distance, vertical) {
    const size = 0.16 * distance
    const mesh = new T.Mesh(new T.PlaneGeometry(size, size), new T.MeshBasicMaterial({ color }))
    mesh.position.copy(camera.localToWorld(new T.Vector3(0, vertical * distance, -distance)))
    camera.getWorldQuaternion(mesh.quaternion)
    scene.add(mesh)
    return mesh
  }
  tile(0xff0000, 1, 0.25)
  tile(0x0000ff, 3, -0.25)
  const spinner = tile(0x00ff00, 2, 0.6)

  // A postprocessing pass should preserve both eyes and run with its ordinary camera.
  const buffer = target ? new T.RenderTarget(innerWidth, innerHeight) : null
  const post = new T.Scene(), ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  if (buffer) {
    buffer.viewport.set(20, 10, 600, 300)
    buffer.scissor.set(7, 5, 623, 309)
    post.add(new T.Mesh(new T.PlaneGeometry(2, 2), new T.MeshBasicMaterial({ map: buffer.texture })))
  }
  function state() {
    return {
      matrix: camera.matrix.toArray(), world: camera.matrixWorld.toArray(), parent: camera.parent === rig,
      projection: camera.projectionMatrix.toArray(), inverse: camera.projectionMatrixInverse.toArray(),
      viewport: renderer.getViewport(new T.Vector4()).toArray(),
      scissor: renderer.getScissor(new T.Vector4()).toArray(), test: renderer.getScissorTest(),
      target: renderer.getRenderTarget() === buffer, color: scene.background?.getHex(),
      clear: [renderer.autoClear, renderer.autoClearColor, renderer.autoClearDepth, renderer.autoClearStencil],
      targetViewport: buffer?.viewport.toArray(), targetScissor: buffer?.scissor.toArray(), targetTest: buffer?.scissorTest,
    }
  }
  function draw() {
    spinner.rotation.z += 0.15
    renderer.setRenderTarget(buffer)
    renderer.setViewport(20, 10, 600, 300)
    renderer.setScissor(9, 6, 620, 304)
    renderer.setScissorTest(false)
    const before = state()
    renderer.render(scene, camera)
    const after = state()
    if (buffer) {
      renderer.setRenderTarget(null)
      renderer.setViewport(0, 0, innerWidth, innerHeight)
      renderer.render(post, ortho)
    }
    return { before, after }
  }
  function pose(id, x, yaw) {
    const head = new T.Matrix4().makeRotationY(yaw).setPosition(x, 0, 0)
    const eyes = [-0.04, 0.04].map(offset => ({
      matrix: new T.Matrix4().makeTranslation(offset, 0, 0).premultiply(head).toArray(),
      lens: [1, 1, 0, 0],
    }))
    return { id, eyes }
  }
  window.drawFrame = async (id, x, yaw) => {
    await new Promise(resolve => requestAnimationFrame(resolve))
    window.__openVR.track(id ? pose(id, x, yaw) : null)
    const result = draw()
    await Promise.resolve() // bridge presents after the game's synchronous postprocessing
    const active = !!document.querySelector('[data-openvr-world], [data-openvr-eyes]')
    return { ...result, status: window.__openVR.status(), active }
  }
  return true
}

// Read the actual composited result, including the marker and the game's GPU canvas.
async function measure(url) {
  const image = new Image()
  image.src = url
  await image.decode()
  const { width, height } = image
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  context.drawImage(image, 0, 0)
  const pixels = context.getImageData(0, 0, width, height).data
  let word = 0
  for (let i = 0; i < 16; i++) if (pixels[4 * (width * 5 + 10 * i + 5)] > 128) word |= 1 << i
  const centers = [0, 1].map(eye => [0, 2].map(channel => {
    let sum = 0, count = 0
    for (let y = 10; y < height; y++) {
      for (let x = eye * width / 2; x < (eye + 1) * width / 2; x++) {
        const base = (y * width + x) * 4
        if (pixels[base + channel] > 180 && pixels[base + (2 - channel)] < 60) {
          sum += x + 0.5
          count++
        }
      }
    }
    return count > 100 ? sum / count : null
  }))
  return { centers, word }
}

const browser = await chromium.launch({ channel: 'chromium' })
try {
  for (const webgpu of [false, true]) for (const target of [false, true]) {
    const label = [webgpu ? 'WebGPU' : 'WebGL', target ? 'render target' : 'direct'].join(' ')
    const page = await browser.newPage({ viewport: { width: 640, height: 320 }, serviceWorkers: 'block' })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
    await page.addInitScript(installThreeBridge)
    await page.route('**/*', route => {
      const { pathname } = new URL(route.request().url())
      if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body style="margin:0">' })
      if (!['/three.core.js', '/three.module.js', '/three.webgpu.js'].includes(pathname)) return route.abort()
      const path = fileURLToPath(new URL('../node_modules/three/build' + pathname, import.meta.url))
      return route.fulfill({ path, contentType: 'text/javascript' })
    })
    try {
      await page.goto('https://bridge.test/')
      const result = await page.evaluate(setup, { webgpu, target })
      if (!result) {
        console.log(label, 'skipped (no GPU adapter)')
        continue
      }
      const warmup = await page.evaluate(() => window.drawFrame())
      assert.equal(warmup.status.available, true)
      assert.equal(warmup.active, false)
      for (const [id, x, yaw] of [[12, 0, 0], [13, 0.1, 0], [14, 0, 0.1]]) {
        const sample = await page.evaluate(args => window.drawFrame(...args), [id, x, yaw])
        const png = await page.screenshot()
        const output = await page.evaluate(measure, 'data:image/png;base64,' + png.toString('base64'))
        assert.equal(sample.status.problem, '')
        assert.equal(sample.status.stereo, true)
        assert.equal(output.word, 0xb600 | id)
        // Each view is 300 px wide. Unit focal length in NDC gives f = 150 px.
        // The ±4 cm offsets must displace the 1 m tile by ±6 px, the 3 m tile by ±2.
        for (const eye of [0, 1]) for (const tile of [0, 1]) {
          const offset = eye ? 0.04 : -0.04, depth = tile ? 3 : 1
          const center = eye ? 470 : 170
          const expected = center + 150 * (Math.tan(yaw) - (x + offset / Math.cos(yaw)) / depth)
          const measured = output.centers[eye][tile]
          assert.ok(Math.abs(measured - expected) < 0.75,
            'Unexpected red/blue centroids: ' + JSON.stringify(output.centers))
        }
        assert.deepEqual(sample.after, sample.before)
      }
      const stopped = await page.evaluate(() => window.drawFrame())
      assert.equal(stopped.status.stereo, false)
      assert.equal(stopped.status.rendered, 3)
      assert.equal(stopped.active, false)
      assert.deepEqual(errors, [])
      console.log(label, 'stereo depth, head motion, render state and exit passed.')
    } catch (error) {
      console.error(label, error, errors)
      process.exitCode = 1
    } finally {
      await page.close()
    }
  }
} finally {
  await browser.close()
}
