// Exercise the browser and terminal through the real authorization endpoints.
// The same in-memory store is used by accounts, projects and game delivery.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import { createAccounts } from '../library/api/accounts.mjs'
import { allows } from '../cli/scopes.mjs'
import { getUser } from '../library/server/auth.mjs'
import { ticket } from '../library/server/preview.mjs'
import { fixture, game, origin } from './project-fixture.mjs'

async function setup() {
  const db = await fixture()
  const accounts = createAccounts({ open: async () => db.store, key: randomBytes(32).toString('hex') })
  const owner = await db.account('a'), other = await db.account('b')
  const project = (await owner.upload(await owner.create(), game('owner-only'))).projects[0]
  const version = project.versions[0]
  const api = origin + '/api/projects'
  const base = '?project=' + project.id + '&version=' + version.id
  const read = (query, headers) => db.projects(new Request(api + base + '&' + query, { headers }))
  const issue = async (creator, scope) => {
    const response = await accounts(new Request(origin + '/api/accounts', {
      method: 'POST', headers: { origin, cookie:creator.cookie, 'content-type':'application/json' },
      body:JSON.stringify({ action:'token-create', name:'test terminal', scope }),
    }))
    assert.equal(response.status,200)
    return { authorization:'Bearer ' + (await response.json()).token }
  }
  const grant = (creator = owner, row = project) => creator.action(row, 'preview', { version:version.id })
  return { ...db, owner, other, project, version, read, issue, grant }
}

const previewCookie = async (exchange, proof) => {
  const res = await exchange(proof)
  assert.equal(res.status,303)
  assert.equal(res.headers.get('cache-control'),'private, no-store')
  return res.headers.get('set-cookie').split(';')[0]
}

test('deploy-only terminals can upload, but cannot list or download build files, obtain previews or expand permissions', async () => {
  const { owner, store, project, projects, version, issue, read, get } = await setup()
  const deploy = await issue(owner,'deploy')
  const full = await issue(owner,'full')
  const url = origin + '/api/projects'
  const metadata = await projects(new Request(url, { headers:deploy }))
  assert.equal(metadata.status,200)
  assert.equal((await metadata.json()).projects[0].id,project.id)
  for (const query of ['files=1','file=index.html','file=app.js','files=1&file=app.js']) {
    for (const headers of [deploy, { ...deploy, cookie:owner.cookie }]) {
      const response = await read(query, headers)
      assert.equal(response.status,403)
      assert.doesNotMatch(await response.text(), /owner-only|app\.js|index\.html/)
    }
  }
  assert.equal((await read('files=1',full)).status,200)
  assert.match(await (await read('file=app.js',full)).text(), /owner-only/)
  for (const headers of [deploy,full]) {
    const user = await getUser(new Request(url, { headers }),store)
    assert(user.terminal)
    assert.throws(() => ticket('unused', version.id, user, project.revision, Date.now()), { status:403 })
    const preview = await projects(new Request(url, {
      method:'POST', headers:{ ...headers, 'content-type':'application/json' },
      body:JSON.stringify({ action:'preview', project:project.id, revision:project.revision, version:version.id }),
    }))
    assert.equal(preview.status,403)
    assert.equal((await preview.json()).token,undefined)
    assert.equal((await get(version,'app.js',headers)).status,404)
  }
  const newer = (await owner.upload(project,game('next'),200,deploy)).projects[0]
  assert.equal(newer.versions.length,2)
  assert.equal(newer.visibility,'private')
  for (const action of ['grant','publish','restore','listing','delete']) {
    await owner.send({ action, project:project.id, revision:newer.revision, member:'c'.repeat(32),
      visibility:'public', version:version.id },403,deploy)
  }
})

