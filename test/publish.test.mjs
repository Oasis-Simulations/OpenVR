import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { createPlay, gameHeaders } from '../library/api/play.mjs'
import release, { createRelease } from '../library/api/release.mjs'
import play from '../library/api/play.mjs'
import { blobStore, newId, packFiles, releaseId, requestHost, validId } from '../library/server/releases.mjs'
import { convertGame } from '../porter/convert.mjs'
import { checkGame } from '../cli/upload.mjs'
import { inspectZip, safePath, zipLimits } from '../library/server/zip.mjs'
import { oldRelease } from './old-release.mjs'

const silent = () => {}
function memoryStore() {
  const blobs = new Map()
  return {
    blobs, ranges: [],
    async put(path, bytes) { assert(!blobs.has(path)); blobs.set(path, Uint8Array.from(bytes)) },
    async read(path) { return blobs.get(path) ?? null },
    async range(path, start, length) {
      this.ranges.push([path, start, length])
      return blobs.has(path) ? new Response(blobs.get(path).slice(start, start + length)).body : null
    },
    async remove(path) { blobs.delete(path) },
  }
}
function memoryCache() {
  const rows = new Map()
  return { rows, get: async key => rows.get(key), set: async (key, value) => { rows.set(key, value) } }
}
const source = {
  'index.html': strToU8('<!doctype html><script type="module" src="./game.js"></script>'),
  'game.js': strToU8('export const game = true'),
  'models/room.glb': Uint8Array.from({ length: 256 }, (_, i) => i),
}
function setup(changes = {}, time = {}) {
  const services = { store: memoryStore(), cache: memoryCache(), secret: 'test', ...changes }
  const handle = createRelease(async () => services, { log: silent, ...time })
  const serve = createPlay(async () => services.store, { log: silent, ...time })
  const host = (files = source) => oldRelease(services.store, { ...files, 'openvr-adapter.js': strToU8('adapter') })
  const post = (headers = {}, body = zipSync(source), url = 'https://openvr.dev/api/release') => handle(new Request(url, {
    method: 'POST', body, headers: clean({ Origin: 'https://openvr.dev', 'Content-Type': 'application/zip',
      'X-OpenVR-Rights': 'confirmed', 'X-OpenVR-Mode': 'first-person', 'X-OpenVR-Units': '1', ...headers }),
  }))
  const remove = (data, headers = {}) => handle(new Request('https://openvr.dev/api/release', {
    method: 'DELETE', body: typeof data === 'string' ? data : JSON.stringify(data),
    headers: clean({ Origin: 'https://openvr.dev', 'Content-Type': 'application/json', 'X-Real-IP': '192.0.2.1', ...headers }),
  }))
  const get = (id, path = '/', init) => serve(new Request(`https://${id}.play.openvr.dev${path}`, init))
  return { ...services, handle, serve, host, post, remove, get }
}
const clean = headers => Object.fromEntries(Object.entries(headers).filter(([, value]) => value !== undefined))
const error = async (response, status, pattern) => {
  assert.equal(response.status, status)
  assert.match((await response.json()).error, pattern)
}

test('hosting without an account ends on the server, before any storage or conversion work', async () => {
  let opened = 0
  const handle = createRelease(async () => { opened++ }, { log: silent })
  for (const headers of [{ Origin: 'https://openvr.dev' }, { Origin: 'https://evil.example' }, {}]) {
    const response = await handle(new Request('https://openvr.dev/api/release', { method: 'POST', body: zipSync(source), headers }))
    assert.equal(response.status, 410)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    const body = await response.json()
    assert.equal(body.code, 'sign_in_required')
    // An old page shows this message, so it must say how to keep the game.
    assert.match(body.error, /account.*Download your ZIP/)
  }
  assert.equal(opened, 0)
  const { post, store } = setup()
  assert.equal((await post()).status, 410)
  assert.equal(store.blobs.size, 0)
})

