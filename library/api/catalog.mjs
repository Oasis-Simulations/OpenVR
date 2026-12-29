import { libraryHost, openStore, requestHost } from '../server/releases.mjs'
import { catalog } from '../server/projects.mjs'

export function createCatalog(open) {
  return async request => {
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
    if (requestHost(request) !== libraryHost) return new Response(null, { status: 404, headers })
    if (request.method !== 'GET') return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET' } })
    try {
      const store = await open()
      const params = new URL(request.url).searchParams
      const page = await catalog(store, params.get('scope') === 'public', params.get('cursor') || undefined)
      return Response.json(page, { headers })
    } catch {
      return Response.json({ error: 'The catalog is temporarily unavailable.' }, { status: 503, headers })
    }
  }
}

export default { fetch: createCatalog(openStore) }
