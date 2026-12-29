import { contentType, openRange, openObjects, readManifest, releaseId, requestHost } from '../server/releases.mjs'
import { consume, deliveryRules, Limited } from '../server/limits.mjs'
import { hostingStore } from '../server/metadata.mjs'
import { recordPlay } from '../server/presentation.mjs'
import { acceptsTicket, checkAccess } from '../server/preview.mjs'

// Applies to every response from a game host. The author controls the scripts,
// so the policy limits where they can reach rather than how they are written.
const csp = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  // Submit events still fire with allow-forms, but form-action stops the request.
  // No pop-ups, dialogs or downloads. WebXR needs the real origin.
  'sandbox allow-scripts allow-same-origin allow-forms allow-pointer-lock allow-orientation-lock',
].join('; ')
const denied = [
  'bluetooth', 'camera', 'clipboard-read', 'clipboard-write', 'display-capture', 'geolocation', 'hid',
  'identity-credentials-get', 'idle-detection', 'local-fonts', 'microphone', 'midi', 'payment',
  'publickey-credentials-create', 'publickey-credentials-get', 'serial', 'storage-access', 'usb', 'window-management',
]
export const gameHeaders = {
  'Content-Security-Policy': csp,
  'Permissions-Policy': ['xr-spatial-tracking', 'gamepad', 'fullscreen', 'autoplay'].map(name => name + '=(self)')
    .concat(denied.map(name => name + '=()')).join(', '),
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Origin-Agent-Cluster': '?1',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-DNS-Prefetch-Control': 'off',
  'X-Frame-Options': 'DENY',
  'X-Permitted-Cross-Domain-Policies': 'none',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
}

function fail(status, message, headers) {
  return new Response(message + '\n', {
    status, headers: { ...gameHeaders, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  })
}

function byteRange(value, length) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value ?? '')
  if (!match || (!match[1] && !match[2])) return
  const first = match[1] ? Number(match[1]) : Math.max(0, length - Number(match[2]))
  const last = match[1] && match[2] ? Math.min(Number(match[2]), length - 1) : length - 1
  if (match[1] && match[2] && Number(match[2]) < first) return
  return first < length ? { first, last } : null
}

export function createPlay(open, { budget, now = Date.now, log = console.error, ttl = 60_000, secret = process.env.OPENVR_SESSION_KEY } = {}) {
  // Refresh on HTML navigation, including conditional requests. A stale
  // manifest could otherwise validate a deleted page or point at a missing
  // pack. Share the refreshed list across the page's asset requests.
  const manifests = new Map()
  function manifest(store, id, refresh) {
    const cached = manifests.get(id)
    if (!refresh && cached && cached.expires > now()) return cached.value
    const value = readManifest(store, id)
    manifests.delete(id)
    if (manifests.size >= 24) manifests.delete(manifests.keys().next().value)
    const entry = { value, expires: now() + ttl }
    manifests.set(id, entry)
    value.catch(() => { if (manifests.get(id) === entry) manifests.delete(id) })
    return value
  }

  return async function handlePlay(request) {
    const id = releaseId(requestHost(request))
    if (!id) return fail(404, 'Not found.')
    if (request.method !== 'GET' && request.method !== 'HEAD' && !acceptsTicket(request)) {
      return fail(405, 'Method not allowed.', { Allow: 'GET, HEAD' })
    }
    // A service worker would outlive the publication on the visitor's device.
    if (request.headers.has('service-worker') || request.headers.get('sec-fetch-dest') === 'serviceworker') {
      return fail(403, 'Service workers are not available.')
    }
    let path
    try { path = decodeURIComponent(new URL(request.url).pathname).slice(1) } catch { return fail(400, 'Invalid path.') }
    if (!path || path.endsWith('/')) path += 'index.html'

    try {
      const store = await open()
      if (!store) return fail(503, 'Games are not available yet.')
      const page = /\.html?$/i.test(path)
      const release = await manifest(store, id, page)
      if (!release) return fail(404, 'This game is not available. It may have been removed by its publisher.')
      // Only the immutable pack layout is cached. Re-check the current ACL for
      // every managed file before looking up a path, range or conditional GET.
      let live = false
      if (release.project) {
        const access = await checkAccess(store, request, release.project, id, secret, now())
        live = access === 'live'
        if (!access) return fail(404, 'This game is not available. It may have been removed by its publisher.')
        if (request.method === 'POST') {
          return new Response(null, { status: 303, headers: {
            ...gameHeaders, 'Set-Cookie': access, Location: '/', 'Cache-Control': 'private, no-store',
          } })
        }
      } else if (request.method === 'POST') return fail(405, 'Method not allowed.', { Allow: 'GET, HEAD' })
      // The path is only looked up in this game's file list. It never becomes
      // part of a storage path.
      const file = release.files.get(path)
      const type = file && contentType(path)
      if (!type) return fail(404, 'Not found.')

      const { start, length } = file
      const etag = `"${start}-${length}"`
      const headers = {
        ...gameHeaders, 'Content-Type': type, 'Accept-Ranges': 'bytes', ETag: etag,
        'Cache-Control': release.project ? 'private, no-store' :
          type.startsWith('text/html') ? 'private, no-cache' : 'private, max-age=3600',
      }
      const known = request.headers.get('if-none-match')?.split(',').map(tag => tag.trim().replace(/^W\//, ''))
      if (known?.includes(etag) || known?.includes('*')) return new Response(null, { status: 304, headers })

      const conditional = request.headers.get('if-range')
      const range = request.method === 'GET' && (!conditional || conditional === etag)
        ? byteRange(request.headers.get('range'), length) : undefined
      if (range === null) return fail(416, 'Range not satisfiable.', { 'Content-Range': `bytes */${length}` })
      const first = range?.first ?? 0
      const size = range ? range.last - first + 1 : length
      headers['Content-Length'] = String(size)
      if (range) headers['Content-Range'] = `bytes ${first}-${range.last}/${length}`
      let body = null
      if (request.method === 'GET' && size) {
        try {
          await budget?.(deliveryRules(request, size))
          body = await openRange(store, id, release, start + first, size)
        } catch (error) {
          if (error instanceof Limited) return fail(429, error.message, { 'Retry-After': String(error.seconds) })
          // Storage can report an inconsistent byte range just after removal.
          // Suppress the error only if the publication really disappeared.
          if (page || await manifest(store, id, true)) throw error
        }
        if (!body) {
          manifests.delete(id)
          return fail(404, 'This game is not available. It may have been removed by its publisher.')
        }
      }
      if (live && path === 'index.html' && body && !range) {
        await recordPlay(store, release.project).catch(() => {})
      }
      return new Response(body, { status: range ? 206 : 200, headers })
    } catch (error) {
      log('Serving a game failed:', error?.name, error?.message)
      return fail(503, 'This game is temporarily unavailable. Please try again.')
    }
  }
}

// Anonymous links need no account lookup. All deliveries share transfer
// budgets. Managed releases additionally check the active ACL per file.
const handle = createPlay(async () => {
  const objects = await openObjects()
  if (!objects) return null
  let metadata
  const managed = async (method, ...args) => (await (metadata ??= hostingStore(objects)))[method](...args)
  return {
    ...objects,
    read: path => path.startsWith('releases/') ? objects.read(path) : managed('read', path),
    record: path => managed('record', path),
    save: (...args) => managed('save', ...args),
  }
}, { budget: consume })
export default { fetch: request => handle(request) }
