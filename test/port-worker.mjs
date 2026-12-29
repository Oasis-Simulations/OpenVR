// Runs the real converter in its real worker, with a stand-in for the AI service.
// Builds in memory, so it never touches dist or a live service.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import mime from 'mime'
import { chromium } from 'playwright'
import { zipSync, strToU8, unzipSync, strFromU8 } from 'fflate'
import { convertGame } from '../porter/convert.mjs'

const adapter = strToU8('var OpenVRAdapter={attachOpenVR(){}}')
const bundle = async entry => Buffer.from((await build({
  entryPoints: ['library/' + entry], bundle: true, write: false, minify: true, format: 'esm', target: 'es2022',
})).outputFiles[0].contents)
const scripts = { '/library.js': await bundle('app.js'), '/port-worker.js': await bundle('port-worker.js') }

const files = loop => ({
  'index.html': strToU8('<!doctype html><html><head><title>Two Rooms</title></head><body><script src="three.min.js"></script><script src="game.js"></script></body></html>'),
  'three.min.js': strToU8('var x = "WebGLRenderer"'),
  'game.js': strToU8(`const renderer = new THREE.WebGLRenderer(), scene = new THREE.Scene(), other = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100), eye = new THREE.PerspectiveCamera(60, 1, 0.1, 100)
renderer.setAnimationLoop(() => { ${loop} })`),
})
const single = 'renderer.render(scene, camera)'
// Text that takes a while to compress, as a large level would.
const level = new Uint8Array(40 * 1024 * 1024)
for (let i = 0, x = 1; i < level.length; i++) { x = Math.imul(x, 48271) >>> 0; level[i] = 48 + (x >>> 16) % 64 }
const large = zipSync({ ...files(single), 'level.json': level }, { level: 1 })
const unclear = zipSync(files(single + '; renderer.render(other, eye)'))
const bindings = { file: 'game.js', renderer: 'renderer', scene: 'other', camera: 'eye' }

// A real server, because only that sees a cancelled request end.
const sent = []
let workerScript = scripts['/port-worker.js'], hold = false, dropped = 0
const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url, 'http://localhost')
  const reply = (body, type, headers) => response.writeHead(200, { 'content-type': type, ...headers }).end(body)
  const json = value => reply(JSON.stringify(value), 'application/json')
  try {
    if (request.method !== 'GET') {
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      sent.push({ path: pathname, headers: request.headers, body: Buffer.concat(chunks) })
    }
    if (pathname === '/api/assist') {
      if (!hold) return json(bindings)
      response.on('close', () => { dropped++ })
    } else if (pathname === '/api/release') json({ id: 'room', url: 'https://room.play.openvr.dev/', deleteToken: 'x' })
    else if (pathname === '/openvr-adapter.js') reply(adapter, 'text/javascript')
    // The worker needs no eval, imported scripts or other websites.
    else if (pathname === '/port-worker.js') reply(workerScript, 'text/javascript', { 'content-security-policy': "default-src 'none'; connect-src 'self'" })
    else if (scripts[pathname]) reply(scripts[pathname], 'text/javascript')
    else {
      const path = pathname === '/' ? '/index.html' : pathname
      reply(await readFile(resolve('library' + path)), mime.getType(path) ?? 'application/octet-stream')
    }
  } catch { response.writeHead(404).end() }
})
await new Promise((done, fail) => { server.once('error', fail).listen(0, '127.0.0.1', done) })
const origin = 'http://127.0.0.1:' + server.address().port

