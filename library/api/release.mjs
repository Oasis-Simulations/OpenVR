import { anonymousStorage } from '../server/anonymous-storage.mjs'
import { consume, clientNetwork, Limited, network } from '../server/limits.mjs'
import { createHmac } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { inspectZip, safePath, ZipError, zipLimits } from '../server/zip.mjs'
import { libraryHost, openObjects, publish, ReleaseError, requestHost, StorageFull, unpublish, validId } from '../server/releases.mjs'

const unavailable = 'Publishing is temporarily unavailable. Please try again later.'
const window = 600_000

function reply(body, status = 200, headers) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers } })
}
const fail = (status, error, headers) => reply({ error }, status, headers)

function readOptions(headers) {
  const mode = headers.get('x-openvr-mode')
  if (mode !== 'first-person' && mode !== 'third-person') return { error: 'Choose first-person or third-person.' }
  const units = headers.get('x-openvr-units') ?? ''
  const unitsPerMeter = /^\d{1,6}(?:\.\d{1,6})?$/.test(units) ? Number(units) : 0
  if (unitsPerMeter < 0.001 || unitsPerMeter > 10_000) return { error: 'Enter a world scale between 0.001 and 10,000 units per metre.' }
  const raw = headers.get('x-openvr-bindings')
  if (raw === null) return { options: { mode, unitsPerMeter } }
  try {
    if (raw.length > 4096) throw new Error()
    const data = JSON.parse(decodeURIComponent(raw))
    const { file, renderer, scene, camera } = data
    // These become source code in the converter. Accept property paths only.
    const path = /^[A-Za-z_$][\w$]{0,63}(?:\.[A-Za-z_$][\w$]{0,63}){0,7}$/
    if (Object.keys(data).length !== 4 || !safePath(file) ||
        ![renderer, scene, camera].every(name => typeof name === 'string' && path.test(name))) throw new Error()
    return { options: { mode, unitsPerMeter, bindings: { file, renderer, scene, camera } } }
  } catch { return { error: 'Check the file, renderer, scene and camera names.' } }
}

async function readBody(request, limit) {
  if (Number(request.headers.get('content-length')) > limit) return
  const chunks = []
  let size = 0
  for await (const chunk of request.body ?? []) {
    size += chunk.length
    if (size > limit) return
    chunks.push(chunk)
  }
  return new Uint8Array(Buffer.concat(chunks, size))
}

export { network }

/**
 * setup() resolves to { store, cache, adapter, convert, secret }, or to nothing
 * when the deployment is not configured. Tests inject all of them.
 */
