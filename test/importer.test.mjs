import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'
import { build } from 'esbuild'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { readTags } from '../porter/html.mjs'
import { LIMITS, PortError, convertGame, inspectGame } from '../porter/convert.mjs'

const adapter = strToU8('var OpenVRAdapter={attachOpenVR(){}}')
const zip = files => zipSync(Object.fromEntries(Object.entries(files).map(([name, data]) => [name, typeof data === 'string' ? strToU8(data) : data])))
const port = (files, options) => convertGame(files instanceof Uint8Array ? files : zip(files), { adapter, ...options })
const text = (result, name = 'index.html') => strFromU8(result.files[name])
const rejects = (files, code, message, options) => assert.rejects(port(files, options), error => {
  assert.ok(error instanceof PortError, error.stack)
  assert.equal(error.code, code, error.message)
  if (message) assert.match(error.message, message)
  return true
})

const importMap = '<script type="importmap">{"imports":{"three":"./vendor/three.module.js"}}</script>'
const page = (body, title = 'Test game') => `<!doctype html><html><head><title>${title}</title></head><body>${body}</body></html>`
const vendor = { 'vendor/three.module.js': 'export const REVISION = "185"; export class Scene {}' }
const setup = `const renderer = new THREE.WebGLRenderer()
const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100)
`
const modulePage = (code, extra) => ({ 'index.html': page(importMap + '<script type="module" src="./js/main.js"></script>'), 'js/main.js': code, ...vendor, ...extra })
const classicPage = code => ({ 'index.html': page('<script src="three.min.js"></script><script>' + code + '</script>'), 'three.min.js': 'var x = "WebGLRenderer"' })
const attachCall = /globalThis\.OpenVRAdapter\.attachOpenVR\(\{ renderer: ([\w.]+), scene: ([\w.]+), camera: ([\w.]+), mode: "([\w-]+)", unitsPerMeter: ([\d.]+) \}\)/

/** Run converted classic scripts against a stand-in Three.js, recording the order of events. */
function play(result, { frames = 3 } = {}) {
  const log = [], queue = new Map()
  let id = 0, loop
  class Named { constructor() { this.position = { set() {} } } }
  const THREE = {
    WebGLRenderer: class { render(scene, camera) { log.push(['render', scene, camera]) } setAnimationLoop(fn) { loop = fn } },
    Scene: class extends Named { isScene = true; add() {} },
    PerspectiveCamera: class extends Named { isPerspectiveCamera = true },
  }
  const context = vm.createContext({
    THREE, console, log, setTimeout,
    requestAnimationFrame: fn => { queue.set(++id, fn); return id }, cancelAnimationFrame: key => queue.delete(key),
    OpenVRAdapter: { attachOpenVR: options => { log.push(['attach', options]) } },
  })
  context.window = context
  const html = text(result)
  for (const tag of readTags(html).filter(tag => tag.name === 'script')) {
    const src = tag.attrs.src?.value.replace('./', '')
    if (src === 'openvr-adapter.js' || src?.includes('three')) continue
    vm.runInContext(src ? text(result, src) : html.slice(...tag.body), context)
  }
  for (let i = 0; i < frames; i++) {
    loop?.(i * 16)
    const due = [...queue]
    queue.clear()
    for (const [, fn] of due) fn(i * 16)
  }
  return { log, context, attaches: log.filter(([type]) => type === 'attach'), renders: log.filter(([type]) => type === 'render') }
}

test('attach to a module game with an import map and keep its own animation loop', async () => {
  const code = `import * as THREE from 'three'\n${setup}renderer.setAnimationLoop(() => renderer.render(scene, camera))\n`
  const asset = new Uint8Array(3000).map((_, i) => i * 7)
  const input = modulePage(code, { 'assets/crate 1.glb': asset, 'notes.txt': 'kept' })
  const result = await port(input, { mode: 'third-person', unitsPerMeter: 2.5 })
  assert.deepEqual(attachCall.exec(text(result, 'js/main.js')).slice(1), ['renderer', 'scene', 'camera', 'third-person', '2.5'])
  const { report } = result
  assert.deepEqual([report.title, report.entry, report.mode, report.attach, report.loop, report.three],
    ['Test game', 'index.html', 'third-person', 'definition', 'setAnimationLoop', 185])
  assert.deepEqual(result.files['assets/crate 1.glb'], asset)
  assert.deepEqual(result.files['openvr-adapter.js'], adapter)
  assert.equal(result.files['vendor/three.module.js'].length, vendor['vendor/three.module.js'].length)
  const tags = readTags(text(result)).filter(tag => tag.name === 'script')
  assert.equal(tags[0].attrs.src.value, './openvr-adapter.js', 'the adapter runs first')
  const packed = unzipSync(result.bytes)
  assert.deepEqual(Object.keys(packed).sort(), Object.keys(result.files).sort())
  for (const name in packed) assert.deepEqual(packed[name], result.files[name])
  assert.deepEqual((await port(input, { mode: 'third-person', unitsPerMeter: 2.5 })).bytes, result.bytes, 'the output is reproducible')
})

