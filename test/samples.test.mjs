import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import test from 'node:test'
import { strFromU8, unzipSync } from 'fflate'
import { buildSamples } from '../samples/build.mjs'
import { CHAMBERS, trace } from '../samples/projects/sunken-prism/scripts/chambers.js'

const folder = new URL('../samples/', import.meta.url)
const listing = async () => (await readdir(folder, { recursive: true })).sort()
const samples = await buildSamples()
const own = files => Object.entries(files).filter(([name]) => !/three\.(module|core)|LICENSE/.test(name))

test('there are ten samples with everything a listing needs', () => {
  assert.equal(samples.length, 10)
  assert.equal(new Set(samples.map(sample => sample.id)).size, 10)
  assert.deepEqual([...new Set(samples.map(sample => sample.mode))].sort(), ['first-person', 'third-person'])
  for (const sample of samples) {
    assert.match(sample.id, /^[a-z]+(-[a-z]+)*$/)
    for (const field of ['title', 'description', 'controls']) assert(sample[field].length > 5, sample.id + ' ' + field)
    assert(sample.bytes instanceof Uint8Array)
  }
})

test('packing is repeatable and leaves the folder alone', async () => {
  const before = await listing(), again = await buildSamples()
  assert.deepEqual(await listing(), before)
  samples.forEach((sample, i) => assert(Buffer.from(sample.bytes).equals(again[i].bytes), sample.id))
})

for (const { id, bytes } of samples) {
  test(id + ' is a complete desktop project', () => {
    const files = unzipSync(bytes), names = Object.keys(files)
    assert(names.includes('index.html'))
    assert.match(strFromU8(files['LICENSE.txt']), /MIT License[\s\S]+Oasis Simulations/)
    assert.equal(names.filter(name => /three\.module(\.min)?\.js$/.test(name)).length, 1)
    assert.equal(names.filter(name => /three\.core(\.min)?\.js$/.test(name)).length, 1)
    assert(names.some(name => name.endsWith('THREE-LICENSE.txt')))
    const source = own(files).map(([, data]) => strFromU8(data)).join('\n')
    assert.doesNotMatch(source, /webxr|navigator\.xr|renderer\.xr|openvr|XRSession|headset/i, 'has no VR code')
    assert.doesNotMatch(source, /https?:|importmap|<audio|\bfetch\(/i, 'loads nothing from elsewhere')
    for (const part of [/new [\w.]*WebGLRenderer\(/g, /new [\w.]*Scene\(/g, /new [\w.]*PerspectiveCamera\(/g]) assert.equal(source.match(part)?.length, 1, String(part))
  })
}

test('every prism chamber can be solved with turns to spare', () => {
  for (const chamber of CHAMBERS) {
    const start = chamber.mirrors.map(mirror => mirror[2])
    assert(trace(chamber, start).lit.size < chamber.crystals.length, chamber.name + ' starts dark')
    let fewest = Infinity
    for (let flips = 0; flips < 2 ** start.length; flips++) {
      const states = start.map((state, i) => state ^ flips >> i & 1)
      if (trace(chamber, states).lit.size === chamber.crystals.length) fewest = Math.min(fewest, flips.toString(2).replaceAll('0', '').length)
    }
    assert(fewest <= chamber.turns - 2, `${chamber.name} needs ${fewest} of ${chamber.turns} turns`)
  }
})
