// The real dashboard and project handlers, with a signed-in fixture account.
// Loopback TLS exercises the cross-origin POST, redirect, HttpOnly cookie and
// private subresources. Chromium cannot resolve external sites.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { fixture, game, origin } from './project-fixture.mjs'

const { account, pick, play, projects, store, games } = await fixture()
const owner = await account('a'), teammate = await account('b')
const dashboard = await build({
  stdin: { contents: `import { show } from './library/creator.js'
    const render = () => show(document.querySelector('#workspace'))
    document.querySelector('dialog').showModal()
    window.addEventListener('hashchange', render)
    render()`, resolveDir: process.cwd() },
  bundle: true, write: false, format: 'esm',
})
const css = (await Promise.all(['style','creator','upload'].map(name => readFile('library/' + name + '.css','utf8')))).join('\n')
const config = JSON.parse(await readFile('library/vercel.json', 'utf8'))
const headers = Object.fromEntries(config.headers.find(rule => rule.source === '/(.*)').headers.map(({ key, value }) => [key, value]))
const directory = await mkdtemp(join(tmpdir(), 'openvr-preview-'))
let server, browser
try {
  const key = join(directory, 'key.pem'), cert = join(directory, 'cert.pem')
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=openvr.dev', '-keyout', key, '-out', cert], { stdio: 'ignore' })
  const trace = []
  server = createServer({ key: await readFile(key), cert: await readFile(cert) }, async (req, res) => {
    const url = 'https://' + req.headers.host + req.url
    if (url === origin + '/') {
      res.writeHead(200, { ...headers, 'content-type': 'text/html', 'set-cookie': owner.cookie + '; Path=/; Secure; SameSite=Strict; HttpOnly' })
      return res.end('<!doctype html><title>Dashboard</title><link rel="stylesheet" href="/ui.css"><dialog id="creator"><div class="inner"><h2 id="creator-heading"></h2><main id="workspace"></main></div></dialog><script type="module" src="/dashboard.js"></script>')
    }
    if (url === origin + '/ui.css') {
      res.writeHead(200, { 'content-type': 'text/css' })
      return res.end(css)
    }
    if (url === origin + '/dashboard.js') {
      res.writeHead(200, { 'content-type': 'text/javascript' })
      return res.end(dashboard.outputFiles[0].contents)
    }
    if (url === origin + '/api/accounts') {
      const logout = req.method === 'POST'
      if (logout) await store.remove(owner.session)
      res.writeHead(200, { 'content-type': 'application/json' })
      const loggedIn = await store.record(owner.session)
      return res.end(JSON.stringify({ user: !loggedIn ? null : { id: owner.id, name: 'Author a', handle:'author' } }))
    }
    const gameOrigin = req.headers.host.endsWith('.openvr.dev')
    if (!gameOrigin && !url.startsWith(origin + '/api/projects')) { res.writeHead(404); return res.end() }
    if (gameOrigin) assert(!req.headers.cookie?.includes(owner.cookie))
    const response = await (gameOrigin ? play : projects)(new Request(url, {
      method: req.method, headers: req.headers, ...(req.method === 'POST' && { body: Readable.toWeb(req), duplex: 'half' }),
    }))
    if (gameOrigin) trace.push([req.method, req.url, response.status])
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
  })
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  const target = '127.0.0.1:' + server.address().port
  browser = await chromium.launch({ args: ['--ignore-certificate-errors',
    '--host-resolver-rules=MAP *.openvr.dev:443 ' + target + ', MAP openvr.dev:443 ' + target + ', MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
  ] })
  const context = await browser.newContext({ ignoreHTTPSErrors: true })
  context.setDefaultTimeout(6000)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('dialog', dialog => dialog.accept())
  await page.goto(origin)
  const button = name => page.getByRole('button', { name, exact: true })
  const click = name => button(name).click()
  const upload = async label => {
    await click('Choose files')
    await page.getByLabel('Choose a .zip').setInputFiles({ name: 'build.zip', mimeType: 'application/zip', buffer: Buffer.from(game(label)) })
    await page.getByRole('checkbox').check()
    if (label === 'next') {
      await page.getByLabel('Update type').selectOption('minor')
      await page.getByLabel('Update title (optional)').fill('New level')
    }
    await click('Upload privately')
    await page.getByRole('heading', { name:'Ready to publish' }).waitFor()
  }
  const name = 'A <strong>literal</strong> name'
  const manage = () => page.getByRole('link', { name, exact:true }).click()
  await click('Upload a game')
  await upload('first')
  const [tab] = await Promise.all([context.waitForEvent('page'), click('Play private preview')])
  await tab.waitForLoadState()
  assert.equal(await tab.evaluate(() => window.statusText), 'first', JSON.stringify(trace))
  assert.equal(await tab.evaluate(() => document.cookie), '')
  const firstURL = tab.url()
  assert.equal(firstURL, (await owner.read()).projects[0].versions[0].url)
  const preview = (await context.cookies()).find(cookie => cookie.domain === new URL(firstURL).host)
  assert(preview.httpOnly && preview.secure && preview.sameSite === 'Strict')
  assert.deepEqual(trace.slice(0, 3), [['POST', '/', 303], ['GET', '/', 200], ['GET', '/app.js', 200]])
  const guest = await browser.newPage({ ignoreHTTPSErrors: true })
  assert.equal((await guest.goto(firstURL)).status(), 404)
  await click('Confirm details')
  await page.getByLabel('Title', {exact:true}).fill(name)
  const who = page.getByLabel('Who can play')
  const choices = () => who.locator('option').allInnerTexts()
  assert.equal(await who.inputValue(), 'public', 'a new game starts as Public')
  assert.deepEqual(await choices(), ['Public', 'Anyone with the link', 'Only me'])
  await page.getByText('Available', { exact: true }).waitFor()
  assert.equal(await page.getByLabel('Link name').inputValue(), 'a-strong-literal-strong-name')
  await page.getByText('Anyone can play. The game shows on your profile unless you hide your name, and OpenVR may put it on the homepage.').waitFor()
  await click('Publish')
  const link = await page.getByLabel('Game link').inputValue()
  assert.equal(link, 'https://a-strong-literal-strong-name.openvr.dev/')
  assert.deepEqual(await games(), [])
  await pick((await owner.read()).projects[0])
  assert.equal((await games('?scope=public'))[0].url, link)
  assert.deepEqual(await games('?scope=featured'), [])
  // The release link shared before leads to the permanent one. Save there.
  assert.equal((await guest.reload()).status(), 200)
  assert.equal(guest.url(), link)
  assert.equal(await guest.evaluate(() => window.statusText), 'first')
  await guest.evaluate(() => localStorage.setItem('save', 'level 7'))
  await manage()
  const team = () => page.getByText('Manage team and project').click()
  await team()
  await page.getByLabel('Account ID', { exact: true }).fill(teammate.id)
  await click('Add member')
  await teamAfterChange('grant')
  assert.equal((await teammate.read()).projects[0].title, name)
  await click('Revoke')
  await teamAfterChange('revoke')
  assert.deepEqual((await teammate.read()).projects, [])
  async function teamAfterChange(action) {
    await page.locator('#workspace details:not([open])').last().waitFor()
    if (action === 'grant') await team()
  }
  await click('Upload a new release')
  await upload('next')
  assert.equal((await guest.reload()).status(), 200, 'upload did not replace the live game')
  assert.equal(await guest.evaluate(() => window.statusText), 'first')
  await click('Confirm details')
  assert.equal(await page.getByLabel('Title', { exact: true }).inputValue(), name)
  assert.equal(await who.inputValue(), 'public', 'an update keeps the current choice')
  await who.selectOption('unlisted')
  await page.getByText('The game also leaves the OpenVR homepage.', { exact: false }).waitFor()
  await click('Publish')
  assert.equal(await page.getByLabel('Game link').inputValue(), link)
  assert.deepEqual(await games('?scope=public'), [])
  // The same link opens the update, and the player's save is still there.
  const updated = async label => {
    assert.equal(await guest.evaluate(() => window.statusText), label)
    assert.equal(await guest.evaluate(() => localStorage.getItem('save')), 'level 7')
    assert.equal(guest.url(), link)
  }
  assert.equal((await guest.reload()).status(), 200)
  await updated('next')
  await guest.goto(firstURL)
  await updated('next')
  await manage()
  await page.getByRole('heading', { name:/1.1.0.*New level/ }).waitFor()
  await click('Roll back')
  await page.waitForFunction(id => [...document.querySelectorAll('#workspace .panel')].some(row =>
    row.textContent.includes(id) && row.textContent.includes('Published')), new URL(firstURL).hostname.split('.')[0])
  await guest.reload()
  await updated('first')
  assert.deepEqual(await games(), [])
  await button('Remove version').first().click()
  await page.waitForFunction(() => document.querySelectorAll('#workspace .panel:not(.agent-help) h3').length === 2)
  assert.equal((await owner.read()).projects[0].versions.length, 1)
  await click('Unpublish')
  await button('Restore listing').waitFor()
  for (const url of [firstURL, link]) assert.equal((await guest.goto(url)).status(), 404)
  const [last] = await Promise.all([context.waitForEvent('page'), click('Play private preview')])
  await last.waitForLoadState()
  assert.equal(await last.evaluate(() => window.statusText), 'first')
  await page.getByRole('link',{name:'Your games'}).click()
  await click('Sign out')
  await page.getByRole('heading',{name:'Sign in or create an account.'}).waitFor()
  assert.equal((await last.reload()).status(), 404)
  assert.deepEqual(errors, [])
  console.log('Dashboard passed team access, uploads, preview, publishing, rollback, deletion and logout in Chromium.')
} finally {
  await browser?.close()
  server?.close()
  await rm(directory, { recursive: true, force: true })
}