test('a real conversion passes the upload checks, but imports the game host would block do not', async () => {
  const game = async url => (await convertGame(zipSync({
    'index.html': source['index.html'],
    'game.js': strToU8(`import * as THREE from "${url}";
      const engine = new THREE.WebGLRenderer(), world = new THREE.Scene(), eye = new THREE.PerspectiveCamera();
      engine.setAnimationLoop(() => engine.render(world, eye))`),
    'three.module.js': strToU8('export const REVISION = "185"'),
  }), { adapter: strToU8('adapter'), mode: 'first-person', unitsPerMeter: 1 })).files
  // The upload screen runs this check, and the server repeats it.
  const check = files => checkGame({ zip: new Blob([zipSync(files)]) })
  const remote = await check(await game('https://cdn.example.org/three.module.js'))
  assert.equal(remote.valid, false)
  assert.match(remote.findings[0].message, /cdn\.example\.org.*is not relative/)
  assert.deepEqual((await check(await game('./three.module.js'))).findings, [])
  const { store, get } = setup()
  const { id } = await oldRelease(store, await game('./three.module.js'))
  assert.match(await (await get(id, '/game.js')).text(), /attachOpenVR/)
  assert.match(await (await get(id)).text(), /openvr-adapter\.js/)
})

test('an existing anonymous link keeps playing from its own origin and serves only its files', async () => {
  const { store, host, get } = setup()
  const result = await host()
  assert(validId(result.id))

  // Two blobs. Neither keeps the token.
  assert.deepEqual([...store.blobs.keys()].sort(), [`releases/${result.id}/manifest.json`, `releases/${result.id}/pack`])
  const manifest = Buffer.from(store.blobs.get(`releases/${result.id}/manifest.json`)).toString()
  assert(!manifest.includes(result.deleteToken))

  const page = await get(result.id)
  assert.equal(page.status, 200)
  assert.equal(page.headers.get('content-type'), 'text/html; charset=utf-8')
  assert.equal(page.headers.get('cache-control'), 'private, no-cache')
  assert.equal(await page.text(), Buffer.from(source['index.html']).toString())
  const model = await get(result.id, '/models/room.glb?v=1')
  assert.equal(model.headers.get('content-type'), 'model/gltf-binary')
  assert.deepEqual(new Uint8Array(await model.arrayBuffer()), source['models/room.glb'])
  assert.equal(await (await get(result.id, '/openvr-adapter.js')).text(), 'adapter')

  // Library paths mean nothing on a game host.
  for (const path of ['/api/release', '/api/pair', '/api/play', '/library.js', '/tactical/', '/manifest.json', '/pack']) {
    assert.equal((await get(result.id, path)).status, 404, path)
  }
})

test('keep games apart by exact hostname', async () => {
  const { host, get, serve } = setup()
  const a = await host()
  const b = await host({ ...source, 'secret.json': strToU8('{}') })
  assert.notEqual(a.id, b.id)
  assert.equal((await get(b.id, '/secret.json')).status, 200)
  assert.equal((await get(a.id, '/secret.json')).status, 404)
  for (const url of [
    'https://openvr.dev/', 'https://openvr.dev/api/play', 'https://www.play.openvr.dev/',
    `https://x.${a.id}.play.openvr.dev/`, `https://${a.id}.play.openvr.dev.evil.example/`,
    `https://${a.id}.play.openvr.dev./`, `https://${a.id}.play.openvr.dev:8443/`, `http://${a.id}.play.openvr.dev/`,
    `https://${a.id}play.openvr.dev/`, `https://${a.id}.play-openvr.dev/`, `https://project.vercel.app/?id=${a.id}`,
  ]) assert.equal((await serve(new Request(url))).status, 404, url)
  const name = `${a.id}.play.openvr.dev`
  for (const headers of [{ Host: `${b.id}.play.openvr.dev` }, { 'X-Forwarded-Host': 'openvr.dev' }, { Host: name, 'X-Forwarded-Host': `${name}, openvr.dev` }]) {
    assert.equal((await get(a.id, '/', { headers })).status, 404)
  }
  assert.equal((await get(a.id, '/', { headers: { Host: name, 'X-Forwarded-Host': name } })).status, 200)
  assert.equal(releaseId(requestHost(new Request(`https://${name}/`))), a.id)
  assert.equal(new Set(Array.from({ length: 200 }, newId)).size, 200)
})

