// Supabase verifies the identity. The browser receives only an opaque,
// host-only OpenVR session.
import { createProvider } from '../server/supabase.mjs'
import { AccountError, findProfile, handleAction, terminalAction } from '../server/identity.mjs'
import { publicGames } from '../server/projects.mjs'
import { publicHandle } from '../server/auth.mjs'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { libraryHost, openStore, requestHost } from '../server/releases.mjs'
import { cookie, cookieName, readCookie, writeRecord, hash, getUser, ttl, sessionPath } from '../server/auth.mjs'

const origin = 'https://' + libraryHost
const pkce = '__Host-openvr-pkce'
const reply = (body, status = 200, cookies = []) => {
  const headers = new Headers({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' })
  for (const value of cookies) headers.append('Set-Cookie', value)
  return Response.json(body, { status, headers })
}
const fail = (error, status = 400) => reply({ error }, status)
const publicInfo = user => user && ({ id: user.id, name: user.handle || user.name, email: user.email,
  handle: user.handle, scope: user.scope || 'full' })
const redirect = (where, cookies) => {
  const headers = new Headers({ Location: origin + '/' + where, 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' })
  for (const value of cookies) headers.append('Set-Cookie', value)
  return new Response(null, { status: 303, headers })
}
function seal(data, key, ttl) {
  const body = Buffer.from(JSON.stringify({ ...data, expires: Date.now() + ttl * 1000 })).toString('base64url')
  return body + '.' + mac(key, body).toString('base64url')
}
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

export function createAccounts({ open = openStore, key = process.env.OPENVR_SESSION_KEY, limiter, provider = createProvider() } = {}) {
  return async request => {
    const post = request.method === 'POST', source = request.headers.get('origin')
    const url = new URL(request.url)
    const callback = request.method === 'GET' && url.searchParams.get('callback') === 'google'
    if (requestHost(request) !== libraryHost || (!callback && ((source !== null && source !== origin) ||
        (request.headers.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin'))) return fail('Open the creator dashboard.', 403)
    if (!post && request.method !== 'GET') return fail('Use GET or POST.', 405)
    const unavailable = () => fail('Creator accounts are temporarily unavailable.', 503)
    try {
      const store = await open()
      if (!store || !key || key.length < 32) return unavailable()
      const start = async (user, destination) => {
        const token = randomBytes(32).toString('hex')
        await writeRecord(store, sessionPath(hash(token)), { ...user, expires: Date.now() + 1000 * ttl })
        const cookies = [cookie(cookieName, token, ttl), cookie(pkce, '', 0)]
        if (destination) return redirect(destination, cookies)
        return reply({ user: publicInfo({ ...user, handle: await publicHandle(store, user.id) }) }, 200, cookies)
      }
      if (callback) {
        // Lax only on the temporary PKCE verifier, never the account session.
        const check = unpack(readCookie(request, pkce), key)
        const code = url.searchParams.get('code')
        try {
          if (code && check?.verifier && code.length < 2000) return await start(await provider.exchange(code, check.verifier), check.to)
        } catch { /* Never forward Google error details or codes to the page. */ }
        return redirect('#signin-error', [cookie(pkce, '', 0)])
      }
      if (!post) {
        if (url.searchParams.has('profile')) {
          const profile = await findProfile(store, url.searchParams.get('profile'))
          return reply({ handle: profile.handle, games: await publicGames(store, profile.id) })
        }
        const user = await getUser(request, store, true)
        if (request.headers.has('authorization') && !user) return fail('Run openvr login again.', 401)
        return reply({ user: publicInfo(user) })
      }
      if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return fail('Expected JSON.', 415)
      const input = await read(request)
      if (!input || typeof input.action !== 'string') return fail('Check the request.')
      const { action } = input
      const device = ['device-start', 'device-poll'].includes(action)
      if (!source && !device && !request.headers.get('authorization')) return fail('Open the creator dashboard.', 403)
      if (input.action === 'logout') {
        const user = await getUser(request, store, true)
        if (user) await store.remove(sessionPath(user.session))
        return reply({ user: null }, 200, [cookie(cookieName, '', 0), cookie(pkce, '', 0)])
      }
      if (limiter && !await limiter(request, key, action)) return fail('Please wait before trying again.', 429)
      if (device) return reply(await terminalAction(store, null, input))
      if (action.startsWith('device-') || action.startsWith('token'))
        return reply(await terminalAction(store, await getUser(request, store), input))
      if (!source || request.headers.has('authorization')) return fail('Use a browser to sign in.', 403)
      if (action === 'claim' || action === 'available') {
        const user = await getUser(request, store, true)
        if (!user) return fail('Sign in first.', 401)
        return reply(await handleAction(store, user, input))
      }
      if (action === 'google') {
        const to = /^#(?:creator|return-upload\/[a-f0-9-]{36}|device\/[A-F0-9-]{11}|(?:deployment|preview|game|upload)\/[a-z0-9-]{1,64}|upload)$/.test(input.to) ? input.to : '#creator'
        const { verifier, url } = provider.google()
        return reply({ url }, 200, [cookie(pkce, seal({ verifier, to }, key, 600), 600).replace('Strict', 'Lax')])
      }
      if (action === 'password') {
        const email = typeof input.email === 'string' && input.email.trim().toLowerCase()
        if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('Enter a valid email address.')
        if (typeof input.password !== 'string' || input.password.length < 10 || Buffer.byteLength(input.password) > 72)
          return fail('Use at least 10 characters and at most 72 bytes for your password.')
        return await start(await provider.password(email, input.password))
      }
      return fail('Unknown request.')
    } catch (error) {
      if (error instanceof AccountError) return reply({ error: error.message, code: error.code }, error.status)
      return unavailable()
    }
  }
}

async function limiter(request, key, action) {
  const { getCache } = await import('@vercel/functions')
  const cache = getCache({ namespace: 'openvr-accounts' })
  const ip = request.headers.get('x-real-ip') || 'local'
  const group = ['device-start', 'password', 'device-poll', 'available', 'token-create'].includes(action) ? action : 'other'
  const max = { 'device-start': 20, password: 25, 'device-poll': 500, available: 300, 'token-create': 15 }
  const id = mac(key, group + '/' + ip + '/' + Math.floor(Date.now() / 600000)).toString('hex')
  const used = Number(await cache.get(id) || 0)
  if (used >= (max[group] || 80)) return false
  await cache.set(id, used + 1, { ttl: 605 })
  return true
}
export default { fetch: createAccounts({ limiter }) }
