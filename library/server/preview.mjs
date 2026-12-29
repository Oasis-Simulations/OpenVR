import { createHmac, timingSafeEqual } from 'node:crypto'
import { sessionValid } from './auth.mjs'
import { libraryHost, validId } from './releases.mjs'
import { available, member, projectRecord, validAccount } from './projects.mjs'

const name = '__Host-OpenVRPreview'
const duration = 600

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
  return sign(secret, 'ticket', id, user, revision, now + 30_000)
}

async function verify(store, secret, purpose, token, project, id, now) {
  if (!secret || !token || token.length > 200) return
  const parts = token.split('.')
  if (parts.length !== 6) return
  const [build, user, session, revision, expires, auth] = parts
  if (build !== id || revision !== String(project.revision) || !/^\d+$/.test(expires) || Number(expires) <= now ||
      !validAccount(user) || !member(project, user) || !/^[\w-]{43}$/.test(auth)) return
  if (timingSafeEqual(signature(secret, purpose, parts.slice(0, 5).join('.')), Buffer.from(auth, 'base64url')) &&
      await sessionValid(store, session, user)) return { id: user, session }
}

export function acceptsTicket(request) {
  return request.method === 'POST' && new URL(request.url).pathname === '/' &&
    request.headers.get('origin') === 'https://' + libraryHost &&
    request.headers.get('content-type')?.split(';')[0] === 'application/x-www-form-urlencoded'
}

export async function checkAccess(store, request, projectId, id, secret, now) {
  const project = (await projectRecord(store, projectId))?.data
  if (!project || !validId(id) || !project.versions.some(version => version.id === id)) return false
  if (request.method === 'POST') {
    if (!acceptsTicket(request) || Number(request.headers.get('content-length')) > 256) return false
    let body = ''
    for await (const bytes of request.body ?? []) {
      if (body.length + bytes.length > 256) return false
      body += Buffer.from(bytes).toString('latin1')
    }
    const user = await verify(store, secret, 'ticket', new URLSearchParams(body).get('token'), project, id, now)
    if (!user) return false
    const proof = sign(secret, 'cookie', id, user, project.revision, now + duration * 1000)
    return name + '=' + proof + '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=' + duration
  }
  if (available(project, id)) return 'live'
  const cookies = request.headers.get('cookie')?.split(/;\s*/).filter(item => item.startsWith(name + '='))
  return cookies?.length === 1 && !!await verify(store, secret, 'cookie', cookies[0].slice(name.length + 1), project, id, now)
}
