// The default suite never opens a connection. With OPENVR_TEST_POSTGRES=1,
// use the restricted runtime connection after applying the hosting migration.
// Only the metadata adapter receives a transaction. All game bytes stay local.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import { database, frozenStore, metadataKey, postgresStore } from '../library/server/metadata.mjs'
import { hash, profilePath, publicHandle, sessionPath, sessionValid, writeRecord } from '../library/server/auth.mjs'
import { findProfile, handleAction, terminalAction } from '../library/server/identity.mjs'
import { authorizedRecord, changeProject, createProject, myProjects, officialGames, projectRecord, publicGames } from '../library/server/projects.mjs'
import { curate, dismissReport, openReports, overview, saveReport, takeOffline } from '../library/server/moderation.mjs'
import { checkName, nameHolder, namePath } from '../library/server/names.mjs'
import { recordPlay, stats, statsKey } from '../library/server/presentation.mjs'
import { fixture, game } from './project-fixture.mjs'

const projectPath = id => 'projects/v1/records/' + id + '.json'
const accountIndex = id => 'projects/v1/accounts/' + id + '/'
const terminalIndex = id => 'accounts/terminals/' + id + '/'
const publicIndex = 'projects/v1/public/'
const featuredIndex = 'projects/v1/featured/'
const listedIndex = 'projects/v1/listed/'
const officialIndex = 'projects/v1/official/'
const blockedIndex = 'projects/v1/blocked/'
const hex = n => randomBytes(n).toString('hex')

test('migration freeze preserves reads and binary operations while refusing all metadata writes', async () => {
  const id = hex(16), credential = sessionPath(hex(32))
  const { store, rows } = await fixture()
  await writeRecord(store, credential, { id, expires:1 })
  const frozen = frozenStore(store)
  assert.deepEqual((await frozen.record(credential)).data, { id, expires:1 })
  assert.equal(JSON.parse(Buffer.from(await frozen.read(credential)).toString()).id,id)
  const archive = 'releases/' + 'a'.repeat(26) + '/pack'
  const bytes = Buffer.from('local game data')
  await frozen.put(archive,bytes,'application/octet-stream')
  assert.deepEqual(Buffer.from(await frozen.read(archive)),bytes)
  for (const attempt of [
    () => frozen.save(projectPath('game'), { id:'game' }),
    () => frozen.point(publicIndex + 'game'),
    () => frozen.claimHandle(id,'creator'),
    () => frozen.put(sessionPath(hex(32)),Buffer.from('{}'),'application/json'),
    () => frozen.remove(credential),
    () => frozen.removeMany([archive,credential]),
  ]) await assert.rejects(async () => attempt(), /storage is being upgraded/)
  assert.equal(rows.size,2)
  await frozen.remove(archive)
  assert.equal(rows.size,1)
  assert(rows.has(credential))
})

test('only known OpenVR keys and supported index cursors reach metadata storage', async () => {
  const account = hex(16), digest = hex(32)
  for (const [path,table,id] of [
    [profilePath(account),'profiles',account],
    ['accounts/handles/test_user-05.json','handles','test_user-05'],
    [sessionPath(digest),'credentials','sessions/' + digest],
    ['accounts/devices/' + digest + '.json','credentials','devices/' + digest],
    ['accounts/codes/' + digest + '.json','credentials','codes/' + digest],
    [projectPath('room-3'),'projects','room-3'],
    [statsKey('room-3'),'statistics','room-3'],
    ['projects/v1/quotas/' + account + '.json','quotas',account],
    ['reports/' + 'b'.repeat(26) + '.json','reports','b'.repeat(26)],
    ['projects/v1/names/night-garden.json','names','night-garden'],
  ]) assert.deepEqual(metadataKey(path),{ table,id })
  for (const path of ['', '../accounts', projectPath('../game'), projectPath('invalid/id'), projectPath('a'.repeat(65)),
    'projects/v1/names/ab.json', 'projects/v1/names/a--b.json', 'projects/v1/names/A.B.json', 'projects/v1/names/' + 'a'.repeat(41) + '.json',
    'projects/v1/stats/../credentials.json', profilePath('wrong'), sessionPath(digest.slice(1)),
    'accounts/handles/two/parts.json','accounts/passwords/' + digest + '.json','accounts/sessions/' + digest,
    'releases/id/manifest.json','projects/v1/images/id/cover']) {
    assert.throws(() => metadataKey(path), /Unrecognized OpenVR metadata path/)
  }
  const unused = () => assert.fail('invalid key reached a backend')
  const store = postgresStore({ put:unused, removeMany:unused, range:unused }, unused)
  await assert.rejects(store.scan('projects/v1/profiles/'), /Unsupported project index/)
  await assert.rejects(store.scan(publicIndex,'../cursor'), /Invalid page cursor/)
  await assert.rejects(store.scan(featuredIndex,'a'.repeat(65)), /Invalid page cursor/)
  await assert.rejects(store.point(projectPath('room')), /Invalid index key/)
  await assert.rejects(store.save(profilePath(account),{ handle:'safe' }), /atomic handle/)
  await assert.rejects(store.put(projectPath('room'), Buffer.from('{}')), /Credential could not be reserved/)
  await assert.rejects(store.remove(projectPath('room')), /authorized tombstone/)
  await assert.rejects(store.removeMany(['releases/id/pack',sessionPath(digest)]), /Expected game content/)
  assert.throws(() => store.range(profilePath(account),0,3), /Expected game content/)
})

