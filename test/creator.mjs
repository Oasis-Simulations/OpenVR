// The creator UI, account handler, cookies and projects API are real. Only
// storage and provider calls stay in memory. No external sign-ins or uploads.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { createAccounts } from '../library/api/accounts.mjs'
import { fixture, origin } from './project-fixture.mjs'
import { cookieName, getUser, sessionValid } from '../library/server/auth.mjs'
import { AccountError } from '../library/server/identity.mjs'

const { store, projects } = await fixture()
const email = 'player@example.test'
const password = 'local test password'
const providerOrigin = 'https://provider.example.test'
const oauth = new Map()
let attempts = 0
const handle = createAccounts({ key: randomBytes(32).toString('hex'), open: async () => store,
  provider: {
    google() {
      const code = randomBytes(8).toString('hex')
      const verifier = randomBytes(32).toString('base64url')
      oauth.set(code, verifier)
      return { verifier, url: providerOrigin + '/choose?code=' + code }
    },
    async exchange(code, verifier) {
      assert.equal(verifier, oauth.get(code))
      oauth.delete(code)
      return { email: 'another@example.test', id:'b'.repeat(32), name:'Creator', onboard:true, provider:'google' }
    },
    async password(address, value) {
      attempts++
      if (address !== email || value !== password) throw new AccountError('Check your email and password.', 401)
      return { email: address, id:'a'.repeat(32), name:'Creator', onboard:true, provider:'password' }
    },
  } })
const url = origin + '/api/accounts'
async function terminal(action, data) {
  const res = await handle(new Request(url, { method:'POST', headers:{ 'content-type':'application/json' },
    body:JSON.stringify({ action, ...data }) }))
  assert.equal(res.status, 200)
  return res.json()
}
const bad = 'https://elsewhere.play.openvr.dev'
for (const href of [url, bad + '/api/accounts']) {
  const request = new Request(href, { method: 'POST', headers: { origin: bad, 'content-type': 'application/json' }, body: '{"action":"password"}' })
  assert.equal((await handle(request)).status, 403)
}

