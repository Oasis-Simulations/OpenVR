import { randomBytes } from 'node:crypto'
import { libraryHost } from './releases.mjs'
import { hash, profilePath, readRecord, sessionPath, writeRecord } from './auth.mjs'
import { looksOfficial } from './names.mjs'
import { scopeNames } from '../../cli/scopes.mjs'

export class AccountError extends Error {
  constructor(message, status = 400, code = 'invalid_request') {
    super(message)
    Object.assign(this, { status, code })
  }
}
const reject = (...args) => { throw new AccountError(...args) }
const conflict = () => reject('This changed in another session. Refresh and try again.', 409)
const reserved = new Set(['openvr', 'admin', 'support', 'security', 'moderator', 'staff', 'system', 'anonymous'])
const handlePath = h => 'accounts/handles/' + h.toLowerCase() + '.json'
export function username(h) {
  if (typeof h !== 'string' || !/^[a-z0-9][a-z0-9_-]{2,19}$/i.test(h))
    reject('Use 3–20 letters, numbers, hyphens or underscores. Start with a letter or number.')
  return h
}
export async function handleAction(store, user, input) {
  const name = username(input.handle)
  const target = handlePath(name)
  const row = await store.record(target)
  const available = !reserved.has(name.toLowerCase()) &&
    (row?.data?.id ? row.data.id === user.id : !looksOfficial(name))
  if (input.action === 'available') return { available }
  if (!available) reject('That handle is already taken.', 409)
  if (store.claimHandle) {
    if (!await store.claimHandle(user.id, name)) reject('That handle is already taken.', 409)
    return { handle: name }
  }
  const profile = await store.record(profilePath(user.id))
  const old = profile?.data?.handle
  const claim = randomBytes(16).toString('hex')
  try {
    if (!await store.save(target, { id: user.id, claim }, row?.etag)) conflict()
  } catch (error) {
    if (!row && await store.record(target)) conflict()
    throw error
  }
  // A profile is the canonical record. A stale reservation cannot redirect a
  // visitor or let a concurrent rename take another person's profile.
  const saved = await store.save(profilePath(user.id), { handle: name, claim }, profile?.etag)
  const free = async (path, nonce) => {
    const entry = await store.record(path)
    if (entry && entry.data.id === user.id && entry.data.claim === nonce)
      await store.save(path, { id: null }, entry.etag)
  }
  if (!saved) {
    if (!old || handlePath(old) !== target) await free(target, claim)
    conflict()
  }
  if (old && handlePath(old) !== target) await free(handlePath(old), profile.data.claim)
  return { handle: name }
}
export async function findProfile(store, name) {
  const id = (await readRecord(store, handlePath(username(name))))?.id
  const profile = id && await readRecord(store, profilePath(id))
  if (!profile || profile.handle.toLowerCase() !== name.toLowerCase()) reject('Profile not found.', 404)
  return { id, handle: profile.handle }
}

const hex = () => randomBytes(32).toString('hex')
const tokenIndex = id => 'accounts/terminals/' + id + '/'
const devicePath = digest => 'accounts/devices/' + digest + '.json'
const codePath = code => 'accounts/codes/' + hash(code) + '.json'
const scopeOf = value => scopeNames.includes(value) ? value : reject('Choose deploy, publish or full access.')
const terminalLife = 90 * 86400_000
async function issue(store, user, scope, label) {
  const token = hex(), id = hash(token)
  const createdAt = new Date().toISOString()
  const expires = Date.now() + terminalLife
  await store.point(tokenIndex(user.id) + id)
  await writeRecord(store, sessionPath(id), {
    id: user.id, name: user.handle || user.name, scope, terminal: true, label, createdAt, expires,
  })
  return { token, id, scope, createdAt, expiresAt: new Date(expires).toISOString() }
}

