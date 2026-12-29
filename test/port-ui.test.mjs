import assert from 'node:assert/strict'
import test from 'node:test'
import { zipSync, strToU8 } from 'fflate'
import { download, droppedFile, fetchDraft, isArchive, maxImport, maxPage, publicLink, readFile } from '../library/port-files.js'

const zip = zipSync({ 'index.html': strToU8('<h1>Hi</h1>') })
const run = (response, signal = new AbortController().signal) => {
  let request
  globalThis.fetch = async (url, options) => {
    request = { url, ...options }
    if (response instanceof Error) throw response
    return response
  }
  return download('https://games.example/a.zip', { signal, progress() {} }).then(bytes => ({ bytes, request }))
}
const real = globalThis.fetch
test.afterEach(() => { globalThis.fetch = real })

test('links must be public HTTPS host names before any request', () => {
  for (const link of ['', 'game.zip', 'http://games.example/a.zip', 'ftp://games.example/a.zip', 'javascript:alert(1)',
    'data:application/zip,x', 'https://me:pw@games.example/a.zip', 'https://games.example:8443/a.zip', 'https://localhost/a.zip',
    'https://127.0.0.1/a.zip', 'https://2130706433/a.zip', 'https://0x7f.1/a.zip', 'https://192.168.1.4/a.zip', 'https://10.0.0.1./a.zip',
    'https://[::1]/a.zip', 'https://[fd00::1]/a.zip', 'https://169.254.169.254/a.zip', 'https://router/a.zip',
    'https://nas.local/a.zip', 'https://nas.local./a.zip', 'https://a.localhost/a.zip', 'https://x.internal/a.zip', 'https://pi.home.arpa/a.zip']) {
    assert.throws(() => publicLink(link), Error, link)
  }
  assert.equal(publicLink(' https://games.example/a.zip?v=2#top ').href, 'https://games.example/a.zip?v=2')
  assert(isArchive(publicLink('https://games.example/A.ZIP?v=2')))
  assert(!isArchive(publicLink('https://games.example/@creator/level-one')))
  assert(!isArchive(publicLink('https://games.example/play?file=a.zip')))
})

test('downloads carry no credentials, referrer or redirects', async () => {
  const { bytes, request } = await run(new Response(zip))
  assert.deepEqual(bytes, zip)
  assert.equal(request.credentials, 'omit')
  assert.equal(request.redirect, 'error')
  assert.equal(request.referrerPolicy, 'no-referrer')
})

test('downloads stop at the size limit even without an honest length', async () => {
  let sent = 0, cancelled = false
  const chunk = new Uint8Array(8 * 1024 * 1024)
  const body = new ReadableStream({
    pull(controller) { sent += chunk.length; controller.enqueue(chunk) },
    cancel() { cancelled = true },
  })
  await assert.rejects(run(new Response(body)), /over/)
  assert(cancelled)
  assert(sent <= maxImport + 3 * chunk.length)
  await assert.rejects(run(new Response(zip, { headers: { 'content-length': String(maxImport + 1) } })), /over/)
})

test('download failures explain what to do', async () => {
  await assert.rejects(run(new TypeError('Failed to fetch')), /Download it yourself/)
  await assert.rejects(run(new Response('', { status: 404 })), /no ZIP at that link/)
  await assert.rejects(run(new Response('<!doctype html><title>Game</title>')), /isn’t a ZIP/)
  const abort = new AbortController()
  abort.abort()
  await assert.rejects(run(new DOMException('Stopped', 'AbortError'), abort.signal), { name: 'AbortError' })
})

test('files are read as a ZIP or a single page', async () => {
  assert.deepEqual(await readFile(new File([zip], 'game.zip')), { zip })
  assert.deepEqual(await readFile(new File(['\ufeff<h1>Hé</h1>'], 'Game.HTML')), { html: '<h1>Hé</h1>' })
  assert.deepEqual(await readFile(new File(['<p>'], 'game.htm')), { html: '<p>' })
  for (const [file, message] of [
    [new File(['const a = 1'], 'game.js'), /isn’t a ZIP or an HTML page/],
    [new File(['<h1>'], 'game.zip'), /isn’t a ZIP/],
    [new File([' \n'], 'game.html'), /empty or damaged/],
    [new File([zip], 'game.html'), /empty or damaged/],
    [new File([new Uint8Array(maxPage + 1).fill(32)], 'game.html'), /over 4 MB/],
  ]) await assert.rejects(readFile(file), message, file.name)
})

test('a drop must be exactly one file', () => {
  const file = new File([zip], 'game.zip')
  assert.equal(droppedFile({ files: [file], items: [{ webkitGetAsEntry: () => ({ isDirectory: false }) }] }), file)
  assert.equal(droppedFile({ files: [file], items: [{}] }), file)
  assert.throws(() => droppedFile({ files: [file, file], items: [{}, {}] }), /one file at a time/)
  assert.throws(() => droppedFile({ files: [file], items: [{ webkitGetAsEntry: () => ({ isDirectory: true }) }] }), /folder/)
  assert.throws(() => droppedFile({ files: [], items: [] }), /Nothing was dropped/)
})

test('drafts are requested privately and checked', async () => {
  const token = 'a'.repeat(43), signal = new AbortController().signal
  let calls = []
  const get = (reply, key = token) => {
    globalThis.fetch = async (...request) => { calls.push(request); if (reply instanceof Error) throw reply; return reply }
    return fetchDraft(key, signal)
  }
  const draft = extra => Response.json({ html: '<p>', mode: 'third-person', unitsPerMeter: 2.5, ...extra })
  assert.deepEqual(await get(draft()), { html: '<p>', mode: 'third-person', units: 2.5 })
  const [url, request] = calls[0]
  assert.equal(url, '/api/draft')
  assert.equal(request.method, 'POST')
  assert.equal(request.credentials, 'omit')
  assert.deepEqual(JSON.parse(request.body), { token })
  for (const unitsPerMeter of [0, -1, 1e9, '3', null]) assert.equal((await get(draft({ unitsPerMeter }))).units, 1)
  assert.equal((await get(draft({ mode: '<img>' }))).mode, 'first-person')
  calls = []
  for (const key of ['', 'short', token + 'a', token.slice(1) + '/']) await assert.rejects(get(draft(), key), /incomplete or has expired/)
  assert.equal(calls.length, 0, 'Malformed links are never sent')
  for (const status of [400, 404, 410]) await assert.rejects(get(new Response('', { status })), error => /expired/.test(error.message) && !error.retry)
  for (const reply of [new TypeError('offline'), new Response('', { status: 503 }), new Response('<html>')]) await assert.rejects(get(reply), { retry: true })
  await assert.rejects(get(draft({ html: 7 })), /damaged/)
  await assert.rejects(get(draft({ html: 'x'.repeat(maxPage + 1) })), /over 4 MB/)
})