export function createRelease(setup, { budget, ledger, now = Date.now, log = console.error, wait = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  let active = 0
  let local = { counts: new Map() }
  let turn = Promise.resolve()

  // Best effort across instances because the cache has no atomic increment. Its
  // client also reports a failed read as a miss and hides failed writes, so keep
  // a local count as a floor and let publication wait for a confirmed write.
  // Taking turns keeps a burst on one instance from sharing a stale count.
  function allow(cache, limits, confirm) {
    const slot = Math.floor(now() / window)
    const result = turn.then(async () => {
      if (local.slot !== slot) local = { slot, counts: new Map() }
      const keys = limits.map(([name]) => `rate/${slot}/${name}`)
      const read = () => Promise.all(keys.map(async key => (await cache.get(key)) ?? 0))
      const counts = (await read()).map((count, i) => Math.max(count, local.counts.get(keys[i]) ?? 0) + 1)
      if (counts.some((count, i) => count > limits[i][1])) return false
      keys.forEach((key, i) => local.counts.set(key, counts[i]))
      await Promise.all(keys.map((key, i) => cache.set(key, counts[i], { ttl: window / 1000 + 5 })))
      for (let attempt = 0; confirm; attempt++) {
        if ((await read()).every((count, i) => count >= counts[i])) break
        if (attempt === 3) throw new Error('The rate limit could not be recorded')
        await wait(100)
      }
      return true
    })
    turn = result.catch(() => {})
    return result
  }

  return async function handleRelease(request) {
    if (requestHost(request) !== libraryHost) return fail(403, 'Open the game library to publish or remove a game.')
    if (request.method !== 'POST' && request.method !== 'DELETE') return fail(405, 'Use POST or DELETE.', { Allow: 'POST, DELETE' })
    // Published games are same-site with the library. Only an exact origin
    // separates them, so it is required rather than checked when present.
    const site = request.headers.get('sec-fetch-site')
    if (request.headers.get('origin') !== 'https://' + libraryHost || (site !== null && site !== 'same-origin')) {
      return fail(403, 'Open the game library to publish or remove a game.')
    }
    const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
    const publishing = request.method === 'POST'
    let options
    if (publishing) {
      if (type !== 'application/zip') return fail(415, 'Upload the game as a ZIP file.')
      if (request.headers.get('x-openvr-rights') !== 'confirmed') return fail(403, 'Confirm that you have the right to publish this game.')
      const result = readOptions(request.headers)
      if (result.error) return fail(400, result.error)
      options = result.options
    } else if (type !== 'application/json') return fail(415, 'Expected JSON.')

    let started = false
    try {
      const services = await setup()
      if (!services) return fail(503, 'Publishing is not set up yet.')
      const { store, cache, adapter, convert, secret } = services
      const ip = clientNetwork(request)
      if (publishing) await budget?.([
        ['publish', ip, 10], ['publish-site', '*', 60], ['anonymous-day', ip, 20, 86400],
        ['anonymous-site-day', '*', 200, 86400],
      ])
      const who = createHmac('sha256', secret).update(ip).digest('hex').slice(0, 24)
      const limits = publishing ? [['publish/' + who, 10], ['publish', 60]] : [['delete/' + who, 30]]
      if (!await allow(cache, limits, publishing)) {
        return fail(429, 'Too many attempts. Wait ten minutes and try again.', { 'Retry-After': String(window / 1000) })
      }

      if (!publishing) {
        const body = await readBody(request, 1024)
        if (!body) return fail(413, 'Request too large.')
        let data
        try { data = JSON.parse(new TextDecoder().decode(body)) } catch { return fail(400, 'Invalid JSON.') }
        if (!validId(data?.id) || typeof data.deleteToken !== 'string' || !/^[\w-]{43}$/.test(data.deleteToken)) {
          return fail(400, 'Invalid game or deletion token.')
        }
        // Do not reveal whether a game exists to someone without its token.
        return await unpublish(store, data.id, data.deleteToken, ledger, log) ? reply({ ok: true }) : fail(404, 'No game matches that deletion token.')
      }

      // Conversion holds the whole unpacked game in memory.
      if (active >= 2) return fail(503, 'The publisher is busy. Try again in a few seconds.', { 'Retry-After': '10' })
      active++
      started = true
      const bytes = await readBody(request, zipLimits.upload)
      if (!bytes) return fail(413, 'The ZIP file is larger than 4 MB.')
      inspectZip(bytes)
      let converted
      try { converted = await convert(bytes, { adapter, ...options }) } catch (error) {
        // The converter marks messages meant for creators. Others are internal.
        if (error?.name === 'PortError') return fail(422, String(error.message).slice(0, 500))
        log('Conversion failed:', error?.name, error?.message)
        return fail(422, 'This game could not be converted.')
      }
      if (converted.report?.requiresRemoteScripts) {
        return fail(422, 'This game imports scripts from another site. Bundle them in the ZIP to publish it, or download the converted game for your own host.')
      }
      const { url, id, deleteToken } = await publish(store, converted.files, ledger)
      return reply({ url, id, deleteToken }, 201)
    } catch (error) {
      if (error instanceof Limited) return error.response()
      if (error instanceof StorageFull) return fail(503, 'Unlisted game storage is full. Download your ZIP to keep the converted game.')
      if (error instanceof ZipError || error instanceof ReleaseError) return fail(422, error.message)
      log('Publishing failed:', error?.name, error?.message)
      return fail(503, unavailable)
    } finally { if (started) active-- }
  }
}

const handle = createRelease(async () => {
  const secret = process.env.BLOB_READ_WRITE_TOKEN
  if (!secret) return
  const [store, adapter, { getCache }, { convertGame }] = await Promise.all([
    openObjects(),
    readFile(process.cwd() + '/public/openvr-adapter.js'),
    import('@vercel/functions'),
    import('../../porter/convert.mjs'),
  ])
  return { store, adapter: new Uint8Array(adapter), cache: getCache({ namespace: 'openvr-release-v1' }), convert: convertGame, secret }
}, { budget: consume, ledger: anonymousStorage() })

export default { fetch: request => handle(request) }
