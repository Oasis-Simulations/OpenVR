import assert from 'node:assert/strict'
import test from 'node:test'
import { play } from '../scripts/play.mjs'

async function launcher(t, start) {
  const server = await play({ port: 0, start })
  t.after(() => server.close())
  assert.equal(server.address().address, '127.0.0.1')
  const origin = 'http://127.0.0.1:' + server.address().port
  function connect(url, headers = {}) {
    return fetch(origin + '/connect', {
      method: 'POST', headers: { origin, 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ url, offer: { type: 'offer', sdp: 'test' } }),
    })
  }
  return { origin, connect }
}

test('game host serves the launcher only and rejects unrelated callers and invalid addresses', async t => {
  const { origin, connect } = await launcher(t, () => assert.fail('Unexpected browser launch'))
  const html = await (await fetch(origin)).text()
  const field = html.match(/<input[^>]*id="url"[^>]*>/)?.[0]
  assert.match(field, /type="url"/)
  assert.doesNotMatch(field, /\bvalue=/)
  for (const path of ['/scripts/game-host.mjs', '/.git/config', '/connect']) {
    assert.equal((await fetch(origin + path)).status, 404)
  }
  assert.equal((await connect('https://8.8.8.8/', { origin: 'https://other.test' })).status, 403)
  assert.equal((await connect('https://8.8.8.8/', { 'content-type': 'text/plain' })).status, 403)
  assert.equal((await connect('http://localhost/')).status, 400)
  assert.equal((await connect('https://127.0.0.1/')).status, 400)
  assert.equal((await connect('x'.repeat(70000))).status, 413)
})

test('the host serves a single game at a time and allows a new session after closing', async t => {
  let end
  const { connect } = await launcher(t, async (url, offer, done) => {
    end = done
    assert.equal(url, 'https://8.8.8.8/game')
    assert.equal(offer.type, 'offer')
    return { description: { type: 'answer' }, close: done }
  })
  const url = 'https://8.8.8.8/game'
  assert.deepEqual(await (await connect(url)).json(), { type: 'answer' })
  assert.equal((await connect(url)).status, 409)
  end()
  assert.equal((await connect(url)).status, 200)
  end()
})
