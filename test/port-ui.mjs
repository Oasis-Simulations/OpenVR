// The complete import, convert and publish flow with a stand-in converter and API.
// Builds in memory, so it never touches dist or a live service.
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { zipSync, strToU8 } from 'fflate'

const shots = process.env.SHOTS
if (shots) await mkdir(shots, { recursive: true })
const origin = 'https://openvr.dev'
// The stand-ins run inside the real worker, so ask the test what to answer over a request.
const { outputFiles } = await build({
  entryPoints: { library: 'library/app.js', 'port-worker': 'library/port-worker.js' }, outdir: '/', bundle: true, write: false, format: 'esm', target: 'es2022',
  plugins: [{
    name: 'stand-ins',
    setup(b) {
      b.onResolve({ filter: /\/porter\/(convert|ai|single)\.mjs$/ }, ({ path }) => ({ path, namespace: 'stand-in' }))
      b.onLoad({ filter: /.*/, namespace: 'stand-in' }, () => ({ contents: `
        const ask = async (name, body) => {
          const { error, ...answer } = await (await fetch('/mock/' + name, { method: 'POST', body: JSON.stringify(body) })).json()
          if (error) throw Object.assign(Error(error), answer)
          return answer
        }
        export async function convertGame(bytes, { adapter, ...options }) {
          const report = await ask('convert', { ...options, size: bytes.length, adapter: new TextDecoder().decode(adapter), page: 'document' in self })
          return { bytes: new Uint8Array([80, 75, 3, 4, 9]), files: { 'index.html': bytes }, report }
        }
        export const packHTML = () => { throw Error('ZIPs are never packed') }
        export const suggestBindings = bytes => ask('suggest', { size: bytes.length })` }))
    },
  }],
})
const bundles = Object.fromEntries(outputFiles.map(file => [file.path.split(/[\\/]/).at(-1), Buffer.from(file.contents)]))
const game = zipSync({ 'index.html': strToU8('<script>parent.hacked = true</script>') })
const hostile = '<img src=x onerror="window.hacked=true">Cube Run'
const catalog = [
  { id: 'orbit-run', title: 'Orbit Run', description: 'Race around a tiny planet.', controls: 'Left stick to steer. Trigger to boost.', mode: 'third-person', source: '/ports/orbit-run.zip', url: '/ports/orbit-run/' },
  { id: 'night-shift', title: 'Night Shift', description: 'Find the way out of a dark office.', controls: 'Left stick to walk. Trigger to interact.', mode: 'first-person', source: '/ports/night-shift.zip', url: '/ports/night-shift/' },
  { id: '../evil', title: 'Unsafe', description: '', controls: '', mode: 'first-person' },
]

