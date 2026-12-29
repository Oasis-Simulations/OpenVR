// Homepage, takedown and report decisions. The admin API and the operator
// script share these. No creator request can reach them.
import { newId, validId } from './releases.mjs'
import { namePath, validName } from './names.mjs'
import { conflict, reject } from './deployments.mjs'
import { publicHandle } from './auth.mjs'
import { mediaURLs, stats } from './presentation.mjs'
import { isCategory } from '../../cli/categories.mjs'
import { account, address, blocked, categoryFor, details, directory, featured, listed, lookupAll, official, onHomepage, path, projectRecord, publicItem,
  slug, titleText, validAccount } from './projects.mjs'

const script = { name: 'operator script' }
const history = 100

function record(project, action, by, now, extra) {
  const entry = { action, version: project.active, by, at: new Date(now()).toISOString(), ...extra }
  project.moderation = [...(project.moderation || []), entry].slice(-history)
  return { version: entry.version, by, at: entry.at }
}

function apply(project, action, by, now, category) {
  if (project.external && ['offline', 'allow', 'unlink'].includes(action)) {
    reject(409, 'This game runs on its publisher’s own host.', 'external_game', 'Remove it from the homepage instead.')
  }
  if (action === 'allow') {
    if (!project.blocked) reject(409, 'This game is not offline.', 'not_offline')
  } else if (!['offline', 'unlink', 'unofficial'].includes(action) && (project.visibility !== 'public' || !project.active)) {
    reject(409, 'This game is no longer public.', 'not_public', 'Reload the list.')
  }
  if (action === 'category' && category !== '' && !isCategory(category)) reject(400, 'Choose a category from the list.')
  const decision = record(project, action, by, now, action === 'category' ? { category } : undefined)
  switch (action) {
    case 'add':
    case 'feature':
      // Records from before can name a featured release that no longer counts.
      if (!project.homepage) project.featured = null
      project.homepage = decision
      // Featuring a game again moves it to the front.
      if (action === 'feature') { project.featured = project.active; project.featuredAt = decision.at }
      break
    case 'unfeature': project.featured = null; break
    // Stays through later releases. An empty value goes back to the creator's choice.
    case 'category': if (category) project.category = category; else delete project.category; break
    // Changes the credit players see. The account still owns and updates the game.
    case 'official': project.official = decision; break
    case 'unofficial': delete project.official; break
    case 'offline':
      // Private visibility stops the link for every file on the next request.
      delete project.restore
      project.visibility = 'private'
      project.blocked = decision
      delete project.official
      // falls through
    case 'remove':
      project.featured = null
      delete project.homepage
      break
    case 'allow': delete project.blocked; break
    case 'unlink':
      if (!project.link) reject(409, 'This game has no link name.', 'no_link')
      project.linkTaken = project.link
      delete project.link
      break
  }
}

const exactly = ['add', 'feature', 'official']
export const decisions = [...exactly, 'category', 'unofficial', 'unfeature', 'remove', 'offline', 'allow', 'unlink']

/**
 * Add, feature and official need the release that the admin looked at. The admin page
 * also sends the revision, so a new title or cover cannot slip in unseen.
 */
export async function decide(store, input, by = script, now = Date.now) {
  const { id, action, version, revision } = input
  if (!slug(id)) reject(400, 'Use a lowercase project slug.')
  if (!decisions.includes(action)) reject(400, 'Unknown decision.')
  const exact = exactly.includes(action)
  if (exact && !validId(version)) reject(400, 'Specify the current public version for this decision.')
  // Repeat other decisions if the record changes meanwhile. A creator must not
  // be able to hold off a takedown by editing the game.
  for (let attempt = 0; attempt < 5; attempt++) {
    const current = await projectRecord(store, id)
    if (!current) reject(404, 'Project not found.')
    const project = structuredClone(current.data)
    const { link } = project
    if (exact && (project.active !== version || (revision !== undefined && project.revision !== revision))) {
      reject(409, 'This game changed after you opened the list.', 'version_changed', 'Check the current version, then try again.')
    }
    apply(project, action, by, now, input.category)
    project.revision++
    // Hold the name first. If the next write fails, a second try finishes it.
    if (action === 'unlink') await holdRow(store, link, by, now)
    const indexes = { add: [listed], feature: [featured, listed], official: [official], offline: [blocked] }[action] || []
    await Promise.all(indexes.map(prefix => store.point(prefix + id)))
    if (await store.save(path(id), project, current.etag)) return
    if (exact) break
  }
  conflict()
}