async function identities(store, tx, objects, owner, teammate) {
  const name = 'Play_' + hex(6)
  const next = 'New-' + hex(6)
  assert.deepEqual(await handleAction(store, owner, { action:'claim', handle:name }),{ handle:name })
  assert.equal(await publicHandle(store,owner.id),name)
  assert.deepEqual(await findProfile(store,name.toUpperCase()),{ id:owner.id, handle:name })
  assert.deepEqual(await handleAction(store, teammate, { action:'available', handle:name.toLowerCase() }),{ available:false })
  await assert.rejects(handleAction(store, teammate, { action:'claim', handle:name.toLowerCase() }),{ status:409 })
  // Simulate a racing writer whose earlier availability check passed. A
  // unique violation aborts its SQL subtransaction until rollback to savepoint.
  const conflict = new Error('rollback conflicting claim')
  await assert.rejects(tx.savepoint(async nested => {
    assert.equal(await postgresStore(objects,nested).claimHandle(teammate.id,name.toLowerCase()),false)
    throw conflict
  }), error => error === conflict)
  await handleAction(store,owner,{ action:'claim',handle:next })
  await assert.rejects(findProfile(store,name),{ status:404 })
  await handleAction(store,teammate,{ action:'claim',handle:name })
  assert.equal((await findProfile(store,name)).id,teammate.id)
  owner.handle = next
  teammate.handle = name

  const browser = hex(32)
  const expires = Date.now() + 3_600_000
  await writeRecord(store,sessionPath(browser),{ id:owner.id, expires })
  assert.equal(await sessionValid(store,browser,owner.id),true)
  assert.equal(await sessionValid(store,browser,teammate.id),false)
  await assert.rejects(writeRecord(store,sessionPath(browser),{ id:teammate.id, expires }), /could not be reserved/)
  const expired = hex(32)
  await writeRecord(store,sessionPath(expired),{ id:owner.id, terminal:true, expires:1 })
  assert.equal(await sessionValid(store,expired,owner.id),false)
  assert.deepEqual((await store.scan(terminalIndex(owner.id))).keys,[])

  const device = await terminalAction(store,null,{ action:'device-start', scope:'deploy' })
  const poll = () => terminalAction(store,null,{ action:'device-poll', deviceCode:device.deviceCode })
  assert.equal((await poll()).status,'pending')
  const confirmation = await terminalAction(store,owner,{ action:'device-approve', userCode:device.userCode })
  assert.equal(confirmation.status,'approved')
  const result = await poll()
  assert.equal(result.status,'approved')
  assert.equal(result.scope,'deploy')
  assert.equal(result.user.id,owner.id)
  assert.equal((await poll()).status,'completed')
  assert.equal(await sessionValid(store,hash(result.token),owner.id),true)
  assert.deepEqual((await store.scan(terminalIndex(owner.id))).keys,[result.id])
  assert.deepEqual((await store.scan(terminalIndex(teammate.id))).keys,[])
  const { tokens } = await terminalAction(store,owner,{ action:'tokens' })
  assert.deepEqual(tokens.map(t => t.id),[result.id])
  await assert.rejects(terminalAction(store,teammate,{ action:'token-revoke',id:result.id }),{ status:404 })
  await terminalAction(store,owner,{ action:'token-revoke',id:result.id })
  assert.equal(await sessionValid(store,result.id,owner.id),false)
  assert.deepEqual((await store.scan(terminalIndex(owner.id))).keys,[])
}

