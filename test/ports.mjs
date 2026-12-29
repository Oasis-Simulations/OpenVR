// Plays every sample port from the generated site, on desktop and in an emulated
// Quest 3. Uses only dist/openvr/public. Add --production to test openvr.dev, or
// name ids to run a few. Emulation says nothing about comfort or headset frame rate.
import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { strFromU8, unzipSync } from 'fflate'
import mime from 'mime'
import { chromium } from 'playwright'
import { plays } from './ports-play.mjs'

const { values: { production, headers }, positionals: only } = parseArgs({
  options: { production: { type: 'boolean' }, headers: { type: 'string' } }, allowPositionals: true,
})
const origin = 'https://openvr.dev'
const site = resolve('dist/openvr/public')
const rules = headers ? JSON.parse(await readFile(headers, 'utf8')).headers : []

// Match Vercel, including a folder URL without its slash and the site's own headers.
async function serve(route) {
  const { pathname } = new URL(route.request().url())
  let path = join(site, decodeURIComponent(pathname))
  if ((await stat(path).catch(() => null))?.isDirectory()) path = join(path, 'index.html')
  const body = await readFile(path).catch(() => null)
  if (!body) return route.fulfill({ status: 404, body: 'Not found' })
  const headers = { 'Content-Type': mime.getType(path) ?? 'application/octet-stream' }
  for (const rule of rules) {
    if (new RegExp('^' + rule.source + '$').test(pathname)) for (const { key, value } of rule.headers) headers[key] = value
  }
  return route.fulfill({ body, headers })
}

/** Runs before the game. Emulates the headset and records what reaches the page. */
function instrument() {
  delete Navigator.prototype.xr
  const device = window.device = new IWER.XRDevice(IWER.metaQuest3, { stereoEnabled: true })
  device.installRuntime()
  device.position.set(0, 1.6, 0)
  device.primaryInputMode = 'controller'
  const contexts = [], held = new Set()
  const { getContext } = HTMLCanvasElement.prototype
  HTMLCanvasElement.prototype.getContext = function (type, ...args) {
    const context = getContext.call(this, type, ...args)
    if (/^webgl/.test(type) && context && !contexts.includes(context)) contexts.push(context)
    return context
  }
  // Input the game believes is down. Anything left here after VR ends is stuck.
  addEventListener('keydown', e => held.add(e.code), true)
  addEventListener('keyup', e => held.delete(e.code), true)
  addEventListener('mousedown', e => held.add('Mouse' + e.button), true)
  addEventListener('mouseup', e => held.delete('Mouse' + e.button), true)

  let session = null, frames = 0
  const request = navigator.xr.requestSession.bind(navigator.xr)
  navigator.xr.requestSession = async (...args) => {
    const next = await request(...args)
    session = next
    frames = 0
    const count = () => { if (session === next) { frames++; next.requestAnimationFrame(count) } }
    next.requestAnimationFrame(count)
    next.addEventListener('end', () => { session = null })
    return next
  }

  const SIZE = 48
  function sample(gl, x, y, width, height) {
    const pixels = new Uint8Array(width * height * 4)
    gl.readPixels(x, y, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    const grid = []
    for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
      const at = (Math.floor((j + 0.5) / SIZE * height) * width + Math.floor((i + 0.5) / SIZE * width)) * 4
      grid.push((pixels[at] + pixels[at + 1] + pixels[at + 2]) / 3)
    }
    return grid
  }
  const context = () => contexts.find(gl => gl.canvas.isConnected)
  window.probe = {
    get presenting() { return !!session },
    get frames() { return frames },
    get held() { return [...held] },
    after: count => new Promise(done => {
      const step = () => count-- > 0 && session ? session.requestAnimationFrame(step) : done()
      step()
    }),
    /** What each eye shows, read in the frame that drew it. */
    async eyes() {
      const space = await session.requestReferenceSpace('viewer')
      return new Promise((done, fail) => session.requestAnimationFrame((_, frame) => {
        try {
          const gl = context(), layer = session.renderState.baseLayer
          const bound = gl.getParameter(gl.FRAMEBUFFER_BINDING)
          gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer)
          const eyes = frame.getViewerPose(space).views.map(view => {
            const { x, y, width, height } = layer.getViewport(view)
            return sample(gl, x, y, width, height)
          })
          gl.bindFramebuffer(gl.FRAMEBUFFER, bound)
          done(eyes)
        } catch (error) { fail(error) }
      }))
    },
    /** The desktop canvas, read after the game's own frame. */
    screen: () => new Promise(done => requestAnimationFrame(() => {
      const gl = context()
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      done(sample(gl, 0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight))
    })),
    end: () => session.end(),
  }
}