export async function terminalAction(store, user, input) {
  const action = input.action
  if (action === 'device-start') {
    const scope = scopeOf(input.scope)
    const deviceCode = hex(), digest = hash(deviceCode)
    const userCode = randomBytes(5).toString('hex').toUpperCase().replace(/(.{5})/, '$1-')
    const expires = Date.now() + 600_000
    await writeRecord(store, devicePath(digest), { scope, status: 'pending', expires })
    await writeRecord(store, codePath(userCode), { digest, expires })
    return { deviceCode, userCode, scope, interval: 4, expiresAt: new Date(expires).toISOString(),
      verificationUrl: 'https://' + libraryHost + '/#device/' + userCode }
  }
  if (action === 'device-poll') {
    if (typeof input.deviceCode !== 'string' || !/^[a-f0-9]{64}$/.test(input.deviceCode)) return { status: 'expired' }
    const path = devicePath(hash(input.deviceCode))
    const row = await store.record(path)
    const entry = row?.data
    if (!entry || entry.expires <= Date.now()) return { status: 'expired' }
    if (entry.status !== 'approved') return { status: entry.status }
    // The human code cannot redeem a credential. Exactly one successful poll
    // can consume the authorization, even if two CLI processes race.
    if (!await store.save(path, { expires: entry.expires, status: 'completed' }, row.etag)) return { status: 'completed' }
    return { status: 'approved', user: entry.user, ...await issue(store, entry.user, entry.scope, 'OpenVR CLI') }
  }
  if (!user) reject('Sign in and claim a handle first.', 401)
  if (user.scope !== 'full') reject('This terminal cannot manage access.', 403)
  if (['device-info', 'device-approve', 'device-deny'].includes(action)) {
    if (user.terminal) reject('Confirm this request in your browser.', 403)
    if (!/^[A-F0-9]{5}-[A-F0-9]{5}$/.test(input.userCode)) return { status: 'expired' }
    const link = await readRecord(store, codePath(input.userCode))
    if (!link || link.expires <= Date.now()) return { status: 'expired' }
    const path = devicePath(link.digest)
    const row = await store.record(path)
    if (!row || row.data.expires <= Date.now()) return { status: 'expired' }
    const { status, scope, expires } = row.data
    if (status !== 'pending' || action === 'device-info') return { status, scope, expiresAt: new Date(expires).toISOString() }
    const next = { status: action === 'device-deny' ? 'denied' : 'approved', scope, expires }
    if (next.status === 'approved') next.user = { id: user.id, name: user.name, handle: user.handle }
    if (!await store.save(path, next, row.etag)) conflict()
    return { status: next.status }
  }
  if (action === 'token-create') {
    const name = typeof input.name === 'string' && input.name.trim()
    if (!name || name.length > 64 || /[\x00-\x1f]/.test(name)) reject('Choose a token name up to 64 characters.')
    return issue(store, user, scopeOf(input.scope), name)
  }
  if (action === 'token-revoke') {
    if (!/^[a-f0-9]{64}$/.test(input.id)) reject('Invalid token ID.')
    const current = await readRecord(store, sessionPath(input.id))
    if (!current?.terminal || current.id !== user.id) reject('Token not found.', 404)
    await store.remove(sessionPath(input.id))
    await store.remove(tokenIndex(user.id) + input.id)
    return { revoked: true }
  }
  if (action === 'tokens') {
    const tokens = []
    let cursor
    do {
      const page = await store.scan(tokenIndex(user.id), cursor)
      cursor = page.cursor
      const rows = await Promise.all(page.keys.map(async id => {
        const t = await readRecord(store, sessionPath(id))
        if (t?.terminal && t.id === user.id && t.expires > Date.now())
          return { id, name: t.label, scope: t.scope, createdAt: t.createdAt, expiresAt: new Date(t.expires).toISOString() }
      }))
      tokens.push(...rows.filter(Boolean))
    } while (cursor)
    return { tokens }
  }
  reject('Unknown request.')
}