test('publish terminals can upload, publish and set details and images, but not delete, change the team or manage access', async () => {
  const { owner, project, issue, read, games, store } = await setup()
  const terminal = await issue(owner,'publish')
  let row = (await owner.upload(project,game('next'),200,terminal)).projects[0]
  const act = async (action, extra, status = 200) => {
    const data = await owner.send({ action, project:row.id, revision:row.revision, ...extra },status,{ ...terminal, cookie:'' })
    if (status === 200) row = data.projects.find(p => p.id === row.id)
    return data
  }
  const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  const version = row.versions[0].id
  await act('media',{ kind:'cover', image })
  await act('details',{ details:{ title:'From a terminal' } })
  await act('publish',{ version, visibility:'public' })
  assert.equal(row.visibility,'public')
  assert.equal(row.title,'From a terminal')
  assert(row.media.cover)
  assert.deepEqual(await games(),[], 'the homepage still needs an admin')
  await act('notes',{ version, update:{ notes:'Fixed a ramp' } })
  await act('unpublish')
  await act('restore')
  await act('listing',{ visibility:'unlisted' })
  await act('rollback',{ version:row.versions[1].id, visibility:'public' })
  const before = JSON.stringify((await store.record('projects/v1/records/' + row.id + '.json')).data)
  for (const [action, extra] of [['delete'],['remove',{ version }],['grant',{ member:'c'.repeat(32) }],['revoke',{ member:'c'.repeat(32) }],['invented']]) {
    assert.equal((await act(action,extra,403)).code,'publish_only',action)
  }
  assert.equal((await act('preview',{ version },403)).token,undefined)
  assert.equal(JSON.stringify((await store.record('projects/v1/records/' + row.id + '.json')).data),before)
  for (const query of ['files=1','file=app.js']) assert.equal((await read(query,terminal)).status,403)

  // No way to list, create or revoke tokens, approve a terminal or reach the admin page.
  const accounts = createAccounts({ open: async () => store, key: randomBytes(32).toString('hex') })
  const call = (input, headers) => accounts(new Request(origin + '/api/accounts', {
    method:'POST', headers:{ 'content-type':'application/json', ...headers }, body:JSON.stringify(input) }))
  const pending = await (await call({ action:'device-start', scope:'full' })).json()
  for (const input of [{ action:'tokens' },{ action:'token-create', name:'more', scope:'full' },{ action:'token-revoke', id:'a'.repeat(64) },
    { action:'device-info', userCode:pending.userCode },{ action:'device-approve', userCode:pending.userCode }]) {
    assert.equal((await call(input,terminal)).status,403,input.action)
  }
  assert.equal((await (await call({ action:'device-poll', deviceCode:pending.deviceCode })).json()).status,'pending')
  assert.equal((await call({ action:'device-start', scope:'Publish' })).status,400)

  // A scope this server does not know gets nothing.
  for (const scope of ['everything','constructor','',undefined]) assert.equal(allows(scope,'publish'),false)
  assert.equal(allows('deploy','publish'),false)
})

test('only current team members may read private builds and revocation withdraws outstanding access on every path', async () => {
  const { project, version, owner, other, issue, grant, read, get, exchange } = await setup()
  const terminal = await issue(other,'full')
  const browser = { cookie:other.cookie }
  const checkReads = async status => {
    for (const headers of [browser, terminal]) for (const query of ['files=1','file=app.js']) {
      const res = await read(query,headers)
      assert.equal(res.status,status)
      if (status !== 200) assert.doesNotMatch(await res.text(), /owner-only|app\.js/)
    }
  }
  await checkReads(404)
  assert.equal((await read('file=app.js',{})).status,401)
  const team = (await owner.action(project,'grant',{ member:other.id })).projects[0]
  await checkReads(200)
  const proof = await grant(other,team)
  const cookie = await previewCookie(exchange,proof)
  const file = await get(version,'app.js',{ cookie })
  assert.match(await file.text(), /owner-only/)
  const updated = (await owner.action(team,'revoke',{ member:other.id })).projects[0]
  await checkReads(404)
  assert.equal((await exchange(proof)).status,404)
  for (const method of ['GET','HEAD']) {
    const denied = await get(version,'app.js',{ cookie, 'if-none-match': file.headers.get('etag'), range:'bytes=0-1' },method)
    assert.equal(denied.status,404)
    for (const field of ['content-range','etag','set-cookie']) assert.equal(denied.headers.get(field),null)
  }
  // Re-adding a member does not resurrect a ticket tied to the old ACL.
  const restored = (await owner.action(updated,'grant',{ member:other.id })).projects[0]
  assert.equal((await get(version,'app.js',{ cookie })).status,404)
  assert.equal((await exchange(proof)).status,404)
  assert.equal((await exchange(await grant(other,restored))).status,303)
})

