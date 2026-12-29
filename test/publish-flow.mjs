// The real site and handlers, from a signed-out drop to the homepage. Storage,
// provider sign-in and game hosts stay in memory. Nothing leaves this machine.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { createAccounts } from '../library/api/accounts.mjs'
import { cookieName } from '../library/server/auth.mjs'
import { fixture, origin } from './project-fixture.mjs'

const f = await fixture()
const admin = 'admin@example.com', providerOrigin = 'https://provider.example.test'
f.admins.list = process.env.OPENVR_ADMIN_EMAILS = admin
const codes = new Map()
const accounts = createAccounts({ key: randomBytes(32).toString('hex'), open: async () => f.store, provider: {
  google() {
    const code = randomBytes(8).toString('hex'), verifier = randomBytes(32).toString('base64url')
    codes.set(code, verifier)
    return { verifier, url: providerOrigin + '/choose?code=' + code }
  },
  async exchange(code, verifier) {
    assert.equal(verifier, codes.get(code))
    return { email: 'maker@example.com', id: 'c'.repeat(32), name: 'Creator', onboard: true, provider: 'google' }
  },
  password: async email => ({ email, id: 'd'.repeat(32), name: 'Creator', onboard: true, provider: 'password' }),
} })
const api = { accounts, projects: f.projects, catalog: f.catalog, report: f.report, admin: f.admin }
const shots = process.env.SHOTS
if (shots) await mkdir(shots, { recursive: true })