// A held name belongs to nobody. Its host looks like a name never claimed.
async function holdRow(store, name, by, now) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const row = await store.record(namePath(name))
    if (row?.data.held) return
    if (await store.save(namePath(name), { project: null, held: { by, at: new Date(now()).toISOString() } }, row?.etag)) return
  }
  conflict()
}
/** Operator script only. Take back any name, also an earlier one or one from a deleted game. */
export async function holdName(store, name, by = script, now = Date.now) {
  if (!validName(name)) reject(400, 'Specify a link name.')
  const id = (await store.record(namePath(name)))?.data.project
  const game = id && await projectRecord(store, id)
  if (game?.data.link === name) return decide(store, { id, action: 'unlink' }, by, now)
  await holdRow(store, name, by, now)
}
/** Operator script only. Let anyone claim a held name, or the name of a deleted game. */
export async function freeName(store, name) {
  const row = validName(name) && await store.record(namePath(name))
  if (!row) reject(404, 'Nobody holds this name.')
  if (row.data.project && await projectRecord(store, row.data.project)) reject(409, 'A game still uses this name.', 'link_used', 'Take the name back first.')
  await store.remove(namePath(name))
}

/** Operator script input. Adds an external game, or decides on an existing one. */
export async function curate(store, input, now = Date.now) {
  const { id } = input
  if (!slug(id)) reject(400, 'Use a lowercase project slug.')
  const current = await store.record(path(id))
  if (current && (!current.etag || current.data.id !== id || current.data.removed)) conflict()
  const external = current?.data.external
  if (input.action !== undefined) {
    // Unfeaturing an external game has always taken it off the homepage.
    const action = external && input.action === 'unfeature' ? 'remove' : input.action
    return decide(store, { ...input, action }, script, now)
  }
  if (current && !external) return decide(store, { ...input, action: 'feature' }, script, now)
  const url = new URL(input.url)
  if (url.protocol !== 'https:' || url.username || url.password) reject(400, 'Expected an HTTPS game origin.')
  const links = { url: url.href }
  for (const key of ['preview', 'cover']) {
    if (!input[key]) continue
    const resource = new URL(input[key], url)
    if (resource.protocol !== 'https:' || resource.username || resource.password) reject(400, 'Use HTTPS resources without credentials.')
    if (key === 'cover' && resource.origin !== url.origin) reject(400, 'Serve the cover from the game origin.')
    links[key] = resource.href
  }
  const owner = input.owner ?? current?.data.owner ?? null
  if (owner !== null && !validAccount(owner)) reject(400, 'Invalid owner ID.')
  if (current?.data.owner && current.data.owner !== owner) reject(409, 'Owner already assigned.')
  const active = newId()
  if (![undefined, true, false].includes(input.official)) reject(400, 'Set official to true or false.')
  const project = {
    id, ...details(input), publisher: titleText(input.publisher, 80, 'a publisher'), owner, external: links,
    revision: (current?.data.revision ?? 0) + 1, visibility: 'public', active, featured: active,
    members: current?.data.members ?? [], versions: [{ id: active, createdAt: new Date(now()).toISOString(), bytes: 0 }],
    publishedAt: current?.data.publishedAt ?? new Date(now()).toISOString(),
    ...(current?.data.moderation && { moderation: current.data.moderation }),
    ...(current?.data.category && { category: current.data.category }),
  }
  project.homepage = record(project, 'feature', script, now)
  project.featuredAt = current?.data.featuredAt ?? project.homepage.at
  if (input.official ?? current?.data.official) project.official = current?.data.official || record(project, 'official', script, now)
  await Promise.all([featured, directory, listed, ...(project.official ? [official] : []), ...(owner ? [account(owner)] : [])].map(prefix => store.point(prefix + id)))
  if (!await store.save(path(id), project, current?.etag)) conflict()
}