test('a preview rechecks the identity, lifetime and type of the issuing session at exchange and during playback', async () => {
  const { store, owner, other, grant, exchange, get, version } = await setup()
  const proof = await grant()
  const cookie = await previewCookie(exchange,proof)
  assert.equal((await get(version,'app.js',{ cookie })).status,200)
  const original = await store.record(owner.session)
  for (const changes of [{ terminal:true, scope:'full' }, { terminal:true, scope:'deploy' }, { scope:'deploy' },
    { id:other.id }, { expires:0 }]) {
    const latest = await store.record(owner.session)
    assert(await store.save(owner.session,{ ...original.data, ...changes },latest.etag))
    const denied = await exchange(proof)
    assert.equal(denied.status,404)
    assert.equal(denied.headers.get('set-cookie'),null)
    assert.equal((await get(version,'app.js',{ cookie })).status,404)
  }
})

test('preview credentials stay on one game origin, reject ambiguous requests and preserve anonymous live play', async () => {
  const { owner, project, version, grant, exchange, get, play, issue } = await setup()
  const proof = await grant()
  const cookie = await previewCookie(exchange,proof)
  const deploy = await issue(owner,'deploy')
  const post = (url,body,extra) => play(new Request(url,{ method:'POST',
    headers:{ origin, ...extra }, body:new URLSearchParams(body) }))
  const token = proof.token
  for (const denied of [
    await post(version.url + '?token=unused',{ token }),
    await post(version.url,{ token },deploy),
    await post(version.url,[['token',token],['token','second']]),
    await post(version.url,{ token, account:'unrelated' }),
  ]) {
    assert.ok([404,405].includes(denied.status))
    assert.equal(denied.headers.get('set-cookie'),null)
  }
  for (const headers of [
    { cookie, ...deploy }, { cookie: cookie + '; ' + cookie },
    { cookie, origin:'https://another.play.openvr.dev' },
    { cookie, 'sec-fetch-site':'same-site', 'sec-fetch-dest':'script' },
    { cookie, 'sec-fetch-site':'cross-site', 'sec-fetch-dest':'empty' },
  ]) assert.equal((await get(version,'app.js',headers)).status,404)
  const asset = await get(version,'app.js',{ cookie, origin:new URL(version.url).origin, 'sec-fetch-site':'same-origin' })
  assert.equal(asset.status,200)
  assert.equal(asset.headers.get('cross-origin-resource-policy'),'same-origin')
  const live = (await owner.action(project,'publish',{ version:version.id, visibility:'unlisted' })).projects[0]
  assert.equal((await get(live,'app.js')).status,200)
  assert.equal((await get(version,'app.js')).status,302)
  await owner.action(live,'unpublish')
  assert.equal((await get(version,'app.js')).status,404)
  assert.equal((await get(version,'app.js',{ cookie })).status,404)
})

