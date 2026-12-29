import { newId, playHost, validId, saveBuild, removeBuild } from './releases.mjs'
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

export class ProjectError extends Error {
  constructor(status, message) { super(message); this.status = status }
}
function reject(status, message) { throw new ProjectError(status, message) }
const conflict = () => reject(409, 'This project has changed. Refresh your projects and try again.')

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
    title: titleText(input.title, 80, 'a title'),
    genre: titleText(input.genre || 'WebXR', 32, 'a genre'),
    description: input.description ? titleText(input.description, 400, 'a description') : '',
  }
}

function view(project) {
  const { id, title, genre, description, publisher, owner, members, visibility, revision, active, versions, external } = project
  return {
    id, title, genre, description, publisher, owner, members, visibility, revision, active, external: !!external,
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

export async function catalog(store, community = false, cursor) {
  const select = project => {
    const { id, title, genre, description, publisher, visibility, active, external } = project
    if (visibility !== 'public' || !active || !project.versions.some(version => version.id === active)) return
    if (!community && project.featured !== active) return
    const links = external || { url: versionURL(active) }
    return { id, title, genre, description, publisher, ...links }
  }
  if (!community) return { games: await lookupAll(store, featured, select) }
  const page = await lookupPage(store, directory, select, cursor)
  return { games: page.results, cursor: page.cursor }
}

export async function createProject(store, user, input) {
  if (!validAccount(user.id)) reject(401, 'Sign in to manage projects.')
  const project = {
    ...details(input), id: newId(), owner: user.id, publisher: titleText(user.name, 80, 'a publisher'),
    members: [], revision: 1, visibility: 'private', active: null, versions: [],
  }
  if ((await myProjects(store, user.id)).filter(row => row.owner === user.id).length >= 12) {
    reject(409, 'Remove a project before adding another. You can own 12 projects.')
  }
  await store.point(account(user.id) + project.id)
  if (!await store.save(path(project.id), project)) conflict()
  return view(project)
}

export async function authorizedRecord(store, user, input) {
  const record = await projectRecord(store, input.project)
  if (!record || !member(record.data, user.id)) reject(404, 'Project not found.')
  if (record.data.revision !== input.revision) conflict()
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
  let created
  if (['grant', 'revoke', 'delete', 'remove'].includes(action) && !own) reject(403, 'Only the owner can do that.')
  if (project.external && !['delete', 'grant', 'revoke'].includes(action)) {
    reject(403, 'Manage this separate deployment on its own host.')
  }

  switch (action) {
    case 'upload': {
      if (!bytes) reject(400, 'Choose a ZIP file.')
      if (versions.length >= 12) reject(409, 'Remove an older version before uploading another. The limit is 12.')
      const files = staticFiles(bytes)
      const total = versions.reduce((n, v) => n + v.bytes, 0) + Object.values(files).reduce((n, data) => n + data.length, 0)
      if (total > 96 * 1024 * 1024) reject(413, 'Your builds exceed 96 MB. Remove an older version.')
      created = await saveBuild(store, files, id)
      versions.unshift({ id: created.id, bytes: created.size, createdAt: new Date(now()).toISOString() })
      break
    }
    case 'publish': {
      if (!versions.some(v => v.id === version)) reject(404, 'Build not found.')
      if (!['public', 'unlisted', 'private'].includes(visibility)) reject(400, 'Choose a visibility.')
      if (visibility === 'public' && project.visibility !== 'public') await store.point(directory + id)
      project.visibility = visibility
      project.active = version
      break
    }
    case 'remove': {
      if (!versions.some(v => v.id === version)) reject(404, 'Build not found.')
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
      if (!project.external) retire.push(...versions.map(v => v.id))
      break
    default: reject(400, 'Unknown project action.')
  }

  project.revision++
  const removing = action === 'delete'
  const next = removing ? { id, removed: true, revision: project.revision } : project
  if (!await store.save(path(id), next, record.etag)) {
    if (created) await cleanup(store, [created.id])
    conflict()
  }
  await cleanup(store, retire)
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
