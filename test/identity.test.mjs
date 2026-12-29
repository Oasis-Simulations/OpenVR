// No provider traffic. Drive both production handlers and replace only
// Supabase's HTTP transport and the object store used by the test fixture.
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import test from 'node:test'
import { createAccounts } from '../library/api/accounts.mjs'
import { cookieName, hash, readRecord, sessionPath } from '../library/server/auth.mjs'
import { createProvider } from '../library/server/supabase.mjs'
import { fixture, origin } from './project-fixture.mjs'

const url = origin + '/api/accounts'
const email = 'creator@example.test'
const password = 'A test passphrase'
const user = { id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', email }
const responseToken = 'provider-token-never-expose'
const session = u => Response.json({ access_token: responseToken, refresh_token: 'never-keep-this', user: u })
const invalid = () => Response.json({ error_code: 'invalid_credentials', message: 'provider diagnostic' }, { status: 400 })
const post = (action, data = {}, headers = {}) => new Request(url, { method: 'POST',
  headers: { origin, 'content-type':'application/json', ...headers }, body: JSON.stringify({ action, ...data }) })
const get = (query = '', headers) => new Request(url + query, { headers })
const cookie = (response, name = cookieName) => response.headers.getSetCookie().find(c => c.startsWith(name + '='))
const pair = (response, name) => cookie(response, name)?.split(';')[0]

async function expect(response, status = 200) {
  assert.equal(response.status, status)
  assert.match(response.headers.get('cache-control'), /no-store/)
  const text = await response.text()
  for (const forbidden of [responseToken, 'never-keep-this', 'provider diagnostic', password]) {
    assert.ok(!text.includes(forbidden), 'server response contained private information')
  }
  return JSON.parse(text)
}

async function identity(respond = async () => session(user), options = {}) {
  const db = await fixture()
  const sent = []
  const provider = createProvider({ url: 'https://provider.example.test', key: 'provider-credential',
    async send(endpoint, init) {
      assert.equal(endpoint.origin, 'https://provider.example.test')
      assert.equal(init.headers.apikey, 'provider-credential')
      assert.equal(init.redirect, 'error')
      const request = { path: endpoint.pathname + endpoint.search, body: JSON.parse(init.body) }
      sent.push(request)
      return respond(request)
    } })
  const accounts = createAccounts({ key: randomBytes(32).toString('hex'), open: async () => db.store, provider, ...options })
  const action = async (name, data, headers, status) => expect(await accounts(post(name, data, headers)), status)
  const login = async (address = email) => {
    const response = await accounts(post('password', { email: address, password }))
    const { user } = await expect(response)
    return { user, headers: { cookie: pair(response) }, response }
  }
  return { ...db, accounts, action, login, sent }
}

test('email password login creates an opaque cookie, delays project access until handle claim and revokes sessions', async () => {
  const { sent, rows, accounts, login, action, projects } = await identity(({path}) => path.endsWith('=password') ? invalid() : session(user))
  const { headers, user: account, response } = await login('  CREATOR@example.TEST  ')
  assert.equal(account.handle, null)
  assert.equal(account.email, email)
  assert.equal(account.id, 'a'.repeat(32))
  assert.deepEqual(sent.map(s => s.path), ['/auth/v1/token?grant_type=password','/auth/v1/signup'])
  assert.deepEqual(sent[1].body, { email, password })
  assert.match(headers.cookie, /^__Host-openvr-session=[0-9a-f]{64}$/)
  assert.match(cookie(response), /HttpOnly/)
  assert.match(cookie(response), /Secure/)
  assert.match(cookie(response), /SameSite=Strict/)
  assert.doesNotMatch(cookie(response), /Domain=/i)
  const list = () => projects(new Request(origin + '/api/projects', { headers }))
  assert.equal((await list()).status, 401)
  await action('token-create', { scope:'full', name:'CI' }, headers, 401)
  await action('claim', { handle:'Port-42' }, headers)
  assert.equal((await list()).status, 200)
  assert.equal((await expect(await accounts(get('', headers)))).user.handle, 'Port-42')
  const raw = headers.cookie.split('=')[1]
  for (const [path, row] of rows) {
    for (const secret of [responseToken,'never-keep-this',password,raw]) assert.ok(!path.includes(secret) && !row.bytes.includes(secret))
  }
  const logout = await accounts(post('logout', {}, headers))
  assert.match(cookie(logout), /Max-Age=0/)
  assert.equal((await expect(await accounts(get('', headers)))).user, null)
  assert.equal((await list()).status, 401)
  assert.equal((await login()).user.handle, 'Port-42')
})

test('rejects bad passwords, malformed requests, removed one-time-code actions, provider errors and cross-site writes', async () => {
  const { sent, accounts, action } = await identity(({path}) =>
    path.endsWith('=password') ? invalid() : Response.json({ message: 'provider diagnostic' }, { status: 422 }))
  for (const [address, text] of [['invalid',password],[email,'short'],[email,'ü'.repeat(37)],[email,null]]) {
    await action('password', { email:address, password:text }, {}, 400)
  }
  for (const name of ['email','code']) await action(name, { email, code:'000000' }, {}, 400)
  const data = { email, password }
  for (const headers of [{ origin: 'https://play.openvr.dev' }, { 'sec-fetch-site':'cross-site' }]) await action('password', data, headers, 403)
  await action('password', data, { 'content-type':'text/plain' }, 415)
  const noOrigin = post('password', data)
  noOrigin.headers.delete('origin')
  await expect(await accounts(noOrigin), 403)
  assert.equal(sent.length, 0)
  const failed = await accounts(post('password', data))
  assert.equal(cookie(failed), undefined)
  assert.equal((await expect(failed, 401)).code, 'invalid_credentials')
  for (const [code, status] of [[429,429],[502,503]]) {
    const limited = await identity(() => Response.json({ message:'provider diagnostic' }, { status:code }))
    await limited.action('password', data, {}, status)
    assert.equal(limited.sent.length, 1)
  }
  const weak = await identity(({ path }) => path.endsWith('=password') ? invalid() :
    Response.json({ error_code: 'weak_password', message: 'provider diagnostic' }, { status: 422 }))
  const refused = await weak.accounts(post('password', data))
  assert.equal(cookie(refused), undefined)
  assert.equal((await expect(refused, 422)).code, 'weak_password')
  const blocked = await identity(undefined, { limiter: async () => false })
  await blocked.action('password', data, {}, 429)
  assert.equal(blocked.sent.length, 0)
})

test('handle reservation is case-insensitive and atomic, and public profiles expose only listed games', async () => {
  const { login, action, accounts, account } = await identity(({ body }) =>
    session(body.email === email ? user : { id: 'b'.repeat(32), email: body.email }))
  const first = (await login()).headers
  const second = (await login('other@example.test')).headers
  for (const name of ['ab','_bad','-bad','a b','a'.repeat(21),'../abc']) await action('claim', { handle:name }, first, 400)
  assert.equal((await action('available', { handle:'OpenVR' }, first)).available, false)
  await action('claim', { handle:'ADMIN' }, first, 409)
  // Two accounts race to claim a previously released handle, using a real
  // conditional write for a reservation with an existing ETag.
  await action('claim', { handle:'9_Creator' }, first)
  await action('claim', { handle:'Previous' }, first)
  const claim = headers => accounts(post('claim', { handle:'9_Creator' }, headers))
  const attempts = await Promise.all([claim(first),claim(second)])
  assert.deepEqual(attempts.map(a => a.status).sort(), [200,409])
  const [owner, other, letter] = attempts[0].ok ? [first, second, 'a'] : [second, first, 'b']
  assert.equal((await action('available', { handle:'9_cReAtOr' }, other)).available, false)
  await action('claim', { handle:'9_creator' }, other, 409)
  const { create, upload, action: edit } = await account(letter)
  for (const visibility of ['public','unlisted','private']) {
    const game = await create({ title:visibility + ' title' })
    const result = await upload(game)
    const updated = result.projects.find(p => p.id === game.id)
    await edit(updated, 'publish', { version:updated.versions[0].id, visibility })
  }
  const profile = await expect(await accounts(get('?profile=9_creator')))
  assert.deepEqual(Object.keys(profile).sort(), ['games','handle'])
  assert.equal(profile.handle, '9_Creator')
  assert.deepEqual(profile.games.map(g => g.title), ['public title'])
  assert.equal(profile.games[0].publisher, '9_Creator')
  assert.doesNotMatch(JSON.stringify(profile), /example\.test|private title|unlisted title|members|owner|session|revision|deployments/)
  await action('claim', { handle:'New-Handle' }, owner)
  await expect(await accounts(get('?profile=9_creator')), 404)
  assert.equal((await action('available', { handle:'9_creator' }, other)).available, true)
  const renamed = await expect(await accounts(get('?profile=new-handle')))
  assert.equal(renamed.games[0].publisher, 'New-Handle')
})

test('Google OAuth redirect binds the PKCE challenge, preserves the device destination and separates password identities', async () => {
  const googleUser = { ...user, identities: [{ provider:'google', identity_data:{ sub:'account-123', email, email_verified:true } }] }
  const { accounts, sent, login } = await identity(({path}) => session(path.endsWith('pkce') ? googleUser : user))
  const target = '#device/ABCDE-12345'
  const start = await accounts(post('google', { to: target }))
  const authURL = new URL((await expect(start)).url)
  assert.equal(authURL.origin, 'https://provider.example.test')
  assert.equal(authURL.pathname, '/auth/v1/authorize')
  assert.equal(authURL.searchParams.get('provider'), 'google')
  assert.equal(authURL.searchParams.get('prompt'), 'select_account')
  assert.equal(authURL.searchParams.get('redirect_to'), url + '?callback=google')
  assert.equal(authURL.searchParams.get('code_challenge_method'), 's256')
  const name = '__Host-openvr-pkce'
  assert.match(cookie(start, name), /HttpOnly/)
  assert.match(cookie(start, name), /SameSite=Lax/)
  assert.equal(cookie(start), undefined)
  const headers = { cookie:pair(start, name), 'sec-fetch-site':'cross-site' }
  const callback = '?callback=google&code=fake-code'
  const missing = await accounts(get(callback, { 'sec-fetch-site':'cross-site' }))
  assert.equal(missing.headers.get('location'), origin + '/#signin-error')
  assert.equal(sent.length, 0)
  const returned = await accounts(get(callback, headers))
  assert.equal(returned.status, 303)
  assert.equal(returned.headers.get('location'), origin + '/' + target)
  assert.match(cookie(returned, name), /Max-Age=0/)
  assert.match(cookie(returned), /SameSite=Strict/)
  assert.equal(returned.headers.get('referrer-policy'), 'no-referrer')
  assert.equal(sent[0].path, '/auth/v1/token?grant_type=pkce')
  assert.equal(sent[0].body.auth_code, 'fake-code')
  const challenge = createHash('sha256').update(sent[0].body.code_verifier).digest('base64url')
  assert.equal(challenge, authURL.searchParams.get('code_challenge'))
  const google = (await expect(await accounts(get('', { cookie:pair(returned) })))).user
  const regular = (await login()).user
  assert.equal(google.email, regular.email)
  assert.notEqual(google.id, regular.id)
  const external = await accounts(post('google', { to:'https://other.example.test/' }))
  const redirected = await accounts(get(callback, { cookie:pair(external, name) }))
  assert.equal(redirected.headers.get('location'), origin + '/#creator')
})

test('Google cancellation and failed identity checks never return sessions, codes or provider errors to the launcher', async () => {
  for (const reply of [invalid, () => session(user), () => session({ ...user, identities:[
    { provider:'google', identity_data:{ sub:'unverified', email, email_verified:false } },
  ] }), () => Response.json({ error:'provider diagnostic' }, { status:401 })]) {
    const { accounts } = await identity(reply)
    for (const param of ['error=access_denied','code=one-time-test-code']) {
      const start = await accounts(post('google'))
      const request = get('?callback=google&' + param, { cookie:pair(start,'__Host-openvr-pkce') })
      const res = await accounts(request)
      assert.equal(res.status, 303)
      assert.equal(res.headers.get('location'), origin + '/#signin-error')
      assert.equal(cookie(res), undefined)
      assert.match(cookie(res,'__Host-openvr-pkce'),/Max-Age=0/)
    }
  }
})

test('only an onboarded browser can approve a device and credentials are single-use, scoped and revocable', async () => {
  const { login, action, accounts, store, projects } = await identity()
  const { headers } = await login()
  await action('claim', { handle:'test-author' }, headers)
  await action('device-start', { scope:'invalid' }, {}, 400)
  const { deviceCode, userCode } = await action('device-start', { scope:'deploy' })
  await action('device-approve', { userCode }, {}, 401)
  const info = await action('device-info', { userCode }, headers)
  assert.equal(info.status,'pending')
  assert.equal(info.scope,'deploy')
  assert.equal(info.deviceCode,undefined)
  assert.equal((await action('device-approve', { userCode }, headers)).status,'approved')
  const poll = () => action('device-poll', { deviceCode })
  const approvals = await Promise.all([poll(),poll()])
  assert.deepEqual(approvals.map(d => d.status).sort(), ['approved','completed'])
  const approved = approvals.find(d => d.status === 'approved')
  assert.equal(approved.scope,'deploy')
  assert.equal((await poll()).token,undefined)
  const bearer = { authorization:'Bearer ' + approved.token }
  await action('device-approve',{ userCode },bearer,403)
  await action('token-create',{ name:'secret',scope:'full' },bearer,403)
  await action('claim',{ handle:'another' },bearer,403)
  const request = async data => projects(new Request(origin + '/api/projects', { method:'POST',
    headers:{ ...bearer, 'content-type':'application/json' }, body:JSON.stringify(data) }))
  const created = await expect(await request({ action:'create',title:'Game' }))
  const { id:project, revision } = created.projects[0]
  for (const name of ['delete','listing','publish','rollback','grant','media','details']) {
    await expect(await request({ project, revision, action:name }),403)
  }
  const tokens = await action('tokens', {}, headers)
  assert.ok(tokens.tokens.some(token => token.id === approved.id))
  assert.ok(!JSON.stringify(tokens).includes(approved.token))
  await action('token-revoke', { id:approved.id },headers)
  await expect(await accounts(get('',bearer)),401)
  const another = await action('device-start', { scope:'full' })
  const path = 'accounts/devices/' + hash(another.deviceCode) + '.json'
  const record = await store.record(path)
  assert(await store.save(path, { ...record.data, expires:0 }, record.etag))
  assert.equal((await action('device-info', { userCode:another.userCode },headers)).status,'expired')
  assert.equal((await action('device-poll', { deviceCode:another.deviceCode })).status,'expired')
  const browserSession = await readRecord(store,sessionPath(hash(headers.cookie.split('=')[1])))
  assert.ok(browserSession.id)
})

test('conditional updates request an uncompressed Blob and reject weak revision tags', async () => {
  const { blobStore } = await import('../library/server/releases.mjs')
  const store = blobStore({ async get(path, options) {
    assert.equal(new Headers(options.headers).get('accept-encoding'), 'identity')
    return { blob: { etag: path === 'weak' ? 'W/"rev1"' : '"rev1"' }, stream: new Response('{}').body }
  } })
  assert.equal((await store.record('strong')).etag, '"rev1"')
  await assert.rejects(() => store.record('weak'), /strong revision/)
})
