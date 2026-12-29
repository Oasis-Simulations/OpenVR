import { newId, playHost, validId, saveBuild, removeBuild } from './releases.mjs'
import { limits, suggestions } from '../../cli/review.mjs'
import { removeArchivePart } from './archive.mjs'
import { publicHandle } from './auth.mjs'
import { advance, begin, checkSpace, conflict, inProgress, receive, recordLegacy, reject, resubmit, scanFiles, updateInfo } from './deployments.mjs'
import { achievements, activeJams, mediaURLs, saveMedia, statsKey } from './presentation.mjs'
export { ProjectError } from './deployments.mjs'
import { inspectZip, zipLimits } from './zip.mjs'

// One authoritative object per project. Every change, including an ACL
// change, uses the ETag of the same record that authorized the operation.
const path = id => 'projects/v1/records/' + id + '.json'
const account = id => 'projects/v1/accounts/' + id + '/'
const featured = 'projects/v1/featured/'
const directory = 'projects/v1/public/'
const slug = id => typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(id)
export const validAccount = id => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id)
export const member = (project, user) => validAccount(user) && (project.owner === user || project.members.includes(user))
export const available = (project, version) => project.active === version &&
  ['public', 'unlisted'].includes(project.visibility)
export const versionURL = id => 'https://' + id + '.' + playHost + '/'

export async function projectRecord(store, id) {
  if (!slug(id)) return null
  const result = await store.record(path(id))
  if (!result) return null
  if (!result.etag || result.data?.id !== id) throw new Error('Invalid project revision')
  return result.data.removed ? null : result
}

function titleText(value, size, label) {
  if (typeof value !== 'string' || !value.trim() || value.length > size || /[\x00-\x08\x0b-\x1f\x7f]/.test(value)) {
    reject(400, 'Enter ' + label + ' of up to ' + size + ' characters.')
  }
  return value.trim()
}
function details(input) {
  return {
    controls: '', players: '',
    ...suggestions({ controls: input.controls, players: input.players }),
    title: titleText(input.title, 80, 'a title'),
    genre: titleText(input.genre || 'Game', 32, 'a genre'),
    description: input.description ? titleText(input.description, 400, 'a description') : '',
  }
}

function editDetails(project, patch) {
  const next = { ...project, ...suggestions(patch) }
  for (const key of ['description', 'controls', 'players', 'genre']) {
    if (patch?.[key] === '') next[key] = ''
  }
  return details(next)
}

export function view(project) {
  const { id, title, genre, description, publisher, owner, members, visibility, revision, active, versions, external } = project
  return {
    id, title, genre, description, publisher, owner, members, visibility, revision, active, external: !!external,
    controls: project.controls || '', players: project.players || '', media: mediaURLs(project),
    achievements: project.achievements || [], related: project.related || [], jam: project.jam ?? null,
    deployments: (project.deployments || []).map(deployment => {
      const live = available(project, deployment.releaseId)
      return { ...deployment, ...(live ? { publishedUrl: versionURL(deployment.releaseId), stage: 'published' } : {}) }
    }),
    versions: versions.map(version => ({ ...version, url: external?.url ?? versionURL(version.id) })),
    url: active ? external?.url ?? versionURL(active) : null,
  }
}

// A stale index entry never grants access. The record is read fresh even for
// catalog entries. No private title or previous version is present in an index.
async function lookupPage(store, prefix, select, cursor) {
  const page = await store.scan(prefix, cursor)
  const results = []
  for (let start = 0; start < page.keys.length; start += 10) {
    const records = await Promise.all(page.keys.slice(start, start + 10).map(id => projectRecord(store, id)))
    for (const record of records) {
      const item = record && select(record.data)
      if (item) results.push(item)
    }
  }
  return { results, cursor: page.cursor }
}

async function lookupAll(store, prefix, select) {
  const results = []
  let cursor
  do {
    const page = await lookupPage(store, prefix, select, cursor)
    cursor = page.cursor
    results.push(...page.results)
  } while (cursor)
  return results
}

