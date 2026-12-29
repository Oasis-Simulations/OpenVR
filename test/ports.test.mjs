import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { strToU8, strFromU8, zipSync } from 'fflate'
import { checkPath, writeFiles } from '../scripts/build-ports.mjs'
import { convertFile } from '../scripts/convert-ports.mjs'

const adapter = strToU8('var OpenVRAdapter={attachOpenVR(){}}')
const game = id => ({
  id, title: 'Game ' + id, mode: 'first-person', description: 'Find the exit.', controls: 'WASD to move.',
  bytes: zipSync({ 'index.html': strToU8('<html><head><title>x</title></head></html>') }),
})
function convertGame(bytes, { adapter, mode }) {
  const files = { 'index.html': strToU8('<html><head><title>x</title></head></html>'), 'adapter.js': adapter }
  return { bytes: zipSync(files), files, report: { title: 'x', entry: 'index.html', mode, warnings: [] } }
}
test('asset paths stay inside a build', () => {
  for (const path of ['', '/a', 'a//b', '../a', 'a/../b', '.env', 'a/.git/x', 'a\\b', 'C:/x', 'a?b', 'a#b', 'a\0b', null]) {
    assert.throws(() => checkPath(path), /Unsafe path/, String(path))
  }
  assert.equal(checkPath('assets/crate 1.glb'), 'assets/crate 1.glb')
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
