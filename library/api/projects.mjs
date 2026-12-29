import { consume, deliveryRules, Limited, nameRules, projectRules } from '../server/limits.mjs'
import { BuildError, limits } from '../../cli/review.mjs'
import { allows } from '../../cli/scopes.mjs'
import { getUser } from '../server/auth.mjs'
import { libraryHost, openRange, openStore, readManifest, requestHost, ReleaseError } from '../server/releases.mjs'
import { ticket } from '../server/preview.mjs'
import { authorizedRecord, changeProject, createProject, myProjects, ProjectError, validAccount, versionURL } from '../server/projects.mjs'
import { checkName, suggestName, nameURL } from '../server/names.mjs'
import { activeJams, stats } from '../server/presentation.mjs'
import { ZipError, zipLimits } from '../server/zip.mjs'

const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
const ok = body => Response.json(body, { headers })
const fixes = {
  400: 'Check the request and try again.', 401: 'Sign in to OpenVR and claim a handle.',
  403: 'Check the authorized account, game and permission scope.', 404: 'Check the game, deployment or release ID.',
  409: 'Refresh your games and confirm the current project before retrying.',
  413: 'Check the current limits and reduce the export.', 422: 'Fix the export and upload a new build.',
}
const fail = (status, error, code, fix, extra) => Response.json({
  error, code: code || 'http_' + status, fix: fix || fixes[status] || 'Check the project status and try again.',
}, { status, headers: { ...headers, ...extra } })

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

function dashboard(projects, user, now) {
  const owned = projects.filter(p => p.owner === user.id)
  let usedBytes = 0
  for (const game of owned) {
    usedBytes += game.versions.reduce((n, v) => n + v.bytes, 0)
    for (const d of game.deployments) if (['uploading','checking'].includes(d.stage)) usedBytes += d.total
  }
  return { projects, limits: { ...limits, usedProjects: owned.length, usedBytes }, jams: activeJams(now) }
}

async function readProject(store, user, query, request, budget) {
  if (user.scope !== 'full' && (query.has('files') || query.has('file'))) {
    return fail(403, 'This terminal cannot download private game files.', user.scope + '_only')
  }
  const { data: project } = await authorizedRecord(store, user, { action: 'read', project: query.get('project') })
  if (query.has('stats')) return ok({ stats: await stats(store, project) })
  const version = query.get('version') || project.versions.find(v => !v.review || v.review === 'passed')?.id
  if (project.external || !project.versions.some(v => v.id === version)) return fail(404, 'Build not found.')
  const manifest = await readManifest(store, version)
  if (manifest?.project !== project.id) return fail(404, 'Build not found.')
  if (query.has('files')) return ok({ files: Array.from(manifest.files, ([path, file]) => ({ path, size: file.length })) })
  const file = manifest.files.get(query.get('file'))
  if (!file) return fail(404, 'File not found.')
  if (file.length) await budget?.(deliveryRules(request, file.length))
  const body = await openRange(store, version, manifest, file.start, file.length)
  if (!body) return fail(404, 'File not found.')
  // Downloads on the account host must never execute untrusted game content.
  return new Response(body, { headers: { ...headers, 'Content-Type': 'application/octet-stream',
    'Content-Disposition': 'attachment', 'Content-Length': String(file.length),
    'Cross-Origin-Resource-Policy': 'same-origin', 'Content-Security-Policy': "sandbox; default-src 'none'" } })
}

// Answers for one creator who is choosing a link. Links are public anyway, so
// "taken" gives nothing away beyond the fact that a name is unavailable.
async function readName(store, user, query, request, budget) {
  if (!allows(user.scope, 'publish')) return fail(403, 'This terminal can only upload.', 'deploy_only')
  await budget?.(nameRules(request, user))
  const id = query.get('project')
  const project = id ? (await authorizedRecord(store, user, { action: 'read', project: id })).data : { owner: user.id }
  const title = query.get('title')?.slice(0, 80) || project.title || ''
  if (query.has('link')) return ok({ link: await checkName(store, project, query.get('link').slice(0, 100), title) })
  const name = await suggestName(store, project, title)
  return ok({ link: { name, available: true, url: nameURL(name), message: 'Available', suggestion: null } })
}

async function parseInput(request, query) {
  const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  const project = query.get('project')
  let input
  if (type === 'application/zip') input = { action: 'upload', project, revision: Number(query.get('revision')) }
  else if (type === 'application/octet-stream' && /^\d+$/.test(query.get('part'))) {
    if (query.has('archive') && query.get('archive') !== '1') throw new ProjectError(400, 'Invalid ZIP part parameter.')
    input = { action: 'part', project, deployment: query.get('deployment'), part: Number(query.get('part')),
      archive: query.get('archive') === '1' }
  } else if (type === 'application/json') {
    const bytes = await read(request, 4_300_000)
    try { input = JSON.parse(bytes.toString('utf8')) } catch { throw new ProjectError(400, 'Invalid JSON.') }
    if (!input || typeof input.action !== 'string' || ['upload','part','read'].includes(input.action)) throw new ProjectError(400, 'Choose a project action.')
    if (bytes.length > (input.action === 'create' ? 4096 : 64 * 1024) && !['begin','media'].includes(input.action)) {
      throw new ProjectError(413, 'Request too large.')
    }
  } else throw new ProjectError(415, 'Send JSON, an upload part or a built ZIP.')
  if (['upload','begin','part'].includes(input.action) && request.headers.get('x-openvr-rights') !== 'confirmed') {
    throw new ProjectError(403, 'Confirm that you have the right to upload this game.', 'rights_required')
  }
  return input
}