const browser = await chromium.launch({ channel: 'chromium' })
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(10000)
  const context = page.context()
  await context.setOffline(true)
  const errors = []
  let checked
  page.on('pageerror', error => errors.push(error.message))
  await context.route('**/*', async route => {
    const r = route.request()
    const target = new URL(r.url())
    if (target.origin === providerOrigin && target.pathname === '/choose') {
      const code = target.searchParams.get('code')
      assert(oauth.has(code))
      const callback = url + '?callback=google&'
      return route.fulfill({ contentType:'text/html', body:'<a href="' + callback + 'code=' + code +
        '">Use test account</a> <a href="' + callback + 'error=access_denied">Cancel</a>' })
    }
    if (target.origin !== origin) {
      errors.push('Unexpected external request ' + target.origin)
      return route.abort()
    }
    if (target.pathname === '/api/catalog') return route.fulfill({ json: { games: [] } })
    if (!target.pathname.startsWith('/api/')) {
      const path = target.pathname === '/' || target.pathname.startsWith('/@') ? '/index.html' : target.pathname
      return route.fulfill({ path: resolve('dist/openvr/public' + path) })
    }
    const request = new Request(r.url(), { method: r.method(), headers: await r.allHeaders(), body: r.postDataBuffer() })
    const accounts = target.pathname === '/api/accounts'
    const action = accounts && r.method() === 'POST' && r.postDataJSON()
    if (!accounts) {
      assert.equal(target.pathname,'/api/projects')
      checked = await getUser(request, store)
      assert(checked)
    }
    const response = await (accounts ? handle : projects)(request)
    const headers = Object.fromEntries(response.headers)
    if (headers['set-cookie']) headers['set-cookie'] = response.headers.getSetCookie().join('\n')
    if (target.searchParams.get('callback') === 'google') {
      assert.equal(response.status,303)
      if (r.frame().page() !== page) assert.match(headers.location, /^https:\/\/openvr\.dev\/#return-upload\/[a-f0-9-]{36}$/)
      else assert.equal(headers.location, origin + (target.searchParams.has('error') ? '/#signin-error' : '/#creator'))
    } else if (!response.ok && !(action?.action === 'password' && response.status === 401)) {
      errors.push(await response.clone().text())
    }
    // Playwright does not intercept where a redirect leads, so the live site
    // would answer. Going there from a page keeps this on the local build.
    if (headers.location) {
      const { location, ...rest } = headers
      return route.fulfill({ headers: { ...rest, 'content-type': 'text/html' }, body: '<script>location.replace(' + JSON.stringify(location) + ')</script>' })
    }
    return route.fulfill({ status: response.status, headers, body: await response.text() })
  })
  const dialog = page.locator('#creator')
  const button = name => dialog.getByRole('button', { name, exact: true })
  const click = name => button(name).click()
  const heading = name => dialog.getByRole('heading', { name, exact:true }).waitFor()
  const text = label => dialog.getByText(label, { exact:true }).waitFor()
  const link = name => dialog.getByRole('link', { name, exact:true })
  const field = name => dialog.getByLabel(name, { exact:true })
  const signIn = () => heading('Sign in or create an account.')
  const signOut = async () => { await click('Sign out'); await signIn() }
  const enter = async value => {
    await field('Email address').fill(email)
    await field('Password').fill(value)
    await click('Continue with email')
  }
  const choose = async (name, label) => {
    await field('Handle').fill(name)
    await text('openvr.dev/@' + name)
    await text('Available')
    assert(await button(label).isEnabled())
    await click(label)
  }
  const home = async () => {
    await heading('Your games')
    await heading('No games yet')
    await button('Upload your game').waitFor()
    await button('Upload a game').waitFor()
  }
  await page.goto(origin)
  assert.equal(await dialog.isVisible(), false)
  await page.locator('#signin').click()
  await signIn()
  await button('Continue with Google').waitFor()
  assert.equal(await link('Terms').getAttribute('href'),'/terms')
  assert.equal(await link('Privacy Policy').getAttribute('href'),'/privacy')
  assert.equal(await button('Email me a code').count(),0)
  assert.equal(await field('Password').getAttribute('type'), 'password')
  await enter('short')
  assert.equal(attempts,0)
  await enter('wrong password')
  await text('Check your email and password.')
  await enter(password)
  await heading('Claim your handle')
  assert.equal(checked, undefined, 'onboarding should precede dashboard access')
  assert(await button('Claim handle').isDisabled())
  await field('Handle').fill('_invalid')
  assert(await button('Claim handle').isDisabled())
  await field('Handle').fill('admin')
  await text('That handle is taken.')
  assert(await button('Claim handle').isDisabled())
  await choose('Test_Player','Claim handle')
  await home()
  const original = checked
  assert.equal(original.handle,'Test_Player')
  assert.match(original.id, /^[a-f0-9]{32}$/)
  const session = (await context.cookies()).find(c => c.name === cookieName)
  assert(session.httpOnly && session.secure && session.sameSite === 'Strict')
  assert.equal(session.domain, 'openvr.dev')
  assert(session.name.startsWith('__Host-'))
  assert(await sessionValid(store, original.session, original.id))
  await click('Upload your game')
  await heading('Upload or build a game')
  await text('Waiting for your agent')
  await link('Your games').click()
  await home()
  await link('@Test_Player').click()
  await heading('Account settings')
  assert(await button('Change handle').isDisabled())
  await choose('Test-Player','Change handle')
  await text('Your current public address')
  assert.equal(await link('View public profile').getAttribute('href'),'/@Test-Player')
  await page.reload()
  await text('openvr.dev/@Test-Player')
  await signOut()
  assert(!await sessionValid(store, original.session, original.id))
  await enter(password)
  await home()
  assert.equal(checked.id, original.id)
  assert.notEqual(checked.session, original.session)
  assert.equal(checked.handle, 'Test-Player')

  // Browser approval tests only use the short human code. The device secret
  // stays in the test terminal and is never sent to a launcher page.
  const denied = await terminal('device-start', { scope:'full' })
  await page.goto(denied.verificationUrl)
  await heading('Authorize a terminal')
  await text(denied.userCode)
  await text('@Test-Player')
  assert(await button('Allow access').isDisabled())
  await click('Deny')
  await text('Access denied.')
  assert.equal((await terminal('device-poll',{ deviceCode:denied.deviceCode })).status,'denied')
  const approved = await terminal('device-start', { scope:'deploy' })
  await page.goto(approved.verificationUrl)
  await text(approved.userCode)
  await text('This lets the terminal upload private builds to your games.')
  await text('Only approve a code you started yourself. Anyone with this access can act on your games.')
  assert(await button('Allow access').isDisabled())
  await dialog.getByRole('checkbox').check()
  await click('Allow access')
  await text('Access approved. Return to your terminal to finish signing in.')
  const terminalSession = await terminal('device-poll',{ deviceCode:approved.deviceCode })
  assert.equal(terminalSession.scope,'deploy')
  assert.equal(terminalSession.user.id, original.id)
  const who = () => handle(new Request(url, { headers:{ authorization:'Bearer ' + terminalSession.token } }))
  assert.equal((await who()).status,200)
  await link('Your games').click()
  await link('@Test-Player').click()
  await click('Revoke')
  await text('No active tokens')
  assert.equal((await who()).status,401)
  await signOut()
  await page.goto(origin + '/@Test-Player')
  await heading('@Test-Player')
  await text('Creator on OpenVR · No public games yet')
  assert(!(await dialog.innerText()).includes(email))

  // Exercise the cross-site redirect with an offline account chooser. Test a
  // cancelled attempt, a new user and a returning user with the same provider.
  await page.goto(origin + '/#creator')
  await signIn()
  await click('Continue with Google')
  await page.getByRole('link', { name:'Cancel' }).click()
  await text('Google sign-in was cancelled or expired. Please try again.')
  await click('Continue with Google')
  await page.getByRole('link', { name:'Use test account' }).click()
  await heading('Claim your handle')
  await choose('Other-Player','Claim handle')
  await home()
  assert.equal(checked.id,'b'.repeat(32))
  assert.notEqual(checked.id,original.id)
  await signOut()
  await click('Continue with Google')
  await page.getByRole('link', { name:'Use test account' }).click()
  await home()
  assert.equal(checked.handle,'Other-Player')

  // A conversion stays in memory through OAuth. Even after returning, no
  // upload happens until the creator gives permission in the original tab.
  await signOut()
  await page.keyboard.press('Escape')
  await page.locator('#port').click()
  await page.locator('#port-file').setInputFiles(resolve('dist/openvr/public/openvr-starter.html'))
  await page.getByRole('button', { name:'Convert to VR' }).click()
  await page.getByRole('button', { name:'Add to a project' }).click()
  await signIn()
  const [popup] = await Promise.all([context.waitForEvent('page'), click('Continue with Google')])
  await popup.getByRole('link', { name:'Use test account' }).click()
  await heading('Upload or build a game')
  await dialog.getByRole('heading',{name:/\.zip$/i}).waitFor()
  assert(await button('Upload privately').isDisabled())
  assert.deepEqual(errors, [])
  console.log('Password and Google sign-in, handle onboarding, settings, privacy and terminal consent checks passed.')
} finally { await browser.close() }