test('send the restrictive headers on every game response', async () => {
  const { host, get, serve } = setup()
  const { id } = await host()
  const responses = [
    await get(id), await get(id, '/game.js'), await get(id, '/missing'), await get(newId()),
    await get(id, '/', { method: 'POST' }), await get(id, '/game.js', { headers: { Range: 'bytes=0-1' } }),
    await get(id, '/game.js', { headers: { Range: 'bytes=999-' } }), await get(id, '/sw.js', { headers: { 'Service-Worker': 'script' } }),
    await get(id, '/%E0%A4%A'), await serve(new Request('https://openvr.dev/')), await play.fetch(new Request(`https://${id}.play.openvr.dev/`)),
  ]
  assert.deepEqual(responses.map(({ status }) => status), [200, 200, 404, 404, 405, 206, 416, 403, 400, 404, 503])
  for (const response of responses) {
    for (const [name, value] of Object.entries(gameHeaders)) assert.equal(response.headers.get(name), value, name)
    assert.equal(response.headers.get('access-control-allow-origin'), null)
    assert.equal(response.headers.get('set-cookie'), null)
  }
  assert.match(gameHeaders['Permissions-Policy'], /xr-spatial-tracking=\(self\)/)
  assert.doesNotMatch(gameHeaders['Content-Security-Policy'], /https?:|\*|'unsafe-eval'/)
})

test('look up paths only inside the published game', async () => {
  const { host, get, store } = setup()
  const other = await host()
  const { id } = await host()
  store.ranges.length = 0
  for (const path of [
    '/../' + other.id + '/pack', '/%2e%2e/' + other.id + '/pack', '/..%2f' + other.id + '%2fpack', '/%252e%252e/pack',
    '/..%5cpack', '/index.html%00.js', '//game.js', '/./x', '/__proto__', '/constructor', '/GAME.JS', '/models', '/models/',
  ]) assert.equal((await get(id, path)).status, 404, path)
  assert.deepEqual(store.ranges, [])
  for (const path of ['', '/a', 'a//b', 'a/../b', './a', 'a\\b', 'C:/a', 'a\0', 'a\n', 'a/']) assert.equal(safePath(path), false, path)
})

test('support revalidation, HEAD and partial media requests', async () => {
  const { host, get, store } = setup()
  const { id } = await host()
  const first = await get(id, '/models/room.glb')
  const etag = first.headers.get('etag')
  await first.arrayBuffer()
  store.ranges.length = 0
  for (const value of [etag, 'W/' + etag, '"x", ' + etag]) {
    assert.equal((await get(id, '/models/room.glb', { headers: { 'If-None-Match': value } })).status, 304)
  }
  const head = await get(id, '/models/room.glb', { method: 'HEAD' })
  assert.equal(head.headers.get('content-length'), '256')
  assert.equal(head.body, null)
  assert.deepEqual(store.ranges, [])
  for (const [range, expected, length] of [['bytes=10-19', 'bytes 10-19/256', 10], ['bytes=250-', 'bytes 250-255/256', 6], ['bytes=-4', 'bytes 252-255/256', 4], ['bytes=0-9999', 'bytes 0-255/256', 256]]) {
    const part = await get(id, '/models/room.glb', { headers: { Range: range } })
    assert.equal(part.status, 206)
    assert.equal(part.headers.get('content-range'), expected)
    const body = new Uint8Array(await part.arrayBuffer())
    assert.equal(body.length, length)
    assert.equal(body[0], Number(/\d+/.exec(expected)[0]) % 256)
  }
  for (const range of ['bytes=9-1', 'bytes=0-1,4-5', 'items=0-1', 'bytes=-']) {
    assert.equal((await get(id, '/models/room.glb', { headers: { Range: range } })).status, 200, range)
  }
  assert.equal((await get(id, '/models/room.glb', { headers: { Range: 'bytes=0-1', 'If-Range': '"old"' } })).status, 200)
})

test('accept removals only from the library origin', async () => {
  const { post, host, remove, store, cache, handle } = setup()
  const old = await host()
  const game = `https://${newId()}.play.openvr.dev`
  for (const headers of [
    { Origin: undefined }, { Origin: 'null' }, { Origin: 'https://evil.example' }, { Origin: 'http://openvr.dev' }, { Origin: game },
    { 'Sec-Fetch-Site': 'same-site' }, { 'Sec-Fetch-Site': 'cross-site' }, { 'Sec-Fetch-Site': 'none' },
  ]) await error(await remove(old, headers), 403, /game library/)
  for (const url of [game + '/api/release', 'https://preview.vercel.app/api/release', 'https://openvr.dev:8443/api/release']) {
    const response = await post({ Origin: new URL(url).origin }, undefined, url)
    assert.equal(response.status, 403, url)
    assert.equal(response.headers.get('access-control-allow-origin'), null)
  }
  await error(await handle(new Request('https://openvr.dev/api/release')), 405, /DELETE/)
  assert.equal((await handle(new Request('https://openvr.dev/api/release', { method: 'OPTIONS', headers: { Origin: game } }))).status, 405)
  assert.equal(cache.rows.size, 0)
  assert.equal(store.blobs.size, 2)
  assert.equal((await remove(old, { 'Sec-Fetch-Site': 'same-origin' })).status, 200)
})

