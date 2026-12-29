import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { strToU8, strFromU8, zipSync } from 'fflate'
import { checkPath, portSamples, withBase, writeFiles } from '../scripts/build-ports.mjs'
import { convertFile } from '../scripts/convert-ports.mjs'

// These cover the build rules with a stand-in converter. test/ports.mjs plays the real ports.
const adapter = strToU8('var OpenVRAdapter={attachOpenVR(){}}')
const game = id => ({
  id, title: 'Game ' + id, mode: 'first-person', description: 'Find the exit.', controls: 'WASD to move.',
  bytes: zipSync({ 'index.html': strToU8('<html><head><title>x</title></head></html>') }),
})
const samples = () => Array.from({ length: 10 }, (_, i) => game('game-' + i))
function convertGame(bytes, { adapter, mode }) {
  const files = {
    'index.html': strToU8('<html><head><title>x</title></head><script src="a/adapter.js"></script></html>'),
    'a/adapter.js': adapter,
  }
  return { bytes: zipSync(files), files, report: { title: 'x', entry: 'index.html', mode, warnings: [] } }
}
const change = edit => (...args) => {
  const port = convertGame(...args)
  edit(port)
  return port
}

test('host ten ports with their original source and a catalog', async () => {
  const input = samples()
  const { files, catalog } = await portSamples({
    samples: input, adapter,
    // A converter that scribbles on its input must not alter the published source.
    convertGame: (bytes, options) => { const port = convertGame(bytes, options); bytes.fill(0); return port },
  })
  assert.equal(catalog.length, 10)
  assert.deepEqual(JSON.parse(strFromU8(files['catalog.json'])), catalog)
  assert.deepEqual(catalog[3], {
    id: 'game-3', title: 'Game game-3', mode: 'first-person', description: 'Find the exit.',
    controls: 'WASD to move.', source: '/ports/game-3.zip', url: '/ports/game-3/',
  })
  assert.deepEqual(files['game-3.zip'], game('game-3').bytes)
  assert.match(strFromU8(files['game-3/index.html']), /<head><base href="\/ports\/game-3\/"><title>/)
  assert.deepEqual(files['game-3/a/adapter.js'], adapter)
})

test('stop the build for a missing, duplicate or incomplete sample', async () => {
  const run = samples => portSamples({ samples, convertGame, adapter })
  await assert.rejects(run(samples().slice(1)), /Expected 10 sample games, got 9/)
  await assert.rejects(run(undefined), /Expected 10 sample games/)
  await assert.rejects(run([...samples().slice(1), game('game-1')]), /Duplicate id/)
  for (const [field, value] of [['id', '../up'], ['title', ''], ['controls', undefined], ['mode', 'side'], ['bytes', null]]) {
    const list = samples()
    list[4][field] = value
    await assert.rejects(run(list), /Could not port/, field)
  }
})

test('stop the build for a conversion that is unsafe, inconsistent or not in VR', async () => {
  const run = convertGame => portSamples({ samples: samples(), convertGame, adapter })
  await assert.rejects(run(() => { throw Error('No camera found') }), /Could not port game-0\. No camera found/)
  await assert.rejects(run(change(p => { delete p.files['index.html'] })), /no index.html/)
  await assert.rejects(run(change(p => { p.files['index.html'] = strToU8('<head>changed') })), /download differs/)
  await assert.rejects(run(change(p => { p.files['../x.js'] = adapter; p.bytes = zipSync(p.files) })), /Unsafe path/)
  await assert.rejects(run(change(p => { p.files['x.js.map'] = adapter; p.bytes = zipSync(p.files) })), /Source map/)
  await assert.rejects(run(change(p => { p.files['a/adapter.js'] = strToU8(''); p.bytes = zipSync(p.files) })), /does not attach/)
  await assert.rejects(run(change(p => { p.report.mode = 'third-person' })), /changed the mode/)
})

test('paths and base URLs stay inside a port', () => {
  for (const path of ['', '/a', 'a//b', '../a', 'a/../b', '.env', 'a/.git/x', 'a\\b', 'C:/x', 'a?b', 'a#b', 'a\0b', null]) {
    assert.throws(() => checkPath(path), /Unsafe path/, String(path))
  }
  assert.equal(checkPath('assets/crate 1.glb'), 'assets/crate 1.glb')
  assert.equal(withBase('<HEAD lang="en"><header>', '/x/'), '<HEAD lang="en"><base href="/x/"><header>')
  assert.throws(() => withBase('<head><base href="/">', '/x/'), /already sets/)
  assert.throws(() => withBase('<header></header>', '/x/'), /needs a <head>/)
})

test('convert a ZIP from the command line without touching the source or existing files', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'openvr-ports-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const input = join(directory, 'My Game.zip'), source = game('x').bytes
  await writeFile(input, source)
  let received
  const options = { adapter, mode: 'third-person', unitsPerMeter: 2, bindings: { camera: 'view' }, convertGame: (bytes, options) => {
    received = options
    return convertGame(bytes, options)
  } }
  const { output, report } = await convertFile(input, undefined, options)
  assert.equal(output, join(directory, 'My Game-quest.zip'))
  assert.equal(report.mode, 'third-person')
  assert.deepEqual([received.unitsPerMeter, received.bindings], [2, { camera: 'view' }])
  const first = await readFile(output)
  await assert.rejects(convertFile(input, undefined, options), { code: 'EEXIST' })
  await assert.rejects(convertFile(input, input, options), { code: 'EEXIST' })
  await assert.rejects(convertFile(directory, join(directory, 'y.zip'), options), /Expected a ZIP/)
  await assert.rejects(convertFile(input, join(directory, 'y.zip'), { ...options, unitsPerMeter: 0 }), /positive/)
  assert.deepEqual(await readFile(output), first)
  assert.deepEqual(new Uint8Array(await readFile(input)), source)
  assert.deepEqual((await readdir(directory)).sort(), ['My Game-quest.zip', 'My Game.zip'])
  await assert.rejects(writeFiles(directory, { '../escape': adapter }), /Unsafe path/)
})

test('the converter command explains itself and fails without an archive', () => {
  const run = (...args) => spawnSync(process.execPath, [
    fileURLToPath(new URL('../scripts/convert-ports.mjs', import.meta.url)), ...args,
  ], { encoding: 'utf8', timeout: 10_000 })
  assert.match(run('--help').stdout, /--mode <first-person\|third-person>/)
  const missing = run()
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /Expected a game ZIP/)
})