const folder = await mkdtemp(join(tmpdir(), 'openvr-worker-'))
const browser = await chromium.launch({ channel: 'chromium' })
async function until(check, label) {
  for (let i = 0; i < 250; i++) { if (check()) return; await new Promise(done => setTimeout(done, 20)) }
  assert.fail(label)
}
try {
  await writeFile(join(folder, 'large.zip'), large)
  await writeFile(join(folder, 'unclear.zip'), unclear)
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  page.setDefaultTimeout(30_000)
  const errors = [], outside = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => { if (!/^(blob|data):/.test(request.url()) && !request.url().startsWith(origin + '/')) outside.push(request.url()) })
  const act = name => page.locator(`[data-view]:not([hidden]) [data-act="${name}"]`)
  const titled = text => page.waitForFunction(text => document.querySelector('#port-title')?.textContent === text, text)
  const convert = () => page.getByRole('button', { name: 'Convert to VR' }).click()
  const idle = () => until(() => !page.workers().length, 'The worker ends with its conversion')
  async function save() {
    const [download] = await Promise.all([page.waitForEvent('download'), act('download').click()])
    return new Uint8Array(await readFile(await download.path()))
  }

  await page.goto(origin)
  await page.locator('#port').click()
  await page.locator('#port-file').setInputFiles(join(folder, 'large.zip'))
  await titled('Set up VR')

  // Cancelling works while the converter is busy, not only between its steps.
  await convert()
  if (!page.workers().length) await page.waitForEvent('worker')
  await page.waitForTimeout(300)
  assert.equal(await page.locator('#port-title').innerText(), 'Converting')
  await act('cancel').click({ timeout: 1000 })
  await titled('Set up VR')
  await idle()

  // The page stays responsive through a long conversion of the same, still intact, game.
  await page.evaluate(() => {
    const began = performance.now()
    let last = began
    window.pace = { longest: 0 }
    const timer = setInterval(() => {
      const now = performance.now()
      pace.longest = Math.max(pace.longest, now - last)
      last = now
      if (document.querySelector('#port-title').textContent === 'Ready for VR') { pace.total = now - began; clearInterval(timer) }
    }, 5)
  })
  await convert()
  await titled('Ready for VR')
  await page.waitForFunction(() => pace.total)
  const { longest, total } = await page.evaluate(() => pace)
  assert(total > 500, 'The game is large enough to measure, took ' + total)
  assert(longest < total / 3, `The page froze for ${longest} of ${total} ms`)
  await idle()
  const expected = await convertGame(large, { adapter, mode: 'first-person', unitsPerMeter: 1 })
  assert.equal(Buffer.compare(await save(), expected.bytes), 0, 'The worker returns the same ZIP as the converter')
  assert.deepEqual(sent, [], 'Converting sends nothing')

  // An unclear game offers AI, but asks nothing until the person agrees.
  await act('reset').click()
  await page.locator('#port-file').setInputFiles(join(folder, 'unclear.zip'))
  await titled('Set up VR')
  await convert()
  await titled('Couldn’t convert it')
  assert.match(await page.locator('#port-failure').innerText(), /two different scenes/)
  assert(await page.locator('#port-ai').isVisible())
  assert.deepEqual(sent, [])

  // Cancelling drops the request with the worker.
  hold = true
  await act('ai').click()
  await until(() => sent.length, 'The AI request starts')
  assert.equal(dropped, 0)
  await act('cancel').click()
  await until(() => dropped, 'Cancelling ends the AI request')
  await idle()
  await titled('Set up VR')

  hold = false
  await convert()
  await titled('Couldn’t convert it')
  await act('ai').click()
  await titled('Ready for VR')
  assert.deepEqual(sent.map(({ path }) => path), Array(2).fill('/api/assist'))
  for (const { body } of sent) {
    assert(!body.includes('PK\x03\x04') && !body.includes('new THREE'), 'Only the structure is sent')
  }
  const chosen = await convertGame(unclear, { adapter, mode: 'first-person', unitsPerMeter: 1, bindings })
  const result = await save()
  assert.equal(Buffer.compare(result, chosen.bytes), 0)
  assert.match(strFromU8(unzipSync(result)['game.js']), /scene: other, camera: eye/)
  await page.locator('#port-rights').check()
  await page.locator('#port-publish-button').click()
  await titled('Your game is live')
  const published = sent.at(-1)
  assert.equal(published.path, '/api/release')
  assert.equal(Buffer.compare(published.body, unclear), 0, 'The original ZIP is still whole')
  assert.deepEqual(JSON.parse(decodeURIComponent(published.headers['x-openvr-bindings'])), bindings)

  // A converter that crashes says so and can be tried again.
  await page.locator('#importer [data-act=back]').click()
  await act('settings').click()
  workerScript = 'self.onmessage = () => { throw Error("private detail") }'
  await convert()
  await titled('Couldn’t convert it')
  assert.equal(await page.locator('#port-failure').innerText(), 'The converter stopped unexpectedly. Try again.')
  assert(await page.locator('#port-ai').isHidden())
  await idle()
  workerScript = scripts['/port-worker.js']
  await act('retry').click()
  await titled('Couldn’t convert it')
  await page.waitForFunction(() => /two different scenes/.test(document.querySelector('#port-failure').textContent))

  assert.deepEqual(outside, [], 'Nothing contacts another website')
  assert.deepEqual(errors, [])
  console.log(`Real worker conversion, cancelling, AI opt-in, original ZIP and crash checks passed. Longest page pause ${Math.round(longest)} ms of ${Math.round(total)} ms.`)
} finally {
  await browser.close()
  server.closeAllConnections()
  server.close()
  await rm(folder, { recursive: true, force: true })
}
