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
export async function getUser(request, store) {
  if (requestHost(request) !== libraryHost) return null
  const token = readCookie(request, cookieName)
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null
  const session = hash(token)
  const user = await lookup(store ?? await openStore(), session)
  return user && { id: user.id, name: user.name, session }
}
