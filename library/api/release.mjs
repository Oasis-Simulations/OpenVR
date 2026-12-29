// Hosting a game needs an account, so this endpoint only removes games that
// were published anonymously before. Their links keep playing until then.
import { anonymousStorage } from '../server/anonymous-storage.mjs'
import { clientNetwork } from '../server/limits.mjs'
import { createHmac } from 'node:crypto'
import { libraryHost, openObjects, requestHost, unpublish, validId } from '../server/releases.mjs'

const window = 600_000
const attempts = 30

function reply(body, status = 200, headers) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers } })
}
const fail = (status, error, headers) => reply({ error }, status, headers)

async function readBody(request, limit) {
  if (Number(request.headers.get('content-length')) > limit) return
  const chunks = []
  let size = 0
  for await (const chunk of request.body ?? []) {
    size += chunk.length
    if (size > limit) return
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, size)
}

/**
 * setup() resolves to { store, cache, secret }, or to nothing when the
 * deployment is not configured. Tests inject all of them.
 */
export function createRelease(setup, { ledger, now = Date.now, log = console.error } = {}) {
  let local = { counts: new Map() }
  let turn = Promise.resolve()

  // Best effort across instances because the cache has no atomic increment and
  // hides failures. Keep a local count as a floor. Taking turns keeps a burst
  // on one instance from sharing a stale count.
  function allow(cache, name) {
    const slot = Math.floor(now() / window)
    const result = turn.then(async () => {
      if (local.slot !== slot) local = { slot, counts: new Map() }
      const key = `rate/${slot}/${name}`
      const count = Math.max(await cache.get(key) ?? 0, local.counts.get(key) ?? 0) + 1
      if (count > attempts) return false
      local.counts.set(key, count)
      await cache.set(key, count, { ttl: window / 1000 + 5 })
      return true
    })
    turn = result.catch(() => {})
    return result
  }

  return async function handleRelease(request) {
    if (requestHost(request) !== libraryHost) return fail(403, 'Open the game library to remove a game.')
    // Say this before any origin or body check. A page loaded before the change
    // still posts here and shows the message to the creator.
    if (request.method === 'POST') {
      return reply({ error: 'Publishing now needs an account. Download your ZIP, reload OpenVR and choose Publish to sign in.',
        code: 'sign_in_required' }, 410)
    }
    if (request.method !== 'DELETE') return fail(405, 'Use DELETE.', { Allow: 'DELETE' })
    // Published games are same-site with the library. Only an exact origin
    // separates them, so it is required rather than checked when present.
    const site = request.headers.get('sec-fetch-site')
    if (request.headers.get('origin') !== 'https://' + libraryHost || (site !== null && site !== 'same-origin')) {
      return fail(403, 'Open the game library to remove a game.')
    }
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return fail(415, 'Expected JSON.')
    try {
      const services = await setup()
      if (!services) return fail(503, 'Removing games is not set up yet.')
      const { store, cache, secret } = services
      const who = createHmac('sha256', secret).update(clientNetwork(request)).digest('hex').slice(0, 24)
      if (!await allow(cache, 'delete/' + who)) {
        return fail(429, 'Too many attempts. Wait ten minutes and try again.', { 'Retry-After': String(window / 1000) })
      }
      const body = await readBody(request, 1024)
      if (!body) return fail(413, 'Request too large.')
      let data
      try { data = JSON.parse(body.toString('utf8')) } catch { return fail(400, 'Invalid JSON.') }
      if (!validId(data?.id) || typeof data.deleteToken !== 'string' || !/^[\w-]{43}$/.test(data.deleteToken)) {
        return fail(400, 'Invalid game or deletion token.')
      }
      // Do not reveal whether a game exists to someone without its token.
      return await unpublish(store, data.id, data.deleteToken, ledger, log) ? reply({ ok: true }) : fail(404, 'No game matches that deletion token.')
    } catch (error) {
      log('Removing a game failed:', error?.name, error?.message)
      return fail(503, 'Removing games is temporarily unavailable. Please try again later.')
    }
  }
}

const handle = createRelease(async () => {
  const secret = process.env.BLOB_READ_WRITE_TOKEN
  if (!secret) return
  const [store, { getCache }] = await Promise.all([openObjects(), import('@vercel/functions')])
  return { store, cache: getCache({ namespace: 'openvr-release-v1' }), secret }
}, { ledger: anonymousStorage() })

export default { fetch: request => handle(request) }