test('convert the common requestAnimationFrame loop to renderer.setAnimationLoop', async () => {
  for (const [name, loop] of Object.entries({
    first: 'function animate() { requestAnimationFrame(animate); renderer.render(scene, camera) } animate();',
    last: 'function tick(t) { renderer.render(scene, camera); window.requestAnimationFrame(tick) } requestAnimationFrame(tick)',
    arrow: 'const loop = () => { requestAnimationFrame(loop); renderer.render(scene, camera) }\nloop()',
    expression: 'var step = function () { self.requestAnimationFrame(step)\nrenderer.render(scene, camera) }\nstep()',
  })) {
    const result = await port(classicPage(setup + loop))
    assert.equal(result.report.loop, 'converted', name)
    assert.match(text(result), /\*\/renderer\.setAnimationLoop\(\w+\)\/\*/, name)
    const { log, attaches, renders } = play(result)
    assert.equal(attaches.length, 1, name)
    assert.equal(log[0][0], 'attach', name)
    assert.equal(renders.length, 3, name + ' draws once per frame')
  }
})

test('leave loops with their own timing alone', async () => {
  for (const [name, loop] of Object.entries({
    conditional: 'let on = true; function f() { if (on) requestAnimationFrame(f); renderer.render(scene, camera) } f()',
    early: 'let on = true; function f() { if (!on) return; requestAnimationFrame(f); renderer.render(scene, camera) } f()',
    cancelled: 'let id; function f() { id = requestAnimationFrame(f); renderer.render(scene, camera) } f(); addStop = () => cancelAnimationFrame(id)',
    arguments: 'function f(t) { requestAnimationFrame(f); renderer.render(scene, camera) } f(0)',
    shared: 'function f() { requestAnimationFrame(f); renderer.render(scene, camera) } f(); requestAnimationFrame(() => {})',
    passed: 'function f() { requestAnimationFrame(f); renderer.render(scene, camera) } [1].forEach(f)',
    maybe: 'let on = true; function f() { requestAnimationFrame(f); if (on) renderer.render(scene, camera) } f()',
  })) {
    const result = await port(classicPage(setup + loop))
    assert.equal(result.report.loop, 'requestAnimationFrame', name)
    assert.ok(text(result).includes(loop), name)
    const { attaches, renders } = play(result)
    assert.equal(attaches.length, 1, name)
    assert.ok(renders.length >= 3, name)
  }
})

test('look up saved copies of requestAnimationFrame when they are called', async () => {
  const result = await port(classicPage(setup + `
    window.requestAnimFrame = window.requestAnimationFrame || window.webkitRequestAnimationFrame
    const timing = { requestAnimationFrame }
    function f() { requestAnimFrame(f); renderer.render(scene, camera) }
    timing.requestAnimationFrame(f)`))
  assert.match(text(result), /requestAnimationFrame: \(\(\.\.\.args\) => window\.requestAnimationFrame\(\.\.\.args\)\)/)
  assert.equal(play(result).renders.length, 3)
})