// The owner stays identifiable here even when players see no name.
async function adminView(store, project) {
  const { id, title, description, publisher, owner, active, revision, external, anonymous, versions } = project
  const current = versions.find(version => version.id === active)
  const [handle, totals] = await Promise.all([owner && publicHandle(store, owner), external ? null : stats(store, project)])
  return {
    id, version: active, revision, title, description, external: !!external,
    url: project.visibility === 'private' || !active ? null : address(project), link: project.link ?? null,
    cover: external ? external.cover : mediaURLs(project).cover,
    owner, handle, publisher, anonymous: !!anonymous, official: !!project.official,
    genre: project.genre, category: categoryFor(project), corrected: project.category ?? '',
    // Page loads, not players. Nothing decides on this number by itself.
    loads: totals && totals.plays, publishedAt: project.publishedAt ?? current?.createdAt ?? null,
    homepage: onHomepage(project), featured: onHomepage(project) && !!project.featured, offline: !!project.blocked,
    // For information. Later releases stay on the homepage without a review.
    updated: !external && onHomepage(project) && project.homepage.version !== active,
    decision: project.moderation?.at(-1) ?? null,
  }
}

export async function overview(store) {
  const show = list => Promise.all(list.map(p => adminView(store, p)))
  const [games, offline, reports] = await Promise.all([
    lookupAll(store, directory, p => p.visibility === 'public' && p.active && p).then(show),
    lookupAll(store, blocked, p => p.blocked && p).then(show), openReports(store),
  ])
  return { games, offline, reports }
}

const prefix = 'reports/'
const reportPath = id => prefix + id + '.json'
const shown = 200
export const reasons = ['broken', 'harmful', 'rights', 'other']
export const maxDetails = 1000

export function parseReport(input) {
  const { game, reason, details = '' } = input ?? {}
  if (!slug(game)) reject(400, 'Choose a game to report.')
  if (!reasons.includes(reason)) reject(400, 'Choose a reason.')
  if (typeof details !== 'string' || details.length > maxDetails || !details.isWellFormed() ||
      /[\x00-\x08\x0b-\x1f\x7f]/.test(details.replaceAll('\r\n', '\n'))) {
    reject(400, 'Use up to ' + maxDetails.toLocaleString('en-US') + ' characters of plain text.')
  }
  return { game, reason, details: details.trim() }
}

// Keep the reported release, because the live one can change before an admin
// looks. Nothing about the sender is stored.
export async function saveReport(store, { game, reason, details }, now = Date.now) {
  const row = await projectRecord(store, game)
  if (!row || !publicItem(row.data)) reject(404, 'This game is no longer listed.')
  const id = newId()
  const report = { id, project: game, version: row.data.active, reason, details, createdAt: new Date(now()).toISOString() }
  if (!await store.save(reportPath(id), report)) throw Error('Report ID collision')
}

async function* scanReports(store) {
  let cursor
  do {
    const page = await store.scan(prefix, cursor)
    cursor = page.cursor
    for (const key of page.keys) {
      const row = await store.record(reportPath(key.replace(/\.json$/, '')))
      if (row && !row.data.closed) yield row
    }
  } while (cursor)
}

export async function openReports(store) {
  const reports = [], games = new Map()
  for await (const { data: { project, ...report } } of scanReports(store)) {
    if (!games.has(project)) {
      const row = await projectRecord(store, project)
      games.set(project, row ? await adminView(store, row.data) : { id: project, removed: true })
    }
    reports.push({ ...report, game: games.get(project) })
    if (reports.length === shown) break
  }
  return reports.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

// Drop the free text once it is handled. Keep what was decided and by whom.
async function close(store, row, action, by, now) {
  const { details, ...report } = row.data
  report.closed = { action, by, at: new Date(now()).toISOString() }
  return store.save(reportPath(report.id), report, row.etag)
}

export async function dismissReport(store, id, by = script, now = Date.now) {
  if (!validId(id)) reject(400, 'Specify a report ID.')
  const row = await store.record(reportPath(id))
  if (!row || row.data.closed) reject(404, 'This report is already closed.')
  if (!await close(store, row, 'dismiss', by, now)) conflict()
}

/** Take a game offline and close every open report about it. */
export async function takeOffline(store, id, by = script, now = Date.now) {
  await decide(store, { id, action: 'offline' }, by, now)
  // The game is already offline. A report left open can still be dismissed.
  try {
    for await (const row of scanReports(store)) {
      if (row.data.project === id) await close(store, row, 'offline', by, now)
    }
  } catch { console.error('Some reports stayed open after a takedown.') }
}
