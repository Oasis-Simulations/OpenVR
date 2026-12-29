// Exercise the browser and terminal through the real authorization endpoints.
// The same in-memory store is used by accounts, projects and game delivery.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import { createAccounts } from '../library/api/accounts.mjs'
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
  assert.equal((await get(version,'app.js')).status,200)
  await owner.action(live,'unpublish')
  assert.equal((await get(version,'app.js')).status,404)
  assert.equal((await get(version,'app.js',{ cookie })).status,404)
})