test('find renderers, scenes and cameras by value, whatever they are called', async () => {
  const cases = {
    'aliased imports': [`import { WebGLRenderer as Paint, Scene as Place, PerspectiveCamera as Eye } from 'three'
      const a = new Paint(), b = new Place(), c = new Eye(); a.setAnimationLoop(() => a.render(b, c))`, 'a', 'b', 'c'],
    'dynamic import': [`const T = await import('three'); const { Scene } = T
      const a = new T.WebGLRenderer(), b = new Scene(), c = new T.PerspectiveCamera(); a.setAnimationLoop(() => a.render(b, c))`, 'a', 'b', 'c'],
    'late assignment': [`import * as THREE from 'three'; let r = null; const world = new THREE.Scene(); const eye = new THREE.PerspectiveCamera()
      try { r = new THREE.WebGLRenderer() } catch { throw Error('no') }
      function draw() { requestAnimationFrame(draw); r.render(world, eye) } draw()`, 'r', 'world', 'eye'],
    'factory scope': [`import * as THREE from 'three'
      export function create() { const g = new THREE.WebGLRenderer(); const s = new THREE.Scene(); const v = new THREE.PerspectiveCamera()
      return { draw() { g.render(s, v) } } }
      const view = create(); const frame = () => { view.draw(); requestAnimationFrame(frame) }; frame()`, 'g', 's', 'v'],
    'class fields': [`import * as THREE from 'three'
      class Game { constructor() { this.gl = new THREE.WebGLRenderer(); this.world = new THREE.Scene(); this.eye = new THREE.PerspectiveCamera(); this.loop() }
      loop() { this.gl.render(this.world, this.eye); requestAnimationFrame(() => this.loop()) } }
      new Game()`, 'this.gl', 'this.world', 'this.eye'],
    'subclass': [`import * as THREE from 'three'
      class Level extends THREE.Scene {} class Lens extends THREE.PerspectiveCamera {}
      const a = new THREE.WebGLRenderer(), b = new Level(), c = new Lens(); a.setAnimationLoop(() => a.render(b, c))`, 'a', 'b', 'c'],
  }
  for (const [name, [code, ...expected]] of Object.entries(cases)) {
    const result = await port(modulePage(code))
    assert.equal(result.report.attach, 'definition', name)
    assert.deepEqual(attachCall.exec(text(result, 'js/main.js'))?.slice(1, 4), expected, name)
  }
})