// Patch a field in the last central directory record, or its local header.
function patched(edit, files = source, options) {
  const zip = Buffer.from(zipSync(files, options))
  const central = zip.lastIndexOf(Buffer.from('504b0102', 'hex'))
  edit(zip, central, zip.readUInt32LE(central + 42))
  return zip
}
test('reject malformed, unsafe and oversized archives', () => {
  const zip = Buffer.from(zipSync(source))
  const bomb = zipSync({ 'index.html': new Uint8Array(zipLimits.file + 1) })
  const wide = zipSync(Object.fromEntries([1, 2, 3, 4].map(i => [i + '.bin', new Uint8Array(zipLimits.file - 1)])))
  assert(bomb.length < 100_000)
  const cases = [
    [new Uint8Array(), /ZIP/], [strToU8('not a zip, just some ordinary text'), /ZIP/], [zip.subarray(0, -30), /damaged/],
    [Buffer.concat([zip, Buffer.from('trailing')]), /damaged/], [Buffer.concat([zip.subarray(0, 4), zip]), /damaged/],
    [bomb, /16 MB/], [wide, /48 MB/],
    [zipSync(Object.fromEntries(Array.from({ length: 1025 }, (_, i) => [i + '.txt', new Uint8Array(1)]))), /too many/],
    [zipSync({ ...source, '../escape.js': strToU8('x') }), /unsafe/], [zipSync({ ...source, '/etc/x': strToU8('x') }), /unsafe/],
    [zipSync({ ...source, 'a\\..\\b.js': strToU8('x') }), /unsafe/], [zipSync({ ...source, './../b.js': strToU8('x') }), /unsafe/],
    [zipSync({ ...source, 'models\\room.glb': strToU8('x') }), /twice/],
    // The declared size, checksum and local header must match the contents.
    [patched((z, c) => z.writeUInt32LE(10, c + 24)), /damaged/], [patched((z, c) => z.writeUInt32LE(1e6, c + 24)), /damaged/],
    [patched((z, c) => z.writeUInt32LE(1, c + 16)), /damaged/], [patched((z, c, l) => z.write('X', l + 30)), /damaged/],
    [patched((z, c) => z.writeUInt32LE(0, c + 42)), /damaged/], [patched((z, c) => z.writeUInt32LE(0xffffffff, c + 20)), /damaged/],
    [patched((z, c) => z.writeUInt16LE(1, c + 8)), /Password/], [patched((z, c) => z.writeUInt16LE(99, c + 10)), /compression/],
    [patched((z, c) => z.writeUInt32LE(0xa1ff0000, c + 38)), /symbolic/],
  ]
  for (const [body, pattern] of cases) assert.throws(() => inspectZip(body), pattern)
  // Folders, stored entries and macOS metadata are ordinary.
  assert.deepEqual(inspectZip(zipSync({ ...source, 'models/': new Uint8Array(), '__MACOSX/._x': strToU8('m') }, { level: 0 })).entries, 5)
  assert.equal(inspectZip(zipSync({ './index.html': strToU8('x'), 'art\\a.png': strToU8('x') })).entries, 2)
})

test('host only browser game formats', () => {
  const output = files => packFiles({ ...source, ...files })
  for (const path of ['setup.exe', 'page.php', 'archive.zip', 'paper.pdf', 'unknown', '.htaccess', 'a/.env', 'app.apk', '../x.js']) {
    assert.throws(() => output({ [path]: strToU8('x') }), /cannot be published/, path)
  }
  output({ LICENSE: strToU8('MIT'), 'track.ogg': strToU8('x') })
  for (const html of [
    '<script src="https://cdn.example/three.js"></script>', '<SCRIPT type=module src=//cdn.example/x.js></SCRIPT>',
    '<script type="importmap">{"imports":{"three":"https://cdn.example/three.js"}}</script>', '<link rel="stylesheet" href="https://cdn.example/x.css">',
  ]) assert.throws(() => output({ 'index.html': strToU8(html) }), /cdn\.example.*Include that file/)
  output({ 'index.html': strToU8('<!-- <script src="https://x.example/"></script> --><a href="https://x.example/">Home</a>') })
  assert.throws(() => packFiles({ 'game.js': strToU8('') }), /no index/)
  assert.throws(() => packFiles({ 'index.html': new Uint8Array(zipLimits.file + 1) }), /16 MB/)
})

