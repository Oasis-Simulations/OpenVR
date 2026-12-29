import { libraryHost, newId } from './releases.mjs'
import { reject } from './deployments.mjs'

const key = id => 'projects/v1/stats/' + id + '.json'
const kinds = ['cover', 'banner', 'share']
const base = 'https://' + libraryHost + '/api/catalog?media='
const slug = /^[a-z0-9][a-z0-9_-]{0,63}$/i

export function activeJams(now = Date.now) {
  let config
  try { config = JSON.parse(process.env.OPENVR_JAMS || '[]') } catch { return [] }
  if (!Array.isArray(config)) return []
  const at = now()
  return config.filter(j => typeof j?.id === 'string' && slug.test(j.id) &&
    typeof j.title === 'string' && j.title.trim() && (!j.startsAt || Date.parse(j.startsAt) <= at) &&
    Date.parse(j.endsAt) > at).slice(0, 50).map(j => ({ id: j.id, title: j.title.slice(0, 100), endsAt: j.endsAt }))
}
export function achievements(value) {
  if (!Array.isArray(value) || value.length > 50) reject(400, 'Use a list of up to 50 achievements.')
  const seen = new Set()
  return value.map(row => {
    if (typeof row?.id !== 'string' || !slug.test(row.id) || seen.has(row.id) ||
        typeof row.title !== 'string' || !row.title.trim() || row.title.length > 80 ||
        (row.description != null && (typeof row.description !== 'string' || row.description.length > 240))) {
      reject(400, 'Each achievement needs a unique ID, title up to 80 characters and optional description up to 240 characters.')
    }
    seen.add(row.id)
    return { id: row.id, title: row.title.trim(), description: row.description?.trim() || '' }
  })
}
export function mediaURLs(project) {
  const urls = {}
  for (const kind of kinds) {
    const current = project.images?.[kind]
    if (current) urls[kind] = base + project.id + '&kind=' + kind + '&v=' + current.id
  }
  return urls
}
export async function saveMedia(store, project, { kind, image }) {
  if (!kinds.includes(kind)) reject(400, 'Choose cover, banner or share.')
  if (typeof image !== 'string' || image.length > 2_796_260) reject(413, 'Choose a PNG, JPEG or WebP of up to 2 MB.')
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([a-z0-9+/]+=*)$/i.exec(image)
  if (!match) reject(400, 'Expected a PNG, JPEG or WebP data URL.')
  const type = match[1].toLowerCase(), bytes = Buffer.from(match[2], 'base64')
  const good = {
    'image/png': bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a',
    'image/jpeg': bytes.subarray(0, 3).toString('hex') === 'ffd8ff',
    'image/webp': bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP',
  }
  if (!good[type] || bytes.length > 2 * 1024 ** 2) reject(400, 'Choose a valid PNG, JPEG or WebP of up to 2 MB.')
  const id = newId()
  const path = 'projects/v1/images/' + project.id + '/' + id
  await store.put(path, bytes, type)
  project.images ??= {}
  project.images[kind] = { id, path, type, size: bytes.length }
  return path
}

// Aggregate page loads, never visitor identifiers. Lost analytics cannot
// block play. Concurrent loads retry compare-and-swap a bounded number of times.
export async function recordPlay(store, id) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await store.record(key(id))
    const data = { plays: (row?.data.plays || 0) + 1, lastPlayedAt: new Date().toISOString() }
    if (await store.save(key(id), data, row?.etag)) return
  }
}
export async function stats(store, project) {
  const totals = (await store.record(key(project.id)))?.data || { plays: 0, lastPlayedAt: null }
  return { ...totals, deployments: project.versions.length, bytes: project.versions.reduce((n, v) => n + v.bytes, 0) }
}
export const statsKey = key
