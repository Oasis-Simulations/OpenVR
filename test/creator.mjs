// Exercise resident passkeys with Chromium's test authenticator. The account
// handler, cookies and browser code are real. No credentials leave this test.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { createAccounts } from '../library/api/accounts.mjs'
import { fixture, origin } from './project-fixture.mjs'
import { cookieName, getUser, sessionValid } from '../library/server/auth.mjs'

const { store } = await fixture()
const handle = createAccounts({ key: randomBytes(32).toString('hex'), open: async () => store })
const url = origin + '/api/accounts'
const bad = 'https://elsewhere.play.openvr.dev'
for (const href of [url, bad + '/api/accounts']) {
  const request = new Request(href, { method: 'POST', headers: { origin: bad, 'content-type': 'application/json' }, body: '{"action":"register","name":"Test"}' })
  assert.equal((await handle(request)).status, 403)
}
const browser = await chromium.launch({ channel: 'chromium' })
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(10000)
  const context = page.context()
  const client = await context.newCDPSession(page)
  await client.send('WebAuthn.enable')
  await client.send('WebAuthn.addVirtualAuthenticator', { options: {
    protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true,
    isUserVerified: true, automaticPresenceSimulation: true,
  } })
  const errors = []
  let login, checked
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', async route => {
    const r = route.request()
    const target = new URL(r.url())
    assert.equal(target.origin, origin)
    if (target.pathname === '/api/catalog') return route.fulfill({ json: { games: [] } })
    const request = new Request(r.url(), { method: r.method(), headers: await r.allHeaders(), body: r.postDataBuffer() })
    if (target.pathname === '/api/projects') {
      checked = await getUser(request, store)
      assert(checked)
      return route.fulfill({ json: { projects: [] } })
    }
    if (target.pathname !== '/api/accounts') return route.fulfill({ path: resolve('dist/openvr/public' + (target.pathname === '/' ? '/index.html' : target.pathname)) })
    if (r.method() === 'POST' && r.postDataJSON().response?.response?.signature) login = request.clone()
    const response = await handle(request)
    const headers = Object.fromEntries(response.headers)
    // Route.fulfill represents Set-Cookie as one string per header.
    if (headers['set-cookie']) headers['set-cookie'] = response.headers.getSetCookie().join('\n')
    if (!response.ok) errors.push(await response.clone().text())
    return route.fulfill({ status: response.status, headers, body: await response.text() })
  })
  const click = name => page.getByRole('button', { name, exact: true }).click()
  await page.goto(origin)
  await page.locator('#port').click()
  await page.getByRole('link', { name: 'Creator dashboard' }).click()
  await page.getByPlaceholder('Display name').fill('Test Creator')
  await click('Create a passkey')
  await page.getByText('Test Creator', { exact: true }).waitFor()
  const original = checked
  assert.match(original.id, /^[a-f0-9]{32}$/)
  const session = (await context.cookies()).find(c => c.name === cookieName)
  assert(session.httpOnly && session.secure && session.sameSite === 'Strict')
  assert.equal(session.domain, 'openvr.dev')
  assert.equal(session.name.startsWith('__Host-'), true)
  assert(await sessionValid(store, checked.session, checked.id))
  await page.reload()
  await click('Sign out')
  await page.getByPlaceholder('Display name').waitFor()
  assert(!await sessionValid(store, original.session, original.id))
  await click('Sign in with passkey')
  await page.getByText('Test Creator', { exact: true }).waitFor()
  assert.equal(checked.id, original.id)
  assert.notEqual(checked.session, original.session)
  assert(!(await handle(login)).ok, 'an authentication response is single use')
  assert.deepEqual(errors, [])
  console.log('Passkey registration, session isolation, sign out, sign in and replay checks passed.')
} finally { await browser.close() }
