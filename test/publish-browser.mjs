// Publishes a probe game through the real handlers, then opens it in Chromium
// under its production hostname. Checks that WebXR and ordinary game features
// work, and that the page cannot reach anything else. Uses local storage and a
// throwaway certificate. Nothing leaves this machine.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { chromium } from 'playwright'
import { createPlay } from '../library/api/play.mjs'
import { createRelease } from '../library/api/release.mjs'

const blobs = new Map(), rows = new Map()
const store = {
  put: async (path, bytes) => { blobs.set(path, Uint8Array.from(bytes)) },
  read: async path => blobs.get(path) ?? null,
  range: async (path, start, length) => blobs.has(path) ? new Response(blobs.get(path).slice(start, start + length)).body : null,
  remove: async path => { blobs.delete(path) },
}
const cache = { get: async key => rows.get(key), set: async (key, value) => { rows.set(key, value) } }
const release = createRelease(async () => ({
  store, cache, adapter: strToU8(''), secret: 'test', convert: async bytes => ({ files: unzipSync(bytes) }),
}))
const play = createPlay(async () => store, { ttl: 0 })

const probe = `
const settle = promise => Promise.race([promise.then(() => 'allowed', () => 'blocked'), new Promise(r => setTimeout(r, 1500, 'blocked'))])
const load = (tag, props) => new Promise((resolve, reject) => {
  const node = Object.assign(document.createElement(tag), props)
  node.onload = resolve; node.onerror = reject; document.body.append(node)
})
const work = url => new Promise((resolve, reject) => { const w = new Worker(url); w.onmessage = resolve; w.onerror = reject })
const evil = 'https://evil.example/'
const attempt = run => { try { return run() } catch (error) { return Promise.reject(error) } }
const allow = {
  xrPolicy: async () => { if (!document.featurePolicy.allowsFeature('xr-spatial-tracking')) throw 0 },
  xr: () => navigator.xr.isSessionSupported('immersive-vr'),
  inline: async () => { if (!window.inline) throw 0 },
  importMap: () => import('mapped'),
  fetch: async () => { if ((await (await fetch('./data.json')).json()).ok !== true) throw 0 },
  storage: async () => { localStorage.setItem('save', '1'); if (localStorage.getItem('save') !== '1') throw 0 },
  wasm: () => WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])),
  worker: () => work('./worker.js'),
  blobWorker: () => work(URL.createObjectURL(new Blob(['postMessage(1)'], { type: 'text/javascript' }))),
  blobImage: async () => { const c = document.createElement('canvas'); await load('img', { src: URL.createObjectURL(await new Promise(r => c.toBlob(r))) }) },
  submitEvent: () => new Promise(resolve => {
    const form = document.createElement('form'); form.onsubmit = event => { event.preventDefault(); resolve() }
    document.body.append(form); form.requestSubmit()
  }),
}
const deny = {
  eval: async () => { (0, eval)('1') },
  script: () => load('script', { src: evil + 'x.js' }),
  image: () => load('img', { src: evil + 'x.png' }),
  fetch: () => fetch(evil, { mode: 'no-cors' }),
  beacon: async () => { navigator.sendBeacon(evil, 'x'); throw 0 },
  library: () => fetch('https://openvr.dev/api/release', { method: 'POST', mode: 'no-cors', body: 'x' }),
  socket: () => new Promise((resolve, reject) => { const s = new WebSocket('wss://evil.example/'); s.onopen = resolve; s.onerror = reject }),
  serviceWorker: () => navigator.serviceWorker.register('./worker.js'),
  camera: () => navigator.mediaDevices.getUserMedia({ video: true }),
  location: () => new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject)),
  popup: async () => { if (!window.open('about:blank')) throw 0 },
  opener: async () => { if (!window.opener) throw 0 },
  dialog: async () => { if (!confirm('x')) throw 0 },
  domain: async () => { document.domain = 'openvr.dev'; if (document.domain !== 'openvr.dev') throw 0 },
}
const results = {}
for (const [group, checks] of Object.entries({ allow, deny })) {
  for (const [name, run] of Object.entries(checks)) results[group + '.' + name] = await settle(attempt(run))
}
// Navigating forms and frames report through the server log instead.
const form = Object.assign(document.createElement('form'), { action: evil + 'form', method: 'post' })
document.body.append(form); form.submit()
document.body.append(Object.assign(document.createElement('iframe'), { src: evil + 'frame' }))
setTimeout(() => { window.results = results }, 500)
`
const game = zipSync({
  'index.html': strToU8(`<!doctype html><meta charset="utf-8"><title>Probe</title><body><script>window.inline = true</script>
<script type="importmap">{"imports":{"mapped":"./mapped.js"}}</script><script type="module" src="./probe.js"></script>`),
  'probe.js': strToU8(probe), 'mapped.js': strToU8('export {}'), 'worker.js': strToU8('postMessage(1)'), 'data.json': strToU8('{"ok":true}'),
})