export function createProjects({ open = openStore, budget, authenticate = getUser, secret = process.env.OPENVR_SESSION_KEY, now = Date.now } = {}) {
  let uploading = 0
  return async request => {
    const write = request.method === 'POST'
    const origin = request.headers.get('origin')
    const site = request.headers.get('sec-fetch-site')
    const bearer = request.headers.has('authorization')
    if (requestHost(request) !== libraryHost || (origin !== null && origin !== 'https://' + libraryHost) ||
        (write && !origin && !bearer) || (site !== null && site !== 'same-origin')) return fail(403, 'Open your creator dashboard.')
    if (!write && request.method !== 'GET') return fail(405, 'Use GET or POST.', null, null, { Allow: 'GET, POST' })
    try {
      const store = await open()
      if (!store || !secret) return fail(503, 'Publishing is not available.')
      const user = await authenticate(request, store)
      if (!validAccount(user?.id) || bearer !== Boolean(user.terminal)) return fail(401, 'Sign in to manage projects.')
      if (bearer && !allows(user.scope, 'create')) return fail(403, 'Missing terminal permission.')
      const query = new URL(request.url).searchParams
      if (!write) {
        if (query.has('link') || query.has('title')) return await readName(store, user, query, request, budget)
        if (['stats','files','file'].some(name => query.has(name))) return await readProject(store, user, query, request, budget)
        const projects = await myProjects(store, user.id)
        const data = dashboard(projects, user, now)
        if (query.has('deployment')) {
          const id = query.get('deployment')
          const project = projects.find(p => p.deployments.some(d => d.id === id))
          if (!project) return fail(404, 'Deployment not found.')
          data.project = project.id
          data.deployment = project.deployments.find(d => d.id === id)
        }
        return ok(data)
      }
      const input = await parseInput(request, query)
      const intended = request.headers.get('x-openvr-account') || input.account
      if (intended && intended !== user.id) return fail(409, 'Your signed-in account changed.', 'account_changed', 'Reopen Your games and check the account and destination.')
      let selected
      if (input.action === 'create') {
        await budget?.(projectRules(request, user, input))
        selected = await createProject(store, user, input)
      } else {
        const record = await authorizedRecord(store, user, input)
        const charge = bytes => budget?.(projectRules(request, user, input, record.data.owner, bytes))
        if (input.action === 'media' && typeof input.image === 'string') {
          // Count the encoded payload, including rejected image attempts.
          await charge(Buffer.byteLength(input.image))
        } else if (!['part','upload'].includes(input.action)) await charge()
        if (input.action === 'preview') {
          if (bearer) return fail(403, 'Open the private preview link and sign in on the website.')
          if (record.data.external || !record.data.versions.some(v => v.id === input.version)) return fail(404, 'Build not found.')
          return ok({ url: versionURL(input.version), token: ticket(secret, input.version, user, record.data.revision, now()) })
        }
        if (input.action === 'upload') {
          if (uploading >= 2) return fail(429, 'The uploader is busy. Try again shortly.')
          uploading++
          try {
            const bytes = await read(request, zipLimits.upload)
            await charge(bytes.length)
            selected = await changeProject(store, user, record, input, bytes, now)
          }
          finally { uploading-- }
        } else {
          const bytes = input.action === 'part' ? await read(request, limits.chunk) : undefined
          if (bytes) await charge(bytes.length)
          selected = await changeProject(store, user, record, input, bytes, now)
        }
      }
      const deployment = selected?.deployments.find(d => input.deployment ? d.id === input.deployment :
        input.version ? d.releaseId === input.version : ['upload', 'begin'].includes(input.action))
      if (input.action === 'part') return ok({ deployment })
      // Index writes may lag. Always return the exact project just committed.
      const others = (await myProjects(store, user.id)).filter(p => ![input.project, selected?.id].includes(p.id))
      const data = dashboard(selected ? [selected, ...others] : others, user, now)
      return ok({ project: selected?.id ?? null, ...data, deployment })
    } catch (error) {
      if (error instanceof Limited) return error.response()
      if (error instanceof ProjectError) return fail(error.status, error.message, error.code, error.fix)
      if (error instanceof BuildError) return fail(422, error.message, error.code, error.fix)
      if (error instanceof ZipError || error instanceof ReleaseError) return fail(422, error.message)
      return fail(503, 'Projects are temporarily unavailable. Refresh before retrying.')
    }
  }
}

export default { fetch: createProjects({ budget: consume }) }