test('attach at the first frame when the objects are created apart', async () => {
  const files = {
    'index.html': page(importMap + '<script type="module" src="main.js"></script>'), ...vendor,
    'world.js': `import { Scene, PerspectiveCamera } from 'three'; export const scene = new Scene(); export default new PerspectiveCamera()`,
    'view.js': `import { WebGLRenderer } from 'three'; export class View { constructor(scene) { this.out = new WebGLRenderer(); this.scene = scene }
      look(camera) { this.camera = camera }
      draw() { this.out?.render(this.scene, this.camera) } }`,
    'main.js': `import eye, { scene } from './world.js'; import { View } from './view.js'
      const view = new View(scene); view.look(eye); (function go() { view.draw(); requestAnimationFrame(go) })()`,
  }
  const result = await port(files)
  assert.equal(result.report.attach, 'render')
  assert.match(text(result, 'view.js'), /globalThis\.OpenVRPort\.renderIf\(\/\*:openvr\*\/this\.out/)
  assert.match(text(result, 'openvr-port.js'), /"mode":"first-person","unitsPerMeter":1/)
  assert.equal(text(result, 'main.js'), files['main.js'])

  // Classic scripts share one global scope, and an implicit global counts too.
  const split = await port({
    'index.html': page('<script src="three.min.js"></script><script src="a.js"></script><script src="b.js"></script>'), 'three.min.js': '',
    'a.js': 'var scene = new THREE.Scene(), renderer = new THREE.WebGLRenderer()',
    'b.js': 'function init() { camera = new THREE.PerspectiveCamera() }\ninit()\nfunction go() { requestAnimationFrame(go); (renderer).render(scene, camera) }\ngo()',
  })
  const { log, attaches, renders, context } = play(split)
  assert.equal(attaches.length, 1)
  assert.equal(log[0][0], 'attach', 'attached before the first render')
  assert.equal(attaches[0][1].camera, context.camera)
  assert.equal(renders.length, 3)
})

test('evaluate a rewritten render call exactly once', async () => {
  const result = await port(classicPage(`
    let count = 0
    const make = () => ({ renderer: new THREE.WebGLRenderer(), scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() })
    const game = make()
    const scene = () => { count++; return game.scene }
    function f() { requestAnimationFrame(f); game.renderer /* the ( screen */ .render ( scene(), game.camera ) } f()`))
  const { context, attaches, renders } = play(result)
  assert.equal(attaches.length, 1)
  assert.equal(renders.length, 4)
  assert.equal(vm.runInContext('count', context), 4)
})

test('follow Three.js classes through minified bundles', async () => {
  for (const [name, options] of Object.entries({ iife: { format: 'iife' }, module: { format: 'esm' } })) {
    const { outputFiles: [output] } = await build({
      stdin: {
        contents: `import * as T from 'three'
          import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
          import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
          class Game { constructor() { this.gfx = new T.WebGLRenderer(); this.world = new T.Scene(); this.eye = new T.PerspectiveCamera()
            this.fx = new EffectComposer(this.gfx); this.fx.addPass(new RenderPass(this.world, this.eye)); this.gfx.setAnimationLoop(() => this.draw()) }
            draw() { if (location.hash) this.fx.render(); else this.gfx.render(this.world, this.eye) } }
          window.game = new Game()`,
        resolveDir: import.meta.dirname,
      }, bundle: true, minify: true, write: false, ...options,
    })
    const result = await port({ 'index.html': page(`<script ${name === 'module' ? 'type="module" crossorigin' : 'defer'} src="./assets/index-9f3b.js"></script>`), 'assets/index-9f3b.js': output.contents })
    assert.deepEqual(attachCall.exec(text(result, 'assets/index-9f3b.js')).slice(1, 4), ['this.gfx', 'this.world', 'this.eye'], name)
    assert.equal(result.report.loop, 'setAnimationLoop')
    assert.equal(result.report.three, 185)
    assert.match(result.report.warnings.join(), /Postprocessing/)
  }
})

test('attach through a composer when nothing draws the scene directly', async () => {
  const addon = name => readFile(new URL('../node_modules/three/examples/jsm/' + name, import.meta.url), 'utf8')
  const names = ['postprocessing/EffectComposer.js', 'postprocessing/RenderPass.js', 'postprocessing/Pass.js', 'postprocessing/ShaderPass.js',
    'postprocessing/MaskPass.js', 'shaders/CopyShader.js']
  const result = await port(modulePage(`import * as THREE from 'three'
    import { EffectComposer } from './fx/postprocessing/EffectComposer.js'; import { RenderPass } from './fx/postprocessing/RenderPass.js'
    ${setup}const composer = new EffectComposer(renderer); composer.addPass(new RenderPass(scene, camera))
    renderer.setAnimationLoop(() => composer.render(0.1))`,
  Object.fromEntries(await Promise.all(names.map(async name => ['js/fx/' + name, await addon(name)])))))
  assert.match(text(result, 'js/main.js'), /OpenVRPort\.compose\(\/\*:openvr\*\/composer\/\*openvr:[^*]*\*\/, \/\*:openvr\*\/0\.1\)/)
})

test('choose the world over thumbnails, maps, weapons and skies', async () => {
  const world = `import * as THREE from 'three'\n${setup}scene.add(1, 2, 3, 4)\n`
  const result = await port(modulePage(world + `
    const icons = new THREE.Scene(), iconCamera = new THREE.PerspectiveCamera(), target = {}
    function icon() { renderer.render(icons, iconCamera); return renderer.domElement.toDataURL() }
    const arms = new THREE.Scene(), armsCamera = new THREE.PerspectiveCamera(), top = new THREE.OrthographicCamera()
    renderer.setAnimationLoop(() => {
      renderer.setRenderTarget(target); renderer.render(scene, top); renderer.setRenderTarget(null)
      renderer.render(scene, camera); renderer.clearDepth(); renderer.render(arms, armsCamera)
    })`))
  assert.deepEqual(attachCall.exec(text(result, 'js/main.js')).slice(1, 4), ['renderer', 'scene', 'camera'])
  assert.match(result.report.warnings.join(), /second layer/)

  const both = `const other = new THREE.Scene(), eye = new THREE.PerspectiveCamera(); renderer.setAnimationLoop(() => { renderer.render(scene, camera); renderer.render(other, eye) })`
  await assert.rejects(port(modulePage(world + 'other.add(5, 6, 7);' + both)), error => {
    assert.equal(error.code, 'ambiguous')
    assert.equal(error.assistable, true)
    assert.deepEqual(error.candidates.map(item => item.scene), ['scene', 'other'])
    return true
  })
  const chosen = await port(modulePage(world + 'other.add(5, 6, 7);' + both), { bindings: { file: 'js/main.js', renderer: 'renderer', scene: 'other', camera: 'eye' } })
  assert.deepEqual(attachCall.exec(text(chosen, 'js/main.js')).slice(1, 4), ['renderer', 'other', 'eye'])

  // A menu that gives way to the game is not ambiguous. The adapter follows along.
  const menu = await port(modulePage(world + `const lobby = new THREE.Scene(), eye = new THREE.PerspectiveCamera(); let playing = false
    renderer.setAnimationLoop(() => { if (playing) { renderer.render(scene, camera) } else { renderer.render(lobby, eye) } })`))
  assert.equal(text(menu, 'js/main.js').match(/OpenVRPort\.render\(/g).length, 2)
})

test('port a finished port again without stacking changes', async () => {
  for (const files of [
    classicPage(setup + 'function f() { requestAnimationFrame(f); renderer.render(scene, camera) } f()'),
    modulePage(`import * as THREE from 'three'\nconst raf = requestAnimationFrame, w = { r: new THREE.WebGLRenderer(), s: new THREE.Scene(), c: new THREE.PerspectiveCamera() }
      function f() { w.r.render(w.s, w.c); raf(f) } f()`),
  ]) {
    const first = await port(files), again = await port(first.bytes)
    assert.deepEqual(again.bytes, first.bytes)
    const third = await port(first.bytes, { mode: 'third-person', adapter: strToU8('var OpenVRAdapter={attachOpenVR(){return 2}}') })
    assert.deepEqual(third.bytes, (await port(files, { mode: 'third-person', adapter: strToU8('var OpenVRAdapter={attachOpenVR(){return 2}}') })).bytes)
    const { files: original, ported } = await inspectGame(first.bytes)
    assert.equal(ported, true)
    assert.deepEqual(Object.keys(original).sort(), Object.keys(files).sort())
    for (const name in files) assert.equal(strFromU8(original[name]), files[name], name)
  }
  await rejects({ ...classicPage(setup), 'openvr-adapter.js': 'x' }, 'already-ported')
  await rejects({ 'index.html': page('<script>/*openvr:%zz*/x/*:openvr*/</script>') }, 'already-ported')
})

test('normalize nested roots, build output and unnamed pages', async () => {
  const game = classicPage(setup + 'renderer.setAnimationLoop(() => renderer.render(scene, camera))')
  const under = (prefix, extra) => ({ ...Object.fromEntries(Object.entries(game).map(([name, data]) => [prefix + name, data])), ...extra })
  const names = ['index.html', 'openvr-adapter.js', 'three.min.js']
  assert.deepEqual(Object.keys((await port(under('My Game/web/'))).files).sort(), names)
  assert.deepEqual(Object.keys((await port(under('g/', { '__MACOSX/g/._index.html': 'x', 'g/.DS_Store': 'x', 'g/.env': 'SECRET=1' }))).files).sort(), names)
  assert.match((await port(under('g/', { 'g/.env': 'SECRET=1' }))).report.warnings.join(), /Hidden files were left out: g\/\.env/)

  const source = { 'package.json': '{"scripts":{"postinstall":"exit 1"}}', 'index.html': page('<script type="module" src="/src/main.tsx"></script>'), 'src/main.tsx': 'const a: number = 1' }
  const built = await port(under('dist/', source))
  assert.deepEqual(Object.keys(built.files).sort(), names)
  assert.match(built.report.warnings.join(), /outside dist/)
  await rejects(source, 'not-built', /Build the game first/)

  const { 'index.html': html, ...rest } = game
  assert.ok((await port({ 'play.html': html, ...rest })).files['index.html'])
  await rejects({ 'a.html': html, 'b.html': html }, 'no-page')
  await rejects({ 'a/index.html': html, 'b/index.html': html }, 'many-games')
  await rejects({ 'readme.txt': 'x' }, 'no-page')
})

test('keep nested game pages relative to the root adapter', async () => {
  const result = await port({
    'index.html': page('<a href="play/level.html">Play</a>', 'Menu'), 'three.min.js': '',
    'play/level.html': page('<script src="../three.min.js"></script><script src="./game.js"></script>'),
    'play/game.js': setup + 'renderer.setAnimationLoop(() => renderer.render(scene, camera))',
  })
  assert.equal(result.report.page, 'play/level.html')
  assert.match(text(result, 'play/level.html'), /<script src="\.\.\/openvr-adapter\.js">/)
  assert.ok(result.files['openvr-adapter.js'])
})

test('make root-relative addresses work from any folder', async () => {
  const result = await port({
    'index.html': `<!doctype html><title>T</title><link rel="stylesheet" href="/a/style.css"><script type="importmap">{"imports":{"three":"/a/three.module.js"}}</script><script type="module" crossorigin src="/a/main.js" integrity="sha384-x"></script>`,
    'a/style.css': 'body{background:url(/a/sky.png)}', 'a/sky.png': 'x', 'a/three.module.js': 'export{}', 'a/part.js': 'export {}',
    'a/main.js': `import * as THREE from 'three'; import '/a/part.js'\n${setup}load('/a/sky.png'); load(\`/a/\${name}.png\`); load(new URL('/a/sky.png', import.meta.url)); load('/api/score'); load('/')
      renderer.setAnimationLoop(() => renderer.render(scene, camera))`,
  })
  const main = text(result, 'a/main.js'), html = text(result)
  assert.match(main, /import '\.\.\/a\/part\.js'/)
  assert.match(main, /load\('\.\/a\/sky\.png'\); load\(`\.\/a\/\$\{name\}\.png`\); load\(new URL\('\.\.\/a\/sky\.png', import\.meta\.url\)\); load\('\/api\/score'\); load\('\/'\)/)
  assert.match(html, /href="\.\/a\/style\.css"/)
  assert.match(html, /"three":"\.\/a\/three\.module\.js"/)
  assert.doesNotMatch(html, /integrity/)
  assert.match(html, /^<!doctype html><head><title>T/)
  assert.equal(text(result, 'a/style.css'), 'body{background:url(../a/sky.png)}')
})

test('never run, install or fetch anything from the archive', async t => {
  const original = globalThis.fetch
  globalThis.fetch = () => assert.fail('fetched')
  t.after(() => { globalThis.fetch = original })
  const evil = 'globalThis.owned = true; process.exit(3);'
  await port({
    ...modulePage(`import * as THREE from 'three'\n${evil}\n${setup}renderer.setAnimationLoop(() => renderer.render(scene, camera))`),
    'package.json': '{"scripts":{"postinstall":"touch /tmp/owned"}}', 'node_modules/x/index.js': evil,
  })
  assert.equal(globalThis.owned, undefined)
})

// Forge archives that a normal tool would not write.
const find = (bytes, signature, from = 0) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset)
  for (let i = from; i < bytes.length - 3; i++) if (view.getUint32(i, true) === signature) return i
}
function forge(files, edit) {
  const bytes = zip(files), view = new DataView(bytes.buffer, bytes.byteOffset)
  const local = find(bytes, 0x04034b50), central = find(bytes, 0x02014b50), end = find(bytes, 0x06054b50)
  return edit({ bytes, view, local, central, end }) ?? bytes
}