const browser = await chromium.launch({ channel: 'chromium' })
const context = await browser.newContext({ reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'], viewport: { width: 1280, height: 900 } })
const page = await context.newPage()
page.setDefaultTimeout(8000)
const errors = [], requests = [], workers = []
const server = { catalog: true, adapter: true, worker: true, publish: null, remove: 200 }
const bindings = { file: 'game.js', renderer: 'r', scene: 's', camera: 'this.camera' }
const converter = { calls: [], suggested: 0, title: 'Cube Run' }
async function answer(name, body) {
  if (name === 'suggest') {
    converter.suggested++
    await converter.wait
    return converter.aiDown ? { error: 'AI repair is unavailable right now.' } : bindings
  }
  converter.calls.push(body)
  await converter.wait
  if (converter.needsBindings && !body.bindings) return { error: 'Could not find the camera in this game’s code.', assistable: true }
  return { title: converter.title, entry: 'index.html', mode: body.mode, warnings: ['Menus may appear on a flat panel.'] }
}
page.on('worker', worker => workers.push(worker))
page.on('pageerror', error => errors.push(error.message))
await context.route('**/*', async route => {
  const request = route.request(), url = new URL(request.url())
  if (url.origin !== origin || !url.pathname.startsWith('/mock/')) requests.push(request.method() + ' ' + url.href)
  const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
  const cors = { 'access-control-allow-origin': '*' }
  if (url.href === 'https://cdn.example/dist/My%20Game.zip') return route.fulfill({ body: Buffer.from(game), headers: cors })
  if (url.href === 'https://cdn.example/page.zip') return route.fulfill({ body: '<!doctype html>', headers: cors })
  if (url.href === 'https://cdn.example/nocors.zip') {
    return route.fulfill({ body: Buffer.from(game), headers: { 'access-control-allow-origin': 'https://cdn.example' } })
  }
  if (url.origin !== origin) return route.abort()
  // A cancelled worker is gone before its answer arrives.
  if (url.pathname.startsWith('/mock/')) return json(await answer(url.pathname.slice(6), request.postDataJSON())).catch(() => {})
  if (url.pathname === '/port-worker.js' && !server.worker) return route.fulfill({ status: 503 })
  if (Object.hasOwn(bundles, url.pathname.slice(1))) return route.fulfill({ contentType: 'text/javascript', body: bundles[url.pathname.slice(1)] })
  if (url.pathname === '/openvr-adapter.js') return server.adapter ? route.fulfill({ body: 'adapter' }) : route.fulfill({ status: 503 })
  if (url.pathname === '/ports/catalog.json') return server.catalog ? json(catalog) : json({}, 500)
  if (url.pathname.startsWith('/ports/')) return route.fulfill({ body: Buffer.from(game) })
  if (url.pathname === '/api/release') {
    server.last = { method: request.method(), headers: request.headers(), body: request.postDataBuffer() }
    if (request.method() === 'DELETE') return json(server.remove === 200 ? { ok: true } : { error: 'Deleting is unavailable.' }, server.remove)
    await server.hold
    return server.publish ? json(server.publish) : json({ error: 'Too many games published. Try again in an hour.' }, 429)
  }
  const path = url.pathname === '/' ? '/index.html' : url.pathname
  return route.fulfill({ path: resolve('library' + path) })
})
async function until(check, label) {
  for (let i = 0; i < 160; i++) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 50)) }
  assert.fail(label)
}
const idle = () => until(() => !page.workers().length, 'The worker ends with its conversion')
const id = name => page.locator('#' + name)
const act = name => page.locator(`[data-view]:not([hidden]) [data-act="${name}"]`)
const titled = text => page.waitForFunction(text => document.querySelector('#port-title')?.textContent === text, text)
const shot = async name => { if (shots) await page.screenshot({ path: resolve(shots, name + '.png') }) }
const upload = (bytes = game, name = 'cube-run.zip') => id('port-file').setInputFiles({ name, mimeType: 'application/zip', buffer: Buffer.from(bytes) })
async function openLink(url) { await id('link').fill(url); await id('link').press('Enter') }
async function fits(label) {
  for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1280, 900]]) {
    await page.setViewportSize({ width, height })
    const problem = await page.evaluate(() => {
      const dialog = document.querySelector('#porter')
      if (dialog.scrollWidth > dialog.clientWidth) return 'dialog scrolls sideways'
      const box = dialog.getBoundingClientRect()
      if (box.left < 0 || box.right > innerWidth) return 'dialog leaves the screen'
      for (const el of dialog.querySelectorAll('a,button,input,summary')) {
        const r = el.getBoundingClientRect()
        if (r.width && (r.left < box.left || r.right > box.right)) return (el.id || el.textContent) + ' overflows'
        if (r.width && el.matches('button,a.pill') && r.height < 38) return (el.id || el.textContent) + ' is too small to tap'
      }
    })
    assert.equal(problem, undefined, label + ' at ' + width)
    if (width === 390 || width === 1280) await shot(label + '-' + width)
  }
}