test('let only the publisher remove a game', async () => {
  let time = 1_000_000
  const { store, host, remove, get } = setup({}, { now: () => time })
  const { id, deleteToken } = await host()
  const other = await host()
  assert.equal((await get(id)).status, 200)
  await error(await remove('nope'), 400, /JSON/)
  await error(await remove({ id: '../x', deleteToken }), 400, /Invalid/)
  await error(await remove({ id, deleteToken: '' }), 400, /Invalid/)
  await error(await remove('{"id":"' + 'a'.repeat(2000)), 413, /large/)
  await error(await remove({ id, deleteToken }, { 'Content-Type': 'text/plain' }), 415, /JSON/)
  // A wrong token and an unknown game look the same.
  const wrong = await remove({ id, deleteToken: other.deleteToken })
  const unknown = await remove({ id: newId(), deleteToken })
  assert.deepEqual([wrong.status, await wrong.text()], [unknown.status, await unknown.text()])
  assert.equal(wrong.status, 404)
  assert.equal(store.blobs.size, 4)

  assert.deepEqual(await (await remove({ id, deleteToken })).json(), { ok: true })
  assert.deepEqual([...store.blobs.keys()].filter(path => path.includes(id)), [])
  assert.equal((await get(id)).status, 404)
  assert.equal((await get(other.id)).status, 200)
  await error(await remove({ id, deleteToken }), 404, /No game/)
  // Assets can reuse the page's file list for up to a minute.
  store.blobs.delete(`releases/${other.id}/manifest.json`)
  assert.equal((await get(other.id, '/game.js')).status, 200)
  time += 60_001
  assert.equal((await get(other.id, '/game.js')).status, 404)
})

test('recheck deleted pages before sending a 304 or requesting bytes from a removed pack', async () => {
  const { host, get, remove, store } = setup()
  const page = await host()
  const asset = await host()
  const etag = (await get(page.id)).headers.get('etag')
  assert.equal((await get(asset.id)).status, 200)
  let reads = 0
  store.range = async () => { reads++; throw Error('Unexpected range from storage') }
  assert.equal((await get(asset.id, '/game.js')).status, 503, 'an existing game still reports storage errors')
  await remove(page)
  await remove(asset)
  assert.equal((await get(page.id, '/', { headers: { 'If-None-Match': etag } })).status, 404)
  assert.equal((await get(page.id, '/index.html')).status, 404)
  assert.equal(reads, 1, 'no bytes requested for deleted HTML')
  assert.equal((await get(asset.id, '/game.js')).status, 404, 'a stale asset list recovers from a range error')
  assert.equal(reads, 2)
})

test('allow a retry when removal stops halfway', async () => {
  const context = setup()
  const { id, deleteToken } = await context.host()
  const { remove } = context.store
  context.store.remove = async function (path) { if (path.endsWith('manifest.json')) throw Error('offline'); return remove.call(this, path) }
  await error(await context.remove({ id, deleteToken }), 503, /unavailable/)
  assert.equal((await context.get(id)).status, 404)
  context.store.remove = remove
  assert.equal((await context.remove({ id, deleteToken })).status, 200)
  assert.equal(context.store.blobs.size, 0)
})

test('limit removal attempts by network without storing its address', async () => {
  let time = 1_000_000_000
  const context = setup({}, { now: () => time })
  const attempt = ip => context.remove({ id: newId(), deleteToken: 'a'.repeat(43) }, ip && { 'X-Real-IP': ip })
  // A burst must not share one stale count.
  const burst = await Promise.all(Array.from({ length: 33 }, () => attempt()))
  assert.equal(burst.filter(({ status }) => status === 429).length, 3)
  const limited = await attempt()
  assert.equal(limited.headers.get('retry-after'), '600')
  await error(limited, 429, /ten minutes/)
  assert(![...context.cache.rows.keys()].some(key => key.includes('192.0.2')))
  assert.equal((await attempt('192.0.2.2')).status, 404)
  time += 600_000
  assert.equal((await attempt()).status, 404)
})

