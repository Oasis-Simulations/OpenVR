import { gameURL, newId, playHost, validId, saveBuild, removeBuild } from './releases.mjs'
import { limits, suggestions } from '../../cli/review.mjs'
import { allows } from '../../cli/scopes.mjs'
import { categoryOf } from '../../cli/categories.mjs'
import { removeArchivePart } from './archive.mjs'
import { publicHandle } from './auth.mjs'
import { advance, begin, checkSpace, conflict, inProgress, path, receive, recordLegacy, reject, resubmit, scanFiles, updateInfo } from './deployments.mjs'
import { assignName, looksOfficial, nameURL } from './names.mjs'
import { achievements, activeJams, mediaURLs, saveMedia, stats, statsKey } from './presentation.mjs'
export { path, ProjectError } from './deployments.mjs'
import { inspectZip, zipLimits } from './zip.mjs'

// Every change to a project, including an ACL change, uses the ETag of the
// same record that authorized the operation.
export const account = id => 'projects/v1/accounts/' + id + '/'
export const featured = 'projects/v1/featured/'
export const directory = 'projects/v1/public/' // every public game, for admins
export const listed = 'projects/v1/listed/' // public games an admin put on the homepage
export const official = 'projects/v1/official/' // public games that an admin marked as OpenVR's own
export const blocked = 'projects/v1/blocked/' // taken offline by an admin
// Who a public game is credited to. Only an admin's decision makes a game
// official. Publisher names and handles come from people and never do.
const hiddenName = 'Creator name hidden'
export const officialName = 'OpenVR', officialHandle = 'openvr'
const credit = project => project.official ? { publisher: officialName, handle: officialHandle, official: true } :
  project.anonymous ? { publisher: hiddenName, anonymous: true } :
    { publisher: looksOfficial(project.publisher) ? 'Unverified creator' : project.publisher }
export const slug = id => typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(id)
export const validAccount = id => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id)
export const member = (project, user) => validAccount(user) && (project.owner === user || project.members.includes(user))
export const available = (project, version) => project.active === version &&
  ['public', 'unlisted'].includes(project.visibility)
// Only moderation.mjs writes homepage, official, blocked, featured or external. An admin
// adds the game, not a release, so later releases stay on the homepage.
export const onHomepage = project => project.visibility === 'public' && !!project.active && !!project.homepage
// An admin's correction wins over what the creator's genre maps to.
export const categoryFor = project => project.category || categoryOf(project.genre)
// One build's own host. Only previews play there.
export const versionURL = id => 'https://' + id + '.' + playHost + '/'
// The g- address covers a live game without a name: one that OpenVR took back,
// or one published before games had names. It forwards once there is a name.
export const address = project => project.external?.url ?? (project.link ? nameURL(project.link) : gameURL(project.id))

export async function projectRecord(store, id) {
  if (!slug(id)) return null
  const result = await store.record(path(id))
  if (!result) return null
  if (!result.etag || result.data?.id !== id) throw new Error('Invalid project revision')
  return result.data.removed ? null : result
}

