import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { Kitchen } from '../games/cooking/game.js'
import { plateReview } from '../games/cooking/photo.js'

// Hold the GPU read open so a turn, menu change or restart can intervene.
async function setup(t, xr = false) {
  const previous = globalThis.document
  globalThis.document = {
    createElement() {
      const canvas = Object.assign(new EventTarget(), {
        getBoundingClientRect: () => ({ left: 24, top: 48, right: 344, bottom: 368, width: 320 }),
        dataset: {},
        setPointerCapture() {},
        getContext: () => ({
          createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
          putImageData({ data }) {
            canvas.rows = [data[0], data.at(-640 * 4)]
          },
        }),
      })
      return canvas
    },
  }
  t.after(() => {
    if (previous === undefined) delete globalThis.document
    else globalThis.document = previous
  })
  const g = new Kitchen()
  function serve() {
    g.completed = { stars: 3 }
    g.items.plate.place = 'pass'
    g.menu = 'result'
  }
  serve()
  const rig = { visible: xr }
  const app = { vr: { rig } }
  const scene = {},
    original = {},
    frames = [],
    reads = []
  const renderer = {
    xr: { enabled: xr, isPresenting: xr },
    target: original,
    getRenderTarget() {
      return this.target
    },
    setRenderTarget(target) {
      this.target = target
    },
    render(object, camera) {
      if (object === scene)
        frames.push({ camera, target: this.target, xr: this.xr.enabled, rig: rig.visible })
    },
    readRenderTargetPixelsAsync(target, x, y, w, h, bytes) {
      const read = Promise.withResolvers()
      reads.push(read)
      frames.at(-1).bytes = bytes
      bytes[0] = frames.length
      bytes[(h - 1) * w * 4] = 200
      return read.promise
    },
  }
  async function finish() {
    reads.shift().resolve()
    await setImmediate()
  }
  const items = { plate: { position: { x: 0, y: 0, z: 0 } } }
  const review = plateReview({ renderer, scene, items }, g, app)
  review()
  assert.equal(renderer.target, original)
  assert.equal(renderer.xr.enabled, xr)
  assert.equal(rig.visible, xr)
  await finish()
  const canvas = app.photo
  const send = (type, pointerId, clientX, clientY, extra) =>
    canvas.dispatchEvent(
      Object.assign(new Event(type), {
        pointerId,
        clientX,
        clientY,
        button: 0,
        pointerType: 'touch',
        ...extra,
      }),
    )
  g.menu = 'inspect'
  return { g, app, review, serve, frames, finish, canvas, send, items }
}

test('plate capture keeps its square framing, flips the readback and restores XR before awaiting', async (t) => {
  const { canvas, frames, review } = await setup(t, true)
  const { camera, target, xr, rig } = frames[0]
  assert.deepEqual([camera.fov, camera.aspect, ...camera.position], [35, 1, -0.31, 0.572, -0.068])
  assert.deepEqual([target.width, target.height, target.samples, xr, rig], [640, 640, 0, false, false])
  assert.deepEqual([canvas.width, canvas.height, ...canvas.rows], [640, 640, 200, 1])
  review()
  assert.equal(frames.length, 1)
})

test('obsolete reads never overwrite the shared canvas or trigger an extra render on reversal', async (t) => {
  const { canvas, frames, g, review, finish } = await setup(t)
  g.turn('plate', 0.5)
  review()
  g.turn('plate', -0.5)
  review()
  assert.equal(frames.length, 2)
  await finish()
  assert.deepEqual(canvas.rows, [200, 1])
  review()
  assert.equal(frames.length, 2)
  g.turn('plate', Math.PI / 2)
  review()
  await finish()
  assert.equal(Number(canvas.dataset.angle), 90)
  assert.deepEqual(canvas.rows, [200, 3])
})

test('a slow readback shows progress during a swipe, then only the final angle after lift', async (t) => {
  const { canvas, frames, send, review, finish } = await setup(t)
  send('pointerdown', 1, 100, 120)
  send('pointermove', 1, 132, 120)
  review()
  send('pointermove', 1, 164, 120)
  review()
  await finish()
  assert.equal(Number(canvas.dataset.angle), 30)
  review()
  send('pointerup', 1, 196, 120)
  await finish()
  assert.equal(Number(canvas.dataset.angle), 30)
  review()
  await finish()
  assert.equal(Number(canvas.dataset.angle), 89)
  assert.equal(frames.length, 4)
})