// Someone else's game, tried through every action and both upload routes.
test('nobody but the owner and current team can change a game, take its link or read its files', async () => {
  const db = await setup()
  const { owner, other, store, projects, admin, issue } = db
  const removed = await db.account('c')
  let row = (await owner.action(db.project,'publish',{ version:db.version.id, visibility:'public', link:'owner-game' })).projects[0]
  row = (await owner.action(row,'grant',{ member:removed.id })).projects[0]
  row = (await owner.action(row,'revoke',{ member:removed.id })).projects[0]
  const api = origin + '/api/projects'
  const callers = [
    ['another account',{ cookie:other.cookie, origin },404],
    ['another account naming the owner',{ cookie:other.cookie, origin, 'x-openvr-account':owner.id },409],
    ['a removed collaborator',{ cookie:removed.cookie, origin },404],
    ...await Promise.all(['deploy','publish','full'].map(async scope => ['another account’s ' + scope + ' terminal',await issue(other,scope),404])),
    ['a signed-out visitor',{ origin },401],
    ['an invalid token',{ authorization:'Bearer ' + 'f'.repeat(64) },401],
  ]
  const stored = () => JSON.stringify([...db.rows].filter(([key]) => /^(?:projects\/|releases\/)/.test(key)).map(([key, { etag }]) => [key, etag]))
  const actions = ['begin','advance','submit','discard','details','notes','media','achievements','related','unpublish','restore','listing',
    'rollback','publish','rename','remove','grant','revoke','delete','preview','add','feature','official','category','unlink','offline','invented']
  const before = stored()
  for (const [who, headers, status] of callers) {
    const refused = async (response, what) => {
      assert.equal(response.status,status,who + ': ' + what)
      assert.doesNotMatch(await response.text(),/owner-only|app\.js|token|revision/,who + ': ' + what)
    }
    const send = (body, type, query = '') => projects(new Request(api + query,{ method:'POST', body,
      headers:{ ...headers, 'content-type':type, 'x-openvr-rights':'confirmed' } }))
    await Promise.all(actions.map(async action => refused(await send(JSON.stringify({ action, project:row.id, revision:row.revision,
      version:db.version.id, visibility:'public', member:other.id, owner:other.id, category:'Action', link:'stolen-game',
      details:{ title:'Stolen', genre:'Action' } }),'application/json'),action)))
    await refused(await send(game('stolen'),'application/zip','?project=' + row.id + '&revision=' + row.revision),'upload')
    await refused(await send(game('stolen'),'application/octet-stream','?project=' + row.id + '&deployment=' + db.version.id + '&part=0'),'part')
    if (status === 409) continue // Reads have no destination account to confirm.
    for (const query of ['files=1','file=app.js','stats=1','link=stolen-game']) {
      const response = await db.read(query,headers)
      // An upload-only terminal is refused by its scope before the game is looked up.
      assert([status,403].includes(response.status),who + ': ' + query)
      assert.doesNotMatch(await response.text(),/owner-only|"files"|plays/,who + ': ' + query)
    }
  }
  assert.equal(stored(),before,'nothing was written')

  // A copy is a separate game, and cannot use a name that belongs to someone else.
  const copy = (await other.upload(await other.create({ id:row.id, owner:owner.id }),game('copy'))).projects[0]
  assert.notEqual(copy.id,row.id)
  assert.equal(copy.owner,other.id)
  const take = async () => {
    const result = await other.action(copy,'publish',{ version:copy.versions[0].id, visibility:'public', link:'owner-game' },409)
    assert.doesNotMatch(JSON.stringify(result),new RegExp(owner.id + '|' + row.id))
  }
  await take()
  assert.equal((await store.record('projects/v1/names/owner-game.json')).data.project,row.id)

  // The admin page wants a listed Google session, whoever owns the game.
  db.admins.list = 'admin@example.com'
  const decide = headers => admin(new Request(origin + '/api/admin',{ method:'POST', headers:{ origin, 'content-type':'application/json', ...headers },
    body:JSON.stringify({ action:'category', id:row.id, category:'Action' }) }))
  for (const [headers, status] of [[{ cookie:owner.cookie },403],[{ cookie:other.cookie },403],[await issue(owner,'full'),403],[{},401]]) {
    assert.equal((await decide(headers)).status,status)
    assert.equal((await admin(new Request(origin + '/api/admin',{ headers }))).status,status)
  }

  // The owner still can, and deleting the game does not hand over its name.
  const mine = (await owner.action(row,'details',{ details:{ title:'Renamed by its owner' } })).projects[0]
  assert.deepEqual([mine.title, mine.owner, mine.members, mine.category],['Renamed by its owner',owner.id,[],'Other'])
  await owner.action(mine,'delete')
  await take()
})
