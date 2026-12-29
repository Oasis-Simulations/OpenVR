import { createHmac, timingSafeEqual } from 'node:crypto'
import { readRecord, sessionPath } from './auth.mjs'
import { libraryHost, validId } from './releases.mjs'
import { member, ProjectError, validAccount } from './projects.mjs'

const name = '__Host-OpenVRPreview'
const duration = 600
const sessionDigest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
// Browser sessions issued before scopes were introduced have no scope field.
// A terminal is never a browser session, even when it can publish a release.
const browser = user => user && !user.terminal && (user.scope === undefined || user.scope === 'full')

// The library can authorize one specific build. Neither credential contains
// the account's sign-in cookie. POST keeps the ticket out of browser history,
// access logs and the game URL. Cookie and ticket signatures are not interchangeable.
function signature(secret, purpose, text) {
  return createHmac('sha256', secret).update('openvr/preview/v1/' + purpose + '/' + text).digest()
}
function sign(secret, purpose, id, user, revision, expires) {
  const text = [id, user.id, user.session, revision, expires].join('.')
  return text + '.' + signature(secret, purpose, text).toString('base64url')
}

export function ticket(secret, id, user, revision, now) {
  if (!browser(user) || !validAccount(user.id) || !sessionDigest(user.session)) {
    throw new ProjectError(403, 'Sign in on the website to preview this build.')
  }
  return sign(secret, 'ticket', id, user, revision, now + 30_000)
}

async function verify(store, secret, purpose, token, project, id, now) {
  if (!secret || !token || token.length > 200) return
  const parts = token.split('.')
  if (parts.length !== 6) return
  const [build, user, session, revision, expires, auth] = parts
  if (build !== id || revision !== String(project.revision) || !/^\d+$/.test(expires) || Number(expires) <= now ||
      !sessionDigest(session) || !member(project, user) || !/^[\w-]{43}$/.test(auth)) return
  if (!timingSafeEqual(signature(secret, purpose, parts.slice(0, 5).join('.')), Buffer.from(auth, 'base64url'))) return
  // Recheck the original login for the form POST and every private asset.
  // Matching a creator ID by itself does not grant a terminal preview access.
  const current = await readRecord(store, sessionPath(session))
  if (browser(current) && current.id === user && current.expires > now) return { id: user, session }
}

export function acceptsTicket(request) {
  const url = new URL(request.url)
  return request.method === 'POST' && url.pathname === '/' && !url.search && !request.headers.has('authorization') &&
    request.headers.get('origin') === 'https://' + libraryHost &&
    request.headers.get('content-type')?.split(';')[0] === 'application/x-www-form-urlencoded'
}

export async function checkAccess(store, request, project, id, secret, now) {
  if (!project || project.external || !validId(id)) return false
  const version = project.versions.find(version => version.id === id)
  if (!version) return false
  if (request.method === 'POST') {
    if (!acceptsTicket(request) || Number(request.headers.get('content-length')) > 256) return false
    let body = ''
    for await (const bytes of request.body ?? []) {
      if (body.length + bytes.length > 256) return false
      body += Buffer.from(bytes).toString('latin1')
    }
    const form = new URLSearchParams(body)
    if (form.size !== 1) return false
    const user = await verify(store, secret, 'ticket', form.get('token'), project, id, now)
    if (!user) return false
    const proof = sign(secret, 'cookie', id, user, project.revision, now + duration * 1000)
    return name + '=' + proof + '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=' + duration
  }
  // Game origins are siblings. SameSite by itself cannot distinguish a
  // game fetching its own private assets from another game making a request.
  const origin = request.headers.get('origin')
  const site = request.headers.get('sec-fetch-site')
  if (request.headers.has('authorization') || (origin && origin !== new URL(request.url).origin) ||
      (site && site !== 'same-origin' && site !== 'none' && request.headers.get('sec-fetch-dest') !== 'document')) return false
  const cookies = request.headers.get('cookie')?.split(/;\s*/).filter(item => item.startsWith(name + '='))
  return cookies?.length === 1 && !!await verify(store, secret, 'cookie', cookies[0].slice(name.length + 1), project, id, now)
}

// A page loads its files one by one. Remember which release its HTML came from,
// so an update in between cannot mix two builds. The signature proves that this
// release was public, because a visitor could otherwise ask for any build.
const pinName = '__Host-OpenVRRelease', pinned = 12 * 3600
const pinText = (project, id, expires) => [project, id, expires].join('.')
export function pin(secret, project, id, now) {
  if (!secret) return
  const expires = now + pinned * 1000
  return pinName + '=' + id + '.' + expires + '.' + signature(secret, 'release', pinText(project, id, expires)).toString('base64url') +
    '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=' + pinned
}
export function readPin(request, secret, project, now) {
  const cookies = request.headers.get('cookie')?.split(/;\s*/).filter(item => item.startsWith(pinName + '=')) ?? []
  const [id, expires, auth, extra] = cookies.length === 1 ? cookies[0].slice(pinName.length + 1).split('.') : []
  if (!secret || extra !== undefined || !validId(id) || !/^\d{1,15}$/.test(expires) || Number(expires) <= now || !/^[\w-]{43}$/.test(auth)) return
  if (timingSafeEqual(signature(secret, 'release', pinText(project, id, expires)), Buffer.from(auth, 'base64url'))) return id
}
