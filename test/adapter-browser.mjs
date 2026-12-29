// Emulated Quest 3 against small games that never import the adapter's code.
// Uses no build output. OPENVR_TEST_THREE=/path/to/three tests another Three.js release.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const root = join(import.meta.dirname, '..')
const three = process.env.OPENVR_TEST_THREE
const bundle = async (entry, options) => (await build({
  entryPoints: [join(root, entry)], bundle: true, write: false, format: 'iife', target: 'es2022', logLevel: 'error', ...options,
})).outputFiles[0].text
const adapter = await bundle('src/adapter.ts', { globalName: 'OpenVRAdapter', minify: true })
// Minified too, because published games are.
const games = await bundle('test/adapter-games.mjs', { minify: true, alias: three ? { three } : {} })
assert.ok(adapter.length < 80_000 && !adapter.includes('WebGLRenderer:'), 'the adapter must not carry its own Three.js')

const files = {
  '/': '<!doctype html><meta charset="utf-8"><title>Game</title><style>body{margin:0;overflow:hidden}</style><body><div id="score">Score 12</div><button id="start">Start level</button><script src="/games.js"></script><script src="/adapter.js"></script>',
  '/games.js': games, '/adapter.js': adapter,
}
const iwer = await readFile(join(root, 'node_modules/iwer/build/iwer.min.js'), 'utf8')
const browser = await chromium.launch()
const only = process.argv[2]
let count = 0