export function myProjects(store, id) {
  if (!validAccount(id)) reject(401, 'Sign in to manage projects.')
  return lookupAll(store, account(id), project => member(project, id) && view(project))
}

function publicItem(project) {
  const { id, title, genre, description, publisher, visibility, active, external } = project
  if (visibility !== 'public' || !active || !project.versions.some(version => version.id === active)) return
  const current = project.versions.find(v => v.id === active)
  const links = external || { url: versionURL(active), webxr: current.webxr ?? true, ...mediaURLs(project) }
  const extra = {}
  for (const key of ['controls', 'players', 'jam', 'achievements']) if (project[key]?.length) extra[key] = project[key]
  return { id, title, genre, description, publisher, ...extra, ...links }
}
async function display(store, records) {
  const handles = new Map(), related = new Map()
  return Promise.all(records.map(async p => {
    const item = publicItem(p)
    if (!p.external && p.owner) {
      if (!handles.has(p.owner)) handles.set(p.owner, publicHandle(store, p.owner))
      const handle = await handles.get(p.owner)
      if (handle) item.publisher = handle
    }
    if (p.related?.length) {
      const references = await Promise.all(p.related.map(id => {
        if (!related.has(id)) related.set(id, projectRecord(store, id))
        return related.get(id)
      }))
      item.related = references.filter(row => row && publicItem(row.data)).map(row => row.data.id)
    }
    return item
  }))
}
export async function publicGames(store, owner) {
  if (!validAccount(owner)) return []
  const records = await lookupAll(store, account(owner), p => p.owner === owner && publicItem(p) && p)
  return display(store, records)
}
export async function catalog(store, scope = 'all', cursor) {
  const picks = scope === 'public' || cursor ? [] :
    await lookupAll(store, featured, p => p.featured === p.active && publicItem(p) && p)
  if (scope === 'featured') return { games: await display(store, picks) }
  const page = await lookupPage(store, directory, p => (scope === 'public' || p.featured !== p.active) && publicItem(p) && p, cursor)
  return { games: await display(store, [...picks, ...page.results]), cursor: page.cursor }
}

// Listing an account's pointers alone is not a quota lock. A short
// reservation guards the gap between project allocation and index listing,
// with a single ETag check for simultaneous creates. Old reservations are
// reconciled against authoritative records, including deletion tombstones.
async function reserveSlot(store, owner, id) {
  const key = 'projects/v1/quotas/' + owner + '.json'
  const revision = await store.record(key)
  const known = new Set((await myProjects(store, owner)).filter(p => p.owner === owner).map(p => p.id))
  const reserved = revision?.data.reserved || []
  const missing = reserved.filter(r => !known.has(r.id))
  const records = await Promise.all(missing.map(r => store.record(path(r.id))))
  const now = Date.now()
  for (const [i, row] of records.entries()) {
    if (row ? !row.data.removed && row.data.owner === owner : missing[i].until > now) known.add(missing[i].id)
  }
  if (known.size >= limits.projects) {
    reject(409, 'Remove a project before adding another. You can own 12 projects.', 'project_limit')
  }
  const slots = [...known].map(value => ({ id: value, until: reserved.find(r => r.id === value)?.until || 0 }))
  slots.push({ id, until: now + 10 * 60_000 })
  try {
    if (!await store.save(key, { reserved: slots }, revision?.etag)) conflict()
  } catch (error) {
    // A concurrent first writer may already own the initially empty object.
    if (!revision && await store.record(key)) conflict()
    throw error
  }
}

export async function createProject(store, user, input) {
  if (!validAccount(user.id)) reject(401, 'Sign in to manage projects.')
  const project = {
    ...details(input), id: newId(), owner: user.id, publisher: titleText(user.handle || user.name, 80, 'a publisher'),
    members: [], revision: 1, visibility: 'private', active: null, versions: [],
  }
  await reserveSlot(store, user.id, project.id)
  await store.point(account(user.id) + project.id)
  if (!await store.save(path(project.id), project)) conflict()
  return view(project)
}

