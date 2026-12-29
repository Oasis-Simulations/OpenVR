// A game's address is https://NAME.openvr.dev/. One row per name decides who
// holds it, and its primary key settles simultaneous claims. The project
// record says which of its names is current.
import { randomBytes } from 'node:crypto'
import { path, reject } from './deployments.mjs'
import { libraryHost } from './releases.mjs'

export const namePath = name => 'projects/v1/names/' + name + '.json'
export const validName = name => typeof name === 'string' && name.length >= 3 && name.length <= 40 &&
  // Single hyphens only, which also rules out xn-- and other punycode.
  /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)
export const nameURL = name => 'https://' + name + '.' + libraryHost + '/'
/** The name in a host such as duskwand.openvr.dev. */
export function hostName(host) {
  const suffix = '.' + libraryHost
  const label = host?.endsWith(suffix) ? host.slice(0, -suffix.length) : undefined
  if (validName(label)) return label
}

// Names OpenVR uses or could need, and names a player could take for an
// official or sign-in page. Migration 0006 repeats this list for the games it
// names. A test keeps them equal.
export const reserved = ('electrical play www web api app apps admin administrator root login logon signin signon signup ' +
  'register logout oauth auth sso account accounts myaccount profile profiles user users settings security secure verify ' +
  'verification password passwords billing pay payment payments checkout support help helpdesk contact about legal terms ' +
  'privacy abuse report reports status docs documentation blog news press careers jobs mail email webmail smtp imap pop ' +
  'ftp dns cdn static assets asset media images img files file download downloads upload uploads dev developer developers ' +
  'staging stage test testing preview previews beta internal system server host hosting console dashboard creator creators ' +
  'publish publisher library catalog gallery store shop home index official team staff moderator moderation mod mcp cli ' +
  'agent agents pair assist draft drafts release releases game games port porter oasis oasissimulations localhost ' +
  'google meta oculus vercel supabase').split(' ')
// Compare the way a hurried reader would: 0 for o, 1 for l or i, rn for m.
const digits = { 0: 'o', 1: 'l', i: 'l', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b' }
const fold = text => text.replaceAll('-', '').replace(/[01i34578]/g, c => digits[c]).replaceAll('vv', 'w').replaceAll('rn', 'm')
/** True for text that a player could read as OpenVR itself, also with a non-Latin O. */
export const looksOfficial = text => fold(String(text).normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '')).includes('penvr')
const folded = new Set(reserved.map(fold))
const signIn = new Set(['login', 'logon', 'signin', 'signon', 'signup', 'password', 'passwords', 'oauth', 'auth', 'sso', 'verify', 'verification'].map(fold))
export function isReserved(name) {
  const plain = fold(name)
  return name.startsWith('g-') || folded.has(plain) || plain.includes(fold('openvr')) || plain.includes(fold('oasissim')) ||
    name.split('-').some(part => signIn.has(fold(part))) || /(?:^|-)sign-(?:in|on|up)(?:-|$)/.test(name) ||
    /^(?:www|web|api|app|cdn|ns|mx|mail|smtp|imap|pop|ftp|play|admin|static)\d+$/.test(name.replaceAll('-', ''))
}

const rule = 'Use 3 to 40 lowercase letters, digits and single hyphens. Start and end with a letter or digit.'
const base = title => String(title).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').replace(/^g-/, 'g').slice(0, 40).replace(/-$/, '')
const join = (name, end) => (name ? name.slice(0, 39 - end.length).replace(/-$/, '') + '-' : '') + end
const random = size => Array.from(randomBytes(size), n => 'abcdefghjkmnpqrstuvwxyz23456789'[n % 31]).join('')
export function* candidates(title) {
  const name = base(title)
  const fits = value => validName(value) && !isReserved(value)
  for (const value of [name, join(name, 'game'), ...Array.from({ length: 8 }, (_, i) => join(name || 'game', String(i + 2))),
    join(name || 'game', random(5)), join(name || 'game', random(5)), 'game-' + random(8), 'game-' + random(10)]) if (fits(value)) yield value
}

// A name stays with its game after a rename or deletion, so nobody else can
// take over links people already shared. The owner may reuse the name of a
// deleted game, unless OpenVR had taken that game offline.
async function lookup(store, project, name) {
  const row = await store.record(namePath(name))
  if (!row) return { free: true }
  const { project: holder, owner } = row.data
  if (project?.id && holder === project.id) return { free: true, own: true }
  if (!holder || !project?.owner || owner !== project.owner) return { free: false }
  const old = (await store.record(path(holder)))?.data
  return { free: !!old?.removed && !old.held, row }
}
export const suggestName = async (store, project, title) => {
  for (const name of candidates(title)) if ((await lookup(store, project, name)).free) return name
  throw Error('No free name')
}
/** For the live answer beside the Link field. Never says who holds a name. */
export async function checkName(store, project, name, title) {
  const answer = async (available, message) => ({ name, available, url: available ? nameURL(name) : null, message,
    suggestion: available ? null : await suggestName(store, project, validName(name) && !isReserved(name) ? name : title || name) })
  if (!validName(name)) return answer(false, rule)
  if (isReserved(name)) return answer(false, 'This name is reserved.')
  return (await lookup(store, project, name)).free ? answer(true, 'Available') : answer(false, 'This name is taken.')
}

/** Returns what to undo if the project cannot be saved, or null when taken. */
async function claim(store, project, name, now) {
  const { free, own, row } = await lookup(store, project, name)
  if (!free) return null
  if (own) return () => {}
  const value = { project: project.id, owner: project.owner, at: new Date(now()).toISOString() }
  try { if (!await store.save(namePath(name), value, row?.etag)) return null }
  catch (error) {
    // Someone else may have been first. Any other failure is a real one.
    if (row || !await store.record(namePath(name))) throw error
    return null
  }
  return async () => {
    if (row) return
    const current = await store.record(namePath(name))
    if (current?.data.project === project.id && current.data.at === value.at) await store.remove(namePath(name))
  }
}

const kept = 10
/** Give the project a name. Changes only the copy passed in. */
export async function assignName(store, project, wanted, now) {
  let undo, name = wanted
  if (wanted === undefined) {
    if (project.link) return
    for (name of candidates(project.title)) if (undo = await claim(store, project, name, now)) break
    if (!undo) throw Error('No free name')
  } else {
    if (!validName(name)) reject(400, rule, 'invalid_link')
    if (name === project.link) return
    if (isReserved(name)) reject(409, 'This name is reserved.', 'link_reserved', 'Choose another link.')
    if (!project.links?.includes(name) && (project.links?.length ?? 0) >= kept) {
      reject(409, 'This game already keeps ' + kept + ' earlier links.', 'link_limit', 'Go back to one of its earlier links.')
    }
    undo = await claim(store, project, name, now)
    if (!undo) reject(409, 'This link is taken.', 'link_taken', 'Try ' + await suggestName(store, project, name) + ', or choose another link.')
  }
  project.links = [...new Set([...(project.links ?? []), ...(project.link ? [project.link] : [])])].filter(old => old !== name)
  project.link = name
  delete project.linkTaken
  return undo
}

/** The game behind a name, or nothing if nobody holds it. */
export const nameHolder = async (store, name) => (await store.record(namePath(name)))?.data.project ?? null