test('refuse unsafe archives before unpacking them', async () => {
  const html = '<p>x</p>'
  for (const name of ['../index.html', '/index.html', 'a/../../index.html', '..\\index.html', 'C:/index.html', 'a//index.html', 'a/index.html\0', 'a?/index.html', '__proto__/index.html', 'x'.repeat(300)]) {
    await rejects({ [name]: html }, 'unsafe-archive', undefined)
  }
  await rejects(new Uint8Array([1, 2, 3]), 'invalid-archive', /not a ZIP/)
  await rejects(strToU8('not a zip '.repeat(20)), 'invalid-archive')
  const whole = zip({ 'index.html': html })
  await rejects(whole.slice(0, -5), 'invalid-archive')
  await rejects({ 'index.html': html, 'index.html/x.js': '1' }, 'unsafe-archive', /file and a folder/)

  const symlink = ({ bytes, view, central }) => { bytes[central + 5] = 3; view.setUint32(central + 38, 0xa1ff0000, true) }
  await rejects(forge({ 'index.html': '/etc/passwd' }, symlink), 'unsafe-archive', /link/)
  await rejects(forge({ 'index.html': html }, ({ view, central }) => view.setUint16(central + 8, 1, true)), 'unsafe-archive', /password/)
  await rejects(forge({ 'index.html': html }, ({ view, central }) => view.setUint16(central + 10, 99, true)), 'unsafe-archive', /compression/)
  await rejects(forge({ 'index.html': html }, ({ view, central }) => view.setUint32(central + 16, 5, true)), 'invalid-archive')
  await rejects(forge({ 'index.html': html }, ({ bytes, local }) => { bytes[local + 30] = 65 }), 'unsafe-archive', /conflicting/)
  await rejects(forge({ 'index.html': html }, ({ view, end }) => view.setUint16(end + 8, 0xffff, true) || view.setUint16(end + 10, 0xffff, true)), 'unsafe-archive', /ZIP64/)
  await rejects(forge({ 'a.html': html, 'b.html': html }, ({ bytes, central }) => {
    bytes[find(bytes, 0x04034b50, 4) + 30] = 97
    bytes[find(bytes, 0x02014b50, central + 4) + 46] = 97
  }), 'unsafe-archive', /twice/)
  // Both names point at one compressed body, as an expansion bomb does.
  await rejects(forge({ 'a.html': html, 'b.html': html }, ({ bytes, view, central }) => {
    const second = find(bytes, 0x02014b50, central + 4)
    view.setUint32(second + 42, 0, true)
    bytes[second + 46] = 97
    bytes[central + 46] = 97
  }), 'unsafe-archive')
  // The declared size is checked first, and data that disagrees with it is refused.
  await rejects(forge({ 'index.html': html }, ({ view, central }) => view.setUint32(central + 24, LIMITS.file + 1, true)), 'too-large')
  await rejects(forge({ 'index.html': 'a'.repeat(5000) }, ({ view, central }) => view.setUint32(central + 24, 10, true)), 'invalid-archive')
  await rejects(Object.fromEntries(Array.from({ length: LIMITS.files + 1 }, (_, i) => [i + '.txt', ''])), 'too-large')
})

