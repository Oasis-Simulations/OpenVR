// The whole way into a game on an emulated Quest 3: the built homepage, Play,
// the game's own page, then one Enter VR press. The game is the converted
// starter on its own origin, as a hosted game is.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { unzipSync } from 'fflate'
import mime from 'mime'
import { chromium } from 'playwright'
import { convertGame } from '../porter/convert.mjs'
import { packHTML } from '../porter/single.mjs'

const local = process.argv.includes('--local')
const origin = local ? 'http://localhost:1234' : 'https://openvr.dev', host = 'https://workshop.example'
const root = local ? 'dist/local/public' : 'dist/openvr/public'
const starter = packHTML(await readFile(root + '/openvr-starter.html', 'utf8'), new Uint8Array(await readFile(root + '/openvr-three.zip')))
const { bytes } = await convertGame(starter, { adapter: await readFile(root + '/openvr-adapter.js') })
const files = unzipSync(bytes)
const game = { id: 'workshop', title: 'Workshop', url: host + '/', genre: 'Training', webxr: true, publisher: 'Maker', handle: 'Maker' }
const flat = { ...game, id: 'flat', title: 'Flat', url: host + '/flat', webxr: false }

const browser = await chromium.launch({ channel: 'chromium' })
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  page.setDefaultTimeout(15000)
  const errors = [], sessions = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  await page.exposeFunction('requested', from => { sessions.push(from) })
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin === host) {
      const path = url.pathname.slice(1) || 'index.html'
      if (!Object.hasOwn(files, path)) return route.fulfill({ status: 204 })
      return route.fulfill({ body: Buffer.from(files[path]), contentType: mime.getType(path) ?? 'application/octet-stream' })
    }
    assert.equal(url.origin, origin)
    if (url.pathname === (local ? '/catalog.json' : '/api/catalog')) return route.fulfill({ json: { games: [game, flat] } })
    return route.fulfill({ path: resolve(root + (url.pathname === '/' ? '/index.html' : url.pathname)) })
  })
  await page.addInitScript({ path: 'node_modules/iwer/build/iwer.min.js' })
  await page.addInitScript(() => {
    delete Navigator.prototype.xr
    const device = new IWER.XRDevice(IWER.metaQuest3, { stereoEnabled: true })
    device.installRuntime()
    device.position.set(0, 1.6, 0)
    const request = navigator.xr.requestSession.bind(navigator.xr)
    navigator.xr.requestSession = async (...args) => {
      requested(location.origin)
      return window.session = await request(...args)
    }
  })
  const hint = page.locator('#next-step')

  // An address with an unknown ending is the homepage.
  await page.goto(origin + '/?game=workshop#vr')
  await page.locator('#start').waitFor()
  assert.equal(await page.locator('#start').innerText(), 'Play Workshop')
  await hint.waitFor()
  assert.equal(await hint.innerText(), 'Then choose Enter VR on the game’s page.')
  await page.locator('#next').click()
  assert(await hint.isHidden(), 'no hint for a game without VR')
  await page.locator('#previous').click()

  // The details open the same page.
  for (const open of [
    async () => { await page.locator('#details').click(); await page.locator('#detail-play').click() },
    () => page.locator('#start').click(),
  ]) {
    await page.goto(origin + '/')
    await page.locator('#start').waitFor()
    await open()
    await page.waitForURL(game.url)
  }
  assert.deepEqual(sessions, [], 'Play never starts VR on this site')

  await page.getByRole('button', { name: 'Enter VR' }).click()
  await page.waitForFunction(() => !!window.session?.renderState.baseLayer)
  const frames = await page.evaluate(async () => {
    let frames = 0
    while (frames < 10) await new Promise(done => session.requestAnimationFrame(() => { frames++; done() }))
    return frames
  })
  assert.equal(frames, 10, 'the session draws frames')
  assert.equal(page.url(), game.url)
  assert.deepEqual(sessions, [host], 'one press, on the game’s page')

  // Leaving VR stays on the game. Back returns to the homepage.
  await page.getByRole('button', { name: 'Exit VR' }).click()
  await page.getByRole('button', { name: 'Enter VR' }).waitFor()
  await page.goBack()
  await page.locator('#start').waitFor()
  assert.equal(new URL(page.url()).origin, origin)
  assert.equal(sessions.length, 1)
  assert.deepEqual(errors, [])
  console.log('Homepage, Play, game page, one Enter VR press and a running session passed.')
} finally { await browser.close() }
