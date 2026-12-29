import { libraryHost, openStore, requestHost } from '../server/releases.mjs'
import { consume, deliveryRules, Limited } from '../server/limits.mjs'
import { catalog, popular, projectRecord } from '../server/projects.mjs'

// Ranking reads a count for every homepage game, so each instance keeps it for
// a while. The page only shows ranked games that are in the fresh catalog.
const refresh = 5 * 60_000

export function createCatalog(open, { budget, now = Date.now } = {}) {
  let ranking, until = 0
  function ranked(store) {
    if (!ranking || now() >= until) {
      until = now() + refresh
      // The games still load if the counts cannot be read.
      ranking = popular(store).catch(() => { until = 0; return [] })
    }
    return ranking
  }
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
        // Authorize first. Older image records lack sizes. Charge those on
        // read, and reserve newer files before asking the object store.
        if (image.size) await budget?.(deliveryRules(request, image.size))
        const body = await store.read(image.path)
        if (!image.size && body?.length) await budget?.(deliveryRules(request, body.length))
        return new Response(body, { status: body ? 200 : 404, headers: {
          ...headers, 'Content-Type': image.type, 'Content-Security-Policy': "sandbox; default-src 'none'",
        } })
      }
      const scope = params.get('scope'), cursor = params.get('cursor') || undefined
      const page = await catalog(store, scope, cursor)
      if (!scope && !cursor) page.popular = await ranked(store)
      return Response.json(page, { headers })
    } catch (error) {
      if (error instanceof Limited) return error.response()
      return Response.json({ error: 'The catalog is temporarily unavailable.' }, { status: 503, headers })
    }
  }
}

export default { fetch: createCatalog(openStore, { budget: consume }) }
