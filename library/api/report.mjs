import { consume, Limited, reportRules } from '../server/limits.mjs'
import { libraryHost, openStore, requestHost } from '../server/releases.mjs'
import { ProjectError } from '../server/projects.mjs'
import { parseReport, saveReport } from '../server/moderation.mjs'

const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
const reply = (body, status = 200, extra) => Response.json(body, { status, headers: { ...headers, ...extra } })

/** Anyone can send a report. No handler returns stored reports. */
export function createReport(open, { budget, now = Date.now } = {}) {
  return async request => {
    // Published games are same-site with the library, so require its exact origin.
    const site = request.headers.get('sec-fetch-site')
    if (requestHost(request) !== libraryHost || request.headers.get('origin') !== 'https://' + libraryHost ||
        (site !== null && site !== 'same-origin')) return reply({ error: 'Open the game library to report a game.' }, 403)
    if (request.method !== 'POST') return reply({ error: 'Use POST.' }, 405, { Allow: 'POST' })
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return reply({ error: 'Expected JSON.' }, 415)
    }
    try {
      const chunks = []
      let size = 0
      for await (const chunk of request.body ?? []) {
        if ((size += chunk.length) > 8192) return reply({ error: 'Request too large.' }, 413)
        chunks.push(chunk)
      }
      let input
      try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { return reply({ error: 'Invalid JSON.' }, 400) }
      const report = parseReport(input)
      await budget?.(reportRules(request, report.game))
      const store = await open()
      if (!store) return reply({ error: 'Reports are not available.' }, 503)
      await saveReport(store, report, now)
      return reply({ ok: true }, 201)
    } catch (error) {
      if (error instanceof Limited) return error.response()
      if (error instanceof ProjectError) return reply({ error: error.message }, error.status)
      return reply({ error: 'Your report could not be sent. Try again later.' }, 503)
    }
  }
}

export default { fetch: createReport(openStore, { budget: consume }) }