const mean = grid => grid.reduce((sum, n) => sum + n, 0) / grid.length
const contrast = grid => Math.sqrt(mean(grid.map(n => (n - mean(grid)) ** 2)))
const difference = (a, b) => mean(a.map((n, i) => Math.abs(n - b[i])))

function drive(page, id) {
  const poll = { polling: 50, timeout: 8000 }
  const call = (check, arg) => '(' + check + ')(window.game, ' + JSON.stringify(arg) + ')'
  const self = {
    page,
    keyboard: page.keyboard, mouse: page.mouse,
    /** Read the state the original game publishes as window.game. */
    read: (get, arg = null) => page.evaluate(call(get, arg)),
    async until(what, check, arg = null) {
      try {
        await page.waitForFunction(call(check, arg), undefined, poll)
      } catch (error) {
        throw Error(id + ' did not ' + what, { cause: error })
      }
    },
    async key(code, milliseconds = 60) {
      await page.keyboard.down(code)
      await page.waitForTimeout(milliseconds)
      await page.keyboard.up(code)
    },
    frames: count => page.evaluate(count => probe.after(count), count),
    head: pose => page.evaluate(({ position, quaternion }) => {
      if (position) device.position.set(...position)
      if (quaternion) device.quaternion.set(...quaternion)
    }, pose),
    /** Turn a yaw and pitch in radians into a controller pose. */
    aim: (yaw, pitch = 0) => page.evaluate(([yaw, pitch]) => {
      const { right } = device.controllers
      const [a, b, c, d] = [Math.sin(yaw / 2), Math.cos(yaw / 2), Math.sin(pitch / 2), Math.cos(pitch / 2)]
      right.position.set(0.2, 1.35, -0.3)
      right.quaternion.set(b * c, a * d, -a * c, b * d)
    }, [yaw, pitch]),
    stick: (side, x, y) => page.evaluate(([side, x, y]) => device.controllers[side].updateAxes('thumbstick', x, y), [side, x, y]),
    async hold(side, button, value = 1) {
      await page.evaluate(([side, button, value]) => device.controllers[side].updateButtonValue(button, value), [side, button, value])
      await self.frames(3)
    },
    async tap(side, button) {
      await self.hold(side, button, 1)
      await self.hold(side, button, 0)
    },
  }
  return self
}

async function enter(page) {
  await page.getByRole('button', { name: 'Enter VR' }).click()
  await page.waitForFunction(() => probe.presenting && probe.frames > 20, null, { polling: 50, timeout: 10_000 })
}
async function leave(page) {
  await page.evaluate(() => probe.end())
  await page.getByRole('button', { name: 'Enter VR' }).waitFor()
  await page.waitForTimeout(200)
  assert.deepEqual(await page.evaluate(() => probe.held), [], 'Input stayed held after leaving VR')
}