async function projects(store, tx, owner, teammate) {
  const { id } = await createProject(store, owner, { title:'Temporary test game' })
  const path = projectPath(id)
  const project = () => projectRecord(store,id)
  const visible = async prefix => (await store.scan(prefix,id.slice(0,-1))).keys.includes(id)
  const change = async (action, fields = {}, actor = owner, bytes) => {
    const current = await project()
    const input = { action, project:id, revision:current.data.revision, ...fields }
    return changeProject(store,actor,await authorizedRecord(store,actor,input),input,bytes)
  }
  const quota = await store.record('projects/v1/quotas/' + owner.id + '.json')
  assert(quota.data.reserved.some(slot => slot.id === id))
  assert.deepEqual((await myProjects(store,owner.id)).map(p => p.id),[id])
  assert.deepEqual(await myProjects(store,teammate.id),[])
  const original = await project()
  assert.equal(await store.save(path,original.data),false)
  // A successful write must rotate the SQL tag even if a streaming upload
  // leaves the creator-facing revision unchanged.
  assert.equal(await store.save(path,original.data,original.etag),true)
  assert.notEqual((await project()).etag,original.etag)
  assert.equal(await store.save(path,{ ...original.data, title:'stale' },original.etag),false)
  assert.equal((await project()).data.title,original.data.title)
  await store.point(publicIndex + id)
  await store.point(accountIndex(teammate.id) + id)
  assert.equal(await visible(publicIndex),false)
  assert.equal(await visible(accountIndex(teammate.id)),false)
  await change('grant',{ member:teammate.id })
  assert.equal(await visible(accountIndex(teammate.id)),true)
  const memberships = await tx`select account_id, permission from openvr.memberships where project_id = ${id}`
  assert.deepEqual(Object.fromEntries(memberships.map(row => [row.account_id,row.permission])),
    { [owner.id]:'owner', [teammate.id]:'editor' })
  const uploaded = await change('upload',{},teammate,game('temporary'))
  const version = uploaded.versions[0].id
  assert.equal(await visible(publicIndex),false)
  await change('publish',{ version, visibility:'unlisted' })
  assert.equal(await visible(publicIndex),false)
  assert.equal((await publicGames(store,owner.id)).length,0)
  await change('listing',{ visibility:'public' })
  assert.equal(await visible(publicIndex),true)
  assert.equal(await visible(featuredIndex),false)
  const [listed] = await publicGames(store,owner.id)
  assert.equal(listed.id,id)
  assert.equal(listed.publisher,owner.handle)
  assert.equal((await publicGames(store,teammate.id)).length,0)
  assert.equal(await visible(listedIndex),false)
  await curate(store,{ id,action:'add',version })
  assert.equal(await visible(listedIndex),true)
  assert.equal(await visible(featuredIndex),false)
  assert((await overview(store)).games.some(p => p.id === id && p.homepage && p.loads === 0))
  await curate(store,{ id,action:'official',version })
  assert.equal(await visible(officialIndex),true)
  assert((await officialGames(store)).some(p => p.id === id && p.official && p.handle === 'openvr'))
  assert.equal((await publicGames(store,owner.id)).length,0)
  await curate(store,{ id,action:'unofficial' })
  assert.equal(await visible(officialIndex),false)
  // The title gives a name, and a rename keeps the old one for this game.
  const { link } = (await project()).data, next = 'renamed-' + hex(6)
  assert.match(link,/^[a-z0-9-]+$/)
  assert.equal(await nameHolder(store,link),id)
  await assert.rejects(change('rename',{ link:'login' }),{ status:409 })
  assert.deepEqual((await change('rename',{ link:next })).links,[link])
  assert.deepEqual([await nameHolder(store,link),await nameHolder(store,next)],[id,id])
  assert.equal((await checkName(store,{ id:'other', owner:teammate.id },link,'')).available,false)
  await curate(store,{ id,action:'remove' })
  assert.equal(await visible(listedIndex),false)
  await saveReport(store,{ game:id, reason:'broken', details:'It’s stuck' })
  await saveReport(store,{ game:id, reason:'other', details:'' })
  const reports = (await openReports(store)).filter(r => r.game.id === id)
  assert.equal(reports.length,2)
  await dismissReport(store,reports[0].id)
  assert.deepEqual((await openReports(store)).filter(r => r.game.id === id).map(r => r.id),[reports[1].id])
  await takeOffline(store,id)
  assert.equal((await openReports(store)).filter(r => r.game.id === id).length,0)
  assert.equal(await visible(blockedIndex),true)
  assert.equal(await visible(publicIndex),false)
  assert((await overview(store)).offline.some(p => p.id === id))
  await assert.rejects(change('publish',{ version, visibility:'public' }),{ status:403 })
  await curate(store,{ id,action:'allow' })
  assert.equal(await visible(blockedIndex),false)
  await change('publish',{ version, visibility:'public' })
  await curate(store,{ id,version })
  assert.equal(await visible(listedIndex),true)
  assert.equal(await visible(featuredIndex),true)
  const [release] = await tx`select release_id, visibility, review from openvr.releases where project_id = ${id}`
  assert.equal(release.release_id,version)
  assert.equal(release.visibility,'public')
  assert.equal(release.review,'passed')
  const [deployment] = await tx`select stage from openvr.deployments where project_id = ${id}`
  assert.equal(deployment.stage,'published')
  await recordPlay(store,id)
  await recordPlay(store,id)
  const totals = await stats(store,(await project()).data)
  assert.equal(totals.plays,2)
  assert.equal(totals.bytes,uploaded.versions[0].bytes)
  const [aggregate] = await tx`select plays::integer as plays from openvr.statistics where id = ${id}`
  assert.equal(aggregate.plays,2)
  await change('revoke',{ member:teammate.id })
  assert.equal(await visible(accountIndex(teammate.id)),false)
  assert.deepEqual(await myProjects(store,teammate.id),[])
  await assert.rejects(authorizedRecord(store,teammate,{ action:'read', project:id }),{ status:404 })
  await change('unpublish')
  assert.equal(await visible(publicIndex),false)
  assert.equal(await visible(listedIndex),false)
  assert.equal(await visible(featuredIndex),false)
  await change('delete')
  assert.equal(await project(),null)
  assert.equal((await store.record(path)).data.removed,true)
  assert.equal(await visible(accountIndex(owner.id)),false)
  assert.equal(await store.record(statsKey(id)),null)
  return id
}

