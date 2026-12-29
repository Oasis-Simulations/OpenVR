import assert from 'node:assert/strict'
import test from 'node:test'
import { download, maxPage } from '../library/port-files.js'

const direct = 'https://downloads.example/level.HTM?version=4'
const read = (url = direct) => download(url, { signal: new AbortController().signal, progress() {} })

test('a single HTML game is downloaded as untrusted data with the same restrictions as a ZIP', async t => {
  const html = '<script>throw Error("must not run")</script>'
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(html))
  assert.equal(await read(direct + '#fragment'), html)
  assert.equal(fetch.mock.callCount(), 1)
  const [url, options] = fetch.mock.calls[0].arguments
  assert.equal(url, direct)
  assert.equal(options.credentials, 'omit')
  assert.equal(options.referrerPolicy, 'no-referrer')
  assert.equal(options.redirect, 'error')
  assert.equal(options.mode, 'cors')
  assert.equal(options.cache, 'no-store')
  assert.equal(await read('https://downloads.example/game.html'), html)
})

test('invalid direct links issue no requests', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(''))
  for (const url of ['https://games.example/view?file=game.html', 'http://downloads.example/game.html',
    'https://localhost/game.html', 'https://user:pass@downloads.example/game.html', 'https://games.example/a.html.txt']) {
    await assert.rejects(read(url))
  }
  assert.equal(fetch.mock.callCount(), 0)
})

test('HTML size limits cover both the declared length and the actual stream', async t => {
  let cancelled = 0
  const responses = [
    new Response(new ReadableStream({ cancel() { cancelled++ } }), { headers: { 'content-length': String(maxPage + 1) } }),
    new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(maxPage))
        controller.enqueue(new Uint8Array(1))
      },
      cancel() { cancelled++ },
    }), { headers: { 'content-length': '1' } }),
    new Response('broken\0page'),
    new Response('', { status: 404 }),
  ]
  t.mock.method(globalThis, 'fetch', async () => responses.shift())
  await assert.rejects(read(), /over 4 MB/)
  await assert.rejects(read(), /over 4 MB/)
  assert.equal(cancelled, 2)
  await assert.rejects(read(), /empty or damaged/)
  await assert.rejects(read(), /no HTML game/)
})