async function playPort(browser, game) {
  const { id, title, mode } = game
  const context = await browser.newContext({ viewport: { width: 960, height: 600 }, reducedMotion: 'reduce' })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(12_000)
    // Playwright routing disables the browser cache. A production reload has to
    // download Three.js again, even when the first session already played.
    if (production) page.setDefaultNavigationTimeout(30_000)
    const problems = []
    page.on('pageerror', error => problems.push(String(error.stack ?? error)))
    page.on('console', message => { if (message.type() === 'error') problems.push(message.text()) })
    page.on('response', response => { if (response.status() >= 400) problems.push(response.status() + ' ' + response.url()) })
    await context.route('**/*', route => {
      const url = new URL(route.request().url())
      // A standalone port needs nothing but its own folder.
      if (url.origin !== origin || !url.pathname.startsWith('/ports/' + id)) {
        problems.push('Request outside the port ' + url)
        return route.abort()
      }
      return production ? route.continue() : serve(route)
    })
    await page.addInitScript({ path: 'node_modules/iwer/build/iwer.min.js' })
    await page.addInitScript(instrument)

    // Without its slash, relative files only load through the hosted base URL.
    await page.goto(origin + '/ports/' + id)
    assert.equal(await page.title(), title)
    await page.waitForFunction(() => window.game?.phase === 'ready', null, { polling: 50 })
    const game = drive(page, id), play = plays[id]
    assert(contrast(await page.evaluate(() => probe.screen())) > 4, 'The desktop game is blank')
    await play.desktop(game)

    await enter(page)
    const [left, right] = await page.evaluate(() => probe.eyes())
    assert(contrast(left) > 4 && contrast(right) > 4, 'An eye is blank')
    const parallax = difference(left, right)
    assert(parallax > 0.15, 'Both eyes show the same picture ' + parallax)

    // Turning the head must turn the view and leave the game's own state alone.
    const still = await page.evaluate(async () => { const [a] = await probe.eyes(); await probe.after(6); return [a, (await probe.eyes())[0]] })
    await game.head({ quaternion: [0, Math.sin(0.5), 0, Math.cos(0.5)] })
    await game.frames(6)
    const [turned] = await page.evaluate(() => probe.eyes())
    const drift = difference(...still), turn = difference(still[1], turned)
    assert(turn > 3 && turn > drift * 1.5, 'The view did not follow the head ' + [turn, drift])
    await game.head({ quaternion: [0, 0, 0, 1] })
    await game.aim(0)
    await game.frames(30)
    await play.vr(game)

    // Leave with the stick pushed, as a player reaching for the system menu would.
    await game.stick('left', 0, -1)
    await game.frames(5)
    assert((await page.evaluate(() => probe.held)).length, 'The left stick did not reach the game')
    await leave(page)
    await game.stick('left', 0, 0)
    assert(contrast(await page.evaluate(() => probe.screen())) > 4, 'The desktop view did not come back')
    await play.after?.(game)
    await enter(page)
    assert(contrast((await page.evaluate(() => probe.eyes()))[0]) > 4, 'The second session is blank')
    await leave(page)

    // A Quest owner can start from the title screen with no desktop input at all.
    await page.reload()
    await game.until('show the title again', g => g?.phase === 'ready')
    await enter(page)
    const [first, second] = await page.evaluate(() => probe.eyes())
    assert(contrast(first) > 4 && contrast(second) > 4, 'The title screen is blank in VR')
    await game.tap('right', 'a-button')
    await game.until('start using only the controller', g => g.phase !== 'ready')
    await leave(page)
    assert.deepEqual(problems, [])
    console.log('  ' + title + ' · ' + mode + ' · parallax ' + parallax.toFixed(1) + ' · ' + play.checks)
  } finally { await context.close() }
}

async function read(path) {
  if (!production) return readFile(join(site, path))
  const response = await fetch(origin + path, { credentials: 'omit' })
  assert.equal(response.status, 200, path)
  return Buffer.from(await response.arrayBuffer())
}

const catalog = JSON.parse(await read('/ports/catalog.json'))
assert.equal(catalog.length, 10)
assert.deepEqual(catalog.map(game => game.id).sort(), Object.keys(plays).sort(), 'Every port needs a play test')
for (const id of only) assert(plays[id], 'No sample called ' + id)
for (const { id, url, source, title, description, controls } of catalog) {
  assert.deepEqual([url, source], ['/ports/' + id + '/', '/ports/' + id + '.zip'])
  assert(title && description && controls)
  // The download is the original desktop game, without any trace of the adapter.
  const original = unzipSync(await read(source))
  const text = Object.entries(original).filter(([name]) => /\.(html|js|mjs)$/.test(name)).map(([, data]) => strFromU8(data)).join('')
  assert(Object.keys(original).some(name => /(^|\/)index\.html$/.test(name)), id)
  assert(!/OpenVR/i.test(text), id + ' was already converted')
}

const browser = await chromium.launch({
  channel: 'chromium',
  args: ['--use-angle=' + (process.platform === 'darwin' ? 'metal' : 'swiftshader'), '--enable-unsafe-swiftshader'],
})
const failures = []
try {
  for (const game of catalog.filter(game => !only.length || only.includes(game.id))) {
    try { await playPort(browser, game) } catch (error) {
      failures.push(game.id)
      console.error('  ' + game.title + ' failed\n', error)
    }
  }
} finally { await browser.close() }
assert.deepEqual(failures, [], 'Ports failed')
console.log('Standalone ports passed on desktop and in emulated VR from ' + (production ? origin : 'dist/openvr') + '.')