export async function authorizedRecord(store, user, input) {
  const record = await projectRecord(store, input.project)
  if (!record || !member(record.data, user.id)) reject(404, 'Project not found.')
  if (!['begin','part','advance','read'].includes(input.action) && record.data.revision !== input.revision) conflict()
  return record
}

function staticFiles(bytes) {
  const files = Object.create(null)
  inspectZip(bytes, zipLimits, (name, data) => {
    if (/^__MACOSX\//.test(name) || /(^|\/)\.DS_Store$/.test(name)) return
    if (Object.hasOwn(files, name)) reject(422, 'The ZIP contains a duplicate file.')
    if (/\.(map|tsx?|jsx|ya?ml|env)$/i.test(name) || /(^|\/)(?:package(?:-lock)?\.json|node_modules\/|\.git\/)/i.test(name)) {
      reject(422, 'Upload only the built game files. Remove source files, maps and package metadata.')
    }
    files[name] = data
  })
  return files
}

// Never delete a build during an uncertain commit. Withdrawal takes effect at
// the CAS. A failed cleanup cannot restore a removed build's access.
async function cleanup(store, ids) {
  for (const id of ids) {
    try { await removeBuild(store, id) }
    catch { console.error('Retired game needs storage cleanup:', id) }
  }
}

export async function changeProject(store, user, record, input, bytes, now = Date.now) {
  const project = structuredClone(record.data)
  const { action, version, visibility, member: person } = input
  const own = project.owner === user.id
  const { id, members, versions } = project
  const retire = []
  let created, image
  const prune = []
  if (user.scope === 'deploy' && !['begin','part','advance','upload','submit','discard'].includes(action)) {
    reject(403, 'This authorization only allows deployments.', 'deploy_only', 'Use the dashboard to approve changes or authorize a full-access terminal.')
  }
  if (['grant', 'revoke', 'delete', 'remove'].includes(action) && !own) reject(403, 'Only the owner can do that.')
  if (project.external && !['delete', 'grant', 'revoke'].includes(action)) {
    reject(403, 'Manage this separate deployment on its own host.')
  }

  switch (action) {
    case 'begin':
      created = await begin(store, project, user, input, now)
      if (!created) return view(project)
      break
    case 'part':
      if (!await receive(store, project, user, input, bytes)) return view(project)
      break
    case 'advance':
      if (!await advance(store, project, user, input)) return view(project)
      break
    case 'discard': {
      const item = inProgress(project, user, input)
      if (project.upload?.deployment !== item.id || item.review !== 'pending' ||
          (user.scope === 'deploy' && project.upload.author !== user.id)) reject(409, 'Only an incomplete upload can be discarded.')
      retire.push(item.releaseId)
      project.versions = versions.filter(v => v.id !== item.releaseId)
      project.deployments = project.deployments.filter(d => d.id !== item.id)
      delete project.upload
      break
    }
    case 'submit': await resubmit(store, project, version); break
    case 'upload': {
      if (!bytes) reject(400, 'Choose a ZIP file.')
      if (project.upload) reject(409, 'Complete the current upload before sending another build.')
      const files = staticFiles(bytes)
      const report = scanFiles(files)
      if (!report.valid) reject(422, report.findings[0].message, 'failed_review', report.findings[0].fix)
      checkSpace(project, Object.values(files).reduce((n, data) => n + data.length, 0))
      created = await saveBuild(store, files, id)
      recordLegacy(project, created, report, now)
      break
    }
    case 'details': {
      const metadata = editDetails(project, input.details)
      Object.assign(project, metadata)
      break
    }
    case 'notes': {
      const release = versions.find(v => v.id === version)
      if (!release) reject(404, 'Build not found.')
      release.update = updateInfo(input.update, release.update)
      const deployment = project.deployments?.find(d => d.releaseId === version)
      if (deployment) deployment.update = release.update
      break
    }
    case 'media': {
      const previous = project.images?.[input.kind]?.path
      image = await saveMedia(store, project, input)
      if (previous) prune.push(previous)
      break
    }
    case 'achievements': project.achievements = achievements(input.achievements); break
    case 'related': {
      const ids = input.related
      if (!Array.isArray(ids) || ids.length > 8 || new Set(ids).size !== ids.length || ids.includes(id)) {
        reject(400, 'Provide up to eight distinct related games.')
      }
      for (const value of ids) {
        const row = await projectRecord(store, value)
        if (!row || !publicItem(row.data)) reject(400, 'Choose published public games for related titles.')
      }
      project.related = ids
      break
    }
    case 'unpublish': {
      if (!project.active || project.visibility === 'private') reject(409, 'This game is already private.')
      project.restore = { version: project.active, visibility: project.visibility }
      project.visibility = 'private'
      break
    }
    case 'restore':
    case 'listing':
    case 'rollback':
    case 'publish': {
      if (action === 'restore' && !project.restore) reject(409, 'There is no unpublished listing to restore.')
      const selected = action === 'restore' ? project.restore.version : action === 'listing' ? project.active : version
      const release = versions.find(v => v.id === selected)
      if (!release) reject(404, 'Build not found.')
      // No managed build with a failed or pending review may become public.
      // Pre-review V2 releases already went through the older ZIP checks.
      if (release.review && release.review !== 'passed') {
        reject(409, 'This release has not passed review.', 'needs_review', 'Complete review or fix findings and upload another release.')
      }
      const target = action === 'restore' ? project.restore.visibility :
        action === 'rollback' && !visibility ? project.visibility : visibility
      if (!['public', 'unlisted', 'private'].includes(target)) reject(400, 'Choose a visibility.')
      if (action === 'publish' && input.details) {
        Object.assign(project, editDetails(project, input.details))
      }
      if (action === 'publish' && input.jam !== undefined) {
        if (input.jam && (target !== 'public' || !activeJams(now).some(j => j.id === input.jam))) {
          reject(400, 'Select an open event and public visibility, or publish without an event.')
        }
        project.jam = input.jam || null
      }
      if (target === 'public' && project.visibility !== 'public') await store.point(directory + id)
      project.visibility = target
      project.active = selected
      delete project.restore
      break
    }
    case 'remove': {
      if (!versions.some(v => v.id === version)) reject(404, 'Build not found.')
      const item = project.deployments?.find(d => d.releaseId === version)
      if (item && project.upload?.deployment === item.id) delete project.upload
      if (project.restore?.version === version) delete project.restore
      project.deployments = (project.deployments || []).filter(d => d.releaseId !== version)
      project.versions = versions.filter(v => v.id !== version)
      if (version === project.active) {
        project.visibility = 'private'
        project.active = null
      }
      retire.push(version)
      break
    }
    case 'grant':
    case 'revoke': {
      if (!validAccount(person) || person === project.owner) reject(400, 'Enter another creator’s account ID.')
      if (action === 'grant') {
        if (members.length >= 20) reject(409, 'A project can have 20 collaborators.')
        if (members.includes(person)) reject(409, 'This creator is already on the team.')
        await store.point(account(person) + id)
        members.push(person)
      } else {
        if (!members.includes(person)) reject(404, 'This creator is not on the team.')
        project.members = members.filter(item => item !== person)
      }
      break
    }
    case 'delete':
      if (!project.external) {
        retire.push(...new Set([...versions.map(v => v.id), ...(project.deployments || []).map(d => d.releaseId)]))
        prune.push(...Object.values(project.images || {}).map(i => i.path), statsKey(id))
      }
      break
    default: reject(400, 'Unknown project action.')
  }

  // The ACL and metadata revision stays stable during a streaming upload.
  // Every single state transition still compares the authoritative ETag.
  if (!['part', 'advance'].includes(action)) project.revision++
  const removing = action === 'delete'
  const next = removing ? { id, removed: true, revision: project.revision } : project
  let committed
  try { committed = await store.save(path(id), next, record.etag) }
  catch (error) {
    // The database aborts these writes before linking a new manifest. Other
    // errors may indicate a lost reply after commit and must not delete it.
    if (!['OV001','OV002'].includes(error.code)) throw error
    if (created) await cleanup(store, [created.id])
    if (error.code === 'OV001')
      reject(413, 'The owner’s 12 GiB storage allowance is full.', 'owner_storage', 'Remove an older release or reduce the export, then retry.')
    reject(503, 'OpenVR is at its storage limit.', 'storage_full', 'Keep the local build and try again later.')
  }
  if (!committed) {
    if (created) await cleanup(store, [created.id])
    if (action === 'part' && input.archive) {
      // A discard can remove the manifest before a concurrent part finishes
      // writing. Only remove that late part when its deployment is gone.
      const current = await projectRecord(store, id)
      if (!current?.data.deployments?.some(d => d.id === input.deployment)) {
        const item = project.deployments.find(d => d.id === input.deployment)
        await removeArchivePart(store, item.releaseId, input.part)
      }
    }
    if (image) await store.remove(image).catch(() => {})
    conflict()
  }
  await cleanup(store, retire)
  await Promise.allSettled(prune.map(key => store.remove(key)))
  if (removing) {
    await Promise.allSettled([account(project.owner), ...members.map(account), featured, directory].map(prefix => store.remove(prefix + id)))
  }
  return removing ? null : view(project)
}

// This entry point is only called by the operator's offline script. An account
// can never self-feature or supply an arbitrary embed URL via the HTTP API.
export async function curate(store, input, now = Date.now) {
  const { id } = input
  if (!slug(id)) reject(400, 'Use a lowercase project slug.')
  const current = await store.record(path(id))
  if (current && (!current.etag || current.data.id !== id || current.data.removed)) conflict()
  if (input.action === 'unfeature') {
    if (!current) reject(404, 'Project not found.')
    const project = current.data
    project.featured = null
    project.revision++
    // The external host still serves its URL. Keep it out of both feeds.
    if (project.external) project.visibility = 'unlisted'
    if (!await store.save(path(id), project, current.etag)) conflict()
    return
  }
  if (input.action !== undefined) reject(400, 'Unknown curation action.')
  if (current && !current.data.external) {
    const project = current.data
    if (!validId(project.active) || project.active !== input.version || project.visibility !== 'public') {
      reject(409, 'Specify the current public version to feature it.')
    }
    project.featured = project.active
    project.revision++
    await store.point(featured + id)
    if (!await store.save(path(id), project, current.etag)) conflict()
    return
  }
  const url = new URL(input.url)
  if (url.protocol !== 'https:' || url.username || url.password) reject(400, 'Expected an HTTPS game origin.')
  const external = { url: url.href }
  for (const key of ['preview', 'cover']) {
    if (!input[key]) continue
    const resource = new URL(input[key], url)
    if (resource.protocol !== 'https:' || resource.username || resource.password) reject(400, 'Use HTTPS resources without credentials.')
    if (key === 'cover' && resource.origin !== url.origin) reject(400, 'Serve the cover from the game origin.')
    external[key] = resource.href
  }
  const owner = input.owner ?? current?.data.owner ?? null
  if (owner !== null && !validAccount(owner)) reject(400, 'Invalid owner ID.')
  if (current?.data.owner && current.data.owner !== owner) reject(409, 'Owner already assigned.')
  const active = newId()
  const project = {
    id, ...details(input), publisher: titleText(input.publisher, 80, 'a publisher'), owner, external,
    revision: (current?.data.revision ?? 0) + 1, visibility: 'public', active, featured: active,
    members: current?.data.members ?? [], versions: [{ id: active, createdAt: new Date(now()).toISOString(), bytes: 0 }],
  }
  await Promise.all([featured, directory, ...(owner ? [account(owner)] : [])].map(prefix => store.point(prefix + id)))
  if (!await store.save(path(id), project, current?.etag)) conflict()
}
