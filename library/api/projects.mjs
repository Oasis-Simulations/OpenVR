import { getUser } from '../server/auth.mjs'
import { libraryHost, openStore, requestHost, ReleaseError } from '../server/releases.mjs'
import { ticket } from '../server/preview.mjs'
import { authorizedRecord, changeProject, createProject, myProjects, ProjectError, validAccount, versionURL } from '../server/projects.mjs'
import { ZipError, zipLimits } from '../server/zip.mjs'

const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
const ok = body => Response.json(body, { headers })
const fail = (status, error, extra) => Response.json({ error }, { status, headers: { ...headers, ...extra } })

async function read(request, max) {
  const tooLarge = new ProjectError(413, max === zipLimits.upload ? 'The ZIP file is larger than 4 MB.' : 'Request too large.')
  if (Number(request.headers.get('content-length')) > max) throw tooLarge
  const chunks = []
  let size = 0
  for await (const bytes of request.body ?? []) {
    size += bytes.length
    if (size > max) throw tooLarge
    chunks.push(bytes)
  }
  return Buffer.concat(chunks, size)
}

export function createProjects({ open = openStore, authenticate = getUser, secret = process.env.OPENVR_SESSION_KEY, now = Date.now } = {}) {
  let uploading = 0
  return async request => {
    const write = request.method === 'POST'
    const origin = request.headers.get('origin')
    const site = request.headers.get('sec-fetch-site')
    if (requestHost(request) !== libraryHost || ((write || origin !== null) && origin !== 'https://' + libraryHost) ||
        (site !== null && site !== 'same-origin')) return fail(403, 'Open your creator dashboard.')
    if (!write && request.method !== 'GET') return fail(405, 'Use GET or POST.', { Allow: 'GET, POST' })
    try {
      const store = await open()
      if (!store || !secret) return fail(503, 'Publishing is not available.')
      const user = await authenticate(request, store)
      if (!validAccount(user?.id)) return fail(401, 'Sign in to manage projects.')
      if (!write) return ok({ projects: await myProjects(store, user.id) })
      const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
      let input
      if (type === 'application/zip') {
        if (request.headers.get('x-openvr-rights') !== 'confirmed') return fail(403, 'Confirm that you have the right to publish this game.')
        const query = new URL(request.url).searchParams
        input = { action: 'upload', project: query.get('project'), revision: Number(query.get('revision')) }
      } else if (type === 'application/json') {
        const bytes = await read(request, 4096)
        try { input = JSON.parse(bytes.toString('utf8')) } catch { return fail(400, 'Invalid JSON.') }
        if (!input || typeof input.action !== 'string' || input.action === 'upload') return fail(400, 'Choose a project action.')
      } else return fail(415, 'Send JSON or a built ZIP.')

      let selected
      if (input.action === 'create') {
        selected = await createProject(store, user, input)
      } else {
        const record = await authorizedRecord(store, user, input)
        if (input.action === 'preview') {
          if (record.data.external || !record.data.versions.some(v => v.id === input.version)) return fail(404, 'Build not found.')
          return ok({ url: versionURL(input.version), token: ticket(secret, input.version, user, record.data.revision, now()) })
        }
        if (input.action === 'upload') {
          if (uploading >= 2) return fail(429, 'The uploader is busy. Try again shortly.')
          uploading++
          try { selected = await changeProject(store, user, record, input, await read(request, zipLimits.upload), now) }
          finally { uploading-- }
        } else selected = await changeProject(store, user, record, input)
      }
      // A list operation can lag the new pointer. Always include the exact
      // project just committed when returning a fresh dashboard to the editor.
      const others = (await myProjects(store, user.id)).filter(p => ![input.project, selected?.id].includes(p.id))
      return ok({ project: selected?.id ?? null, projects: selected ? [selected, ...others] : others })
    } catch (error) {
      if (error instanceof ProjectError) return fail(error.status, error.message)
      if (error instanceof ZipError || error instanceof ReleaseError) return fail(422, error.message)
      return fail(503, 'Projects are temporarily unavailable. Refresh before retrying.')
    }
  }
}

export default { fetch: createProjects() }