test('fail closed when a dependency is missing', async () => {
  const { BLOB_READ_WRITE_TOKEN } = process.env
  delete process.env.BLOB_READ_WRITE_TOKEN
  try {
    await error(await release.fetch(new Request('https://openvr.dev/api/release', { method: 'DELETE', body: '{}',
      headers: { Origin: 'https://openvr.dev', 'Content-Type': 'application/json' } })), 503, /not set up/)
    assert.equal((await play.fetch(new Request(`https://${newId()}.play.openvr.dev/`))).status, 503)
  } finally { if (BLOB_READ_WRITE_TOKEN) process.env.BLOB_READ_WRITE_TOKEN = BLOB_READ_WRITE_TOKEN }

  const offline = async () => { throw Error('internal detail') }
  const cache = setup({ cache: { get: offline, set: offline } })
  const old = await cache.host()
  await error(await cache.remove(old), 503, /^Removing games is temporarily unavailable/)
  assert.equal((await cache.get(old.id)).status, 200)

  const broken = setup()
  const { id } = await broken.host()
  const { read } = broken.store
  broken.store.read = offline
  const response = await broken.get(id)
  assert.equal(response.status, 503)
  assert.doesNotMatch(await response.text(), /internal/)
  broken.store.read = read
  assert.equal((await broken.get(id)).status, 200) // The failure was not cached.
})

test('read the exact bytes from private Blob storage', async () => {
  const pack = Uint8Array.from({ length: 100 }, (_, i) => i)
  const calls = []
  let reply
  const sdk = {
    put: async (...args) => { calls.push(['put', ...args]) }, del: async (...args) => { calls.push(['del', ...args]) },
    get: async (...args) => { calls.push(['get', ...args]); return reply },
  }
  const store = blobStore(sdk, 'token')
  const answer = (bytes, headers = {}) => ({ statusCode: 200, stream: new Response(bytes).body, headers: new Headers(headers) })
  const read = async stream => new Uint8Array(await new Response(stream).arrayBuffer())

  await store.put('a/pack', pack, 'application/octet-stream')
  assert.partialDeepStrictEqual(calls.at(-1)[3], { token: 'token', access: 'private', allowOverwrite: false, addRandomSuffix: false })
  reply = answer(pack.slice(10, 15), { 'Content-Range': 'bytes 10-14/100' })
  assert.deepEqual(await read(await store.range('a/pack', 10, 5, 100)), pack.slice(10, 15))
  assert.partialDeepStrictEqual(calls.at(-1)[2], { token: 'token', access: 'private', headers: { Range: 'bytes=10-14' } })
  reply = answer(pack) // Storage may ignore Range.
  assert.deepEqual(await read(await store.range('a/pack', 10, 5, 100)), pack.slice(10, 15))
  reply = answer(pack.slice(0, 5), { 'Content-Range': 'bytes 0-4/100' })
  await assert.rejects(store.range('a/pack', 10, 5, 100), /Unexpected range/)
  reply = answer(pack.slice(0, 5))
  await assert.rejects(store.range('a/pack', 10, 5, 100), /Unexpected pack/)
  reply = answer(pack)
  await store.read('a/manifest.json')
  assert.equal(calls.at(-1)[2].useCache, false)
  reply = null
  assert.equal(await store.read('a/manifest.json'), null)
  assert.equal(await store.range('a/pack', 0, 1, 100), null)
})

test('route every game host path to the game function before static files', async () => {
  const config = JSON.parse(await readFile(new URL('../library/vercel.json', import.meta.url)))
  // Vercel applies rewrites after static files, which would expose the library
  // home page on every game host. Routes run first.
  const [route] = config.routes
  assert.deepEqual([route.src, route.dest, route.continue], ['/(.*)', '/api/play', undefined])
  // Everything except the library's own host goes there, so no creator's name
  // can ever show the library or reach its API.
  assert.deepEqual([route.has, route.missing.length, route.missing[0].type], [undefined, 1, 'host'])
  const library = new RegExp(route.missing[0].value)
  assert(library.test('openvr.dev'))
  for (const name of [`${newId()}.play.openvr.dev`, 'play.openvr.dev', 'a.b.play.openvr.dev', 'duskwand.openvr.dev', 'www.openvr.dev',
    'openvr.dev.evil.example', 'xopenvr.dev', 'openvrxdev', 'openvr.dev:8443', 'project.vercel.app']) assert(!library.test(name), name)
  // Vercel serves only the functions listed here.
  for (const name of ['release', 'report', 'admin']) assert(config.functions[`api/${name}.mjs`], name)
})
