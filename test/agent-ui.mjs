// Dropping files, agent prompts, shared links and drafts, with the real converter in its real worker.
// Builds in memory, so it never touches dist or a live service.
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { hostedPrompts, localPrompts, prompts, publishPrompt, starter } from '../library/agent-guide.js'
import { packHTML } from '../porter/single.mjs'

const shots = process.env.SHOTS
if (shots) await mkdir(shots, { recursive: true })
const origin = 'https://openvr.dev', token = 'Ab_-'.repeat(10) + 'xyz'
async function bundle(define) {
  const { outputFiles } = await build({
    entryPoints: { library: 'library/app.js', 'port-worker': 'library/port-worker.js' },
    outdir: '/', bundle: true, write: false, minify: true, format: 'esm', target: 'es2022', define,
  })
  return Object.fromEntries(outputFiles.map(file => [file.path.split(/[\\/]/).at(-1), Buffer.from(file.contents)]))
}
const hosted = await bundle()
const three = zipSync({
  'three.module.min.js': await readFile('node_modules/three/build/three.module.min.js'),
  'three.core.min.js': await readFile('node_modules/three/build/three.core.min.js'),
  'THREE-LICENSE.txt': await readFile('node_modules/three/LICENSE'),
})
// A page that would announce itself if anything ran it.
const page1 = starter.replace('<title>OpenVR Starter</title>', '<title>&lt;img src=x onerror=hacked=1&gt; Lanterns</title><script>top.hacked = true</script>')
const packed = packHTML(starter, three)

const browser = await chromium.launch({ channel: 'chromium' })
const errors = [], requests = []
const server = { three: true, draft: { html: page1, mode: 'third-person', unitsPerMeter: 2.5 }, draftStatus: 200 }
async function open(options, site = origin, bundles = hosted) {
  const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1280, height: 900 }, ...options })
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url())
    requests.push({ path: url.pathname, method: request.method(), url: url.href, headers: request.headers(), body: request.postDataBuffer() })
    if (url.origin !== site) return route.abort()
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {})
    const script = bundles[url.pathname.slice(1)]
    if (script) return route.fulfill({ contentType: 'text/javascript', body: script, headers: url.pathname === '/port-worker.js' ? { 'content-security-policy': "default-src 'none'; connect-src 'self'" } : {} })
    if (url.pathname === '/openvr-adapter.js') return route.fulfill({ body: 'var OpenVRAdapter={attachOpenVR(){}}' })
    if (url.pathname === '/openvr-three.zip') {
      await server.hold
      return (server.three ? route.fulfill({ body: Buffer.from(three) }) : route.fulfill({ status: 503 })).catch(() => {})
    }
    if (url.pathname === '/api/draft') { await server.hold; return json(server.draftStatus === 200 ? server.draft : { error: 'x' }, server.draftStatus) }
    if (url.pathname === '/api/accounts') return json({ user: null })
    if (['/catalog.json', '/api/catalog'].includes(url.pathname)) return json({ games: [{ id: 'one', title: 'Workshop', url: 'https://workshop.example/' }] })
    return route.fulfill({ path: resolve('library' + (url.pathname === '/' ? '/index.html' : url.pathname)) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  page.on('pageerror', error => errors.push(error.message))
  return page
}

let page = await open({ permissions: ['clipboard-read', 'clipboard-write'] })
const id = name => page.locator('#' + name)
const act = name => page.locator(`[data-view]:not([hidden]) [data-act="${name}"]`)
const titled = text => page.waitForFunction(text => document.querySelector('#port-title')?.textContent === text && document.querySelector('#porter').open, text)
const says = (selector, text) => page.waitForFunction(([selector, text]) => document.querySelector(selector)?.textContent.includes(text), [selector, text])
const count = path => requests.filter(request => request.path === path).length
const overlay = () => page.evaluate(() => document.querySelector('#drop').matches(':popover-open'))
/** Send real drag events with real files. Returns whether the page handled each one. */
const drag = (types, files, target = 'body') => page.evaluate(([types, files, target]) => {
  const data = new DataTransfer()
  for (const [name, bytes] of files) data.items.add(new File([new Uint8Array(bytes)], name))
  if (!files.length) data.setData('text/plain', 'hello')
  return types.map(type => !document.querySelector(target).dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true })))
}, [types, files.map(([name, bytes]) => [name, [...bytes]]), target])
const drop = (name, bytes, target) => drag(['dragover', 'drop'], [[name, bytes]], target)
const small = strToU8(starter), zip = packed
const flat = strToU8('<html><head><title>Private Board</title></head><body><canvas></canvas><script>window.hacked = true; document.querySelector("canvas").getContext("2d")</script></body></html>')