test('Postgres keeps identity, authorization, discovery, releases and statistics consistent in one rolled-back transaction', {
  skip: process.env.OPENVR_TEST_POSTGRES !== '1' && 'requires OPENVR_TEST_POSTGRES=1 and a restricted test connection',
}, async () => {
  const { store:objects, rows } = await fixture()
  const owner = { id:hex(16), name:'Test owner', scope:'full' }
  const teammate = { id:hex(16), name:'Test editor', scope:'full' }
  const rollback = new Error('roll back all OpenVR test data')
  const sql = await database()
  let projectId
  try {
    await assert.rejects(sql.begin(async tx => {
      const store = postgresStore(objects,tx)
      await identities(store, tx, objects, owner, teammate)
      projectId = await projects(store, tx, owner, teammate)
      assert([...rows.keys()].every(key => key.startsWith('releases/')))
      // postgres.js rolls back rejected callbacks, even on assertion failures.
      // The successful test path must reject too. Never return from this callback.
      throw rollback
    }), error => error === rollback)
    const readback = postgresStore(objects,sql)
    assert.equal(await readback.record(profilePath(owner.id)),null)
    assert.equal(await readback.record(profilePath(teammate.id)),null)
    assert.equal(await readback.record(projectPath(projectId)),null)
  } finally {
    await sql.end({ timeout:5 })
  }
})

// Separate connections, so this commits. The random name is removed again.
test('Postgres gives a name to one of two simultaneous claims', { skip: process.env.OPENVR_TEST_POSTGRES !== '1' }, async () => {
  const connections = await Promise.all([database(),database()])
  const stores = connections.map(sql => postgresStore({},sql))
  const name = 'race-' + hex(8)
  try {
    for (let round = 0; round < 5; round++) {
      const results = await Promise.all(stores.map((store,i) => store.save(namePath(name),{ project:'racer-' + i, owner:'a'.repeat(32) })))
      assert.deepEqual(results.sort(),[false,true])
      await stores[0].remove(namePath(name))
    }
  } finally {
    await stores[0].remove(namePath(name)).catch(() => {})
    await Promise.all(connections.map(sql => sql.end()))
  }
})