test('a restart retires the old photo, including its delayed pixels and event handlers', async (t) => {
  const { canvas, g, app, review, finish, serve, send } = await setup(t)
  g.turn('plate', 1)
  review()
  g.start(0)
  review()
  assert.equal(app.photo, null)
  await finish()
  assert.deepEqual(canvas.rows, [200, 1])
  serve()
  review()
  await finish()
  assert.notEqual(app.photo, canvas)
  g.menu = 'inspect'
  send('keydown', 0, 0, 0, { key: 'ArrowRight' })
  assert.equal(g.items.plate.yaw, 0)
})

test('a twirl hands off to the remaining finger and a quick swipe can finish at lift', async (t) => {
  const { send, g } = await setup(t)
  send('pointerdown', 1, 100, 120)
  send('pointerdown', 2, 200, 120)
  send('pointermove', 2, 100, 220)
  send('pointerup', 1, 100, 120)
  send('lostpointercapture', 1)
  send('pointermove', 2, 132, 220)
  send('pointerup', 2, 132, 220)
  send('pointerdown', 3, 100, 120)
  send('pointerup', 3, 132, 120)
  assert.ok(Math.abs(g.items.plate.yaw - (-0.5 + 2 * 0.165) * Math.PI) < 1e-8)
})

test('pinching through zero and cancelled contacts cannot turn a reopened inspection', async (t) => {
  const { send, g, review, finish, canvas } = await setup(t)
  send('pointerdown', 1, 100, 120)
  send('pointerdown', 2, 150, 120)
  send('pointermove', 2, 101, 120)
  send('pointermove', 2, 60, 120)
  assert.equal(g.items.plate.yaw, 0)
  send('pointercancel', 2)
  send('pointermove', 1, 130, 120)
  send('pointerdown', 3, 100, 120)
  send('pointerleave', 3)
  send('pointermove', 3, 150, 120)
  assert.equal(g.items.plate.yaw, 0)
  send('pointerdown', 4, 100, 120)
  send('keydown', 0, 0, 0, { key: 'ArrowRight' })
  review()
  g.menu = 'result'
  review()
  g.menu = 'inspect'
  send('pointermove', 4, 200, 120)
  await finish()
  assert.equal(Number(canvas.dataset.angle), 15)
  assert.ok(Math.abs(g.items.plate.yaw - Math.PI / 12) < 1e-8)
})

test('invalid, duplicate and off-canvas contacts do not take over a swipe', async (t) => {
  const { g, send } = await setup(t)
  send('pointerdown', 1, NaN, 120)
  send('pointerdown', 2, 80, 120, { button: 2 })
  send('pointerdown', 3, 100, 120)
  send('pointerdown', 3, 200, 120)
  send('pointerdown', 4, 120, 140, { pointerType: 'mouse' })
  send('pointermove', 3, Infinity, 120)
  send('pointermove', 3, 132, 120)
  // Captured pointers can leave the picture without a pointerleave event.
  send('pointermove', 3, 22, 120)
  send('pointerup', 3, 80, 120)
  assert.ok(Math.abs(g.items.plate.yaw - 0.165 * Math.PI) < 1e-8)
})

test('service reuses the same readback buffer while reframing a fresh photo', async (t) => {
  const { g, app, items, review, serve, frames, finish, canvas } = await setup(t)
  const first = frames[0]
  let disposed = false
  first.target.addEventListener('dispose', () => (disposed = true))
  g.start(2)
  review()
  assert.ok(disposed)
  assert.equal(app.photo, null)
  items.plate.position.x = 1
  serve()
  review()
  assert.equal(frames[1].camera, first.camera)
  assert.equal(frames[1].bytes, first.bytes)
  assert.equal(frames[1].camera.position.x, 0.69)
  assert.notEqual(frames[1].target, first.target)
  await finish()
  assert.notEqual(canvas, app.photo)
  assert.deepEqual(canvas.rows, [200, 1])
  assert.deepEqual(app.photo.rows, [200, 2])
})