async function requestPort(name, bytes) {
  const start = requests.length
  await drop(name, bytes)
  await titled('Set up VR')
  await page.getByRole('button', { name: 'Convert to VR' }).click()
  await titled('Couldn’t convert it')
  await says('#port-failure', '2D canvas')
  assert(await id('port-ai').isHidden())
  assert(await act('retry').isHidden())
  await act('copy-port').click()
  assert(!requests.slice(start).some(r => r.method !== 'GET' || r.path.startsWith('/api/')))
  assert.equal(await page.evaluate(() => window.hacked), undefined)
}

async function signsIn() {
  await id('port-publish-button').click()
  await page.getByRole('heading', { name: 'Sign in to publish.' }).waitFor()
  assert(!requests.some(request => request.method === 'POST'), 'Nothing is uploaded before sign-in')
}

async function fits(label) {
  for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1280, 900], [844, 390]]) {
    await page.setViewportSize({ width, height })
    const problem = await page.evaluate(() => {
      const dialog = document.querySelector('#porter'), box = dialog.getBoundingClientRect()
      if (dialog.scrollWidth > dialog.clientWidth) return 'dialog scrolls sideways'
      if (box.left < 0 || box.right > innerWidth || box.top < 0 || box.bottom > innerHeight) return 'dialog leaves the screen'
      for (const el of dialog.querySelectorAll('a,button,input,textarea,summary')) {
        const r = el.getBoundingClientRect()
        if (r.width && (r.left < box.left || r.right > box.right)) return (el.id || el.textContent) + ' overflows'
        if (r.width && el.scrollWidth > el.clientWidth + 1 && el.matches('button')) return el.textContent + ' is cut off'
        if (r.width && el.matches('button,a.pill,a.download') && r.height < 38) return (el.id || el.textContent) + ' is too small to tap'
      }
    })
    assert.equal(problem, undefined, label + ' at ' + width)
    if (shots) await page.screenshot({ path: resolve(shots, label + '-' + width + '.png') })
  }
  await page.setViewportSize({ width: 1280, height: 900 })
}

