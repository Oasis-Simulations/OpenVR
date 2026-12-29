import assert from 'node:assert/strict'
import test from 'node:test'
import { handlePair } from '../library/api/pair.mjs'
import { runPair } from '../scripts/pair.mjs'

const url = 'https://games.example/demo'
const sdp = 'v=0\r\na=ice-ufrag:demo\r\na=fingerprint:sha-256 00:11\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n'
const offer = { type: 'offer', sdp }
const answer = { type: 'answer', sdp }

function fixture() {
  const data = new Map()
  const cache = {
    get: key => data.get(key),
    set(key, value, { ttl }) {
      assert.ok(ttl > 0 && ttl <= 300)
      data.set(key, value)
    },
  }
  async function request(body, status = 200, nextCode) {
    const req = new Request('https://openvr.dev/api/pair', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://openvr.dev' },
      body: JSON.stringify(body),
    })
    const response = await handlePair(req, cache, nextCode)
    assert.equal(response.status, status)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    return response.json()
  }
  return { request, data }
}

test('a short code submits one request but cannot read the offer or its response', async () => {
  const { request, data } = fixture()
  const { code, secret } = await request({ action: 'create' })
  assert.match(code, /^\d{8}$/)
  await request({ action: 'create' }, 503, () => code)
  const host = { code, secret }
  assert.deepEqual(await request({ action: 'poll', ...host }), { pending: true })
  const submit = { action: 'offer', code, url, offer }
  for (const invalid of ['http://games.example/', 'https://user:pwd@games.example/', 'file:///tmp/game']) {
    await request({ ...submit, url: invalid }, 400)
  }
  await request({ ...submit, offer: answer }, 400)
  const receipt = await request(submit)
  assert.deepEqual(Object.keys(receipt).sort(), ['expiresAt', 'token'])
  await request(submit, 409)
  const { token } = receipt
  await request({ action: 'poll', code, secret: token }, 403)
  await request({ action: 'answer', token: secret }, 410)
  assert.deepEqual(await request({ action: 'answer', token }), { pending: true })
  const pending = await request({ action: 'poll', ...host })
  assert.deepEqual(pending, { requestId: pending.requestId, url, offer, expiresAt: receipt.expiresAt })
  const finish = { action: 'complete', ...host, requestId: pending.requestId, answer }
  await request({ ...finish, requestId: 'wrong' }, 409)
  await request({ ...finish, secret: token }, 403)
  await request(finish)
  await request(finish, 409)
  assert.deepEqual(await request({ action: 'answer', token }), { answer })
  assert.equal(data.get('host/' + code).offer, undefined)
  // Expiry is enforced even if the cache still returns the entry.
  data.get('reply/' + token).expiresAt = 0
  data.get('host/' + code).expiresAt = 0
  await request({ action: 'answer', token }, 410)
  await request(submit, 410)
})

test('limit repeated code attempts and reject oversized or foreign-origin submissions', async t => {
  const start = Date.now()
  t.mock.method(Date, 'now', () => start)
  const { request } = fixture()
  for (let i = 0; i < 20; i++) await request({ action: 'offer', code: '87654321' }, 410)
  await request({ action: 'create' }, 429)
  await request({ action: 'answer', token: 'x'.repeat(66000) }, 413)
  const req = new Request('https://openvr.dev/api/pair', {
    method: 'POST', headers: { Origin: 'https://other.example', 'Content-Type': 'application/json' }, body: '{}',
  })
  assert.equal((await handlePair(req)).status, 403)
})

test('the helper opens only an approved, locally validated URL and closes if delivery fails', async () => {
  for (const mode of ['approved', 'declined', 'invalid', 'offline']) {
    const api = fixture()
    const events = []
    let token, polls = 0
    const result = runPair({
      log() {}, sleep() {},
      async request(data) {
        if (data.action === 'poll' && ++polls === 2) {
          const result = await api.request({ action: 'offer', code: data.code, url, offer })
          token = result.token
        }
        if (mode === 'offline' && data.action === 'complete') throw Error('offline')
        return api.request(data)
      },
      async validate(link) {
        events.push('validate')
        if (mode === 'invalid') throw Error('private address')
        return link
      },
      async confirm(link) {
        assert.equal(link, url)
        events.push('confirm')
        return mode !== 'declined'
      },
      async launch(link, description) {
        assert.equal(link, url)
        assert.deepEqual(description, offer)
        events.push('launch')
        return { description: answer, close: () => events.push('close') }
      },
    })
    if (mode === 'offline' || mode === 'invalid') await assert.rejects(result)
    else await result
    if (mode === 'offline') {
      assert.deepEqual(events, ['validate', 'confirm', 'launch', 'close'])
    } else if (mode === 'approved') {
      assert.deepEqual(events, ['validate', 'confirm', 'launch'])
      assert.deepEqual(await api.request({ action: 'answer', token }), { answer })
    } else {
      assert.deepEqual(events, mode === 'invalid' ? ['validate'] : ['validate', 'confirm'])
      await api.request({ action: 'answer', token }, 409)
    }
  }
})
