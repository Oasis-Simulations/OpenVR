import { createHash } from 'node:crypto'
import { libraryHost, openStore, requestHost } from './releases.mjs'

export const cookieName = '__Host-openvr-session'
export const ttl = 7 * 24 * 60 * 60
export const hash = value => createHash('sha256').update(value).digest('hex')
export const cookie = (name, value, seconds) =>
  name + '=' + value + '; Path=/; Max-Age=' + seconds + '; Secure; HttpOnly; SameSite=Strict'
export function readCookie(request, key) {
  return (request.headers.get('cookie') || '').split(';').map(s => s.trim())
    .find(s => s.startsWith(key + '='))?.slice(key.length + 1)
}
export async function readRecord(store, path) {
  const data = await store.read(path)
  return data ? JSON.parse(Buffer.from(data).toString('utf8')) : null
}
export function writeRecord(store, path, value) {
  return store.put(path, Buffer.from(JSON.stringify(value)), 'application/json')
}
export const sessionPath = session => 'accounts/sessions/' + session + '.json'

async function lookup(store, session) {
  if (!/^[a-f0-9]{64}$/.test(session)) return null
  const record = await readRecord(store, sessionPath(session))
  return record?.expires > Date.now() ? record : null
}

// A preview stores the session digest. Only the account host gets its bearer token.
export async function sessionValid(store, session, id) {
  const record = await lookup(store, session)
  return !!record && record.id === id
}
export async function getUser(request, store, allowPending = false) {
  if (requestHost(request) !== libraryHost) return null
  const auth = request.headers.get('authorization')
  const token = auth === null ? readCookie(request, cookieName) : /^Bearer ([a-f0-9]{64})$/.exec(auth)?.[1]
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null
  const session = hash(token)
  store ??= await openStore()
  const user = await lookup(store, session)
  if (!user || Boolean(user.terminal) !== (auth !== null)) return null
  const handle = await publicHandle(store, user.id)
  if (user.onboard && !handle && !allowPending) return null
  return { id: user.id, name: handle || user.name, email: user.email, handle, session,
    scope: user.scope || 'full', terminal: Boolean(user.terminal), provider: user.provider }
}

export const profilePath = id => 'accounts/profiles/' + id + '.json'
export async function publicHandle(store, id) {
  if (!/^[a-f0-9]{32}$/.test(id)) return null
  return (await readRecord(store, profilePath(id)))?.handle || null
}
