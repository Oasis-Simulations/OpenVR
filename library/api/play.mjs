import { contentType, gameId, openRange, openObjects, readManifest, releaseId, requestHost } from '../server/releases.mjs'
import { consume, deliveryRules, Limited } from '../server/limits.mjs'
import { hostingStore } from '../server/metadata.mjs'
import { recordPlay } from '../server/presentation.mjs'
import { acceptsTicket, checkAccess, pin, readPin } from '../server/preview.mjs'
import { hostName, nameHolder } from '../server/names.mjs'
import { address, available, projectRecord } from '../server/projects.mjs'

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

const missing = () => fail(404, 'This game is not available. It may have been removed by its publisher.')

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

  // Which game last answered to a name. The project's own record confirms it on
  // every request, so an outdated entry only costs a second lookup.
  const holders = new Map()
  async function named(store, name) {
    const known = holders.get(name)
    const cached = known && (await projectRecord(store, known))?.data
    if (cached?.link === name) return cached
    const id = await nameHolder(store, name)
    const project = id && (await projectRecord(store, id))?.data
    holders.delete(name)
    if (project?.link === name) {
      if (holders.size >= 500) holders.delete(holders.keys().next().value)
      holders.set(name, id)
    }
    return project
  }
  const forward = (request, project) => {
    const { pathname, search } = new URL(request.url)
    return new Response(null, { status: 302, headers: {
      ...gameHeaders, Location: address(project) + pathname.slice(1) + search, 'Cache-Control': 'private, no-store',
    } })
  }

  return async function handlePlay(request) {
    const host = requestHost(request), name = hostName(host), old = gameId(host)
    let id = releaseId(host), game = name || old
    if (!game && !id) return fail(404, 'Not found.')
    if (request.method !== 'GET' && request.method !== 'HEAD' && (game || !acceptsTicket(request))) {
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
      let release, pinCookie, live = false
      if (game) {
        // The address of a game. Read its record for every file, so a private
        // or withdrawn game closes at once and an update opens at once.
        const project = name ? await named(store, name) : (await projectRecord(store, old))?.data
        const playable = version => version && [undefined, 'passed'].includes(version.review)
        const current = project && !project.external && available(project, project.active) &&
          project.versions.find(version => version.id === project.active)
        if (!playable(current)) return missing()
        // An earlier name, or the address from before the game had one.
        if (address(project) !== 'https://' + host + '/') return forward(request, project)
        game = project.id
        // Opening a page always gets the current release. Its other files come
        // from the release that page came from, while that release exists.
        const destination = request.headers.get('sec-fetch-dest')
        live = destination ? destination === 'document' : page
        const kept = !live && readPin(request, secret, game, now())
        for (const version of [kept && project.versions.find(version => version.id === kept), current]) {
          if (!playable(version)) continue
          id = version.id
          release = await manifest(store, id, page)
          if (release?.project === game) break
          release = null
        }
        if (!release) return missing()
        if (live && page) pinCookie = pin(secret, game, id, now())
      } else {
        release = await manifest(store, id, page)
        if (!release) return missing()
        if (release.project) {
          // Only the immutable pack layout is cached. Re-check the current ACL
          // for every file before looking up a path, range or conditional GET.
          const project = (await projectRecord(store, release.project))?.data
          const access = await checkAccess(store, request, project, id, secret, now())
          if (!access) {
            // Before games had their own address, each release was shared by its
            // host. Send those links on while the game is open. Never reveal
            // that an unpublished build belongs to a game.
            const version = project?.versions.find(version => version.id === id)
            if (request.method === 'POST' || project?.external || !version || !available(project, project.active) ||
                !(version.shared || project.active === id)) return missing()
            return forward(request, project)
          }
          if (request.method === 'POST') {
            return new Response(null, { status: 303, headers: {
              ...gameHeaders, 'Set-Cookie': access, Location: '/', 'Cache-Control': 'private, no-store',
            } })
          }
        } else if (request.method === 'POST') return fail(405, 'Method not allowed.', { Allow: 'GET, HEAD' })
      }
      // The path is only looked up in this game's file list. It never becomes
      // part of a storage path.
      const file = release.files.get(path)
      const type = file && contentType(path)
      if (!type) return fail(404, 'Not found.')

      const { start, length } = file
      // One address serves many releases, and two of them can place different
      // files at the same offset.
      const etag = `"${id}-${start}-${length}"`
      const headers = {
        ...gameHeaders, 'Content-Type': type, 'Accept-Ranges': 'bytes', ETag: etag,
        'Cache-Control': release.project ? 'private, no-store' :
          type.startsWith('text/html') ? 'private, no-cache' : 'private, max-age=3600',
        ...(pinCookie && { 'Set-Cookie': pinCookie }),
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
          return missing()
        }
      }
      if (live && path === 'index.html' && body && !range) {
        await recordPlay(store, game).catch(() => {})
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