async function open({ headset = true, xr = true, layers = false } = {}) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 700 } })
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  await page.route('http://localhost/**', route => {
    const body = files[new URL(route.request().url()).pathname]
    return route.fulfill(body === undefined ? { status: 204 } : { body, contentType: body.startsWith('<') ? 'text/html' : 'text/javascript' })
  })
  if (headset) {
    await page.addInitScript(iwer)
    await page.addInitScript(() => {
      delete Navigator.prototype.xr
      const device = window.device = new IWER.XRDevice(IWER.metaQuest3, { stereoEnabled: true })
      device.installRuntime()
      device.position.set(0.1, 1.45, 0.2)
      device.primaryInputMode = 'controller'
      device.controllers.right.position.set(0.3, 1.2, 0)
      device.controllers.left.position.set(-0.1, 1.2, 0)
    })
    // Quest browsers give Three.js projection layer textures. IWER only emulates the
    // older base layer, so supply the binding. The base layer still paces its frames.
    if (layers) await page.addInitScript(() => {
      window.XRWebGLBinding = class {
        constructor(session, gl) { Object.assign(this, { session, gl }) }
        createProjectionLayer({ colorFormat, depthFormat }) {
          const { gl } = this, { width: textureWidth, height: textureHeight } = gl.canvas
          const [colorTexture, depthStencilTexture] = [colorFormat, depthFormat].map(format => {
            const texture = gl.createTexture()
            gl.bindTexture(gl.TEXTURE_2D, texture)
            gl.texStorage2D(gl.TEXTURE_2D, 1, format, textureWidth, textureHeight)
            gl.bindTexture(gl.TEXTURE_2D, null)
            return texture
          })
          window.eyeTexture = colorTexture
          return { textureWidth, textureHeight, ignoreDepthValues: true, colorTexture, depthStencilTexture }
        }
        getViewSubImage(layer, view) {
          const { textureWidth, textureHeight: height, colorTexture, depthStencilTexture } = layer, width = textureWidth / 2
          return { colorTexture, depthStencilTexture, viewport: { x: view.eye === 'right' ? width : 0, y: 0, width, height } }
        }
      }
      // Older Three.js releases look for this property instead of the binding.
      Object.defineProperty(XRRenderState.prototype, 'layers', { configurable: true, value: [] })
      const { updateRenderState } = XRSession.prototype
      XRSession.prototype.updateRenderState = function ({ layers, ...state }) {
        if (layers) state.baseLayer = new XRWebGLLayer(this, game.renderer.getContext())
        return updateRenderState.call(this, state)
      }
    })
  } else if (!xr) await page.addInitScript(() => { delete Navigator.prototype.xr })
  await page.goto('http://localhost/')
  await page.evaluate(() => {
    window.attach = (options = {}) => {
      const { renderer, scene, camera } = game
      window.vr = OpenVRAdapter.attachOpenVR({ renderer, scene, camera, ...options })
      return vr
    }
    window.frames = async (n = 1) => {
      for (let i = 0; i < n; i++) await new Promise(resolve => vr.session.requestAnimationFrame(resolve))
    }
    window.yawOf = v => Math.atan2(-v[0], -v[2])
    window.gameYaw = () => yawOf(game.camera.getWorldDirection(new game.T.Vector3()).toArray())
    window.turnTo = (thing, yaw, pitch = 0) => {
      const q = new game.T.Quaternion().setFromEuler(new game.T.Euler(pitch, yaw, 0, 'YXZ'))
      thing.quaternion.set(q.x, q.y, q.z, q.w)
    }
    // What was really drawn: the centre and size of one flat colour in each half of the canvas.
    window.look = async color => {
      await frames(2)
      const gl = game.renderer.getContext(), { width, height } = gl.canvas
      return new Promise(resolve => vr.session.requestAnimationFrame(() => {
        // Runs after the adapter's own last callback, while the frame is still in the buffer.
        const buffer = window.eyeTexture ? gl.createFramebuffer() : null
        gl.bindFramebuffer(gl.FRAMEBUFFER, buffer)
        if (buffer) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, eyeTexture, 0)
        const data = new Uint8Array(width * height * 4)
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data)
        const eyes = [0, 1].map(() => ({ n: 0, x: 0, y: 0 }))
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4
          if (color.some((c, k) => Math.abs(data[i + k] - c) > 6)) continue
          const eye = eyes[x < width / 2 ? 0 : 1]
          eye.n++
          eye.x += x % (width / 2)
          eye.y += y
        }
        resolve(eyes.map(({ n, x, y }) => ({ n, x: x / n / (width / 2), y: y / n / height })))
        game.renderer.resetState()
      }))
    }
    window.eyes = () => game.renderer.xr.getCamera().cameras.map(c => new game.T.Vector3().setFromMatrixPosition(c.matrixWorld).toArray())
    window.middle = () => { const [a, b] = eyes(); return a.map((v, i) => (v + b[i]) / 2) }
    window.button = async (hand, id, n = 4) => {
      device.controllers[hand].updateButtonValue(id, 1)
      await frames(n)
      device.controllers[hand].updateButtonValue(id, 0)
      await frames(n)
    }
    // Point the right controller at a menu item and pull the trigger.
    window.choose = async label => {
      const item = vr.status().menuItems.find(i => i.label === label)
      if (!item) throw Error('No menu item ' + label + ' in ' + vr.status().menuItems.map(i => i.label))
      const { right } = device.controllers
      const from = new game.T.Vector3(right.position.x, right.position.y, right.position.z)
      const to = new game.T.Vector3(...item.position)
      const q = new game.T.Quaternion().setFromUnitVectors(new game.T.Vector3(0, 0, -1), to.sub(from).normalize())
      right.quaternion.set(q.x, q.y, q.z, q.w)
      await frames(3)
      await button('right', 'trigger')
    }
  })
  return { page, errors }
}

async function test(name, options, body) {
  if (only && !name.includes(only)) return
  const { page, errors } = await open(options)
  try {
    await body(page, errors)
    assert.deepEqual(errors, [], name)
    count++
    console.log('ok   ' + name)
  } catch (error) {
    console.error('FAIL ' + name, errors)
    throw error
  } finally { await page.close() }
}
const near = (actual, expected, tolerance, label) => {
  for (const [i, value] of [expected].flat().entries()) {
    const got = [actual].flat()[i]
    assert.ok(Math.abs(got - value) <= tolerance, `${label}: got ${actual}, expected ${expected} ± ${tolerance}`)
  }
}
const enter = page => page.getByRole('button', { name: 'Enter VR' }).click()
  .then(() => page.waitForFunction(() => vr.status().frames > 20))

