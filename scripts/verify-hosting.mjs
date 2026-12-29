// Opt-in production smoke test. Use three FRESH, disposable OPENVR_QA_* values.
// Creates an account, publishes only for people with the link, then removes its own
// game and signs out. The provider account remains for the operator to remove.
// Never print Playwright errors, server payloads, CLI output or credentials.
import { execFile } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { promisify } from 'node:util'
import { strToU8, zipSync } from 'fflate'
import { chromium } from 'playwright'

const site = 'https://openvr.dev'
const executable = join(import.meta.dirname, '../cli/openvr.mjs')
const run = promisify(execFile)
const id = value => typeof value === 'string' && /^[a-z2-7]{26}$/.test(value)
const gameURL = release => 'https://' + release + '.play.openvr.dev/'
// The permanent address, https://NAME.openvr.dev/.
const address = value => typeof value === 'string' && /^https:\/\/[a-z0-9]+(?:-[a-z0-9]+)*\.openvr\.dev\/$/.test(value)
const emit = (stage, ids = {}) => console.log(JSON.stringify({ stage, ...ids }))
function check(condition) {
  if (!condition) throw Error('Hosting check failed')
}

async function verify({ email, password, handle }, pause) {
  const title = 'OpenVR QA ' + randomBytes(10).toString('hex')
  const folder = await mkdtemp(join(tmpdir(), 'openvr-qa-'))
  const game = join(folder, 'game')
  const env = { HOME: folder, PATH: process.env.PATH, OPENVR_CONFIG_DIR: join(folder, 'terminal'), OPENVR_ORIGIN: site }
  let browser, page, owner, projectId, authorized = false, signedIn = false, removed = false
  let step = 'start', live
  const ids = d => {
    check(id(projectId) && id(d.id) && id(d.releaseId))
    return { projectId, deploymentId: d.id, releaseId: d.releaseId }
  }
  async function cli(...args) {
    const { stdout } = await run(process.execPath, [executable, ...args, '--json'], {
      cwd: game, env, timeout: 120_000, maxBuffer: 2 ** 20,
    })
    const result = JSON.parse(stdout)
    check(result.ok && result.command === args[0])
    return result
  }
  // Use the dashboard origin and its HTTP-only session. Never ask a game
  // iframe for identity or release information.
  async function api(route, payload) {
    check(new URL(page.url()).origin === site)
    return page.evaluate(async ({ route, payload }) => {
      const response = await fetch('/api/' + route, {
        redirect: 'error', cache: 'no-store',
        ...(payload && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }),
      })
      if (!response.ok) throw Error('Dashboard request failed')
      return response.json()
    }, { route, payload })
  }
  function owned(data, expected) {
    const p = data.projects.find(item => item.id === expected)
    check(id(expected) && p?.owner === owner && p.title === title && !p.external && !p.members.length)
    return p
  }
  const current = async () => owned(await api('projects'), projectId)
  // Use fresh anonymous contexts, including after unpublishing. Never reuse
  // a preview ticket or infer availability from the dashboard's status alone.
  // A release host leads to the game's address while the game is open.
  async function anonymous(url, label, landing = url) {
    const guest = await browser.newContext({ serviceWorkers: 'block' })
    try {
      const tab = await guest.newPage()
      const response = await tab.goto(url)
      check(response.status() === (label ? 200 : 404) && tab.url() === landing)
      if (label) await tab.getByText(label, { exact: true }).waitFor()
    } finally { await guest.close() }
  }
  try {
    await mkdir(game)
    browser = await chromium.launch({ channel: 'chromium', env: { HOME: folder, PATH: process.env.PATH } })
    const context = await browser.newContext({ serviceWorkers: 'block' })
    page = await context.newPage()
    page.setDefaultTimeout(30_000)
    const root = page.locator('#workspace')
    const click = name => root.getByRole('button', { name, exact: true }).click()
    const text = name => root.getByText(name, { exact: true }).waitFor()
    const field = name => root.getByLabel(name, { exact: true })
    const heading = name => page.locator('#creator-heading').getByText(name, { exact: true }).waitFor({ timeout: 90_000 })
    async function confirm(name, prompt) {
      const p = await current()
      check(page.url() === site + '/#game/' + p.id)
      page.once('dialog', dialog => dialog.type() === 'confirm' && dialog.message() === prompt
        ? dialog.accept() : dialog.dismiss())
      await click(name)
    }
    async function review(release, label) {
      await heading('Ready to publish')
      const p = await current()
      const d = p.deployments.find(item => item.releaseId === release)
      check(d?.review === 'passed' && d.stage === 'ready' && d.validation.length > 0)
      check(page.url() === site + '/#deployment/' + d.id)
      await text(d.id)
      await text(d.releaseId)
      const [preview] = await Promise.all([context.waitForEvent('page'), click('Play private preview')])
      try {
        await preview.waitForURL(gameURL(release))
        await preview.getByText(label, { exact: true }).waitFor()
      } finally { await preview.close() }
      await anonymous(gameURL(release))
      emit('private-preview-verified', ids(d))
    }
    async function publish(d, label) {
      await click('Confirm details')
      await heading('Confirm details')
      check(await field('Title').inputValue() === title)
      const visibility = root.getByRole('combobox', { name: 'Who can play' })
      await visibility.selectOption('unlisted')
      check(await visibility.inputValue() === 'unlisted')
      await click('Publish')
      await heading('Published')
      const url = await field('Game link').inputValue()
      const p = await current()
      check(address(url) && p.url === url && p.active === d.releaseId && p.visibility === 'unlisted')
      check(!live || live === url)
      live = url
      await anonymous(url, label)
      await anonymous(gameURL(d.releaseId), label, url)
      for (const path of ['archive/0', 'manifest.json', 'parts/0']) {
        check((await fetch(url + path, { redirect: 'error' })).status === 404)
      }
      let cursor
      do {
        const result = await api('catalog' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''))
        check(!result.games.some(row => row.id === projectId || row.url === p.url))
        cursor = result.cursor
      } while (cursor)
      emit('link-only-verified', ids(d))
    }

    step = 'sign-in'
    await page.goto(site, { waitUntil: 'domcontentloaded' })
    check(new URL(page.url()).origin === site)
    await page.locator('#signin').click()
    await heading('Sign in or create an account.')
    await field('Email address').fill(email)
    await field('Password').fill(password)
    await click('Continue with email')
    signedIn = true
    step = 'fresh-account-required'
    await heading('Claim your handle')
    await field('Handle').fill(handle)
    await text('Available')
    await click('Claim handle')
    await heading('Your games')
    await text('No games yet')
    const account = (await api('accounts')).user
    check(account.handle === handle && /^[0-9a-f]{32}$/.test(account.id) && !(await api('projects')).projects.length)
    owner = account.id
    emit('fresh-account-verified')
    step = 'returning-account'
    await click('Sign out')
    await heading('Sign in or create an account.')
    check(!(await api('accounts')).user)
    signedIn = false
    // Verify session revocation before signing back in with this same new account.
    check((await context.request.get(site + '/api/projects')).status() === 401)
    await field('Email address').fill(email)
    await field('Password').fill(password)
    await field('Password').press('Enter')
    await heading('Your games')
    signedIn = true
    check((await api('accounts')).user.id === owner)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await heading('Your games')
    check((await api('accounts')).user.handle === handle)
    emit('password-login-and-reload-verified')

    const files = label => ({
      'index.html': strToU8('<!doctype html><title>' + title + '</title><body><script src="./app.js"></script>'),
      'app.js': strToU8('document.body.textContent=' + JSON.stringify(label)),
    })
    const firstLabel = title + ' ZIP'
    const nextLabel = title + ' folder'
    const zip = Buffer.from(zipSync({ ...files(firstLabel), 'data.bin': randomBytes(3_300_000) }, { level: 0 }))
    // Interrupt the second original-archive part after the server has already
    // accepted two playable chunks and one archive chunk. Observe real HTTP
    // requests on both attempts. No success response is mocked.
    let interrupted = false, accepted = 0
    await page.route(site + '/api/projects?*', async route => {
      const query = new URL(route.request().url()).searchParams
      if (query.has('part')) {
        if (!interrupted && query.get('archive') === '1' && query.get('part') === '1') {
          interrupted = true
          return route.abort('connectionreset')
        }
        accepted++
      }
      return route.continue()
    })
    step = 'drop-zip'
    await click('Upload your game')
    await text('Waiting for your agent')
    await click('Choose files')
    await field('Choose a .zip').setInputFiles({ name: title + '.zip', mimeType: 'application/zip', buffer: zip })
    await root.getByRole('checkbox').check()
    const [response] = await Promise.all([
      page.waitForResponse(r => r.url() === site + '/api/projects' && r.request().method() === 'POST' &&
        r.request().postDataJSON().action === 'create'),
      click('Upload privately'),
    ])
    const created = await response.json()
    const fresh = owned(created, created.project)
    check(fresh.visibility === 'private' && !fresh.active && !fresh.versions.length)
    projectId = fresh.id
    emit('created', { projectId })
    step = 'resume-zip'
    await text('Upload paused. Retry with the same build to resume.')
    const [paused] = (await current()).deployments
    check(interrupted && accepted === 3 && paused.stage === 'uploading' && paused.total > paused.loaded)
    await anonymous(gameURL(paused.releaseId))
    await click('Try again')
    step = 'zip-review'
    await heading('Ready to publish')
    const [first] = (await current()).deployments
    check(accepted === 4 && paused.id === first.id && paused.releaseId === first.releaseId)
    emit('zip-resumed-and-reviewed', { ...ids(first), bytes: zip.length, sha256: createHash('sha256').update(zip).digest('hex') })
    check(first.archiveBytes === zip.length)
    await review(first.releaseId, firstLabel)
    step = 'deploy-only-permissions'
    const limited = await api('accounts', { action: 'token-create', name: 'QA permissions', scope: 'deploy' })
    try {
      const url = site + '/api/projects'
      const headers = { Authorization: 'Bearer ' + limited.token, 'Content-Type': 'application/json' }
      const body = JSON.stringify({ action: 'publish', project: projectId, revision: (await current()).revision,
        version: first.releaseId, visibility: 'unlisted' })
      for (const response of [
        await fetch(url, { method: 'POST', headers, body, redirect: 'error' }),
        await fetch(url + '?files=1&project=' + projectId, { headers, redirect: 'error' }),
      ]) check(response.status === 403 && (await response.json()).code === 'deploy_only')
    } finally { await api('accounts', { action: 'token-revoke', id: limited.id }) }
    const publisher = await api('accounts', { action: 'token-create', name: 'QA publishing', scope: 'publish' })
    try {
      const response = await fetch(site + '/api/projects', { method: 'POST', redirect: 'error',
        headers: { Authorization: 'Bearer ' + publisher.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete', project: projectId, revision: (await current()).revision }) })
      check(response.status === 403 && (await response.json()).code === 'publish_only')
    } finally { await api('accounts', { action: 'token-revoke', id: publisher.id }) }
    check(!(await current()).active)
    emit('publish-scope-denied-delete', { projectId })
    emit('deploy-only-denied-publish-and-download', { projectId })
    if (pause) {
      step = 'waiting-for-inspection'
      emit(step, ids(first))
      const input = createInterface({ input: process.stdin })
      try { check((await input.question('')).trim() === 'continue') } finally { input.close() }
    }
    step = 'publish-zip'
    await publish(first, firstLabel)

    step = 'authorize-deploy-only'
    const device = await cli('login')
    check(device.status === 'pending' && device.scope === 'deploy' && device.verificationUrl === site + '/#device/' + device.userCode)
    await page.goto(device.verificationUrl)
    await text('@' + handle)
    await text(device.userCode)
    await text('Can: Upload private builds.')
    await text('Can’t: Publish, edit or delete games, or manage your account.')
    await root.getByRole('checkbox').check()
    await click('Allow access')
    await text('Access approved. Return to your terminal to finish signing in.')
    const login = await cli('login', '--poll', '--wait')
    authorized = true
    check(login.status === 'completed' && login.scope === 'deploy')
    const { user } = await cli('whoami')
    check(user.id === owner && user.handle === handle && user.scope === 'deploy')
    emit('deploy-only-verified', { projectId })

    step = 'link-folder'
    await root.getByRole('link', { name: 'Your games', exact: true }).click()
    await click('Upload your game')
    await text('Waiting for your agent')
    for (const [path, content] of Object.entries(files(nextLabel))) await writeFile(join(game, path), content)
    await writeFile(join(game, 'data.bin'), Buffer.alloc(3_300_000, 19))
    const { games } = await cli('games')
    const { limits } = await cli('limits')
    check(games.length === 1 && games[0].id === projectId && games[0].active === first.releaseId)
    check(limits.versions >= 2 && limits.projectBytes - limits.usedBytes > 3_400_000)
    await cli('init', '.')
    await cli('check', '.', '--no-build', '--no-install')
    check((await cli('link', projectId, '--account', handle)).game.id === projectId)
    step = 'deploy-folder'
    const upload = await cli('deploy', '.', '--account', handle, '--game', projectId, '--patch',
      '--no-install', '--no-build', '--yes', '--update-title', 'Folder update')
    check(upload.game.id === projectId && upload.releaseId !== first.releaseId)
    const status = await cli('status', upload.deploymentId, '--watch', '--account', handle)
    check(status.stage === 'ready' && status.review === 'passed' && !status.publishedUrl &&
      status.game.active === first.releaseId && status.releaseId === upload.releaseId)
    const second = (await current()).deployments.find(d => d.id === upload.deploymentId)
    check(second?.releaseId === upload.releaseId && !second.archiveBytes)
    emit('folder-reviewed', ids(second))
    step = 'track-update'
    await root.getByRole('link', { name: 'Track deployment', exact: true }).click()
    await review(second.releaseId, nextLabel)
    await anonymous(live, firstLabel)
    step = 'publish-update'
    await publish(second, nextLabel)
    await anonymous(gameURL(first.releaseId), nextLabel, live)

    step = 'roll-back'
    await root.getByRole('link', { name: title, exact: true }).click()
    await heading(title)
    await confirm('Roll back', 'Replace the live release with this version?')
    // The link stays the same, so only the project shows when this is done.
    for (let i = 0; (await current()).active !== first.releaseId; i++) {
      check(i < 30)
      await page.waitForTimeout(1000)
    }
    check(await field('Game link').inputValue() === live)
    await anonymous(live, firstLabel)
    await anonymous(gameURL(second.releaseId), firstLabel, live)
    emit('rollback-verified', ids(first))
    step = 'unpublish'
    await confirm('Unpublish', 'Make this game private? Anyone using its current link will lose access.')
    await root.getByRole('button', { name: 'Restore listing' }).waitFor()
    await anonymous(live)
    await anonymous(gameURL(first.releaseId))
    step = 'delete'
    await text('Manage team and project')
    await root.getByText('Manage team and project').click()
    await confirm('Delete project', 'Permanently delete this game and all its releases?')
    await text('No games yet')
    check(!(await api('projects')).projects.length)
    removed = true
    await anonymous(live)
    emit('deleted', { projectId })
    step = 'sign-out'
    check((await cli('logout')).revoked)
    authorized = false
    await click('Sign out')
    await heading('Sign in or create an account.')
    check(!(await api('accounts')).user)
    signedIn = false
  } catch (error) {
    emit('failed-' + step, projectId ? { projectId } : {})
    throw error
  } finally {
    let clean = true
    if (authorized) {
      try { check((await cli('logout')).revoked) } catch { clean = false }
    }
    if (projectId && !removed) {
      try {
        let p = await current()
        const mutate = action => api('projects', { action, account: owner, project: projectId, revision: p.revision })
        if (p.visibility !== 'private') p = owned(await mutate('unpublish'), projectId)
        check(p.visibility === 'private')
        await mutate('delete')
        emit('cleanup-deleted', { projectId })
      } catch { clean = false }
    }
    if (signedIn) {
      try {
        await api('accounts', { action: 'logout' })
        check(!(await api('accounts')).user)
      } catch { clean = false }
    }
    await browser?.close().catch(() => { clean = false })
    await rm(folder, { recursive: true, force: true }).catch(() => { clean = false })
    if (!clean) emit('check-cleanup', projectId ? { projectId } : {})
    check(clean)
  }
  emit('signed-out')
}

const args = process.argv.slice(2)
const { OPENVR_QA_EMAIL: email, OPENVR_QA_PASSWORD: password, OPENVR_QA_HANDLE: handle } = process.env
if (!args.includes('--confirm-temporary-game') || args.some(arg => !['--confirm-temporary-game', '--pause-after-review'].includes(arg)) ||
    !email || !password || !handle || !/^[a-z0-9][a-z0-9_-]{2,19}$/i.test(handle)) {
  console.error('Set OPENVR_QA_EMAIL, OPENVR_QA_PASSWORD and OPENVR_QA_HANDLE to fresh disposable credentials.')
  console.error('Run node scripts/verify-hosting.mjs --confirm-temporary-game [--pause-after-review].')
  console.error('Creates an account, publishes two versions for people with the link, deletes that game and retains the account. Type continue at the optional pause.')
  process.exitCode = 2
} else {
  await verify({ email, password, handle }, args.includes('--pause-after-review')).catch(() => {
    emit('failed')
    process.exitCode = 1
  })
}
