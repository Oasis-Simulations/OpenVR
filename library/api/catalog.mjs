import { libraryHost, openStore, requestHost } from '../server/releases.mjs'
import { catalog, projectRecord } from '../server/projects.mjs'

export function createCatalog(open) {
  return async request => {
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
    if (requestHost(request) !== libraryHost) return new Response(null, { status: 404, headers })
    if (request.method !== 'GET') return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET' } })
    try {
      const store = await open()
      const params = new URL(request.url).searchParams
      if (params.has('media')) {
        const row = await projectRecord(store, params.get('media'))
        const image = row?.data.images?.[params.get('kind')]
        if (row?.data.visibility !== 'public' || !row.data.active || !image?.id || image.id !== params.get('v')) {
          return new Response(null, { status: 404, headers })
        }
        const body = await store.read(image.path)
        return new Response(body, { status: body ? 200 : 404, headers: {
          ...headers, 'Content-Type': image.type, 'Content-Security-Policy': "sandbox; default-src 'none'",
        } })
      }
      const page = await catalog(store, params.get('scope'), params.get('cursor') || undefined)
      return Response.json(page, { headers })
    } catch {
      return Response.json({ error: 'The catalog is temporarily unavailable.' }, { status: 503, headers })
    }
  }
}

export default { fetch: createCatalog(openStore) }