test('explain games that cannot be ported', async () => {
  const html = (code, head = '') => ({ 'index.html': page(head + '<script>' + code + '</script>') })
  const loop = 'renderer.setAnimationLoop(() => renderer.render(scene, camera))'
  await rejects(html('canvas.getContext("2d")'), 'no-three', /2D canvas/)
  await rejects({ 'index.html': page('<script src="Build/g.loader.js"></script>'), 'Build/g.loader.js': 'createUnityInstance()' }, 'no-three', /Unity/)
  await rejects({ 'index.html': page('<script src="phaser.min.js"></script>'), 'phaser.min.js': '' }, 'no-three', /Phaser/)
  await rejects(classicPage(setup.replace('Perspective', 'Orthographic') + loop), 'orthographic-camera', /index\.html line 4/)
  await rejects(classicPage(setup.replace('WebGLRenderer', 'WebGPURenderer') + loop), 'webgpu')
  await rejects(classicPage(setup + 'renderer.render(scene, camera)'), 'no-frame-loop')
  await rejects(classicPage(setup + 'setInterval(() => renderer.render(scene, camera), 16)'), 'no-frame-loop', /setInterval/)
  await rejects(classicPage('const r = new THREE.WebGLRenderer(); requestAnimationFrame(function f() { draw(); requestAnimationFrame(f) })'), 'no-render-call')
  await rejects(modulePage(`import * as THREE from 'three'; import './Missing.js'`, { 'js/missing.js': '' }), 'missing-file', /js\/main\.js line 1.*named js\/missing\.js.*case sensitive/)
  await rejects({ 'index.html': page('<script type="module">\nimport * as THREE from "three"</script>') }, 'not-built', /index\.html line 2 imports "three".*import map/)
  await rejects(modulePage('const a = <div/>'), 'invalid-script', /js\/main\.js line 1/)
  await rejects(modulePage(`import * as THREE from 'three'\n${setup}${loop}`, { 'vendor/three.module.js': 'const REVISION = "104"' }), 'old-three', /r104/)
  await rejects({ 'index.html': page('<meta http-equiv="Content-Security-Policy" content="script-src \'none\'"><script src="three.min.js"></script><script src="a.js"></script>'), 'three.min.js': '', 'a.js': setup + loop }, 'content-policy')
  await rejects(classicPage('x = ' + '('.repeat(200_000)), 'too-complex')
})

