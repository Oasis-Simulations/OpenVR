import { clientNetwork, consume, Limited } from '../server/limits.mjs'
import { createHash, randomBytes, randomInt } from 'node:crypto'
import { libraryHost } from '../hosts.js'

// Pin the function to a single region. The cache is ephemeral and regional.
// The code can submit an offer, but cannot read either side of the exchange.
const secret = () => randomBytes(24).toString('base64url')
const code = () => String(randomInt(10_000_000, 100_000_000))
const credential = value => typeof value === 'string' && /^[\w-]{32}$/.test(value)
const maxSize = 65_536
const expired = 'Pairing expired. Start the computer helper again.'
const errors = {
  declined: 'The computer declined the request. Start the helper again to retry.',
  game: 'The computer could not open the game. Check the game link and Chromium installation.',
}

function description(value, type) {
  const sdp = value?.sdp
  if (value?.type !== type || typeof sdp !== 'string' || !sdp.startsWith('v=0\r\n') ||
      !/^m=video /m.test(sdp) || !/^m=application .*webrtc-datachannel/m.test(sdp) ||
      !/^a=fingerprint:/m.test(sdp) || !/^a=ice-ufrag:/m.test(sdp)) return
  return { type, sdp }
}

function reply(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}
const fail = (status, error) => reply({ error }, status)

export async function handlePair(request, cache, nextCode = code, budget) {
  if (new URL(request.url).host !== libraryHost) return fail(403, 'Open the game library to pair.')
  if (request.method !== 'POST') return fail(405, 'Use POST.')
  const origin = request.headers.get('origin')
  if (origin && origin !== new URL(request.url).origin) return fail(403, 'Open the game library to pair.')
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type'))) return fail(415, 'Expected JSON.')
  if (Number(request.headers.get('content-length')) > maxSize) return fail(413, 'Request too large.')
  let data
  try {
    const bytes = await request.arrayBuffer()
    if (bytes.byteLength > maxSize) return fail(413, 'Request too large.')
    data = JSON.parse(new TextDecoder().decode(bytes))
  } catch { return fail(400, 'Invalid JSON.') }
  const action = data?.action
  if (!['create', 'offer', 'answer', 'poll', 'complete'].includes(action)) return fail(400, 'Unknown pairing action.')

  const now = Date.now()
  async function store(key, row) {
    await cache.set(key, row, { ttl: Math.max(1, Math.ceil((row.expiresAt - now) / 1000)) })
  }
  try {
    // Hosted requests use Postgres. The in-memory adapter is for local tests.
    // Polls require a full
    // secret and do not consume the limited attempts for an eight-digit code.
    if (action === 'offer' || action === 'create') {
      const ip = clientNetwork(request)
      if (budget) await budget([['pair', ip, 20, 60]])
      else {
        const key = 'rate/' + createHash('sha256').update(ip).digest('hex') + '/' + Math.floor(now / 60_000)
        const count = (await cache.get(key)) ?? 0
        if (count >= 20) return fail(429, 'Too many pairing attempts. Wait a minute and try again.')
        await cache.set(key, count + 1, { ttl: 65 })
      }
    }
    if (action === 'create') {
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = nextCode()
        if (await cache.get('host/' + code)) continue
        const host = { secret: secret(), expiresAt: now + 300_000 }
        await store('host/' + code, host)
        return reply({ code, ...host })
      }
      return fail(503, 'Could not create a code. Try again.')
    }
    if (action === 'answer') {
      if (!credential(data.token)) return fail(400, 'Invalid pairing token.')
      const result = await cache.get('reply/' + data.token)
      if (!result || now >= result.expiresAt) return fail(410, expired)
      if (result.failed) return fail(409, errors[result.failed])
      return reply(result.answer ? { answer: result.answer } : { pending: true })
    }

    if (typeof data.code !== 'string' || !/^\d{8}$/.test(data.code)) return fail(400, 'Enter the eight-digit code.')
    const key = 'host/' + data.code
    const host = await cache.get(key)
    if (!host || now >= host.expiresAt) return fail(410, expired)
    if (action === 'offer') {
      if (host.requestId) return fail(409, 'That code is already in use. Start the helper again for a new code.')
      const offer = description(data.offer, 'offer')
      if (!offer) return fail(400, 'Invalid WebRTC offer.')
      const url = typeof data.url === 'string' && URL.parse(data.url)
      if (!url || url.protocol !== 'https:' || url.username || url.password || url.port || url.href.length > 4096) {
        return fail(400, 'Paste a public HTTPS game link without credentials or a custom port.')
      }
      const token = secret(), expiresAt = now + 180_000
      await store('reply/' + token, { expiresAt })
      await store(key, { secret: host.secret, requestId: secret(), url: url.href, offer, token, expiresAt })
      return reply({ token, expiresAt })
    }
    if (!credential(data.secret) || data.secret !== host.secret) return fail(403, 'Invalid host token.')
    if (host.done) return fail(409, 'This pairing request has ended.')
    if (action === 'poll') {
      if (!host.requestId) return reply({ pending: true })
      const { requestId, url, offer, expiresAt } = host
      return reply({ requestId, url, offer, expiresAt })
    }
    // Bind approval to the exact request seen by this computer, even if two
    // submissions raced the same code. Never send an answer to the other peer.
    if (!host.requestId || data.requestId !== host.requestId) return fail(409, 'Pairing request changed. Try again.')
    const answer = description(data.answer, 'answer')
    const failed = typeof data.failed === 'string' && Object.hasOwn(errors, data.failed) && data.failed
    if (!answer && !failed) return fail(400, 'Invalid WebRTC answer.')
    const expiresAt = Math.min(host.expiresAt, now + 45_000)
    await store('reply/' + host.token, { expiresAt, ...(failed ? { failed } : { answer }) })
    await store(key, { expiresAt, secret: host.secret, requestId: host.requestId, done: true })
    return reply({ ok: true })
  } catch (error) {
    if (error instanceof Limited) return error.response()
    return fail(503, 'Pairing is temporarily unavailable. Please try again.')
  }
}

export default {
  async fetch(request) {
    const { getCache } = await import('@vercel/functions')
    return handlePair(request, getCache({ namespace: 'openvr-pair-v1' }), code, consume)
  },
}