const directory = await mkdtemp(join(tmpdir(), 'openvr-publish-'))
let server, browser
try {
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=openvr.dev',
    '-keyout', join(directory, 'key.pem'), '-out', join(directory, 'cert.pem')], { stdio: 'ignore' })
  const seen = []
  server = createServer({ key: await readFile(join(directory, 'key.pem')), cert: await readFile(join(directory, 'cert.pem')) }, async (req, res) => {
    const { host } = req.headers
    const hasBody = !['GET', 'HEAD'].includes(req.method)
    const request = new Request(`https://${host}${req.url}`, {
      method: req.method, headers: Object.entries(req.headers).filter(([name]) => !name.startsWith(':')),
      ...(hasBody && { body: Readable.toWeb(req), duplex: 'half' }),
    })
    let response
    if (/(^|\.)play\.openvr\.dev$/.test(host)) response = await play(request)
    else if (host === 'openvr.dev' && req.url === '/api/release') response = await release(request)
    else response = new Response('<!doctype html><title>Page</title>', { headers: { 'Content-Type': 'text/html', 'Access-Control-Allow-Origin': '*' } })
    seen.push({ host, path: req.url, method: req.method, status: response.status })
    res.writeHead(response.status, Object.fromEntries(response.headers))
    if (response.body) Readable.fromWeb(response.body).pipe(res)
    else res.end()
  })
  await new Promise((resolve, reject) => { server.once('error', reject).listen(0, '127.0.0.1', resolve) })
  const target = '127.0.0.1:' + server.address().port
  browser = await chromium.launch({ args: [
    '--ignore-certificate-errors',
    `--host-resolver-rules=MAP *.play.openvr.dev:443 ${target}, MAP openvr.dev:443 ${target}, MAP evil.example:443 ${target}, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1`,
  ] })
  const context = await browser.newContext({ ignoreHTTPSErrors: true, permissions: ['camera', 'geolocation'] })
  const page = await context.newPage()
  await page.goto('https://openvr.dev/')
  const upload = zip => page.evaluate(async base64 => {
    const response = await fetch('/api/release', {
      method: 'POST', body: Uint8Array.from(atob(base64), c => c.charCodeAt(0)),
      headers: { 'Content-Type': 'application/zip', 'X-OpenVR-Rights': 'confirmed', 'X-OpenVR-Mode': 'first-person', 'X-OpenVR-Units': '1' },
    })
    return { status: response.status, ...await response.json() }
  }, Buffer.from(zip).toString('base64'))
  const first = await upload(game), second = await upload(game)
  assert.equal(first.status, 201)

  seen.length = 0
  const warnings = []
  context.on('console', message => { if (/unrecognized|not recognized|unknown/i.test(message.text())) warnings.push(message.text()) })
  const [tab] = await Promise.all([context.waitForEvent('page'), page.evaluate(url => { window.tab = window.open(url) }, first.url)])
  await tab.waitForFunction(() => window.results, null, { timeout: 60_000 })
  const results = await tab.evaluate(() => window.results)
  for (const [name, result] of Object.entries(results)) assert.equal(result, name.startsWith('allow.') ? 'allowed' : 'blocked', name)
  assert.deepEqual(seen.filter(({ host }) => !host.endsWith('.play.openvr.dev')), [])
  assert(seen.some(({ path, status }) => path === '/worker.js' && status === 403), 'the server refused the service worker')
  assert.equal(tab.url(), first.url)
  // Headless Chromium has no pointer to lock. A sandbox refusal is a SecurityError.
  await tab.bringToFront()
  await tab.mouse.click(5, 5)
  assert.notEqual(await tab.evaluate(() => document.body.requestPointerLock().then(() => 'locked', error => error.name)), 'SecurityError')
  assert.deepEqual(warnings, [])
  assert.equal(await tab.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), 0)

  // Another game can neither read this one nor see its saved data.
  await tab.evaluate(() => localStorage.setItem('mine', '1'))
  await tab.goto(second.url)
  assert.equal(await tab.evaluate(() => localStorage.getItem('mine')), null)
  assert.equal(await tab.evaluate(url => fetch(url + 'data.json').then(() => 'read', () => 'blocked'), first.url), 'blocked')
  // The library cannot frame a game or use it as a file host.
  assert.equal(await page.evaluate(url => fetch(url + 'data.json').then(() => 'read', () => 'blocked'), first.url), 'blocked')
  assert.equal(await page.evaluate(url => new Promise(resolve => {
    const image = new Image(); image.onload = () => resolve('shown'); image.onerror = () => resolve('blocked'); image.src = url
  }), first.url + 'data.json'), 'blocked')
  await page.evaluate(url => new Promise(resolve => {
    const frame = document.createElement('iframe'); frame.onload = resolve; frame.src = url; document.body.append(frame)
  }), first.url)
  assert(!page.frames().some(frame => frame.url() === first.url), 'the game was framed')

  const removed = await page.evaluate(async ({ id, deleteToken }) => (await fetch('/api/release', {
    method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, deleteToken }),
  })).status, first)
  assert.equal(removed, 200)
  assert.equal((await tab.goto(first.url)).status(), 404)
  console.log('Published game works in Chromium with isolation in place:\n  ' + Object.entries(results).map(entry => entry.join(' ')).join('\n  '))
} finally {
  await browser?.close()
  await new Promise(resolve => server ? server.close(resolve) : resolve())
  await rm(directory, { recursive: true, force: true })
}