test('accept reviewed variable names and refuse anything else', async () => {
  // Nothing here says what draw does, so detection needs help.
  const files = modulePage(`import * as THREE from 'three'; import { draw } from './paint.js'
    const a = new THREE.WebGLRenderer(), b = new THREE.Scene(), c = new THREE.PerspectiveCamera(), other = new THREE.Scene()
    function f() { requestAnimationFrame(f); draw([a, b, c]) } f()`, { 'js/paint.js': 'export const draw = ([r, ...rest]) => r.render(...rest)' })
  await rejects(files, 'no-render-call')
  const good = { file: 'js/main.js', renderer: 'a', scene: 'b', camera: 'c' }
  const result = await port(files, { bindings: good })
  assert.deepEqual(attachCall.exec(text(result, 'js/main.js')).slice(1, 4), ['a', 'b', 'c'])
  for (const change of [
    { renderer: 'a;alert(1)' }, { renderer: 'a.b' }, { scene: 'this' }, { scene: '' }, { camera: 7 }, { camera: 'b' }, { renderer: '\\u0061' },
    { renderer: 'b', scene: 'a' }, { camera: 'other' }, { renderer: 'missing' }, { file: '../main.js' }, { file: 'nope.js' }, { file: '__proto__' },
    { file: 'vendor/three.module.js' }, { file: undefined }, { code: 'x' },
  ]) await rejects(files, 'invalid-bindings', undefined, { bindings: { ...good, ...change } })
  for (const bindings of ['a', [], 5]) await rejects(files, 'invalid-bindings', undefined, { bindings })

  // The names of class properties work too, and inline scripts use the page's name.
  const fields = classicPage(`class G { constructor() { this.r = new THREE.WebGLRenderer(); this.s = new THREE.Scene(); this.c = new THREE.PerspectiveCamera()
    this.f = () => { requestAnimationFrame(this.f); this.r.render(this.s, this.c) }; this.f() } } new G()`)
  assert.equal(play(await port(fields, { bindings: { file: 'index.html', renderer: 'r', scene: 's', camera: 'c' } })).attaches.length, 1)
})

