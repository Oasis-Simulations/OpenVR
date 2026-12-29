import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { localPrompts, portHint, prompts, starter } from '../library/agent-guide.js'
import { PortError, convertGame } from '../porter/convert.mjs'
import { MAX_HTML, packHTML } from '../porter/single.mjs'

const three = new URL('../node_modules/three/', import.meta.url)
const parts = {
  'three.module.min.js': new Uint8Array(await readFile(new URL('build/three.module.min.js', three))),
  'three.core.min.js': new Uint8Array(await readFile(new URL('build/three.core.min.js', three))),
  'THREE-LICENSE.txt': new Uint8Array(await readFile(new URL('LICENSE', three))),
}
const threeZip = zipSync(parts)
const adapter = strToU8('var OpenVRAdapter={attachOpenVR(){}}')
const local = './vendor/three.module.min.js'
const game = (load = "import * as THREE from 'three'") => `<script type="module">${load}
const renderer = new THREE.WebGLRenderer(), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera()
renderer.setAnimationLoop(() => renderer.render(scene, camera))</script>`
const page = (body, head = '') => `<!doctype html><html><head><title>One file</title>${head}</head><body>${body}</body></html>`
const map = value => `<script type="importmap">${JSON.stringify(value)}</script>`
const pack = html => strFromU8(unzipSync(packHTML(html, threeZip))['index.html'])
const mapOf = html => JSON.parse(/<script type="importmap">(.*?)<\/script>/s.exec(html)[1])
const port = html => convertGame(packHTML(html, threeZip), { adapter })
const rejects = (html, code, message, zip = threeZip) => assert.throws(() => packHTML(html, zip), error => {
  assert.ok(error instanceof PortError, error.stack)
  assert.equal(error.code, code, error.message)
  if (message) assert.match(error.message, message)
  return true
})

test('pack a bare three import with a local copy, its licence and an import map', async () => {
  const source = page(game()), bytes = packHTML(source, threeZip), files = unzipSync(bytes)
  assert.deepEqual(Object.keys(files).sort(), ['index.html', 'vendor/THREE-LICENSE.txt', 'vendor/three.core.min.js', 'vendor/three.module.min.js'])
  assert.deepEqual(files['vendor/three.module.min.js'], parts['three.module.min.js'])
  assert.deepEqual(files['vendor/three.core.min.js'], parts['three.core.min.js'])
  assert.match(strFromU8(files['vendor/THREE-LICENSE.txt']), /MIT License/)
  const html = strFromU8(files['index.html']), added = map({ imports: { three: local } }) + '\n'
  assert.equal(html.replace(added, ''), source, 'nothing else changes')
  assert.ok(html.indexOf('importmap') < html.indexOf('type="module"'))
  assert.deepEqual(packHTML(source, threeZip), bytes, 'the output is reproducible')
  const { report } = await convertGame(bytes, { adapter })
  assert.deepEqual([report.title, report.three, report.attach, report.requiresRemoteScripts], ['One file', 185, 'definition', false])
})

test('put the import map before module preloads and earlier scripts', () => {
  const html = pack(page(game(), '<!-- <script></script> --><link rel="modulepreload" href="https://example.com/a.js"><script>var a</script>'))
  assert.ok(html.indexOf('importmap') < html.indexOf('modulepreload'))
  assert.ok(html.indexOf('importmap') > html.indexOf('-->'))
})

test('extend an existing import map without dropping its entries', async () => {
  const other = { imports: { noise: 'https://example.com/noise.js' }, scopes: { '/x/': { y: 'https://example.com/y.js' } } }
  const html = pack(page(game("import * as THREE from 'three'; import 'noise'"), map(other)))
  assert.deepEqual(mapOf(html), { ...other, imports: { ...other.imports, three: local } })
  assert.equal(html.match(/importmap/g).length, 1)
  const untouched = page(game("import * as THREE from 'three'"), map({ imports: { three: 'https://example.com/my-three.js' } }))
  assert.equal(pack(untouched), untouched)
  assert.equal((await port(untouched)).report.requiresRemoteScripts, true)
})

test('replace standard builds only when the packed copy matches', async () => {
  for (const url of [
    'https://unpkg.com/three@0.185.1/build/three.module.js', 'https://cdn.jsdelivr.net/npm/three@0.185/build/three.module.min.js',
    'https://cdn.jsdelivr.net/npm/three@^0.185.0/+esm', 'https://esm.sh/three', 'https://unpkg.com/three/build/three.module.js?module', './three.module.js',
  ]) {
    assert.equal(mapOf(pack(page(game(), map({ imports: { three: url } })))).imports.three, local, url)
    const direct = await port(page(game(`import * as THREE from '${url}'`)))
    assert.equal(direct.report.requiresRemoteScripts, false, url)
    assert.equal(direct.report.three, 185)
  }
  for (const html of [
    page(game(), map({ imports: { three: 'https://unpkg.com/three@0.160.0/build/three.module.js' } })),
    page(game("import * as THREE from 'https://esm.sh/three@0.160.0'")),
    // An add-on brings its own Three.js address, so the pair stays together.
    page(game("import * as THREE from 'https://esm.sh/three@0.185.1'; import 'https://esm.sh/three@0.185.1/examples/jsm/controls/OrbitControls.js'")),
    page('<script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script>' + game('')),
  ]) assert.equal(pack(html), html)
})

