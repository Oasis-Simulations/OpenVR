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

const { account, play, projects, store, games } = await fixture()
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
    const gameOrigin = req.headers.host.endsWith('.play.openvr.dev')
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
    '--host-resolver-rules=MAP *.play.openvr.dev:443 ' + target + ', MAP openvr.dev:443 ' + target + ', MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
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
    await click('Drop')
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
  await click('Upload a private game')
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
  await page.getByLabel('Visibility').selectOption('public')
  await click('Publish')
  await page.getByLabel('Game link').waitFor()
  assert.equal((await games('?scope=public'))[0].url, firstURL)
  assert.equal((await games())[0].url, firstURL)
  assert.deepEqual(await games('?scope=featured'), [])
  assert.equal((await guest.reload()).status(), 200)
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
    await page.locator('#workspace details:not([open])').waitFor()
    if (action === 'grant') await team()
  }
  await click('Upload a new release')
  await upload('next')
  assert.equal((await guest.reload()).status(), 200, 'upload did not replace the live game')
  await click('Confirm details')
  assert.equal(await page.getByLabel('Title', { exact: true }).inputValue(), name)
  await page.getByLabel('Visibility').selectOption('unlisted')
  await click('Publish')
  const nextURL = await page.getByLabel('Game link').inputValue()
  assert.deepEqual(await games('?scope=public'), [])
  assert.equal((await guest.reload()).status(), 404)
  assert.notEqual(firstURL, nextURL)
  assert.equal((await guest.goto(nextURL)).status(), 200)
  assert.equal(await guest.evaluate(() => window.statusText), 'next')
  await manage()
  await page.getByRole('heading', { name:/1.1.0.*New level/ }).waitFor()
  await click('Roll back')
  await page.waitForFunction(url => document.querySelector('[aria-label="Game link"]')?.value === url, firstURL)
  assert.equal((await guest.reload()).status(), 404)
  assert.deepEqual(await games(), [])
  assert.equal((await guest.goto(firstURL)).status(), 200)
  await button('Remove version').first().click()
  await page.waitForFunction(() => document.querySelectorAll('#workspace .panel h3').length === 2)
  assert.equal((await owner.read()).projects[0].versions.length, 1)
  await click('Unpublish')
  await button('Restore listing').waitFor()
  assert.equal((await guest.goto(firstURL)).status(), 404)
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