export function titleText(value, size, label) {
  if (typeof value !== 'string' || !value.trim() || value.length > size || /[\x00-\x08\x0b-\x1f\x7f]/.test(value)) {
    reject(400, 'Enter ' + label + ' of up to ' + size + ' characters.')
  }
  return value.trim()
}
export function details(input) {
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
    id, title, genre, category: categoryFor(project), categorySet: !!project.category,
    description, publisher, owner, members, visibility, revision, active, external: !!external,
    anonymous: !!project.anonymous, official: !!project.official, homepage: onHomepage(project), offline: !!project.blocked,
    controls: project.controls || '', players: project.players || '', media: mediaURLs(project),
    achievements: project.achievements || [], related: project.related || [], jam: project.jam ?? null,
    deployments: (project.deployments || []).map(deployment => {
      const live = available(project, deployment.releaseId)
      return { ...deployment, ...(live ? { publishedUrl: address(project), stage: 'published' } : {}) }
    }),
    versions: versions.map(version => ({ ...version, url: external?.url ?? versionURL(version.id) })),
    url: active ? address(project) : null, link: project.link ?? null, links: project.links ?? [], linkTaken: project.linkTaken ?? null,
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

export async function lookupAll(store, prefix, select) {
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

export function publicItem(project) {
  const { id, title, genre, description, visibility, active, external } = project
  if (visibility !== 'public' || !active || !project.versions.some(version => version.id === active)) return
  const current = project.versions.find(v => v.id === active)
  const links = external || { url: address(project), webxr: current.webxr ?? true, ...mediaURLs(project) }
  const extra = {}
  for (const key of ['controls', 'players', 'jam', 'achievements']) if (project[key]?.length) extra[key] = project[key]
  const publishedAt = project.publishedAt ?? current.createdAt
  return { id, title, genre, category: categoryFor(project), description, publishedAt, ...credit(project), ...extra, ...links }
}
const listing = project => onHomepage(project) && publicItem(project)

async function display(store, records) {
  const handles = new Map(), related = new Map()
  return Promise.all(records.map(async p => {
    const item = publicItem(p)
    // Never look up the owner of a game whose name is hidden, or of one that
    // OpenVR stands for.
    if (p.owner && !p.anonymous && !p.official) {
      if (!handles.has(p.owner)) handles.set(p.owner, publicHandle(store, p.owner))
      const handle = await handles.get(p.owner)
      if (handle) {
        item.handle = handle
        if (!p.external) item.publisher = handle
      }
    }
    if (p.related?.length) {
      const references = await Promise.all(p.related.map(id => {
        if (!related.has(id)) related.set(id, projectRecord(store, id))
        return related.get(id)
      }))
      item.related = references.filter(row => row && listing(row.data)).map(row => row.data.id)
    }
    return item
  }))
}
export async function publicGames(store, owner) {
  if (!validAccount(owner)) return []
  const records = await lookupAll(store, account(owner), p => p.owner === owner && !p.anonymous && !p.official && publicItem(p) && p)
  return display(store, records)
}
export async function officialGames(store) {
  return display(store, await lookupAll(store, official, p => p.official && publicItem(p) && p))
}
export async function catalog(store, scope = 'all', cursor) {
  const picks = scope === 'public' || cursor ? [] :
    await lookupAll(store, featured, p => p.featured && listing(p) && p)
  // The latest one an admin featured comes first. Ones from before keep their order.
  picks.sort((a, b) => (b.featuredAt ?? '').localeCompare(a.featuredAt ?? ''))
  const first = (await display(store, picks)).map(item => ({ ...item, featured: true }))
  if (scope === 'featured') return { games: first }
  const page = await lookupPage(store, listed, p => (scope === 'public' || !p.featured) && listing(p) && p, cursor)
  return { games: [...first, ...await display(store, page.results)], cursor: page.cursor }
}

// Homepage games by all-time page loads. The counts stay here: they are not
// players, and anyone can inflate them. Games with only a few loads, or on
// another host, are not ranked, and a handful of ranked games say nothing yet.
export const popularity = { loads: 10, games: 4, shown: 48 }
export async function popular(store) {
  const games = await lookupAll(store, listed, p => !p.external && listing(p) && p)
  const ranked = []
  for (let start = 0; start < games.length; start += 10) {
    ranked.push(...await Promise.all(games.slice(start, start + 10).map(async p => ({ id: p.id, plays: (await stats(store, p)).plays }))))
  }
  const enough = ranked.filter(row => row.plays >= popularity.loads).sort((a, b) => b.plays - a.plays || a.id.localeCompare(b.id))
  return enough.length < popularity.games ? [] : enough.slice(0, popularity.shown).map(row => row.id)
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

const creatorName = user => titleText(user.handle || user.name, 80, 'a publisher')
export async function createProject(store, user, input) {
  if (!validAccount(user.id)) reject(401, 'Sign in to manage projects.')
  const project = {
    ...details(input), id: newId(), owner: user.id, publisher: creatorName(user),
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
  let created, image, undoName
  const prune = []
  if (!allows(user.scope, action)) {
    if (user.scope === 'publish') reject(403, 'This terminal can upload and publish. It cannot delete games, change who can edit them or manage access.', 'publish_only', 'Use Your games on the website for this.')
    reject(403, 'This terminal can only upload.', 'deploy_only', 'Publish from Your games, or ask the creator to approve openvr login --scope publish.')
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
          (user.scope !== 'full' && project.upload.author !== user.id)) reject(409, 'Only an incomplete upload can be discarded.')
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
      if (project.blocked && target !== 'private') {
        reject(403, 'OpenVR took this game offline.', 'taken_offline', 'It needs OpenVR’s approval before you can publish it again. Private uploads and previews still work.')
      }
      if (action === 'publish' && input.anonymous !== undefined && input.anonymous !== !!project.anonymous) {
        if (typeof input.anonymous !== 'boolean') reject(400, 'Choose whether to hide the creator name.')
        if (!own) reject(403, 'Only the owner can hide or show their name.')
        // Keep the name out of the stored publisher too. The owner ID stays on
        // this private record for access checks and operators.
        if (input.anonymous) project.anonymous = true
        else delete project.anonymous
        project.publisher = input.anonymous ? hiddenName : creatorName(user)
      }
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
      if (target === 'public') project.publishedAt ??= new Date(now()).toISOString()
      // These hosts may have been shared, so they lead to the game from now on.
      for (const item of versions) {
        if (item.id === (target !== 'private' && selected) || (item.id === project.active && project.visibility !== 'private')) item.shared = true
      }
      project.visibility = target
      project.active = selected
      delete project.restore
      const link = action === 'publish' ? input.link : undefined
      if (target !== 'private') undoName = await assignName(store, project, link, now)
      else if (link !== undefined) reject(400, 'Only a game that others can play has a link.', 'link_private')
      break
    }
    case 'rename':
      if (input.link === undefined) reject(400, 'Choose a link.')
      if (!available(project, project.active)) reject(409, 'Publish this game before you change its link.', 'link_private')
      undoName = await assignName(store, project, input.link, now)
      break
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

  // Leaving public discovery also gives up the homepage. Only an admin can put
  // the game back.
  if (project.homepage && (project.visibility !== 'public' || !project.active)) {
    delete project.homepage
    project.featured = null
  }

  // The ACL and metadata revision stays stable during a streaming upload.
  // Every single state transition still compares the authoritative ETag.
  if (!['part', 'advance'].includes(action)) project.revision++
  const removing = action === 'delete'
  // Moderation decisions outlive the project so its history stays accountable.
  const next = removing ? { id, removed: true, revision: project.revision,
    // The owner may use the name again, but not to undo a takedown.
    ...(project.blocked && { held: true }), ...(project.moderation && { moderation: project.moderation }) } : project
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
    await undoName?.()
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
    await Promise.allSettled([account(project.owner), ...members.map(account), featured, directory, listed, official, blocked].map(prefix => store.remove(prefix + id)))
  }
  return removing ? null : view(project)
}