test('report scripts that still load from another site', async () => {
  const cdn = 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js'
  const game = map => ({ 'index.html': page(`<script type="importmap">{"imports":{"three":"${map}"}}</script><script type="module" src="a.js"></script>`), ...vendor,
    'a.js': `import * as THREE from 'three'\n${setup}renderer.setAnimationLoop(() => renderer.render(scene, camera))` })
  const { report } = await port(game(cdn))
  assert.deepEqual([report.requiresRemoteScripts, report.three], [true, 160])
  assert.match(report.warnings.join(), /cdn\.jsdelivr\.net/)
  assert.equal((await port(game('./vendor/three.module.js'))).report.requiresRemoteScripts, false)
})

test('stay fast on input built to be slow', async () => {
  const loop = 'renderer.setAnimationLoop(() => renderer.render(scene, camera))'
  const started = performance.now()
  // No doctype after many comments, and a class full of half-matching markers.
  await port({ 'index.html': '<!-- a -->'.repeat(5000) + '<script src="three.min.js"></script><script>' + setup + loop + '</script>', 'three.min.js': '' })
  await port(classicPage(`class Fx { a() { ${'this.writeBuffer;this.clearDepth;'.repeat(100_000)} } }\nnew Fx().render(1, 2)\n${setup}${loop}`))
  await port({ 'index.html': '<a '.repeat(200_000) }).catch(() => {})
  assert.ok(performance.now() - started < 5000, 'took ' + (performance.now() - started) + ' ms')
})

test('mention a server the game depends on, and do not misread other version numbers', async () => {
  const result = await port(classicPage(setup + 'const other = { revision: "45" }; new WebSocket("wss://x"); renderer.setAnimationLoop(() => renderer.render(scene, camera))'))
  assert.match(result.report.warnings.join(), /live server/)
  assert.equal(result.report.three, undefined)
})

test('inspect a game without converting it', async () => {
  const code = `import * as THREE from 'three'\n${setup}renderer.setAnimationLoop(() => renderer.render(scene, camera))`
  const good = await inspectGame(zip(modulePage(code)))
  assert.deepEqual(good.detected, { file: 'js/main.js', renderer: 'renderer', scene: 'scene', camera: 'camera' })
  assert.deepEqual([good.title, good.entry, good.problem, good.scripts], ['Test game', 'index.html', undefined, ['js/main.js']])
  assert.equal(strFromU8(good.files['js/main.js']), code)
  const bad = await inspectGame(zip({ 'index.html': page('<script>1</script>') }))
  assert.equal(bad.problem.code, 'no-three')
  await assert.rejects(inspectGame(strToU8('x')), PortError)
})

test('check options before doing any work', async () => {
  const files = classicPage(setup + 'renderer.setAnimationLoop(() => renderer.render(scene, camera))')
  await rejects(files, 'invalid-options', /mode/, { mode: 'side' })
  for (const unitsPerMeter of [0, -1, NaN, Infinity, '1);alert(1']) await rejects(files, 'invalid-options', undefined, { unitsPerMeter })
  await assert.rejects(convertGame(zip(files)), TypeError)
  await assert.rejects(convertGame('x', { adapter }), TypeError)
})

test('the converter bundles for a browser with no Node modules', async () => {
  const { outputFiles: [output], metafile } = await build({ entryPoints: [new URL('../porter/convert.mjs', import.meta.url).pathname.replaceAll('%20', ' ')], bundle: true, minify: true, write: false, format: 'esm', platform: 'browser', metafile: true })
  assert.deepEqual(Object.values(metafile.outputs)[0].imports, [])
  assert.ok(output.contents.length < 250_000, output.contents.length + ' bytes')
})
