import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { access, lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const exec = promisify(execFile)
const bin = fileURLToPath(new URL('../cli/openvr.mjs', import.meta.url))
async function workspace(t, custom = {}) {
  const home = await mkdtemp(join(tmpdir(), 'openvr-cli-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const cwd = join(home, 'project')
  await mkdir(cwd)
  const env = { ...process.env, OPENVR_CONFIG_DIR: join(home, 'profiles'), OPENVR_ORIGIN: 'http://127.0.0.1:1',
    HOME: home, USERPROFILE: home, OPENVR_CUSTOM_TOKEN: '', OPENVR_TOKEN: '', ...custom }
  const invoke = async (...args) => {
    const { stdout, stderr, code } = await exec(process.execPath, [bin, ...args, '--json'], { cwd, env, timeout: 20000 })
      .catch(error => { if (error.code !== 1) throw error; return error })
    let result
    try { result = JSON.parse(stdout) } catch { throw new Error('Expected one JSON result, got ' + stdout + ' (' + stderr + ')') }
    assert.equal(result.ok, code !== 1)
    return result
  }
  const run = async (...args) => {
    const result = await invoke(...args)
    assert.equal(result.ok, true, args[0] + ' failed: ' + JSON.stringify(result.error))
    return result
  }
  return { home, cwd, env, invoke, run }
}

test('CLI setup explains changes, supports no skills and protects existing instructions', async t => {
  const { home, run, invoke } = await workspace(t)
  assert.equal((await run('version')).package, 'openvr-dev')
  assert.match((await run('help')).help, /--confirm-details/)
  const plan = await run('setup', '--dry-run')
  assert.equal(plan.files.length, 4)
  assert.equal((await invoke('setup')).error.code, 'needs_approval')
  assert.equal((await run('setup', '--no-skills')).changed.length, 0)
  const path = join(home, '.agents/skills/openvr/SKILL.md')
  await assert.rejects(access(path))
  assert.equal((await run('setup','--yes')).changed.length, 4)
  assert.match(await readFile(path, 'utf8'), /authorization/)
  assert.equal((await run('setup','--yes')).changed.length, 0)
  await writeFile(path, 'local notes')
  assert.equal((await invoke('setup','--yes')).error.code, 'skill_conflict')
  assert.equal(await readFile(path, 'utf8'), 'local notes')
  assert.equal((await run('setup','--agents','codex','--force','--yes')).changed.length, 1)
  assert.match((await run('skills','show')).instructions, /approval/)
})

test('CLI builds only on request, keeps secrets and unsafe files out and points out missing assets', async t => {
  const { cwd, run, invoke } = await workspace(t, { OPENVR_TOKEN: 'never-pass-to-build', OPENVR_CUSTOM_TOKEN: 'local-token' })
  await writeFile(join(cwd, 'package.json'), JSON.stringify({ scripts: { build: 'node build.mjs' } }))
  await writeFile(join(cwd, 'build.mjs'), `import { mkdirSync, writeFileSync } from 'node:fs'
  if (process.env.OPENVR_TOKEN || process.env.OPENVR_CUSTOM_TOKEN) process.exit(1)
  mkdirSync('dist', { recursive: true })
  writeFileSync('dist/index.html', '<!doctype html><title>Cloud City</title><script src="./play.js"></script>')
  writeFileSync('dist/play.js', 'console.log(1)')
  console.log('This build log must not corrupt the JSON result')`)
  const init = await run('init', '.', '--title', 'Cloud Race')
  assert.deepEqual(init.project.build, { command: 'npm run build', output: 'dist' })
  assert.equal(init.project.players, 'Auto')
  assert.equal((await invoke('init')).error.code, 'manifest_exists')
  assert.equal((await invoke('check')).error.code, 'missing_output')
  const result = await run('check', '.', '--build', '--no-install')
  assert.equal(result.metadata.title, 'Cloud Race')
  assert.equal(result.files, 2)
  assert.equal(result.valid, true)
  assert.deepEqual((await run('check')).steps, [])
  await writeFile(join(cwd, 'dist/.env.local'), 'SECRET')
  assert.equal((await invoke('check')).error.code, 'private_files')
  await rm(join(cwd, 'dist/.env.local'))
  await rm(join(cwd, 'dist/play.js'))
  const missing = await invoke('check')
  assert.equal(missing.error.code, 'check_failed')
  assert.ok(missing.findings[0].fix)
  await symlink(join(cwd, 'build.mjs'), join(cwd, 'dist/play.js'))
  assert.equal((await invoke('check')).error.code, 'unsupported_file')
  assert.equal((await invoke('check','--output','../')).error.code, 'unsafe_path')
  assert.equal((await invoke('check','--output','/')).error.code, 'unsafe_path')
  assert.equal((await invoke('publish','--dry-run')).error.code, 'dry_run_unsupported')
})

test('CLI dev serves only approved static files over loopback, without an account', async t => {
  const { cwd, env, run } = await workspace(t)
  await writeFile(join(cwd, 'index.html'), '<title>Playable</title>')
  await run('init')
  const proc = spawn(process.execPath, [bin, 'dev', '--port', '0', '--json'], { cwd, env })
  t.after(() => proc.kill())
  const [line] = await once(createInterface({ input: proc.stdout }), 'line', { signal: AbortSignal.timeout(8000) })
  const { url } = JSON.parse(line)
  assert.match(url, /^http:\/\/127\.0\.0\.1:/)
  assert.match(await (await fetch(url)).text(), /Playable/)
  assert.equal((await fetch(url + 'openvr.json')).status, 404)
  assert.equal((await fetch(url + '%2e%2e%2fopenvr.json')).status, 404)
  assert.equal((await fetch(url, { method: 'POST' })).status, 405)
})

test('CLI uses separate site credentials and rejects unsafe overrides', async t => {
  const { env, invoke } = await workspace(t, { OPENVR_TOKEN: 'production-token' })
  assert.equal((await invoke('whoami')).error.code, 'login_required')
  env.OPENVR_ORIGIN = 'http://untrusted.test'
  assert.equal((await invoke('whoami')).error.code, 'invalid_origin')
  env.OPENVR_ORIGIN = 'https://openvr.dev/path'
  assert.equal((await invoke('login')).error.code, 'invalid_origin')
  env.OPENVR_ORIGIN = 'https://openvr.dev'
  assert.equal((await invoke('login')).error.code, 'token_override')
})

// Exercise production HTTP handlers in-process with the in-memory Blob adapter.
// Only host routing uses loopback. No live provider tokens, mail or uploads.
async function platform(t) {
  const { createServer } = await import('node:http')
  const { fixture, origin } = await import('./project-fixture.mjs')
  const { createAccounts } = await import('../library/api/accounts.mjs')
  const { writeRecord, profilePath } = await import('../library/server/auth.mjs')
  const { store, projects, account, play, games } = await fixture()
  const viewer = await account('a')
  await writeRecord(store, profilePath(viewer.id), { handle: 'creator' })
  const accounts = createAccounts({ open: async () => store, key: 'cli-test-only'.repeat(4) })
  const api = { parts: [] }
  const server = createServer(async (req, res) => {
    try {
      const bytes = []
      for await (const chunk of req) bytes.push(chunk)
      const headers = new Headers(req.headers)
      headers.set('host', new URL(origin).host)
      assert.equal(headers.get('origin'), null)
      const url = new URL(req.url, origin)
      const request = new Request(url, { method: req.method, headers, body: bytes.length ? Buffer.concat(bytes) : undefined })
      if (url.searchParams.has('part')) {
        const part = Number(url.searchParams.get('part'))
        api.parts.push(part)
        if (api.failPart === part) {
          delete api.failPart
          res.writeHead(503).end()
          return
        }
      }
      const reply = await (url.pathname === '/api/accounts' ? accounts(request) : projects(request))
      res.writeHead(reply.status, { 'content-type': reply.headers.get('content-type') })
      if (url.pathname === '/api/accounts') {
        const data = await reply.json()
        if (data.verificationUrl) data.verificationUrl = data.verificationUrl.replace(origin, api.origin)
        res.end(JSON.stringify(data))
      } else res.end(Buffer.from(await reply.arrayBuffer()))
    } catch (error) {
      res.writeHead(500).end()
      throw error
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  api.origin = 'http://127.0.0.1:' + server.address().port
  const env = await workspace(t, { OPENVR_ORIGIN: api.origin })
  async function browser(action, userCode) {
    const response = await accounts(new Request(origin + '/api/accounts', {
      method: 'POST', headers: { origin, cookie: viewer.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ action, userCode }),
    }))
    const data = await response.json()
    assert.equal(response.status, 200, data.error)
    return data
  }
  async function login(scope = 'full') {
    const pending = await env.run('login','--scope',scope)
    assert.equal((await browser('device-approve', pending.userCode)).status, 'approved')
    const completed = await env.run('login','--poll')
    assert.equal(completed.status, 'completed')
    assert.equal(completed.scope, scope)
    assert.equal(completed.user.handle, 'creator')
    assert.equal(completed.token, undefined)
  }
  return { ...env, api, browser, login, play, games, viewer, account, profile: join(env.env.OPENVR_CONFIG_DIR, encodeURIComponent(api.origin)) }
}

test('CLI login exposes only the user code, handles pending, denied and expired codes, then confirms the authorized account', async t => {
  const { run, invoke, browser, login, profile } = await platform(t)
  const pending = await run('login')
  assert.equal(pending.scope, 'deploy')
  assert.equal(pending.status, 'pending')
  assert.equal(pending.deviceCode, undefined)
  assert.ok(pending.verificationUrl.endsWith('/#device/' + pending.userCode))
  assert.equal((await run('login','--poll')).status, 'pending')
  await browser('device-deny', pending.userCode)
  assert.equal((await invoke('login','--poll')).error.code, 'device_denied')
  assert.equal((await invoke('login','--poll')).error.code, 'missing_login')
  await run('login')
  const device = join(profile, 'device.json')
  const expired = JSON.parse(await readFile(device))
  expired.expiresAt = new Date(0).toISOString()
  await writeFile(device, JSON.stringify(expired))
  assert.equal((await invoke('login','--poll')).error.code, 'device_expired')
  await login()
  if (process.platform !== 'win32') assert.equal((await lstat(join(profile, 'auth.json'))).mode & 0o777, 0o600)
  assert.equal((await run('whoami')).user.handle, 'creator')
  assert.equal((await invoke('whoami','--account','another')).error.code, 'wrong_account')
  assert.equal((await invoke('tokens','create','--name','build')).error.code, 'needs_approval')
  const created = await run('tokens','create','--name','build','--yes')
  assert.equal(created.scope, 'deploy')
  assert.ok(created.token)
  assert.ok((await run('tokens')).tokens.some(token => token.id === created.id))
  await run('token','revoke',created.id,'--yes')
  assert.ok(!(await run('tokens')).tokens.some(token => token.id === created.id))
  await run('logout')
  assert.equal((await invoke('whoami')).error.code, 'login_required')
})

test('CLI authorizes a terminal, previews, reviews and publishes with explicit approval, then updates and rolls back', async t => {
  const { cwd, run, invoke, login, home, env } = await platform(t)
  await login()
  await writeFile(join(cwd, 'index.html'), '<!doctype html><title>City</title><script src="play.js"></script>')
  await writeFile(join(cwd, 'play.js'), 'console.log(1)')
  await run('init', '.', '--title', 'First game', '--controls', 'WASD')
  const unlinked = await invoke('deploy', '.', '--yes')
  assert.equal(unlinked.error.code, 'link_required')
  assert.equal(unlinked.limits.usedProjects, 0)
  assert.equal((await invoke('deploy', '.', '--new')).error.code, 'needs_approval')
  assert.equal((await run('deploy', '.', '--dry-run')).uploaded, false)
  assert.equal((await run('games')).games.length, 0)
  const first = await run('deploy', '.', '--new', '--yes', '--preview-only')
  assert.equal(first.stage, 'ready')
  assert.equal(first.review, 'passed')
  assert.ok(first.trackingUrl.endsWith('#deployment/' + first.deploymentId))
  assert.ok(first.previewUrl.endsWith('#preview/' + first.deploymentId))
  assert.equal(first.publishedUrl, null)
  assert.equal((await run('open','--preview')).url, first.previewUrl)
  assert.equal((await run('status','--watch')).releaseId, first.releaseId)
  assert.equal((await run('submit',first.releaseId,'--yes')).review, 'passed')
  const publish = ['publish', first.releaseId, '--visibility', 'unlisted', '--yes']
  assert.equal((await invoke(...publish)).error.code, 'confirm_details')
  assert.equal((await invoke('publish','--yes','--visibility','public','--confirm-details')).error.code, 'choose_release')
  assert.equal((await invoke(...publish,'--confirm-details','--preview-only')).error.code, 'unsupported_option')
  const live = await run(...publish, '--confirm-details','--title','Website title')
  assert.ok(live.publishedUrl.startsWith('https://'))
  assert.equal(live.game.visibility, 'unlisted')
  assert.equal((await run('open')).url, live.publishedUrl)
  await run('details','--description','Edited on the website','--yes')
  await writeFile(join(cwd, 'play.js'), 'console.log(2)')
  const second = await run('deploy', '.', '--minor', '--update-title', 'Level 2', '--notes', 'New streets', '--yes')
  assert.equal(second.game.active, first.releaseId)
  assert.equal(second.game.title, 'Website title')
  assert.equal(second.publishedUrl, null)
  assert.notEqual(second.releaseId, first.releaseId)
  assert.equal((await run('releases')).releases[0].number, '1.1.0')
  assert.equal((await run('deployments')).deployments.length, 2)
  assert.equal((await run('notes',second.releaseId)).release.update.title, 'Level 2')
  assert.equal((await run('release-notes',second.releaseId,'--notes','Updated','--yes')).release.update.notes, 'Updated')
  const newLive = await run('publish',second.releaseId,'--visibility','public','--yes','--confirm-details')
  assert.equal(newLive.details.description, 'Edited on the website')
  assert.equal(newLive.details.title, 'Website title')
  assert.equal(newLive.publishedUrl, live.publishedUrl, 'every release opens at the same link')
  assert.equal((await run('rollback',first.releaseId,'--yes')).publishedUrl, live.publishedUrl)
  assert.equal((await run('listing','unlisted','--yes')).game.visibility, 'unlisted')
  assert.equal((await run('unpublish','--yes')).game.visibility, 'private')
  assert.equal((await run('restore','--yes')).game.visibility, 'unlisted')
  assert.equal((await run('limits')).limits.usedProjects, 1)
  assert.ok(Array.isArray((await run('jams')).jams))
  assert.equal((await run('statistics')).stats.plays, 0)
  assert.deepEqual((await run('related','--clear','--yes')).related, [])
  const file = join(home, 'achievements.json')
  await writeFile(file, JSON.stringify([{ id:'first-run', title:'First run' }]))
  assert.equal((await run('achievements','--file',file,'--yes')).achievements[0].title, 'First run')
  const png = join(home,'image.png')
  await writeFile(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'))
  assert.ok((await run('banner',png,'--yes')).media.banner)
  assert.ok((await run('share-image',png,'--yes')).media.share)
  assert.ok((await run('media',png,'--yes')).media.cover)
  const destination = join(home,'archive')
  await run('pull', destination, '--release', first.releaseId)
  assert.equal(await readFile(join(destination,'play.js'), 'utf8'), 'console.log(1)')
  assert.equal((await invoke('pull',destination)).error.code,'exists')
  assert.equal((await run('pull','--metadata','--yes')).details.title, 'Website title')
  await run('link',first.game.id,destination)
  assert.equal((await run('details','--dir',destination)).details.title, 'Website title')
  const teammate = 'b'.repeat(32)
  assert.deepEqual((await run('team','grant',teammate,'--yes')).members, [teammate])
  assert.deepEqual((await run('team')).members, [teammate])
  assert.deepEqual((await run('team','revoke',teammate,'--yes')).members, [])
  assert.equal((await invoke('remove',first.releaseId,'--yes')).error.code,'active_release')
  assert.equal((await run('remove',second.releaseId,'--yes')).removed,second.releaseId)
  const token = await run('tokens','create','--name','review','--yes')
  env.OPENVR_CUSTOM_TOKEN = token.token
  assert.equal((await run('whoami')).user.scope, 'deploy')
  const third = await run('deploy','--yes')
  assert.equal((await invoke('publish',third.releaseId,'--visibility','public','--yes','--confirm-details')).error.code, 'scope_required')
  assert.equal((await invoke('delete','--game',first.game.id,'--yes')).error.code, 'scope_required')
  delete env.OPENVR_CUSTOM_TOKEN
  assert.equal((await invoke('delete','--yes')).error.code,'game_required')
  assert.equal((await run('delete','--game',first.game.id,'--yes')).deleted, first.game.id)
  assert.equal((await run('games')).games.length, 0)
})

test('CLI resumes after a dropped upload and supports discarding a blocked upload', async t => {
  const { api, cwd, run, invoke, login } = await platform(t)
  await login('deploy')
  await writeFile(join(cwd, 'index.html'), '<!doctype html><title>New world</title>')
  const assets = join(cwd, 'assets.bin')
  await writeFile(assets, Buffer.alloc(4 * 1024 ** 2, 2))
  api.failPart = 1
  const first = await invoke('deploy','--new','--yes')
  assert.equal(first.ok, false)
  assert.ok(first.deploymentId)
  assert.equal((await run('status')).stage, 'uploading')
  const done = await run('deploy','--yes')
  assert.equal(done.deploymentId, first.deploymentId)
  assert.equal(done.review, 'passed')
  assert.deepEqual(api.parts,[0,1,1])
  api.failPart = 0
  const partial = await invoke('deploy','--yes')
  assert.equal(partial.ok,false)
  await writeFile(assets, Buffer.alloc(256, 1))
  assert.equal((await invoke('deploy','--yes')).error.code, 'upload_busy')
  await run('discard',partial.deploymentId,'--yes')
  assert.equal((await run('deploy','--yes')).review, 'passed')
})

test('one approved publish sign-in takes a game from login to a public link and stops short of deleting it', async t => {
  const { cwd, home, run, invoke, browser, play, games, viewer } = await platform(t)
  const pending = await run('login','--scope','publish')
  assert.equal(pending.scope,'publish')
  assert.equal((await invoke('whoami')).error.code,'login_required')
  const shown = await browser('device-info',pending.userCode)
  assert.equal(shown.scope,'publish')
  await browser('device-approve',pending.userCode)
  assert.equal((await run('login','--poll','--wait')).scope,'publish')
  assert.equal((await run('whoami','--account','creator')).user.scope,'publish')
  await writeFile(join(cwd,'index.html'),'<!doctype html><title>Ramp</title><script src="play.js"></script>')
  await writeFile(join(cwd,'play.js'),'window.level = 1')
  await run('check','.')
  const uploaded = await run('deploy','.','--no-build','--account','creator','--new','--yes')
  assert.equal(uploaded.review,'passed')
  assert.equal(uploaded.publishedUrl,null)
  const png = join(home,'cover.png')
  await writeFile(png,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'))
  assert(( await run('media',png,'--kind','cover','--yes')).media.cover)
  const args = ['--visibility','public','--confirm-details','--yes']
  const live = await run('publish',uploaded.releaseId,...args,'--title','Ramp Rider','--description','Ride the ramp.','--genre','Racing')
  assert.equal(live.details.title,'Ramp Rider')
  assert.equal(live.game.visibility,'public')
  assert.equal(live.game.nameHidden,false)
  assert.match(live.message,/picks the games on its homepage/)
  assert.equal((await run('status',uploaded.deploymentId)).publishedUrl,live.publishedUrl)
  const visit = () => play(new Request(live.publishedUrl))
  assert.equal((await visit()).status,200)
  assert.deepEqual(await games(),[])

  // An update keeps the link. The name can be hidden and shown when publishing.
  await writeFile(join(cwd,'play.js'),'window.level = 2')
  const next = await run('deploy','.','--no-build','--yes')
  const hidden = await run('publish',next.releaseId,...args,'--hide-name')
  assert.equal(hidden.publishedUrl,live.publishedUrl)
  assert.equal(hidden.game.nameHidden,true)
  assert.match(await (await play(new Request(live.publishedUrl + 'play.js'))).text(),/level = 2/)
  assert.equal((await run('listing','unlisted','--yes')).game.nameHidden,true)
  assert.equal((await run('publish',next.releaseId,...args,'--show-name')).game.nameHidden,false)
  assert.equal((await invoke('publish',next.releaseId,...args,'--show-name','--hide-name')).error.code,'incompatible_options')

  // The terminal says no first, and the server says no if a terminal does not ask.
  for (const command of [['delete','--game',live.game.id],['remove',uploaded.releaseId],['team','grant','b'.repeat(32)]]) {
    assert.equal((await invoke(...command,'--yes')).error.code,'scope_required',command[0])
  }
  assert.equal((await invoke('tokens')).error.code,'invalid_request')
  assert.equal((await invoke('tokens','create','--name','more','--scope','full','--yes')).ok,false)
  assert.equal((await invoke('pull',join(home,'copy'))).ok,false)
  assert.equal((await viewer.read()).projects.length,1)
  assert.equal((await visit()).status,200)
})

test('a game link comes from openvr.json or --link, is checked before asking, and stays through updates and renames', async t => {
  const { cwd, run, invoke, login, play, account, viewer } = await platform(t)
  await login('publish')
  const other = await account('b', { handle: 'someone' })
  const rival = (await other.upload(await other.create({ title: 'Neon Rally' }))).projects[0]
  assert.equal((await other.action(rival, 'publish', { version: rival.versions[0].id, visibility: 'public' })).projects[0].link, 'neon-rally')

  const manifest = link => writeFile(join(cwd, 'openvr.json'), JSON.stringify({ version: 1, title: 'Neon Rally', link }))
  await manifest('neon-rally')
  await writeFile(join(cwd, 'index.html'), '<!doctype html><title>Neon Rally</title>')
  const first = await run('deploy', '.', '--no-build', '--new', '--yes')
  const go = ['--visibility', 'public', '--confirm-details', '--yes']
  const publish = (...more) => invoke('publish', first.releaseId, ...go, ...more)
  const refused = (result, message, suggestion) => {
    assert.equal(result.error.code, 'link_unavailable')
    assert.match(result.error.message, message)
    assert.equal(result.suggestion, suggestion)
    assert.equal(result.error.fix, 'Try --link ' + suggestion + '.')
    assert.doesNotMatch(JSON.stringify(result), /someone|b{32}/, 'never says who holds a name')
  }
  // Nothing goes live while the wanted name is taken, reserved or malformed.
  refused(await publish(), /taken/, 'neon-rally-game')
  refused(await publish('--link', 'neon-rally'), /taken/, 'neon-rally-game')
  refused(await publish('--link', 'admin'), /reserved/, 'neon-rally-game')
  refused(await publish('--link', 'Neon_Rally'), /3 to 40/, 'neon-rally-game')
  const secret = await invoke('publish', first.releaseId, '--visibility', 'private', '--confirm-details', '--yes', '--link', 'sky-drift')
  assert.equal(secret.error.code, 'link_private')
  assert.equal((await invoke('deploy', '--link', 'sky-drift')).error.code, 'unsupported_option')
  assert.equal((await run('games')).games[0].active, null)

  // The unconfirmed proposal shows the link. --link wins over openvr.json.
  await manifest('sky-drift')
  const ask = ['publish', first.releaseId, '--visibility', 'public', '--yes']
  const proposal = await invoke(...ask)
  assert.equal(proposal.error.code, 'confirm_details')
  assert.equal(proposal.link, 'https://sky-drift.openvr.dev/')
  assert.equal((await invoke(...ask, '--link', 'night-run')).link, 'https://night-run.openvr.dev/')
  assert.equal((await viewer.read()).projects[0].link, null, 'asking claims nothing')
  await manifest(undefined)
  assert.equal((await invoke(...ask)).link, 'https://neon-rally-game.openvr.dev/')
  await manifest(7)
  assert.equal((await invoke(...ask)).error.code, 'invalid_manifest')
  await manifest('sky-drift')
  const live = await run('publish', first.releaseId, ...go)
  assert.equal(live.publishedUrl, 'https://sky-drift.openvr.dev/')
  assert.equal(live.game.link, 'sky-drift')

  // Once a game has a link, openvr.json no longer moves it.
  await manifest('other-name')
  await writeFile(join(cwd, 'index.html'), '<!doctype html><title>Neon Rally 2</title>')
  const second = await run('deploy', '.', '--no-build', '--yes')
  assert.equal((await run('publish', second.releaseId, ...go)).publishedUrl, live.publishedUrl)

  // A rename needs a yes, and the old link leads to the new one.
  const visit = name => play(new Request('https://' + name + '.openvr.dev/'))
  assert.equal((await invoke('rename')).error.code, 'missing_link')
  refused(await invoke('rename', 'neon-rally', '--yes'), /taken/, 'neon-rally-game')
  const asked = await invoke('rename', 'night-run')
  assert.equal(asked.error.code, 'needs_approval')
  assert.equal(asked.link, 'https://night-run.openvr.dev/')
  assert.match(asked.error.message, /old link will lead there.*stays at the old link/)
  assert.equal((await visit('night-run')).status, 404)
  assert.equal((await run('rename', 'night-run', '--yes')).game.link, 'night-run')
  assert.equal((await visit('night-run')).status, 200)
  const moved = await visit('sky-drift')
  assert([302, 307, 308].includes(moved.status), String(moved.status))
  assert.equal(moved.headers.get('location'), 'https://night-run.openvr.dev/')
  assert.equal((await run('publish', second.releaseId, ...go, '--link', 'sky-drift')).publishedUrl, 'https://sky-drift.openvr.dev/')
  assert.equal((await visit('night-run')).headers.get('location'), 'https://sky-drift.openvr.dev/')
})

test('an upload-only terminal cannot choose or change a link', async t => {
  const { cwd, run, invoke, login } = await platform(t)
  await login('deploy')
  await writeFile(join(cwd, 'index.html'), '<!doctype html><title>Quiet</title>')
  const { releaseId } = await run('deploy', '.', '--no-build', '--new', '--yes')
  assert.equal((await invoke('rename', 'quiet-place', '--yes')).error.code, 'scope_required')
  assert.equal((await invoke('publish', releaseId, '--visibility', 'public', '--link', 'quiet-place', '--confirm-details', '--yes')).error.code, 'scope_required')
})