try {
  await page.goto(origin)
  assert(!requests.some(r => /ports|adapter|release|worker/.test(r)), 'Nothing about porting loads before it is used')

  // Importing is the default route. A computer is a secondary choice.
  await id('port').click()
  await titled('Port a game')
  assert.equal(await page.evaluate(() => document.activeElement.id), 'port-title')
  assert(await id('pair-code').isHidden())
  assert(await id('port-owned').isHidden())
  await fits('start')

  // Links are checked and explained before any request.
  const before = requests.length
  for (const [url, message] of [['http://cdn.example/a.zip', /HTTPS/], ['https://192.168.0.2/a.zip', /private/], ['nope', /full link/]]) {
    await openLink(url)
    assert.match(await id('port-error').innerText(), message)
  }
  await openLink('https://esc.art/?from=library')
  assert.match(await id('port-note').innerText(), /already works in VR/)
  assert.equal(await id('port-note').locator('a').getAttribute('href'), 'https://esc.art/')
  await openLink('https://opengame.io/@bloo/cats-vs-dogs')
  assert.match(await id('port-note').innerText(), /Cats vs. Dogs is a web page, not a game file/)
  assert(await id('port-note').locator('a').isHidden())
  await fits('web-page')
  assert.equal(requests.length, before, 'Play pages and private links are never requested')
  await act('computer-link').click()
  assert.equal(await id('url').inputValue(), 'https://opengame.io/@bloo/cats-vs-dogs')
  assert(await id('pair-code').isVisible())
  await fits('computer')
  await id('to-importer').click()
  await titled('Port a game')

  // A blocked or mistaken download returns to the link with a way forward.
  await openLink('https://cdn.example/nocors.zip')
  await page.waitForFunction(() => /block direct downloads/.test(document.querySelector('#port-error').textContent))
  assert.equal(await id('link').inputValue(), 'https://cdn.example/nocors.zip')
  await openLink('https://cdn.example/page.zip')
  await page.waitForFunction(() => /isn’t a ZIP/.test(document.querySelector('#port-error').textContent))
  await openLink('https://cdn.example/dist/My%20Game.zip')
  await titled('Set up VR')
  assert.equal(await id('port-name').innerText(), 'My Game.zip')
  await act('reset').click()
  await titled('Port a game')

  await upload(strToU8('not a zip, just some ordinary text'), 'notes.zip')
  await page.waitForFunction(() => /isn’t a ZIP/.test(document.querySelector('#port-error').textContent))

  // Settings reach the converter. A missing adapter can be retried without AI.
  const uploads = requests.length
  await upload()
  await titled('Set up VR')
  await fits('setup')
  await page.getByRole('radio', { name: 'Third person' }).check()
  assert.match(await id('port-mode-hint').innerText(), /game’s camera/)
  await page.getByText('Advanced').click()
  await id('port-units').fill('0')
  await page.getByRole('button', { name: 'Convert to VR' }).click()
  assert.equal(await id('port-title').innerText(), 'Set up VR')
  await id('port-units').fill('2.5')
  server.adapter = false
  await page.getByRole('button', { name: 'Convert to VR' }).click()
  await titled('Couldn’t convert it')
  assert(await id('port-ai').isHidden())
  server.adapter = true
  server.worker = false
  await act('retry').click()
  await page.waitForFunction(() => /Could not load the converter/.test(document.querySelector('#port-failure').textContent))
  assert(await id('port-ai').isHidden())
  server.worker = true

  // AI runs only after an explicit choice, and its answer is reused.
  converter.needsBindings = true
  await act('retry').click()
  await page.waitForFunction(() => /find the camera/.test(document.querySelector('#port-failure').textContent))
  assert.equal(converter.suggested, 0)
  assert.match(await id('port-ai').innerText(), /file paths, variable names and code structure to Claude Opus through Vercel AI Gateway/)
  assert.match(await id('port-ai').innerText(), /retain the description for 30 days/)
  await fits('failed')
  converter.aiDown = true
  await act('ai').click()
  await page.waitForFunction(() => /AI repair is unavailable/.test(document.querySelector('#port-failure').textContent))
  assert(await id('port-ai').isVisible(), 'A failed AI request can be tried again')
  converter.aiDown = false
  await act('ai').click()
  await titled('Ready for VR')
  const converted = { size: game.length, adapter: 'adapter', mode: 'third-person', unitsPerMeter: 2.5, bindings, page: false }
  assert.deepEqual(converter.calls.at(-1), converted)
  assert.equal(converter.suggested, 2)
  await idle()
  assert.match(await id('port-warnings').innerText(), /1 thing to check/)
  assert(!requests.slice(uploads).some(r => !/openvr-adapter|port-worker/.test(r)), 'Conversion sends nothing')
  await fits('done')

  // The same game converts again with the same answer and no new AI request.
  await act('settings').click()
  await page.getByRole('button', { name: 'Convert to VR' }).click()
  await titled('Ready for VR')
  assert.deepEqual(converter.calls.at(-1), converted)
  assert.equal(converter.suggested, 2)

  // Publishing needs consent. A failure keeps the download.
  await id('port-publish-button').click()
  assert(!requests.some(r => r.includes('/api/release')))
  await id('port-rights').check()
  await id('port-publish-button').click()
  await page.waitForFunction(() => /Too many games/.test(document.querySelector('#port-publish-error').textContent))
  const [file] = await Promise.all([page.waitForEvent('download'), act('download').click()])
  assert.equal(file.suggestedFilename(), 'cube-run-vr.zip')
  assert.deepEqual([...await readFile(await file.path())], [80, 75, 3, 4, 9])
  server.publish = { id: 'abc123', url: 'https://evil.example/', deleteToken: 'secret-1' }
  await id('port-publish-button').click()
  await page.waitForFunction(() => /unexpected response/.test(document.querySelector('#port-publish-error').textContent))
  server.publish.url = 'https://abc123.play.openvr.dev/'
  await id('port-publish-button').click()
  await titled('Your game is live')
  assert.equal(server.last.method, 'POST')
  assert.deepEqual(new Uint8Array(server.last.body), game, 'The original ZIP is published')
  assert.equal(server.last.headers['content-type'], 'application/zip')
  assert.equal(server.last.headers['x-openvr-rights'], 'confirmed')
  assert.equal(server.last.headers['x-openvr-mode'], 'third-person')
  assert.equal(server.last.headers['x-openvr-units'], '2.5')
  assert.deepEqual(JSON.parse(decodeURIComponent(server.last.headers['x-openvr-bindings'])), bindings)
  await fits('published')
  await page.getByRole('button', { name: 'Copy link to Cube Run' }).click()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'https://abc123.play.openvr.dev/')
  assert(!await page.locator('#port-releases').evaluate(el => el.innerHTML.includes('secret-1')))

  // The link and delete control survive a reload. Deleting takes two presses.
  await page.reload()
  await id('port').click()
  await id('port-owned').click()
  await titled('Your published games')
  assert.equal(await page.getByRole('link', { name: 'Play Cube Run' }).getAttribute('href'), 'https://abc123.play.openvr.dev/')
  const erase = page.getByRole('button', { name: 'Delete Cube Run' })
  await erase.click()
  assert.notEqual(server.last.method, 'DELETE')
  server.remove = 503
  await erase.click()
  await page.waitForFunction(() => /unavailable/.test(document.querySelector('#port-releases-error').textContent))
  server.remove = 200
  await erase.click()
  await erase.click()
  await page.waitForFunction(() => !document.querySelector('#port-releases').children.length)
  assert.deepEqual(JSON.parse(server.last.body), { id: 'abc123', deleteToken: 'secret-1' })
  await page.locator('#importer [data-act=back]').click()
  assert(await id('port-owned').isHidden())

  // Examples convert from their original files in one press.
  server.catalog = false
  await act('samples').click()
  await id('port-samples-retry').waitFor()
  server.catalog = true
  await id('port-samples-retry').click()
  await page.getByRole('button', { name: 'Convert Orbit Run' }).waitFor()
  assert.equal(await id('port-samples').locator('li').count(), 2, 'Unsafe catalog ids are skipped')
  assert.equal(await page.getByRole('link', { name: 'Play Night Shift in VR' }).getAttribute('href'), '/ports/night-shift/')
  await fits('samples')
  converter.needsBindings = false
  converter.title = hostile
  await page.getByRole('button', { name: 'Convert Orbit Run' }).click()
  await titled('Ready for VR')
  assert(requests.includes('GET ' + origin + '/ports/orbit-run.zip'))
  assert.equal(converter.calls.at(-1).mode, 'third-person')
  assert.equal(converter.calls.at(-1).bindings, undefined, 'Another game never reuses an answer')
  assert((await id('port-summary').innerText()).includes(hostile), 'Game titles stay text')

  // Cancelling or closing ends the worker, so a late conversion never replaces the screen.
  let resume
  const pause = () => { converter.wait = new Promise(resolve => { resume = resolve }) }
  async function stops(stop, label) {
    pause()
    const count = converter.calls.length
    await page.getByRole('button', { name: 'Convert to VR' }).click()
    await until(() => converter.calls.length > count, 'The conversion starts')
    assert.equal(page.workers().length, 1)
    if (label) await fits(label)
    await stop()
    await idle()
    resume()
    converter.wait = undefined
    await page.waitForTimeout(50)
  }
  await act('settings').click()
  await stops(() => act('cancel').click(), 'working')
  assert.equal(await id('port-title').innerText(), 'Set up VR')
  await stops(() => page.keyboard.press('Escape'))
  await id('port').click()
  await titled('Set up VR')

  // Cancelling an AI request ends it too. Its answer is never used.
  converter.needsBindings = true
  await page.getByRole('button', { name: 'Convert to VR' }).click()
  await titled('Couldn’t convert it')
  pause()
  const asked = converter.suggested, ran = converter.calls.length
  await act('ai').click()
  await until(() => converter.suggested > asked, 'The AI request starts')
  await act('cancel').click()
  await idle()
  resume()
  converter.wait = undefined
  await page.waitForTimeout(50)
  assert.equal(await id('port-title').innerText(), 'Set up VR')
  assert.equal(converter.calls.length, ran)
  converter.needsBindings = false

  // A finished upload is kept even if the dialog closes first.
  await page.getByRole('button', { name: 'Convert to VR' }).click()
  await titled('Ready for VR')
  let finish
  server.hold = new Promise(resolve => { finish = resolve })
  server.publish = { id: 'def456', url: 'https://def456.play.openvr.dev/', deleteToken: 'secret-2' }
  await id('port-rights').check()
  await id('port-publish-button').click()
  await page.keyboard.press('Escape')
  finish()
  await page.waitForFunction(() => localStorage.getItem('openvr.releases')?.includes('def456'))
  await id('port').click()
  await id('port-view').click()
  assert.equal(await page.locator('#port-releases input').inputValue(), 'https://def456.play.openvr.dev/')
  assert((await id('port-releases').innerText()).includes('<img'))
  await page.locator('#importer [data-act=back]').click()
  await titled('Ready for VR')

  // Large games convert and download without a publish option.
  await act('reset').click()
  const large = new Uint8Array(4 * 1024 * 1024 + 1)
  large.set(game)
  await upload(large, 'large.zip')
  await titled('Set up VR')
  await page.getByRole('button', { name: 'Convert to VR' }).click()
  await titled('Ready for VR')
  assert(await id('port-publish').isHidden())
  assert.match(await id('port-cap').innerText(), /up to 4 MB/)
  assert(await act('download').isVisible())
  await fits('too-large')

  // Dropping a file works, and a stray drop never leaves the page.
  await act('reset').click()
  await page.evaluate(bytes => {
    const data = new DataTransfer()
    data.items.add(new File([new Uint8Array(bytes)], 'dropped.zip'))
    document.querySelector('#port-title').dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }))
  }, [...game])
  await titled('Set up VR')
  assert.equal(await id('port-name').innerText(), 'dropped.zip')

  // A headset goes straight to the published game, unless storage could not keep the delete key.
  const quest = await context.newPage()
  await quest.addInitScript(() => {
    Object.defineProperty(navigator, 'xr', { value: { isSessionSupported: async () => true } })
    if (sessionStorage.blocked) Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError') }
  })
  converter.title = 'Maze'
  server.publish = { id: 'maze1', url: 'https://maze1.play.openvr.dev/', deleteToken: 'secret-3' }
  for (const blocked of [true, false]) {
    await quest.goto(origin)
    await quest.evaluate(blocked => { if (blocked) sessionStorage.blocked = 1; else sessionStorage.clear() }, blocked)
    await quest.reload()
    await quest.locator('#port').click()
    await quest.locator('#port-file').setInputFiles({ name: 'maze.zip', mimeType: 'application/zip', buffer: Buffer.from(game) })
    await quest.getByRole('button', { name: 'Convert to VR' }).click()
    await quest.locator('#port-rights').check()
    if (blocked) {
      await quest.locator('#port-publish-button').click()
      await quest.getByText('This browser is blocking storage').waitFor()
      await quest.waitForTimeout(200)
      assert.equal(quest.url(), origin + '/')
      await quest.getByRole('button', { name: 'Delete Maze' }).waitFor()
    } else {
      await Promise.all([quest.waitForRequest('https://maze1.play.openvr.dev/'), quest.locator('#port-publish-button').click()])
    }
  }

  assert.equal(await page.evaluate(() => window.hacked), undefined)
  assert(workers.length > 5)
  assert.deepEqual(errors, [])
  console.log('Import, worker conversion, cancelling, examples, AI opt-in, publish, delete and layout checks passed.')
} finally { await browser.close() }