try {
  await test('stereo view, tracked head and exact eye height', {}, async page => {
    await page.evaluate(() => { startGame('angles'); attach({ aim: 'head' }) })
    await enter(page)
    const result = await page.evaluate(async () => {
      const out = { start: middle(), camera: game.camera.position.toArray(), pixels: await look([255, 0, 255]), ipd: eyes()[1][0] - eyes()[0][0] }
      device.position.set(0.35, 1.25, 0.1)
      await frames(3)
      out.moved = middle()
      out.movedPixels = await look([255, 0, 255])
      out.gameCamera = game.camera.position.toArray()
      out.lens = [game.camera.fov, game.camera.near, game.camera.far, game.camera.scale.x]
      await frames(240)
      out.later = middle()
      out.loop = game.updates === game.renders
      return out
    })
    // The headset sat at 1.45 m. The game's 1.7 m eye height wins, once.
    near(result.start, [0, 1.7, 0], 0.002, 'eye height')
    near(result.ipd, 0.063, 0.004, 'eye separation')
    const [left, right] = result.pixels
    assert.ok(left.n > 500 && right.n > 500, 'both eyes must show the marker')
    assert.ok(left.x - right.x > 0.005, `expected parallax, got ${left.x} and ${right.x}`)
    near(result.moved, [0.25, 1.5, -0.1], 0.002, 'positional tracking')
    assert.ok(result.movedPixels[0].x < left.x - 0.02 && result.movedPixels[0].y > left.y + 0.02, 'image must follow the head')
    near(result.gameCamera, [0, 1.7, 0], 1e-6, 'game camera')
    near(result.lens, [70, 0.1, 200, 1], 1e-6, 'game lens')
    near(result.later, result.moved, 1e-4, 'drift after 240 frames')
    assert.ok(result.loop)
  })

  await test('controller aim turns a game that owns yaw and pitch', {}, async page => {
    await page.evaluate(() => { startGame('angles'); game.face(1); attach() })
    await enter(page)
    const result = await page.evaluate(async () => {
      const out = { facing: vr.status().aim, view: yawOf(game.renderer.xr.getCamera().getWorldDirection(new game.T.Vector3()).toArray()) }
      await frames(40)
      out.mode = vr.status().aim
      for (const [yaw, pitch] of [[0.5, 0.2], [-0.7, -0.3], [0, 0]]) {
        turnTo(device.controllers.right, yaw, pitch)
        await frames(30)
        await button('right', 'trigger')
        // The shot must cross the player's own ray 10 m out.
        const hand = device.controllers.right.position
        const ray = new game.T.Vector3(0, 0, -10).applyEuler(new game.T.Euler(pitch, yaw, 0, 'YXZ'))
          .add(new game.T.Vector3(hand.x - 0.1, hand.y - 1.45, hand.z - 0.2)).applyAxisAngle(new game.T.Vector3(0, 1, 0), 1).normalize()
        const shot = new game.T.Vector3(...game.shots.at(-1))
        ;(out.error ??= []).push(shot.angleTo(ray))
      }
      out.head = yawOf(game.renderer.xr.getCamera().getWorldDirection(new game.T.Vector3()).toArray())
      return out
    })
    near(result.view, 1, 0.01, 'initial facing')
    assert.equal(result.mode, 'mouse')
    assert.ok(result.error.every(e => e < 0.006), 'aim error in radians: ' + result.error)
    near(result.head, 1, 0.01, 'aiming must not turn the view')
  })

  await test('smoothed mouse look settles without oscillation', {}, async page => {
    await page.evaluate(() => { startGame('smooth'); attach({ aim: 'head' }) })
    await enter(page)
    const result = await page.evaluate(async () => {
      await frames(80)
      turnTo(device, 0.7, 0.1)
      const path = []
      for (let i = 0; i < 90; i++) {
        await frames()
        path.push(gameYaw())
      }
      return { mode: vr.status().aim, peak: Math.max(...path), end: path.at(-1) }
    })
    assert.equal(result.mode, 'mouse')
    near(result.end, 0.7, 0.01, 'settled yaw')
    assert.ok(result.peak < 0.75, 'overshoot: ' + result.peak)
  })

  await test('sticks walk where the player looks, snap turn pivots on the head, buttons map and release', {}, async page => {
    await page.evaluate(() => { startGame('angles'); attach({ aim: 'head', keys: { reload: 'KeyQ', crouch: ['ControlLeft', 'KeyZ'] } }) })
    await enter(page)
    const result = await page.evaluate(async () => {
      const out = {}
      await frames(40)
      const { left, right } = device.controllers
      device.position.set(0.6, 1.45, 0.2)
      await frames(3)
      const before = middle()
      right.updateAxes('thumbstick', 1, 0)
      await frames(30)
      right.updateAxes('thumbstick', 0, 0)
      out.pivot = middle().map((v, i) => v - before[i])
      vr.recenter()
      await frames(20)
      out.turned = gameYaw()
      const start = game.camera.position.toArray()
      left.updateAxes('thumbstick', 0, -1)
      await frames(30)
      out.walking = [...game.keys]
      left.updateAxes('thumbstick', 0, 0)
      await frames(5)
      out.heading = yawOf(game.camera.position.toArray().map((v, i) => v - start[i]))
      out.stopped = [...game.keys]
      game.events.length = 0
      await button('left', 'x-button')
      await button('right', 'a-button')
      await button('right', 'b-button')
      await button('right', 'squeeze')
      await button('left', 'trigger')
      right.updateAxes('thumbstick', 0, 1)
      await frames(4)
      right.updateAxes('thumbstick', 0, 0)
      await frames(4)
      out.events = game.events.slice()
      return out
    })
    near(result.pivot, [0, 0, 0], 0.003, 'snap turn must not move the player')
    near(result.turned, -Math.PI / 6, 0.01, 'game follows the snap turn')
    assert.deepEqual(result.walking, ['KeyW'])
    near(result.heading, -Math.PI / 6, 0.03, 'walk direction')
    assert.deepEqual(result.stopped, [])
    assert.deepEqual(result.events, [
      ['keydown', 'KeyQ', 'q', 81], ['keyup', 'KeyQ', 'q', 81], ['keydown', 'Space', ' ', 32], ['keyup', 'Space', ' ', 32],
      ['keydown', 'ControlLeft', 'Control', 17], ['keydown', 'KeyZ', 'z', 90], ['keyup', 'ControlLeft', 'Control', 17], ['keyup', 'KeyZ', 'z', 90],
      ['keydown', 'KeyE', 'e', 69], ['keyup', 'KeyE', 'e', 69], ['mousedown', 2], ['mouseup', 2], ['wheel', 1],
    ])
  })

  await test('PointerLockControls game on window.requestAnimationFrame', {}, async page => {
    await page.evaluate(() => { startGame('controls'); attach({ aim: 'head' }) })
    await enter(page)
    const result = await page.evaluate(async () => {
      const out = { locked: game.controls.isLocked, aim: vr.status().aim }
      const updates = game.updates, frame = vr.status().frames
      await frames(60)
      out.perFrame = (game.updates - updates) / (vr.status().frames - frame)
      turnTo(device, 0.8)
      await frames(40)
      out.yaw = gameYaw()
      out.pixels = await look([255, 0, 255])
      device.controllers.left.updateAxes('thumbstick', 0, -1)
      await frames(20)
      device.controllers.left.updateAxes('thumbstick', 0, 0)
      await frames(2)
      out.walk = yawOf(game.camera.position.toArray())
      await vr.exit()
      const after = game.updates
      await new Promise(resolve => setTimeout(resolve, 200))
      out.resumed = game.updates - after
      out.unlocked = !game.controls.isLocked && document.pointerLockElement === null
      return out
    })
    assert.equal(result.locked, true)
    near(result.perFrame, 1, 0.05, 'one update per headset frame')
    near(result.yaw, 0.8, 0.01, 'head aim')
    near(result.walk, 0.8, 0.02, 'walk direction')
    assert.ok(result.resumed > 3, 'window loop must continue after exit')
    assert.ok(result.unlocked)
  })

  await test('camera without mouse look is steered directly, and only its heading', {}, async page => {
    await page.evaluate(() => { startGame('keyboard'); attach({ aim: 'head' }) })
    await enter(page)
    const result = await page.evaluate(async () => {
      turnTo(device, -0.6, 0.2)
      await frames(120)
      return { aim: vr.status().aim, yaw: gameYaw(), position: game.camera.position.toArray(), eye: middle() }
    })
    assert.equal(result.aim, 'camera')
    near(result.yaw, -0.6, 0.02, 'yaw')
    near(result.position, [0, 1.7, 0], 1e-6, 'position')
    near(result.eye, [0, 1.7, 0], 0.05, 'eye')
  })

  await test('respawn and teleport move the player without drift', {}, async page => {
    await page.evaluate(() => { startGame('angles'); attach({ aim: 'head' }) })
    await enter(page)
    const result = await page.evaluate(async () => {
      await frames(40)
      game.face(Math.PI)
      await frames(40)
      return { game: gameYaw(), head: yawOf(game.renderer.xr.getCamera().getWorldDirection(new game.T.Vector3()).toArray()), eye: middle() }
    })
    near(Math.abs(result.game), Math.PI, 0.02, 'game keeps its spawn heading')
    near(Math.abs(result.head), Math.PI, 0.02, 'player faces it too')
    near(result.eye, [0, 1.7, 0], 0.01, 'eye')
  })

  await test('third-person overhead view keeps the player in both eyes at rest', {}, async page => {
    await page.evaluate(() => { startGame('fixed'); game.face(0, -0.6); attach({ mode: 'third-person' }) })
    await enter(page)
    const result = await page.evaluate(async () => ({
      view: game.renderer.xr.getCamera().getWorldDirection(new game.T.Vector3()).toArray(),
      camera: game.camera.getWorldDirection(new game.T.Vector3()).toArray(),
      hero: await look([0, 255, 255]),
    }))
    assert.ok(result.camera[1] < -0.8)
    near(result.view, result.camera, 0.005, 'third-person framing')
    assert.ok(result.hero.every(eye => eye.n > 200), 'player visible at rest')
  })

  await test('third-person chase camera, orbit and larger world units', {}, async page => {
    await page.evaluate(() => { startGame('chase', 100); attach({ mode: 'third-person', unitsPerMeter: 100, levelHorizon: true }) })
    await enter(page)
    const result = await page.evaluate(async () => {
      const out = { eye: middle(), camera: game.camera.position.toArray(), ipd: eyes()[1][0] - eyes()[0][0], hero: await look([0, 255, 255]) }
      const horizon = game.renderer.xr.getCamera().getWorldDirection(new game.T.Vector3())
      out.level = horizon.y
      device.position.set(0.1, 1.45, -0.3)
      await frames(3)
      out.leaned = middle()
      device.controllers.right.updateAxes('thumbstick', 1, 0)
      await frames(30)
      device.controllers.right.updateAxes('thumbstick', 0, 0)
      await frames(3)
      out.orbit = gameYaw()
      out.view = yawOf(game.renderer.xr.getCamera().getWorldDirection(new game.T.Vector3()).toArray())
      const start = game.hero.position.toArray()
      device.controllers.left.updateAxes('thumbstick', 0, -1)
      await frames(20)
      device.controllers.left.updateAxes('thumbstick', 0, 0)
      await frames(3)
      out.walk = yawOf(game.hero.position.toArray().map((v, i) => v - start[i]))
      out.follows = middle().map((v, i) => v - game.camera.position.toArray()[i])
      return out
    })
    near(result.eye, result.camera, 0.5, 'eye at the chase camera')
    near(result.ipd, 6.3, 0.4, 'eye separation in centimetres')
    near(result.level, 0, 0.005, 'level horizon')
    assert.ok(result.hero.every(eye => eye.n > 200), 'the player character must be visible in both eyes')
    near(result.leaned, [result.eye[0], result.eye[1], result.eye[2] - 50], 0.5, 'lean')
    assert.ok(result.orbit < -0.1, 'the stick must drive the game orbit: ' + result.orbit)
    near(result.view, result.orbit, 0.01, 'the view follows the chase camera')
    near(result.walk, result.orbit, 0.02, 'walk')
    near(Math.hypot(...result.follows), 50, 1, 'only the physical lean separates eye and camera')
  })

  await test('third person without an orbit falls back to snap turns', {}, async page => {
    await page.evaluate(() => { startGame('fixed'); attach({ mode: 'third-person' }) })
    await enter(page)
    const yaw = await page.evaluate(async () => {
      for (let i = 0; i < 2; i++) {
        device.controllers.right.updateAxes('thumbstick', 1, 0)
        await frames(40)
        device.controllers.right.updateAxes('thumbstick', 0, 0)
        await frames(4)
      }
      return yawOf(game.renderer.xr.getCamera().getWorldDirection(new game.T.Vector3()).toArray())
    })
    near(yaw, -Math.PI / 3, 0.01, 'two snaps')
  })

  await test('postprocessing goes straight to the headset', {}, async page => {
    await page.evaluate(() => { startGame('composer'); attach({ aim: 'head' }) })
    await enter(page)
    const result = await page.evaluate(async () => ({ pixels: await look([255, 0, 255]), status: vr.status() }))
    assert.ok(result.pixels.every(eye => eye.n > 500), JSON.stringify(result.pixels))
    assert.ok(result.pixels[0].x - result.pixels[1].x > 0.005)
    assert.equal(result.status.bypassedPostprocessing, true)
  })

  await test('minimap targets, manual clears and a weapon scene keep working', {}, async page => {
    await page.evaluate(() => { startGame('layers'); attach({ aim: 'head' }) })
    await enter(page)
    const result = await page.evaluate(async () => {
      const out = { gun: await look([0, 255, 0]), marker: await look([255, 0, 255]) }
      const data = new Uint8Array(64 * 64 * 4)
      game.renderer.readRenderTargetPixels(game.map, 0, 0, 64, 64, data)
      out.map = data.some((v, i) => i % 4 === 0 && v > 200)
      out.autoClear = game.renderer.autoClear
      return out
    })
    assert.ok(result.gun.every(eye => eye.n > 200), 'weapon: ' + JSON.stringify(result.gun))
    assert.ok(result.marker.every(eye => eye.n > 200), 'world: ' + JSON.stringify(result.marker))
    assert.ok(result.map, 'minimap')
    assert.equal(result.autoClear, false)
  })

  await test('projection layers with multisampling, as on a Quest', { layers: true }, async page => {
    await page.evaluate(() => { startGame('layers', 1, true); attach({ aim: 'head' }) })
    await enter(page)
    const result = await page.evaluate(async () => {
      const layer = game.renderer.xr.getBaseLayer()
      return { projection: 'textureWidth' in layer, marker: await look([255, 0, 255]), gun: await look([0, 255, 0]), quest: /OculusBrowser/.test(navigator.userAgent),
        shadowed: Object.hasOwn(game.renderer.getContext(), 'invalidateFramebuffer') }
    })
    assert.equal(result.projection, true)
    assert.ok(result.marker.every(eye => eye.n > 200), 'world: ' + JSON.stringify(result.marker))
    assert.ok(result.gun.every(eye => eye.n > 200), 'weapon: ' + JSON.stringify(result.gun))
    // Three.js picks its Quest-only code from this.
    assert.deepEqual([result.quest, result.shadowed], [true, false])
    await page.evaluate(() => vr.exit())
  })

  await test('spatial menu: pause, page buttons, custom keys, resume and exit', {}, async page => {
    await page.evaluate(() => {
      startGame('angles')
      document.querySelector('#start').onclick = () => { window.started = (window.started ?? 0) + 1 }
      attach({ hud: '#score', menu: [{ label: 'Map', key: 'KeyM' }] })
    })
    await enter(page)
    const result = await page.evaluate(async () => {
      const out = { children: game.scene.children.length }
      await frames(20)
      device.controllers.left.updateAxes('thumbstick', 0, -1)
      await frames(5)
      out.walking = [...game.keys]
      await button('left', 'y-button')
      out.open = vr.status().menuOpen
      out.released = [...game.keys]
      out.panel = (await look([41, 93, 227])).map(eye => eye.n)
      device.controllers.left.updateAxes('thumbstick', 0, 0)
      game.shots.length = game.events.length = 0
      await choose('Map')
      await choose('Start level')
      out.started = window.started
      out.events = game.events.slice()
      game.events.length = 0
      await choose('Pause game')
      out.pause = game.events.map(e => e.slice(0, 2))
      await choose('Resume')
      out.closed = !vr.status().menuOpen
      out.unpause = game.events.length
      out.shots = game.shots.length
      out.after = game.scene.children.length
      await button('left', 'y-button')
      const ended = new Promise(resolve => vr.session.addEventListener('end', resolve))
      const item = choose('Exit VR').catch(() => {})
      await ended
      return out
    })
    assert.deepEqual(result.walking, ['KeyW'])
    assert.equal(result.open, true)
    assert.deepEqual(result.released, [])
    assert.ok(result.panel.every(n => n > 100), 'menu pixels in both eyes: ' + result.panel)
    assert.equal(result.started, 1)
    assert.deepEqual(result.events, [['keydown', 'KeyM', 'm', 77], ['keyup', 'KeyM', 'm', 77]])
    assert.deepEqual(result.pause, [['keydown', 'Escape'], ['keyup', 'Escape']])
    assert.equal(result.unpause, 4)
    assert.equal(result.shots, 0, 'menu clicks must not fire')
    assert.equal(result.closed, true)
    assert.equal(result.after, result.children, 'menu meshes must not stay in the scene')
  })

  await test('onInput can take over single inputs', {}, async page => {
    await page.evaluate(() => {
      startGame('angles')
      window.seen = []
      attach({ onInput: input => {
        if (input.type === 'aim') { window.aimed = input; return true }
        seen.push(input)
        return input.type === 'action' && input.action === 'fire'
      } })
    })
    await enter(page)
    const result = await page.evaluate(async () => {
      turnTo(device.controllers.right, 0.4)
      await button('right', 'trigger')
      await button('right', 'a-button')
      return { seen, events: game.events, shots: game.shots.length, aim: yawOf(aimed.direction), yaw: gameYaw() }
    })
    assert.deepEqual(result.seen, [['fire', true], ['fire', false], ['jump', true], ['jump', false]].map(([action, pressed]) => ({ type: 'action', action, pressed })))
    assert.deepEqual(result.events.map(e => e.slice(0, 2)), [['keydown', 'Space'], ['keyup', 'Space']])
    assert.equal(result.shots, 0)
    near(result.aim, 0.4, 0.001, 'aim ray')
    near(result.yaw, 0, 1e-6, 'game camera untouched')
  })

  await test('a paused game still tracks the head', {}, async page => {
    await page.evaluate(() => { startGame('angles'); attach({ aim: 'head' }) })
    await enter(page)
    const result = await page.evaluate(async () => {
      game.renderer.setAnimationLoop(null)
      const before = await look([255, 0, 255])
      device.position.set(0.4, 1.45, 0.2)
      return { before, after: await look([255, 0, 255]) }
    })
    assert.ok(result.before[0].n > 500 && result.after[0].x < result.before[0].x - 0.02, JSON.stringify(result))
  })

  await test('exit and dispose restore the renderer, page and input state', {}, async page => {
    const state = () => page.evaluate(() => {
      const { renderer, camera } = game, size = renderer.getSize(new game.T.Vector2())
      return {
        enabled: renderer.xr.enabled, presenting: renderer.xr.isPresenting, size: size.toArray(), ratio: renderer.getPixelRatio(),
        target: renderer.getRenderTarget(), render: renderer.render === window.originals.render, setTarget: renderer.setRenderTarget === window.originals.setRenderTarget,
        lock: Object.hasOwn(document, 'pointerLockElement'), request: Element.prototype.requestPointerLock === window.originals.lock,
        capture: Object.hasOwn(renderer.domElement, 'setPointerCapture'), auto: renderer.xr.cameraAutoUpdate, autoClear: renderer.autoClear,
        near: camera.near, fov: camera.fov, keys: [...game.keys], children: game.scene.children.length,
      }
    })
    await page.evaluate(() => {
      startGame('angles')
      window.originals = { render: game.renderer.render, setRenderTarget: game.renderer.setRenderTarget, lock: Element.prototype.requestPointerLock,
        raf: window.requestAnimationFrame, caf: window.cancelAnimationFrame }
      attach({ aim: 'head' })
    })
    const before = await state()
    for (let i = 0; i < 3; i++) {
      await enter(page)
      // End from the system while a key is held.
      await page.evaluate(async () => {
        device.controllers.left.updateAxes('thumbstick', 0, -1)
        await frames(10)
        if (!game.keys.has('KeyW')) throw Error('not walking')
        device.controllers.left.updateAxes('thumbstick', 0, 0)
        await vr.session.end()
      })
      await page.getByRole('button', { name: 'Enter VR' }).waitFor()
      assert.deepEqual(await state(), before, 'cycle ' + i)
    }
    const updates = await page.evaluate(() => game.updates)
    await page.waitForFunction(n => game.updates > n + 5, updates)
    assert.equal(await page.evaluate(() => attach() === vr), true, 'a second attach returns the same adapter')
    await enter(page)
    await page.evaluate(() => vr.dispose())
    assert.deepEqual(await state(), before)
    assert.deepEqual(await page.evaluate(() => [document.querySelectorAll('[data-openvr-ui]').length,
      window.requestAnimationFrame === originals.raf, window.cancelAnimationFrame === originals.caf, vr.session]), [0, true, true, null])
    await page.waitForFunction(n => game.updates > n + 5, await page.evaluate(() => game.updates))
  })

  await test('declined and failed sessions leave the game running', {}, async page => {
    await page.evaluate(() => {
      startGame('angles')
      attach()
      const request = navigator.xr.requestSession.bind(navigator.xr)
      navigator.xr.requestSession = async () => {
        navigator.xr.requestSession = request
        throw new DOMException('no', 'NotAllowedError')
      }
    })
    await page.getByRole('button', { name: 'Enter VR' }).click()
    await page.getByText('VR access was declined').waitFor()
    const failed = await page.evaluate(async () => {
      const { setSession } = game.renderer.xr
      game.renderer.xr.setSession = async () => { throw Error('context lost') }
      const reason = await vr.enter().catch(error => error.message)
      game.renderer.xr.setSession = setSession
      return [reason, vr.session, game.renderer.xr.enabled, game.renderer.getSize(new game.T.Vector2()).toArray()]
    })
    assert.deepEqual(failed, ['context lost', null, false, [1200, 700]])
    await enter(page)
    await page.evaluate(() => vr.exit())
  })

  await test('games with their own VR mode are left alone', {}, async page => {
    const result = await page.evaluate(async () => {
      startGame('angles')
      attach()
      // The game's own line runs after the inserted call.
      game.renderer.xr.enabled = true
      await new Promise(resolve => setTimeout(resolve, 50))
      const reason = await vr.enter().catch(error => error.message)
      return { reason, shown: document.querySelector('[data-openvr-ui]').offsetParent !== null || !document.querySelector('[data-openvr-ui]').hidden, status: vr.status().available, enabled: game.renderer.xr.enabled }
    })
    assert.match(result.reason, /own VR mode/)
    assert.deepEqual([result.shown, result.status, result.enabled], [false, false, true])
  })

  for (const [name, xr, text] of [['no WebXR', false, /cannot open VR/], ['no headset', true, /No VR headset|cannot open VR/]]) {
    await test('desktop with ' + name + ' keeps the button and tells the truth', { headset: false, xr }, async page => {
      await page.evaluate(() => { startGame('angles'); attach() })
      await page.waitForFunction(() => vr.status().message)
      await page.getByRole('button', { name: 'Enter VR' }).click()
      assert.match(await page.getByRole('status').innerText(), text)
      const result = await page.evaluate(async () => [await vr.enter().catch(error => error.message), game.events.length, vr.status().presenting])
      assert.match(result[0], text)
      assert.deepEqual(result.slice(1), [0, false], 'page button clicks must not reach the game')
    })
  }

  await test('invalid options fail with a clear message', { headset: false }, async page => {
    const messages = await page.evaluate(() => {
      const { renderer, scene, camera, T } = startGame('angles')
      const attempt = options => { try { OpenVRAdapter.attachOpenVR(options); return 'ok' } catch (error) { return error.message } }
      return [{}, { renderer: { isWebGPURenderer: true }, scene, camera }, { renderer, scene, camera: new T.OrthographicCamera() },
        { renderer, scene, camera, unitsPerMeter: 0 }, { renderer, scene, camera, keys: { shoot: 'KeyF' } },
        { renderer, scene, camera, keys: { fire: 'f' } }].map(attempt)
    })
    for (const [i, pattern] of [/WebGLRenderer/, /WebGPURenderer/, /PerspectiveCamera/, /unitsPerMeter/, /unknown action "shoot"/, /KeyboardEvent.code/].entries()) {
      assert.match(messages[i], pattern)
    }
  })
  console.log(`${count} adapter browser checks passed${three ? ' with ' + three : ''}.`)
} finally { await browser.close() }