try {
  // Dragging a file shows where it goes. Leaving or dragging text does not.
  await page.goto(origin)
  assert.deepEqual(await drag(['dragover'], [['a.zip', zip]]), [true])
  assert(await overlay())
  if (shots) for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    await page.screenshot({ path: resolve(shots, 'overlay-' + width + '.png') })
  }
  await drag(['dragleave', 'dragover'], [['a.zip', zip]])
  await page.waitForTimeout(200)
  assert(await overlay(), 'Moving between elements keeps the overlay')
  await drag(['dragleave'], [['a.zip', zip]])
  await page.waitForFunction(() => !document.querySelector('#drop').matches(':popover-open'))
  await drag(['dragover'], [])
  assert(!await overlay())
  assert.deepEqual(await drag(['dragover'], [], '#query'), [false], 'Text can still be dropped in a field')

  // A single page is packed here, converts, downloads and waits for sign-in to publish.
  await drop('Lanterns.html', small)
  await titled('Set up VR')
  assert(!await overlay())
  assert.equal(await id('port-name').innerText(), 'Lanterns.html')
  assert(await page.locator('[data-draft]').first().isHidden())
  await page.getByRole('button', { name: 'Convert to VR' }).click()
  await titled('Ready for VR')
  const [saved] = await Promise.all([page.waitForEvent('download'), act('download').click()])
  const files = unzipSync(await readFile(await saved.path()))
  assert(Object.keys(files).some(name => name.endsWith('three.module.min.js')))
  assert(Object.values(files).some(data => strFromU8(data).includes('attachOpenVR')))
  assert(!requests.some(request => request.method === 'POST'), 'Importing sends nothing')
  await signsIn()
  await page.keyboard.press('Escape')

  // Bad drops explain themselves and never lose the open game.
  for (const [list, message] of [
    [[['a.zip', zip], ['b.zip', zip]], 'one file at a time'],
    [[['game.js', strToU8('let a')]], 'isn’t a ZIP or an HTML page'],
    [[['plain.html', strToU8('<h1>No game</h1>')]], 'has no script'],
    [[['cut.html', strToU8('<script type="module">import * as T from "three"; let a = {</script>')]], 'not valid browser JavaScript'],
    [[['big.html', new Uint8Array(4 * 1024 * 1024 + 1).fill(32)]], 'over 4 MB'],
  ]) {
    await drag(['dragover', 'drop'], list)
    await says('#port-error', message)
    await titled('Port a game')
    assert(await id('port-again').isHidden())
  }
  await fits('drop-error')
  await act('resume').click()
  await titled('Ready for VR')

  // Several drops in a row, over any screen. The last one wins.
  await Promise.all([drop('one.html', small), drop('two.zip', zip), drop('three.html', small)])
  await titled('Set up VR')
  assert.equal(await id('port-name').innerText(), 'three.html')
  await drop('four.zip', zip, '#port-setup')
  await says('#port-name', 'four.zip')
  await page.keyboard.press('Escape')
  await id('details').click()
  await drag(['dragover'], [['five.zip', zip]], '#detail')
  assert(await overlay(), 'The top layer keeps this above the dialog')
  if (shots) await page.screenshot({ path: resolve(shots, 'overlay-dialog.png') })
  await drop('five.zip', zip, '#detail')
  await says('#port-name', 'five.zip')
  assert(!await id('detail').isVisible())
  // The computer screen accepts drops too.
  await act('reset').click()
  await act('computer').click()
  await drop('six.zip', zip, '#launch')
  await says('#port-name', 'six.zip')

  // A game streaming from the computer is never interrupted.
  await act('reset').click()
  await act('computer').click()
  await page.evaluate(() => { document.querySelector('#player').hidden = false })
  assert.deepEqual(await drop('seven.zip', zip), [true, true])
  assert(!await overlay() && await id('computer').isVisible())
  await page.evaluate(() => { document.querySelector('#player').hidden = true })

  // Three.js can fail to load and be tried again. Closing cancels a slow one.
  await page.goto(origin)
  server.three = false
  await id('port').click()
  await id('port-file').setInputFiles({ name: 'retry.htm', mimeType: 'text/html', buffer: Buffer.from(small) })
  await says('#port-error', 'Could not load Three.js')
  await fits('retry')
  await act('again').click()
  await says('#port-error', 'Could not load Three.js')
  server.three = true
  let resume
  server.hold = new Promise(done => { resume = done })
  await act('again').click()
  await titled('Opening your game')
  await page.keyboard.press('Escape')
  resume()
  server.hold = undefined
  await page.waitForTimeout(150)
  await id('port').click()
  await titled('Port a game')
  assert.equal(await id('port-error').textContent(), '')
  await id('port-file').setInputFiles({ name: 'retry.htm', mimeType: 'text/html', buffer: Buffer.from(small) })
  await titled('Set up VR')
  assert.equal(page.workers().length, 0)
  await act('reset').click()
  await fits('start')

  // Agent prompts copy in one press.
  await act('agent').click()
  await titled('Let your agent do it')
  assert.equal(await page.evaluate(() => document.activeElement.id), 'port-title')
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText())
  await page.getByRole('button', { name: 'Copy chat prompt to build a new game' }).click()
  await says('[data-prompt=build]', 'Copied')
  assert.equal(await clipboard(), prompts.build)
  await page.getByRole('button', { name: 'Copy chat prompt to port a game you have' }).click()
  await says('[data-prompt=port]', 'Copied')
  assert.equal(await clipboard(), prompts.port)
  assert(await id('port-prompt').isHidden())

  // Publishing is offered here without signing in, with one prompt per goal.
  const main1 = page.locator('.port-goals')
  await page.getByText('Your agent can build the game, test it, publish it here and give you the link.').waitFor()
  await page.getByText(/shows you a link and a code.*Allow access/).waitFor()
  await page.getByText(/command line tool, the CLI. That tool signs in and publishes for you/).waitFor()
  assert.equal(await main1.getByRole('button').count(), 3)
  for (const [goal, name, said] of [['new', 'build a new game and publish it', /ask for my game idea.*attachOpenVR/s],
    ['existing', 'publish a game I already have', /^Take the game in this folder and publish it on OpenVR/],
    ['convert', 'turn a Three.js game into VR', /^Convert the Three.js game.*openvr-adapter\.js.*attachOpenVR/s]]) {
    await page.getByRole('button', { name: 'Copy prompt to ' + name }).click()
    await says('[data-goal=' + goal + ']', 'Copied')
    assert.equal(await clipboard(), publishPrompt({ goal }))
    assert.match(await clipboard(), said)
    for (const part of ['https://openvr.dev/cli.tgz', 'openvr login --scope publish --json', '--visibility public', '--link NAME', 'permanent link', 'Never approve it yourself']) {
      assert((await clipboard()).includes(part), goal + ' ' + part)
    }
  }
  await fits('agent')
  await page.getByText('Upload privately, install the CLI yourself or connect MCP').click()
  await page.getByText(/It can’t sign in or publish\. To publish, your agent uses the CLI/).waitFor()
  await page.getByRole('button', { name: 'Copy private upload prompt' }).click()
  await says('[data-goal=private]', 'Copied')
  assert.equal(await clipboard(), publishPrompt({ upload: true }))
  assert.match(await clipboard(), /--scope deploy.*don’t publish/s)
  await page.getByRole('button', { name: 'Copy install command' }).click()
  await says('[data-act=install]', 'Copied')
  assert.equal(await clipboard(), 'npm i -g https://openvr.dev/cli.tgz')
  assert(!requests.some(request => request.method === 'POST'))
  await act('mcp').click()
  await says('[data-act=mcp]', 'Copied')
  assert.equal(await clipboard(), 'https://openvr.dev/mcp')
  assert.equal(await page.getByRole('link', { name: 'Download starter template' }).getAttribute('href'), '/openvr-starter.html')
  await fits('agent-more')
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), act('choose').click()])
  await chooser.setFiles({ name: 'made.html', mimeType: 'text/html', buffer: Buffer.from(small) })
  await titled('Set up VR')

  // Shared links open their screen, and leave a clean address when closed.
  for (const [hash, title] of [['#agent', 'Let your agent do it'], ['#port', 'Port a game']]) {
    await page.goto('about:blank')
    await page.goto(origin + '/' + hash)
    await titled(title)
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => !location.hash)
  }
  const visit = hash => page.evaluate(hash => { location.hash = hash }, hash)
  await visit('#agent')
  await titled('Let your agent do it')
  await visit('#port')
  await titled('Port a game')
  await page.goBack()
  await titled('Let your agent do it')
  await page.goBack()
  await page.waitForFunction(() => !document.querySelector('#porter').open)
  await page.goto('about:blank')
  await page.goto(origin + '/#other')
  await id('port').waitFor()
  assert(!await id('porter').isVisible())

  // A draft link leaves the address at once, then waits for review.
  await page.goto('about:blank')
  requests.length = 0
  server.hold = new Promise(done => { resume = done })
  await page.goto(origin + '/#draft=' + token)
  await titled('Opening your game')
  assert.equal(page.url(), origin + '/')
  resume()
  server.hold = undefined
  await titled('Set up VR')
  const [asked, ...more] = requests.filter(request => request.path === '/api/draft')
  assert.deepEqual([more.length, asked.method, asked.body.toString()], [0, 'POST', JSON.stringify({ token })])
  assert(!requests.some(request => request !== asked && JSON.stringify([request.url, request.headers]).includes(token)))
  assert(await page.getByRole('radio', { name: 'Third person' }).isChecked())
  assert.equal(await id('port-units').inputValue(), '2.5')
  assert(await id('port-units').isVisible())
  assert(await page.locator('#port-setup [data-draft]').isVisible())
  await fits('draft')
  await page.getByRole('button', { name: 'Convert to VR' }).click()
  await titled('Ready for VR')
  assert(await page.locator('#port-publish [data-draft]').isVisible())
  assert.deepEqual(requests.filter(request => request.method !== 'GET').map(request => request.path), ['/api/draft'], 'Nothing is uploaded or sent to AI')
  assert((await id('port-summary').innerText()).includes('<img src=x'), 'Titles stay text')
  await fits('draft-done')
  // The next game of your own has no agent warning or settings.
  await drop('mine.zip', zip)
  await says('#port-name', 'mine.zip')
  assert(await page.locator('#port-setup [data-draft]').isHidden())
  assert(await page.getByRole('radio', { name: 'First person' }).isChecked())
  assert.equal(await id('port-units').inputValue(), '1')

  // Expired, broken and unreachable drafts. The token stays out of history each time.
  server.draftStatus = 410
  await visit('#draft=' + token)
  await says('#port-error', 'expired')
  assert(await id('port-again').isHidden())
  assert.equal(page.url(), origin + '/')
  const sent = count('/api/draft')
  await visit('#draft=nope')
  await says('#port-error', 'incomplete')
  assert.equal(count('/api/draft'), sent)
  server.draftStatus = 503
  await visit('#draft=' + token)
  await says('#port-error', 'unavailable')
  server.draftStatus = 200
  server.draft = { html: '<p>Not a game</p>', mode: 'first-person', unitsPerMeter: 1 }
  await act('again').click()
  await says('#port-error', 'has no script')
  assert(await id('port-again').isHidden())
  await page.goBack().catch(() => {})
  assert(!page.url().includes('draft='))

  // Without clipboard access the text appears, selected and ready to copy.
  const main = page
  page = await open({ hasTouch: true })
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
  await page.goto(origin + '/#agent')
  await titled('Let your agent do it')
  for (const name of ['build', 'port']) {
    await page.locator(`[data-prompt=${name}]`).click()
    const box = await id('port-prompt-text').evaluate(el => ({ picked: el.value.slice(el.selectionStart, el.selectionEnd), focused: document.activeElement === el, locked: el.readOnly }))
    assert.deepEqual(box, { picked: prompts[name], focused: true, locked: true })
  }
  await page.locator('[data-goal=existing]').click()
  assert.equal(await id('port-prompt-text').evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd)), publishPrompt())
  assert(await id('port-prompt-text').isVisible())
  await fits('agent-fallback')
  await page.getByText('Upload privately, install').click()
  await act('mcp').click()
  assert.equal(await id('port-mcp').evaluate(el => document.activeElement === el && el.value.slice(el.selectionStart, el.selectionEnd)), 'https://openvr.dev/mcp')
  await requestPort('private.html', flat)
  const manual = await id('port-manual-text').evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd))
  assert(manual.startsWith(prompts.port))
  assert.match(manual, /Keep the 2D gameplay/)
  assert.doesNotMatch(manual, /private\.html|Private Board|window\.hacked/i)
  await fits('source-port')
  await page.locator('[data-act=back]').click()
  await titled('Set up VR')
  assert.equal(await id('port-name').innerText(), 'private.html')

  for (const tab of [main, page]) assert.equal(await tab.evaluate(() => window.hacked), undefined)
  assert(!requests.some(request => !request.url.startsWith(origin)), 'Nothing contacts another website')

  // An independent host supplies its own MCP, review and play URLs.
  const host = 'games.example', site = 'https://' + host
  requests.length = 0
  page = await open({ permissions: ['clipboard-read', 'clipboard-write'] }, site, await bundle({ __OPENVR_HOST__: JSON.stringify(host) }))
  await page.goto(site + '/#agent')
  await titled('Let your agent do it')
  assert.equal(await id('port-mcp').inputValue(), site + '/mcp')
  await page.locator('[data-prompt=build]').click()
  await says('[data-prompt=build]', 'Copied')
  assert.equal(await clipboard(), hostedPrompts(host).build)
  assert(!(await clipboard()).includes('openvr.dev'))
  await drop('lamp.html', small)
  await titled('Set up VR')
  await page.getByRole('button', { name: 'Convert to VR' }).click()
  await titled('Ready for VR')
  await signsIn()
  assert(requests.every(request => new URL(request.url).origin === site))

  // A local checkout converts both sources and never needs a hosted endpoint.
  const local = 'http://localhost:3210'
  requests.length = 0
  const offline = await bundle({ __OPENVR_LOCAL__: 'true' })
  for (const code of Object.values(offline)) assert.doesNotMatch(code.toString(), /\/api\/(assist|pair|draft|release|report|admin|accounts|projects)/)
  page = await open({ permissions: ['clipboard-read', 'clipboard-write'] }, local, offline)
  await page.goto(local + '/#draft=' + token)
  await says('#port-error', 'local mode')
  assert.equal(page.url(), local + '/')
  assert.equal(await page.locator('#importer [data-hosted]').count(), 0)
  await id('link').fill('https://games.example/@creator/level-one')
  await id('link').press('Enter')
  await says('#port-note', 'ZIP')
  assert(!/computer/i.test(await id('port-note').innerText()))
  await act('agent').click()
  assert.equal(await page.locator('[data-publish],#port-install').count(), 0)
  for (const name of ['build', 'port']) {
    await page.locator(`[data-prompt=${name}]`).click()
    await says(`[data-prompt=${name}]`, 'Copied')
    assert.equal(await clipboard(), localPrompts[name])
    assert.doesNotMatch(await clipboard(), /openvr\.dev|openvr_prepare_game|openvr_starter/)
  }
  await drop('lamp.html', small)
  await titled('Set up VR')
  await page.getByRole('button', { name: 'Convert to VR' }).click()
  await titled('Ready for VR')
  assert(await id('port-publish').isHidden())
  assert.match(await id('port-cap').innerText(), /HTTPS/)
  const [localFile] = await Promise.all([page.waitForEvent('download'), act('download').click()])
  assert.deepEqual(await readFile(await localFile.path()), await readFile(await saved.path()))
  await act('reset').click()
  await drop('two-scenes.html', strToU8(`<html><head></head><body><script type="module">
    import * as T from 'three'
    const r = new T.WebGLRenderer(), a = new T.Scene(), b = new T.Scene()
    const c = new T.PerspectiveCamera(), d = new T.PerspectiveCamera()
    r.setAnimationLoop(() => { r.render(a, c); r.render(b, d) })
  </script></body></html>`))
  await titled('Set up VR')
  await page.getByRole('button', { name: 'Convert to VR' }).click()
  await titled('Couldn’t convert it')
  assert.match(await id('port-failure').innerText(), /two different scenes/)
  assert(await id('port-ai').isHidden())
  await requestPort('private.zip', zipSync({ 'index.html': flat }))
  await says('[data-act=copy-port]', 'Copied')
  const copied = await clipboard()
  assert(copied.startsWith(localPrompts.port))
  assert.match(copied, /Keep the 2D gameplay/)
  assert.doesNotMatch(copied, /private\.zip|Private Board|window\.hacked|openvr\.dev|openvr_prepare_game/i)
  assert(requests.every(({ url, method, path }) => new URL(url).origin === local && method === 'GET' && !path.startsWith('/api/')))
  assert.deepEqual(errors, [])
  console.log('Drop, conversion, retry, prompts, clipboard fallback, drafts, layout, custom host and local-only checks passed.')
} finally { await browser.close() }