const browser = await chromium.launch({ channel: 'chromium' })
try {
  const errors = []
  async function visitor(account) {
    const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1280, height: 900 } })
    if (account) await context.addCookies([{ name: cookieName, value: account.cookie.split('=')[1], domain: 'openvr.dev', path: '/',
      secure: true, httpOnly: true, sameSite: 'Strict' }])
    const sent = []
    await context.route('**/*', async route => {
      const r = route.request(), url = new URL(r.url())
      if (url.origin === providerOrigin) return route.fulfill({ contentType: 'text/html',
        body: '<a href="' + origin + '/api/accounts?callback=google&code=' + url.searchParams.get('code') + '">Use test account</a>' })
      const init = { method: r.method(), headers: await r.allHeaders(), body: r.postDataBuffer() }
      const name = /^\/api\/(\w+)$/.exec(url.pathname)?.[1]
      const handler = url.hostname.endsWith('.openvr.dev') ? f.play : url.origin === origin && api[name]
      if (!handler) {
        if (url.origin !== origin) { errors.push('Unexpected request to ' + url.origin); return route.abort() }
        const path = url.pathname === '/' || url.pathname.startsWith('/@') ? '/index.html' : url.pathname
        return route.fulfill({ path: resolve('dist/openvr/public' + path) })
      }
      if (r.method() !== 'GET') sent.push(url.pathname)
      const response = await handler(new Request(url, init))
      const headers = Object.fromEntries(response.headers)
      if (headers['set-cookie']) headers['set-cookie'] = response.headers.getSetCookie().join('\n')
      // Playwright does not intercept where a redirect leads, so the live site
      // would answer. Going there from a page keeps this on the local build.
      if (headers.location && url.hostname === 'openvr.dev') {
        const { location, ...rest } = headers
        return route.fulfill({ headers: { ...rest, 'content-type': 'text/html' }, body: '<script>location.replace(' + JSON.stringify(location) + ')</script>' })
      }
      return route.fulfill({ status: response.status, headers, body: Buffer.from(await response.arrayBuffer()) })
    })
    const page = await context.newPage()
    page.setDefaultTimeout(10_000)
    page.on('pageerror', error => errors.push(error.message))
    const creator = page.locator('#creator')
    return { context, page, sent, creator,
      button: name => creator.getByRole('button', { name, exact: true }),
      heading: name => creator.getByRole('heading', { name, exact: true }).waitFor(),
      text: value => creator.getByText(value, { exact: true }).first().waitFor() }
  }
  const shot = async (page, name) => { if (shots) await page.screenshot({ path: resolve(shots, name + '.png') }) }
  const bounded = async (page, label) => {
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: width === 1280 ? 900 : 700 })
      const problem = await page.evaluate(() => {
        if (document.documentElement.scrollWidth > innerWidth) return 'page scrolls sideways'
        for (const node of document.querySelectorAll('header a, header button, dialog[open] :is(a,button,input,select,textarea,h3,p,code)')) {
          const box = node.getBoundingClientRect()
          if (box.width && (box.left < -1 || box.right > innerWidth + 1)) return (node.id || node.textContent) + ' leaves the screen'
        }
      })
      assert.equal(problem, undefined, label + ' at ' + width)
      await shot(page, label + '-' + width)
    }
    await page.setViewportSize({ width: 1280, height: 900 })
  }

  // Someone else already holds a name.
  const early = await f.account('9', { handle: 'Early' })
  const first = (await early.upload(await early.create({ title: 'Taken Walk' }))).projects[0]
  const reservedName = (await early.action(first, 'publish', { version: first.versions[0].id, visibility: 'unlisted' })).projects[0]
  assert.equal(reservedName.url, 'https://taken-walk.openvr.dev/')

  // Drop, convert and download signed out. Nothing is sent until Publish.
  const maker = await visitor()
  await maker.context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin })
  const { page, button, heading, text, creator } = maker
  await page.goto(origin)
  await page.locator('#port').click()
  await page.locator('#port-file').setInputFiles(resolve('dist/openvr/public/openvr-starter.html'))
  await page.getByRole('button', { name: 'Convert to VR' }).click()
  const publish = page.locator('#port-publish-button')
  await publish.waitFor()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download ZIP' }).click()])
  assert.match(download.suggestedFilename(), /\.zip$/)
  assert.deepEqual(maker.sent, [])

  // Sign in with Google as a new creator. The same game is waiting afterwards.
  await publish.click()
  await heading('Sign in to publish.')
  await creator.getByText(/Ready to upload · .+\.zip/).waitFor()
  await shot(page, 'sign-in')
  const [popup] = await Promise.all([maker.context.waitForEvent('page'), button('Continue with Google').click()])
  await popup.getByRole('link', { name: 'Use test account' }).click()
  await heading('Claim your handle')
  await creator.getByLabel('Handle', { exact: true }).fill('Lamp-Maker')
  await text('Available')
  await button('Claim handle').click()
  await creator.getByRole('heading', { name: /\.zip$/i }).waitFor()
  assert(await button('Upload and continue').isDisabled(), 'Nothing uploads before the creator confirms their rights')
  assert(!maker.sent.includes('/api/projects'))
  await shot(page, 'upload')
  await creator.getByRole('checkbox').check()
  await button('Upload and continue').click()

  // The upload continues to the public details without a detour.
  await heading('Confirm details')
  // The link follows the title until the creator types one.
  const linkName = creator.getByLabel('Link name')
  await creator.getByLabel('Title', { exact: true }).fill('Lantern <b>Walk</b>')
  await page.waitForFunction(() => document.querySelector('.link-name input').value === 'lantern-b-walk-b')
  await linkName.fill('login')
  await text('This name is reserved.')
  assert(await button('Publish').isDisabled(), 'a refused link cannot be published')
  await bounded(page, 'link-refused')
  const category = creator.getByLabel('Category')
  assert.equal(await category.locator('option:checked').innerText(), 'Choose a category')
  await category.selectOption('Adventure')
  await linkName.fill('Taken Walk')
  assert.equal(await linkName.inputValue(), 'taken-walk')
  await text('This name is taken.')
  await button('Use taken-walk-game').click()
  await text('Available')
  assert.equal(await linkName.inputValue(), 'taken-walk-game')
  await creator.getByLabel('Who can play').selectOption('private')
  assert(await linkName.isHidden() && await button('Save').isEnabled())
  await creator.getByLabel('Who can play').selectOption('public')
  await linkName.fill('lantern-walk')
  await text('Available')
  assert.equal(await creator.getByLabel('Who can play').inputValue(), 'public')
  await creator.getByText(/OpenVR may put it on the homepage\.$/).waitFor()
  await creator.getByLabel(/^Hide my name/).check()
  await bounded(page, 'details')
  await button('Publish').click()
  await heading('Published')
  await text('Your name is hidden. Players see “Creator name hidden”.')
  await bounded(page, 'published')
  const link = await creator.getByLabel('Game link').inputValue()
  assert.equal(link, 'https://lantern-walk.openvr.dev/')
  // The next version can go through an agent, with this game filled in.
  const copied = () => page.evaluate(() => navigator.clipboard.readText())
  await creator.getByRole('heading', { name: 'Next time, let your agent do it' }).waitFor()
  await button('Copy prompt to update this game').click()
  await creator.getByText(/^Copied\. Paste it into your agent/).waitFor()
  assert.match(await copied(), /next version of my OpenVR game.*openvr link [a-z2-7]{26} --account Lamp-Maker/s)
  const row = async () => {
    const [key] = [...f.rows.keys()].filter(key => key.startsWith('projects/v1/records/') && !key.includes(first.id))
    return JSON.parse(f.rows.get(key).bytes)
  }
  const saved = await row()
  assert.deepEqual([saved.owner, saved.publisher, saved.visibility], ['c'.repeat(32), 'Creator name hidden', 'public'])
  assert(![...f.rows.keys()].some(key => key.startsWith('releases/') && /"version":1\b/.test(f.rows.get(key).bytes)), 'no anonymous release')
  assert.deepEqual(await f.games(), [])
  assert.doesNotMatch(await creator.innerText(), /approv|waiting|review/i)

  // The link works for a signed-out player, but the homepage does not show it.
  const guest = await visitor()
  assert.equal((await guest.page.goto(link)).status(), 200)
  await guest.page.goto(origin + '/@Lamp-Maker')
  await guest.text('Creator on OpenVR · No public games yet')
  assert(await guest.page.locator('#admin').isHidden())

  // Ordinary and password accounts cannot open the admin page.
  const ordinary = await visitor(await f.account('d', { handle: 'Someone', email: admin, provider: 'password' }))
  await ordinary.page.goto(origin + '/#admin')
  await ordinary.creator.getByText('This account is not an OpenVR admin.').waitFor()
  assert(await ordinary.page.locator('#admin').isHidden())

  // The owner renames the game. The old link leads to the new one.
  await page.goto(origin + '/#creator')
  await button('Manage').click()
  await creator.getByRole('heading', { name: 'Or let your agent do it' }).waitFor()
  // The category can change without a new version.
  await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/projects') && r.request().method() === 'GET'),
    creator.getByLabel('Category').selectOption('Puzzle')])
  await page.waitForTimeout(300)
  assert.equal(await creator.getByLabel('Category').inputValue(), 'Puzzle')
  await creator.getByText('Change link').click()
  await text('Your current link')
  assert(await button('Save link').isDisabled())
  await creator.getByLabel('Link name').fill('night-walk')
  await creator.getByText(/^Your current link will lead here\. Progress/).waitFor()
  await text('Available')
  await bounded(page, 'rename')
  await button('Save link').click()
  await page.waitForFunction(() => document.querySelector('[aria-label="Game link"]')?.value === 'https://night-walk.openvr.dev/')
  await guest.page.goto(link)
  assert.equal(guest.page.url(), 'https://night-walk.openvr.dev/')
  await creator.getByText('Change link').click()
  await creator.getByText('Earlier links that still lead here: lantern-walk.openvr.dev').waitFor()
  await creator.getByLabel('Link name').fill('lantern-walk')
  await text('Available')
  await button('Save link').click()
  await page.waitForFunction(() => document.querySelector('[aria-label="Game link"]')?.value === 'https://lantern-walk.openvr.dev/')

  // An admin sees the real owner and the page loads, then picks the game.
  const boss = await visitor(await f.account('e', { handle: 'Host', email: admin, provider: 'google' }))
  await boss.page.goto(origin + '/#creator')
  await boss.heading('Your games')
  await boss.page.keyboard.press('Escape')
  await bounded(boss.page, 'admin-link')
  await boss.page.locator('#admin').click()
  await boss.heading('Other public games · 1')
  await boss.creator.getByRole('heading', { name: 'Lantern <b>Walk</b>', exact: true }).waitFor()
  await boss.creator.getByText('Name hidden from players · Owner @Lamp-Maker').waitFor()
  assert.equal(await boss.creator.getByRole('link', { name: 'Play · Lantern <b>Walk</b>' }).getAttribute('href'), link)
  await boss.creator.getByText(/^\d page loads? · Published /).waitFor()
  await bounded(boss.page, 'admin-games')

  // A change that lands while the admin looks is not added by accident.
  await page.goto(origin + '/#creator')
  const current = await row()
  await f.store.save('projects/v1/records/' + current.id + '.json', { ...current, revision: current.revision + 1, title: 'Lantern Walk' },
    (await f.store.record('projects/v1/records/' + current.id + '.json')).etag)
  const control = name => boss.button(name + ' · Lantern Walk')
  await boss.button('Add to homepage · Lantern <b>Walk</b>').click()
  await boss.creator.getByText(/changed after you opened the list/).waitFor()
  assert.deepEqual(await f.games(), [])
  await control('Add to homepage').click()
  await boss.heading('On the homepage · 1')
  assert.equal((await f.games()).length, 1)
  await control('Feature').click()
  await control('Unfeature').waitFor()
  await control('Move to front').waitFor()
  // An admin's category wins, and the creator sees why it is fixed.
  await boss.creator.getByLabel('Category · Lantern Walk').selectOption('Simulation')
  await boss.creator.getByText(/^Category changed by /).waitFor()
  assert.equal((await f.games())[0].category, 'Simulation')
  assert.equal((await f.games('?scope=featured')).length, 1)

  // The homepage names nobody, and anyone can report the game.
  await guest.page.goto(origin)
  await guest.page.locator('#details').click()
  const detail = guest.page.locator('#detail')
  assert.match(await detail.locator('#credit').innerText(), /^Creator name hidden/)
  assert.equal(await detail.locator('#credit a').count(), 0)
  await detail.getByRole('button', { name: 'Report game' }).click()
  await detail.getByLabel(/^What’s wrong/).selectOption('harmful')
  await detail.getByLabel('Details (optional)').fill('<img src=x onerror="window.hacked=1"> Bad')
  await bounded(guest.page, 'report')
  await detail.getByRole('button', { name: 'Send report' }).click()
  await detail.getByText('Report sent. Thank you.').waitFor()

  // Take offline asks first, then stops the link and tells the creator.
  await boss.button('Reload').click()
  await boss.heading('Reports · 1')
  await boss.creator.getByText('<img src=x onerror="window.hacked=1"> Bad').waitFor()
  await bounded(boss.page, 'admin-reports')
  boss.page.once('dialog', dialog => dialog.dismiss())
  await control('Take offline').click()
  assert.equal((await row()).visibility, 'public')
  boss.page.once('dialog', dialog => { assert.match(dialog.message(), /can’t publish it again/); return dialog.accept() })
  await control('Take offline').click()
  await boss.heading('Taken offline · 1')
  await boss.text('No open reports.')
  await bounded(boss.page, 'admin-offline')
  assert.equal(await boss.page.evaluate(() => window.hacked), undefined)
  assert.equal((await guest.page.goto(link)).status(), 404)
  await page.reload()
  await creator.getByText('Taken offline by OpenVR').first().waitFor()
  await button('Manage').click()
  await creator.getByText(/can’t be published again until OpenVR allows it/).waitFor()
  assert.equal(await button('Restore listing').count(), 0)
  await bounded(page, 'offline')

  // A named creator links to their profile. Publishers without one stay text.
  await control('Allow publishing').click()
  await boss.text('No other public games.')
  const named = await f.account('b', { handle: 'Open_Maker' })
  const release = async (title, project) => {
    const p = (await named.upload(project ?? await named.create({ title }))).projects.find(p => project ? p.id === project.id : p.title === title)
    return (await named.action(p, 'publish', { version: p.versions[0].id, visibility: 'public' })).projects.find(row => row.id === p.id)
  }
  const live = await release('Named game')
  f.advance(60_000)
  await release('Quiet game')
  for (let i = 0; i < 3; i++) await f.get(live)
  await f.pick(live)
  const added = (await named.read()).projects.find(p => p.id === live.id)
  await release('Named game', added)
  // Sorting is up to the admin. An update is pointed out, not held back.
  await boss.button('Reload').click()
  await boss.text('Updated since you added it')
  await boss.creator.getByText(/^3 page loads · /).waitFor()
  await boss.heading('Other public games · 1')
  await boss.button('Remove from homepage · Named game').click()
  await boss.heading('Other public games · 2')
  const titles = () => boss.creator.locator('.admin-game h3').allInnerTexts()
  assert.deepEqual(await titles(), ['Named game', 'Quiet game'])
  await boss.creator.getByLabel('Sort games by').selectOption('newest')
  assert.deepEqual(await titles(), ['Quiet game', 'Named game'])
  await boss.button('Add to homepage · Named game').click()
  await boss.heading('On the homepage · 1')
  assert.equal(await boss.creator.getByLabel('Sort games by').inputValue(), 'newest')
  await guest.page.goto(origin)
  await guest.page.locator('#details').click()
  await detail.getByRole('link', { name: /@Open_Maker/ }).click()
  await guest.heading('@Open_Maker')
  await guest.text('Named game')
  assert.equal(new URL(guest.page.url()).pathname, '/@Open_Maker')
  await guest.creator.getByRole('link', { name: 'Play Named game' }).waitFor()

  // An admin marks it as OpenVR's own. The owner keeps the game.
  boss.page.on('dialog', dialog => dialog.accept())
  await boss.button('Mark as OpenVR game · Named game').click()
  await boss.creator.getByText(/^Official OpenVR game/).waitFor()
  await bounded(boss.page, 'admin-official')
  await guest.page.reload()
  await guest.creator.getByText('Creator on OpenVR · 1 public game').waitFor()
  await guest.page.goto(origin)
  await guest.page.locator('.rail .by.official').click()
  await guest.heading('OpenVR')
  await guest.text('Named game')
  assert.equal(new URL(guest.page.url()).pathname, '/@openvr')
  await bounded(guest.page, 'profile-openvr')
  assert.doesNotMatch(await guest.creator.innerText(), /Open_Maker/)
  // Taking back a link keeps the game online elsewhere.
  await boss.button('Take back link · Named game').click()
  await boss.creator.getByText(/^Link taken back by /).waitFor()
  assert.equal((await guest.page.goto('https://named-game.openvr.dev/')).status(), 404)
  await boss.button('Undo OpenVR game · Named game').click()
  await boss.button('Mark as OpenVR game · Named game').waitFor()

  // Signing out clears the shortcut. A later password sign-in keeps its game too.
  await boss.creator.getByRole('link', { name: 'Your games' }).click()
  await boss.button('Sign out').click()
  await boss.heading('Sign in or create an account.')
  assert(await boss.page.locator('#admin').isHidden())
  const second = await visitor()
  await second.page.goto(origin)
  await second.page.locator('#port').click()
  await second.page.locator('#port-file').setInputFiles(resolve('dist/openvr/public/openvr-starter.html'))
  await second.page.getByRole('button', { name: 'Convert to VR' }).click()
  await second.page.locator('#port-publish-button').click()
  await second.creator.getByLabel('Email address').fill('new@example.com')
  await second.creator.getByLabel('Password').fill('local test password')
  await second.button('Continue with email').click()
  await second.creator.getByRole('heading', { name: /\.zip$/i }).waitFor()

  assert.deepEqual(errors, [])
  console.log('Signed-out publish, sign-in, hidden name, homepage picks, reports, takedown and creator links passed.')
} finally { await browser.close() }
