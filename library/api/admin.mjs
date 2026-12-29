import { adminRules, consume, Limited } from '../server/limits.mjs'
import { getUser } from '../server/auth.mjs'
import { isAdmin } from '../server/admin.mjs'
import { libraryHost, openStore, requestHost } from '../server/releases.mjs'
import { ProjectError } from '../server/projects.mjs'
import { decide, decisions, dismissReport, overview, takeOffline } from '../server/moderation.mjs'

const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
const reply = (body, status = 200, extra) => Response.json(body, { status, headers: { ...headers, ...extra } })
const fail = (status, error, code, fix) => reply({ error, code, fix }, status)

/** Every request checks the session and the server-only list again. */
export function createAdmin({ open = openStore, budget, emails, now = Date.now } = {}) {
  return async request => {
    // Published games are same-site with the library, so a cookie alone is not
    // enough. Writes require the library's exact origin.
    const write = request.method === 'POST'
    const origin = request.headers.get('origin'), site = request.headers.get('sec-fetch-site')
    if (requestHost(request) !== libraryHost || (site !== null && site !== 'same-origin') ||
        (origin === null ? write : origin !== 'https://' + libraryHost)) return fail(403, 'Open the OpenVR admin page.')
    if (!write && request.method !== 'GET') return reply({ error: 'Use GET or POST.' }, 405, { Allow: 'GET, POST' })
    // A terminal token never counts, whoever owns it.
    if (request.headers.has('authorization')) return fail(403, 'Sign in on the website to use the admin page.', 'not_admin')
    try {
      const store = await open()
      if (!store) return fail(503, 'The admin page is not available.')
      const user = await getUser(request, store)
      if (!user) return fail(401, 'Sign in to OpenVR.')
      if (!isAdmin(user, emails)) return fail(403, 'This account is not an OpenVR admin.', 'not_admin')
      await budget?.(adminRules(user))
      if (!write) return reply(await overview(store))
      if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return fail(415, 'Expected JSON.')
      const body = await request.text()
      if (body.length > 1024) return fail(413, 'Request too large.')
      let input
      try { input = JSON.parse(body) } catch { return fail(400, 'Invalid JSON.') }
      const { action, id, version, revision, report, category } = input ?? {}
      const by = { id: user.id, email: user.email }
      if (action === 'dismiss') await dismissReport(store, report, by, now)
      else if (action === 'offline') await takeOffline(store, id, by, now)
      else if (decisions.includes(action)) {
        if (['add', 'feature', 'official'].includes(action) && !Number.isSafeInteger(revision)) return fail(400, 'Reload the list and try again.')
        await decide(store, { id, action, version, revision, category }, by, now)
      } else return fail(400, 'Unknown admin action.')
      return reply(await overview(store))
    } catch (error) {
      if (error instanceof Limited) return error.response()
      if (error instanceof ProjectError) return fail(error.status, error.message, error.code, error.fix)
      return fail(503, 'The admin page is temporarily unavailable. Reload before trying again.')
    }
  }
}

export default { fetch: createAdmin({ budget: consume }) }
