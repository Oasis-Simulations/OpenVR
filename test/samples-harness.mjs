import { unzipSync } from 'fflate'
import { chromium } from 'playwright'

const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', txt: 'text/plain' }

// Runs in the page. Replaces time and chance, so a two-minute game plays through
// in seconds and does the same thing every run. The game code itself is untouched.
function takeControl() {
  let now = 0, handle = 0, locked = null, seed = 20260101
  let frames = new Map()
  performance.now = () => now
  window.requestAnimationFrame = callback => { frames.set(++handle, callback); return handle }
  window.cancelAnimationFrame = id => frames.delete(id)
  Math.random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  Object.defineProperty(document, 'pointerLockElement', { get: () => locked })
  Element.prototype.requestPointerLock = function () { locked = this; document.dispatchEvent(new Event('pointerlockchange')) }

  // Count what each frame asks of the GPU.
  const work = window.work = { draws: 0, triangles: 0 }
  for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
    const draw = WebGL2RenderingContext.prototype[name]
    WebGL2RenderingContext.prototype[name] = function (...args) {
      const count = args[name.startsWith('drawElements') ? 1 : 2], copies = name.endsWith('Instanced') ? args.at(-1) : 1
      work.draws++
      if (args[0] === this.TRIANGLES) work.triangles += count / 3 * copies
      return draw.apply(this, args)
    }
  }

  const down = new Set()
  const canvas = () => document.querySelector('canvas')
  const key = (type, code) => (document.activeElement ?? document.body)
    .dispatchEvent(new KeyboardEvent(type, { code, key: code.replace(/^Key/, '').toLowerCase(), bubbles: true, cancelable: true }))
  const mouse = (type, options) => canvas().dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type,
    { bubbles: true, cancelable: true, clientX: innerWidth / 2, clientY: innerHeight / 2, ...options }))
  const player = window.player = {
    /** Hold exactly these keys, releasing any others. */
    hold(...codes) {
      const next = new Set(codes.filter(Boolean))
      for (const code of down) if (!next.has(code)) { down.delete(code); key('keyup', code) }
      for (const code of next) if (!down.has(code)) { down.add(code); key('keydown', code) }
    },
    tap(code) { key('keydown', code); key('keyup', code) },
    press(button = 0) { mouse('pointerdown', { button, buttons: 1 }); mouse('mousedown', { button, buttons: 1 }) },
    release(button = 0) { mouse('pointerup', { button }); mouse('mouseup', { button }); mouse('click', { button }) },
    click(button = 0) { player.press(button); player.release(button) },
    look(movementX, movementY) { mouse('mousemove', { movementX, movementY }) },
    hover(clientX, clientY) { mouse('pointermove', { clientX, clientY }); mouse('mousemove', { clientX, clientY }) },
    /** Wrap an angle to the short way round. */
    wrap: angle => Math.atan2(Math.sin(angle), Math.cos(angle)),
    /** Turn towards an error in radians with the mouse, at `scale` radians per pixel. */
    aim(yaw, pitch = 0, scale = 0.0022) {
      const pixels = angle => Math.max(-60, Math.min(60, -angle / scale))
      player.look(pixels(yaw), pixels(pitch))
    },
    /** Run frames at 60 Hz. `think` may return true to stop early. */
    run(seconds, think) {
      for (let i = 0; i < seconds * 60; i++) {
        if (think?.(window.game, player)) return true
        now += 1000 / 60
        work.draws = work.triangles = 0
        const due = [...frames.values()]
        frames = new Map()
        due.forEach(callback => callback(now))
      }
      return false
    },
  }
}

export async function openSamples(samples, { size = { width: 480, height: 300 } } = {}) {
  const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=' + (process.platform === 'darwin' ? 'metal' : 'swiftshader'), '--enable-unsafe-swiftshader'] })
  return {
    close: () => browser.close(),
    /** Open one unconverted ZIP from memory. Any request outside it is a failure. */
    async open(id, { controlled = true } = {}) {
      const files = unzipSync(samples.find(sample => sample.id === id).bytes)
      const page = await browser.newPage({ viewport: size })
      const problems = []
      page.on('pageerror', error => problems.push(String(error.stack ?? error)))
      page.on('console', message => { if (['error', 'warning'].includes(message.type())) problems.push(message.text()) })
      await page.route('**/*', route => {
        const url = new URL(route.request().url())
        const name = decodeURIComponent(url.pathname).replace(`/${id}/`, '') || 'index.html'
        if (url.origin !== 'http://sample.test' || !files[name]) {
          problems.push('Request outside the ZIP: ' + url)
          return route.abort()
        }
        return route.fulfill({ body: Buffer.from(files[name]), contentType: types[name.split('.').at(-1)] })
      })
      if (controlled) await page.addInitScript(takeControl)
      await page.goto(`http://sample.test/${id}/`)
      await page.waitForFunction(() => window.game, null, { timeout: 10000 }).catch(error => { throw Error([error.message, ...problems].join('\n')) })
      return { page, problems }
    },
  }
}
