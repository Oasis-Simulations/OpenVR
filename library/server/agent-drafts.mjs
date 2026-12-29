// Short-lived drafts that hand a game from an agent to the review page. A draft
// is the caller's own HTML. It is never run, published or logged here.
import { createHash, randomBytes } from 'node:crypto'
import { libraryHost, requestHost } from './releases.mjs'

export const draftMinutes = 30
export const cacheOptions = { namespace: 'openvr-agent-v1' }
const window = 600_000
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))

// Runtime Cache keeps keys and names in its own records, so give it neither the
// token nor anything that leads back to it.
const draftKey = token => 'draft/' + createHash('sha256').update(token).digest('hex')

export async function readBody(request, limit) {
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
export const parseJSON = bytes => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))

/** Returns the token, or throws if the draft could not be read back. */
export async function saveDraft(cache, { html, mode, unitsPerMeter }, { now = Date.now, wait = pause } = {}) {
  const token = randomBytes(32).toString('base64url'), key = draftKey(token)
  const expiresAt = now() + draftMinutes * 60_000
  await cache.set(key, { html, mode, unitsPerMeter, expiresAt }, { ttl: draftMinutes * 60, name: 'agent-draft' })
  // The cache client hides failed writes. Do not hand out a link that never worked.
  for (let attempt = 0; (await cache.get(key))?.expiresAt !== expiresAt; attempt++) {
    if (attempt === 3) throw new Error('The draft could not be saved')
    await wait(100)
  }
  return { token, expiresAt }
}

/**
 * Count attempts per ten minutes. Best effort across instances, like the limits
 * in api/release.mjs: the cache has no atomic increment and reports a failed read
 * as a miss, so a local count is the floor and requests take turns.
 */
export function createLimiter(now = Date.now) {
  let local = { counts: new Map() }, turn = Promise.resolve()
  return (cache, limits) => {
    const slot = Math.floor(now() / window)
    const result = turn.then(async () => {
      if (local.slot !== slot) local = { slot, counts: new Map() }
      const keys = limits.map(([name]) => `rate/${slot}/${name}`)
      const counts = await Promise.all(keys.map(async key => Math.max((await cache.get(key)) ?? 0, local.counts.get(key) ?? 0) + 1))
      if (counts.some((count, i) => count > limits[i][1])) return false
      keys.forEach((key, i) => local.counts.set(key, counts[i]))
      await Promise.all(keys.map((key, i) => cache.set(key, counts[i], { ttl: window / 1000 + 5, name: 'agent-rate' })))
      return true
    })
    turn = result.catch(() => {})
    return result
  }
}

/** An in-memory stand-in for Runtime Cache. For tests and local development only. */
export function memoryCache(now = Date.now) {
  const data = new Map()
  return {
    data,
    async get(key) {
      const row = data.get(key)
      return row && now() < row.expires ? JSON.parse(row.value) : null
    },
    async set(key, value, { ttl }) { data.set(key, { value: JSON.stringify(value), expires: now() + ttl * 1000 }) },
  }
}

function reply(body, status = 200, headers) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers } })
}
const fail = (status, error, headers) => reply({ error }, status, headers)

/** POST { token } from the library page returns { html, mode, unitsPerMeter }. */
export function createDraft(openCache, { now = Date.now, log = console.error } = {}) {
  return async function handleDraft(request) {
    if (requestHost(request) !== libraryHost) return fail(403, 'Open the game library to review a draft.')
    if (request.method !== 'POST') return fail(405, 'Use POST.', { Allow: 'POST' })
    // Published games are same-site with the library, so require its exact origin.
    if (request.headers.get('origin') !== 'https://' + libraryHost || (request.headers.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin') {
      return fail(403, 'Open the game library to review a draft.')
    }
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return fail(415, 'Expected JSON.')
    let token
    try {
      const body = await readBody(request, 1024)
      if (!body) return fail(413, 'Request too large.')
      token = parseJSON(body)?.token
    } catch { return fail(400, 'Invalid JSON.') }
    if (typeof token !== 'string' || !/^[\w-]{43}$/.test(token)) return fail(400, 'This draft link is incomplete. Copy the whole link from your agent.')
    try {
      const draft = await (await openCache()).get(draftKey(token))
      if (!draft || now() >= draft.expiresAt) return fail(410, 'This draft has expired. Ask your agent to prepare the game again.')
      const { html, mode, unitsPerMeter } = draft
      return reply({ html, mode, unitsPerMeter })
    } catch (error) {
      log('Reading a draft failed:', error?.name)
      return fail(503, 'Drafts are temporarily unavailable. Please try again.')
    }
  }
}
