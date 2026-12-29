// Passkeys authenticate on the launcher origin. Names are display labels, never
// login identifiers or team credentials. A new credential creates a new account.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { generateRegistrationOptions, generateAuthenticationOptions,
  verifyRegistrationResponse, verifyAuthenticationResponse } from '@simplewebauthn/server'
import { libraryHost, openStore, requestHost } from '../server/releases.mjs'
import { cookie, cookieName, readCookie, readRecord, writeRecord, hash, getUser, ttl, sessionPath } from '../server/auth.mjs'

const origin = 'https://' + libraryHost
const pending = '__Host-openvr-challenge'
const reply = (body, status = 200, cookies = []) => {
  const headers = new Headers({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' })
  for (const value of cookies) headers.append('Set-Cookie', value)
  return Response.json(body, { status, headers })
}
const fail = (error, status = 400) => reply({ error }, status)
const retry = () => fail('Your passkey could not be verified. Start again.', 401)
const publicInfo = user => user && ({ id: user.id, name: user.name })
const mac = (key, payload) => createHmac('sha256', key).update('openvr/account/v1/' + payload).digest()
function unpack(value, key) {
  const [body, signature, extra] = (value || '').split('.')
  if (!body || !signature || extra !== undefined) return
  const proof = Buffer.from(signature, 'base64url')
  if (proof.length !== 32 || !timingSafeEqual(proof, mac(key, body))) return
  const data = JSON.parse(Buffer.from(body, 'base64url'))
  if (data.expires > Date.now()) return data
}
async function read(request) {
  let size = 0
  const chunks = []
  for await (const chunk of request.body || []) {
    size += chunk.length
    if (size > 32_768) return
    chunks.push(chunk)
  }
  try { return JSON.parse(Buffer.concat(chunks)) } catch {}
}

export function createAccounts({ open = openStore, key = process.env.OPENVR_SESSION_KEY, limiter } = {}) {
  return async request => {
    const post = request.method === 'POST', source = request.headers.get('origin')
    if (requestHost(request) !== libraryHost || ((post || source) && source !== origin) ||
        (request.headers.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin') return fail('Open the creator dashboard.', 403)
    if (!post && request.method !== 'GET') return fail('Use GET or POST.', 405)
    const unavailable = () => fail('Creator accounts are temporarily unavailable.', 503)
    try {
      const store = await open()
      if (!store || !key || key.length < 32) return unavailable()
      if (!post) return reply({ user: publicInfo(await getUser(request, store)) })
      if (request.headers.get('content-type') !== 'application/json') return fail('Expected JSON.', 415)
      const input = await read(request)
      if (!input) return fail('Check the request.')
      if (input.action === 'logout') {
        const user = await getUser(request, store)
        if (user) await store.remove(sessionPath(user.session))
        return reply({ user: null }, 200, [cookie(cookieName, '', 0), cookie(pending, '', 0)])
      }
      if (limiter && !await limiter(request, key)) return fail('Please wait before trying again.', 429)
      if (input.action === 'register' || input.action === 'login') {
        let user, options
        if (input.action === 'register') {
          const name = typeof input.name === 'string' && input.name.trim()
          if (!name || name.length > 48 || /[\u0000-\u001f\u007f]/.test(name)) return fail('Choose a display name up to 48 characters.')
          user = { name, id: randomBytes(16).toString('hex') }
          options = await generateRegistrationOptions({
            rpID: libraryHost, rpName: 'OpenVR', userID: Buffer.from(user.id, 'hex'),
            userName: name + ' · ' + user.id.slice(0, 6), userDisplayName: name,
            authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
          })
        } else options = await generateAuthenticationOptions({ rpID: libraryHost, userVerification: 'required' })
        const body = Buffer.from(JSON.stringify({ user, challenge: options.challenge, expires: Date.now() + 180000 })).toString('base64url')
        return reply({ options }, 200, [cookie(pending, body + '.' + mac(key, body).toString('base64url'), 180)])
      }
      if (input.action !== 'verify') return fail('Unknown request.')
      const check = unpack(readCookie(request, pending), key)
      const response = input.response
      if (!check || typeof response?.id !== 'string' || !/^[\w-]{1,1500}$/.test(response.id)) return retry()
      const expected = { response, expectedChallenge: check.challenge, expectedOrigin: origin,
        expectedRPID: libraryHost, requireUserVerification: true }
      const path = 'accounts/credentials/' + hash(response.id) + '.json'
      let user = check.user
      if (user) {
        const verified = await verifyRegistrationResponse(expected).catch(() => null)
        const credential = verified?.registrationInfo?.credential
        if (!verified?.verified || credential?.id !== response.id) return retry()
        const record = { user, publicKey: Buffer.from(credential.publicKey).toString('base64url'), counter: credential.counter }
        if (!await store.save(path, record)) return retry()
      } else {
        const row = await store.record(path)
        if (!row?.data || !row.etag) return retry()
        const record = row.data
        user = record.user
        const credential = { id: response.id, publicKey: Buffer.from(record.publicKey, 'base64url'), counter: record.counter }
        const verified = await verifyAuthenticationResponse({ ...expected, credential }).catch(() => null)
        if (!verified?.verified) return retry()
        // A credential may have a permanently zero counter. Consume each verified
        // challenge exactly once even on those authenticators.
        if (!await store.save('accounts/used/' + hash(check.challenge) + '.json', { expires: check.expires })) return retry()
        if (record.counter !== verified.authenticationInfo.newCounter) {
          if (!await store.save(path, { ...record, counter: verified.authenticationInfo.newCounter }, row.etag)) return retry()
        }
      }
      const token = randomBytes(32).toString('hex')
      await writeRecord(store, sessionPath(hash(token)), { ...user, expires: Date.now() + 1000 * ttl })
      return reply({ user: publicInfo(user) }, 200, [cookie(pending, '', 0), cookie(cookieName, token, ttl)])
    } catch { return unavailable() }
  }
}

async function limiter(request, key) {
  const { getCache } = await import('@vercel/functions')
  const cache = getCache({ namespace: 'openvr-passkeys' })
  const ip = request.headers.get('x-real-ip') || 'local'
  const id = mac(key, ip + '/' + Math.floor(Date.now() / 600000)).toString('hex')
  const used = Number(await cache.get(id) || 0)
  if (used >= 80) return false
  await cache.set(id, used + 1, { ttl: 605 })
  return true
}
export default { fetch: createAccounts({ limiter }) }
