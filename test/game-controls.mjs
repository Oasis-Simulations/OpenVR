import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createGameControls } from '../scripts/game-controls.mjs'

// Full Chromium supports pointer lock in an out-of-process frame on macOS.
const browser = await chromium.launch({ channel: 'chromium' })
try {
  const viewport = { width: 640, height: 360 }
  const page = await browser.newPage({ viewport, serviceWorkers: 'block' })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const host = 'https://host.test/'
  const game = 'https://game.test/'
  const html = new Map([
    [host, '<!doctype html><body style="margin:0;overflow:hidden"><iframe style="position:absolute;inset:0;width:100%;height:100%;border:0" src="/wrapper"></iframe>'],
    [host + 'wrapper', '<!doctype html><body style="margin:0;overflow:hidden"><iframe style="position:absolute;left:40px;top:20px;width:500px;height:300px;border:0" src="' + game + '"></iframe>'],
    [game, `<!doctype html><body style="margin:0;height:100vh">
      <button style="position:absolute;left:240px;top:120px;width:80px;height:80px">Lock</button>
      <script>
        window.events = []
        for (const type of ['mousedown','mouseup','mousemove','pointermove','keydown','keyup','wheel']) {
          document.addEventListener(type, e => events.push({
            type, trusted: e.isTrusted, x: e.clientX, y: e.clientY, dx: e.movementX, dy: e.movementY,
            buttons: e.buttons, key: e.code, wheel: e.deltaY
          }))
        }
        document.querySelector('button').onclick = () => document.body.requestPointerLock()
      </script>`],
  ])
  await page.route('**/*', route => {
    const body = html.get(route.request().url())
    return body ? route.fulfill({ contentType: 'text/html', body }) : route.abort()
  })
  await page.goto(host)
  const frame = page.frame({ url: game })
  await frame.getByRole('button').hover() // Wait for the nested frame to be hit-testable.
  const take = () => frame.evaluate(() => events.splice(0))
  await take()
  const { send, reset, dispose } = createGameControls(page, viewport)
  const point = (x, y) => ({ type: 'point', x, y })
  const button = (down, button = 0) => ({ type: 'button', button, down })
  const key = (code, down) => ({ type: 'key', code, down })

  for (const event of [null, 'click', {}, point(NaN, 0), point(1.1, 0), point('0.2', 0.5),
    key('MetaLeft', true), key('AltLeft', true), key('KeyW', 1), button(true, 1),
    { type: 'look', dx: Infinity, dy: 1 }, { type: 'scroll', dy: 9000 }]) await send(event)
  assert.deepEqual(await take(), [])

  await Promise.all([point(0.25, 0.25), button(true), button(true), point(0.375, 0.25),
    key('KeyW', true), key('KeyW', true), { type: 'reset' }].map(send))
  const drag = await take()
  assert.ok(drag.every(e => e.trusted))
  assert.deepEqual(drag.filter(e => e.type === 'mousemove').map(e => [e.x, e.y, e.buttons]),
    [[120, 70, 0], [200, 70, 1]])
  assert.deepEqual(drag.filter(e => !e.type.endsWith('move')).map(e => e.type),
    ['mousedown', 'keydown', 'mouseup', 'keyup'])
  await send({ type: 'scroll', dy: -80 })
  await frame.waitForFunction(() => events.some(e => e.type === 'wheel'))
  assert.equal((await take()).find(e => e.type === 'wheel').wheel, -80)

  await send(point(0.5, 0.5))
  await send(button(true))
  await send(button(false))
  await frame.waitForFunction(() => document.pointerLockElement)
  assert.equal(await page.evaluate(() => document.pointerLockElement), null)
  await take()
  await send(point(0, 1))
  assert.deepEqual(await take(), [], 'an absolute ray disturbed pointer lock')
  await send(button(true, 2))
  for (let i = 0; i < 15; i++) await send({ type: 'look', dx: 60, dy: -30 })
  await reset()
  const moves = await take()
  for (const type of ['mousemove', 'pointermove']) {
    const events = moves.filter(e => e.type === type)
    assert.equal(events.length, 15)
    assert.ok(events.every(e => e.trusted && e.dx === 60 && e.dy === -30 && e.buttons === 2))
  }
  assert.equal(moves.at(-1).type, 'mouseup')
  await send(key('Escape', true))
  await frame.waitForFunction(() => !document.pointerLockElement)
  await reset()
  await take()
  await send(point(0.25, 0.25))
  await send({ type: 'look', dx: 10, dy: -10 })
  await send(key('ShiftLeft', true))
  await dispose()
  await send(key('KeyD', true))
  const after = await take()
  assert.deepEqual(after.filter(e => e.type === 'mousemove').map(e => [e.x, e.y]), [[120, 70], [130, 60]])
  assert.deepEqual(after.filter(e => e.key).map(e => [e.key, e.type]), [['ShiftLeft', 'keydown'], ['ShiftLeft', 'keyup']])
  assert.deepEqual(errors, [])
  console.log('Game input validation, dragging, keys, wheel, nested pointer lock and cleanup passed.')
} finally {
  await browser.close()
}