test('point to the original ZIP when a page needs other files', () => {
  const zip = /original ZIP/
  rejects(page('<script type="module" src="./main.js"></script>'), 'missing-file', /main\.js.*original ZIP/)
  rejects(page('<script src="three.min.js"></script>' + game('')), 'missing-file', zip)
  rejects(page(game("import * as THREE from 'three'; import { OrbitControls } from 'three/addons/controls/OrbitControls.js'")), 'missing-file', /three\/addons.*original ZIP/)
  rejects(page(game("import * as THREE from 'three'; import './level.js'")), 'missing-file', zip)
  rejects(page(game() + '<script type="module">new Loader().load("assets/car.glb")</script>'), 'missing-file', /car\.glb/)
  rejects(page(game() + '<script>new Image().src = "sky.png"</script>'), 'missing-file', /sky\.png/)
  rejects(page(game(), '<link rel="stylesheet" href="style.css">'), 'missing-file', zip)
  rejects(page(game(), '<style>body { background: url("bg.jpg") }</style>'), 'missing-file', zip)
  pack(page(game() + '<img src="data:image/png;base64,AA=="><a href="about.html">About</a>', '<link rel="icon" href="favicon.ico">'))
})

test('refuse input that is not one complete game', () => {
  for (const input of [undefined, null, '', '  ', new Uint8Array(4), 'just text', '<p>No game</p>']) rejects(input, 'invalid-html')
  rejects('```html\n' + page(game()) + '\n```', 'invalid-html', /```/)
  rejects(page('<script type="module">const a = {</script>'), 'invalid-script', /Line 1 .*cut off/)
  rejects(page(game(), '<script type="importmap">{oops}</script>'), 'invalid-import-map')
  rejects(page(game(), map({ imports: [] })), 'invalid-import-map')
  rejects(page(game()) + ' '.repeat(MAX_HTML), 'too-large', /original ZIP/)
  rejects(page(game()) + 'é'.repeat(MAX_HTML / 2), 'too-large')
})

test('refuse a damaged Three.js package', () => {
  const html = page(game()), flipped = threeZip.slice()
  flipped[5000] ^= 255
  rejects(html, 'invalid-three', undefined, new Uint8Array(30))
  rejects(html, 'invalid-three', undefined, threeZip.slice(0, -100))
  rejects(html, 'invalid-three', undefined, flipped)
  for (const name of Object.keys(parts)) {
    rejects(html, 'invalid-three', undefined, zipSync({ ...parts, [name]: new Uint8Array() }))
    rejects(html, 'invalid-three', undefined, zipSync({ ...parts, [name]: strToU8('<h1>Not found</h1>') }))
  }
  assert.throws(() => packHTML(html, 'zip'), TypeError)
})

test('the starter is a small offline game that converts as it is', async () => {
  assert.ok(strToU8(starter).length < 64 * 1024)
  assert.doesNotMatch(starter, /https?:|\bxr\b|webxr|navigator\.xr/i)
  const { report } = await port(starter)
  assert.deepEqual([report.title, report.attach, report.loop, report.requiresRemoteScripts, report.warnings],
    ['Lantern Keeper', 'definition', 'setAnimationLoop', false, []])
})

test('prompts work with or without the hosted tools', () => {
  for (const prompt of Object.values(prompts)) {
    for (const part of ['openvr_prepare_game', 'https://openvr.dev/#port', 'https://openvr.dev/llms.txt', 'consent', 'passwords', "from 'three'"]) assert.ok(prompt.includes(part), part)
    assert.ok(prompt.length < 5000)
  }
  assert.ok(prompts.build.includes('openvr_starter') && prompts.build.includes('https://openvr.dev/openvr-starter.html'))
  assert.match(prompts.port, /permission/)
})

test('build and port prompts preserve gameplay across views and offer a source path beyond Three.js', () => {
  for (const guide of [prompts, localPrompts]) {
    for (const prompt of Object.values(guide)) {
      assert.match(prompt, /same actions/)
      assert.match(prompt, /first person.*third person/i)
    }
    assert.match(guide.port, /2D games.*collisions/)
    assert.match(guide.port, /another engine.*authorized source/)
    assert.match(guide.port, /untouched original/)
  }
  assert.match(portHint({ code: 'no-three', engine: 'Phaser' }), /2D gameplay/)
  assert.match(portHint({ code: 'no-three', engine: 'Unity' }), /editable project/)
  assert.match(portHint({ code: 'orthographic-camera' }), /play area/)
  assert.doesNotMatch(portHint({ code: 'no-three', engine: 'untrusted', message: 'untrusted' }), /untrusted/)
  assert.equal(portHint({ code: 'unsafe-archive' }), undefined)
})
