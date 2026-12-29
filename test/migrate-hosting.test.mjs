// Only the source inventory and its consistency checks run here. Use the same
// in-memory, two-objects-per-page Blob fixture as the creator API tests.
import assert from 'node:assert/strict'
import test from 'node:test'
import { inventory, verifySource } from '../scripts/migrate-hosting.mjs'
import { handleAction, terminalAction } from '../library/server/identity.mjs'
import { recordPlay } from '../library/server/presentation.mjs'
import { newId, reserveBuild, saveBuild } from '../library/server/releases.mjs'
import { oldRelease } from './old-release.mjs'
import { fixture } from './project-fixture.mjs'

const projectPath = id => 'projects/v1/records/' + id + '.json'
const manifestPath = id => 'releases/' + id + '/manifest.json'
const files = { 'index.html':Buffer.from('<title>Test game</title>') }

// A migration may fetch small JSON manifests to check ownership. It should
// never fetch a pack, uploaded archive, media file, or another project's data
// through a stale listing pointer.
function observed(store) {
  const scanned = [], manifests = []
  return {
    scanned, manifests,
    scan(prefix, cursor) {
      assert.ok(['accounts/','projects/v1/'].includes(prefix))
      scanned.push([prefix,cursor])
      return store.scan(prefix,cursor)
    },
    record(path) {
      assert.match(path,/^(accounts|projects\/v1)\/.+\.json$/)
      assert.ok(!path.startsWith('projects/v1/images/'))
      return store.record(path)
    },
    read(path) {
      assert.match(path,/^releases\/[a-z2-7]{26}\/manifest\.json$/)
      manifests.push(path)
      return store.read(path)
    },
  }
}

test('inventory follows both pagination streams, ignores derived indexes and images, and verifies only referenced manifests', async () => {
  const { account,store } = await fixture()
  const creator = await account('a')
  await handleAction(store,creator,{ action:'claim', handle:'Maker_1' })
  await terminalAction(store,{ ...creator, scope:'full' },{ action:'token-create',name:'Test terminal',scope:'deploy' })
  const project = (await creator.upload(await creator.create())).projects[0]
  const version = project.versions[0].id
  await creator.action(project,'publish',{ version,visibility:'public' })
  await recordPlay(store,project.id)
  await store.point('projects/v1/featured/' + project.id)
  await store.put('projects/v1/images/' + project.id + '/banner',Buffer.from([1,2,3]),'image/png')
  await oldRelease(store,files) // anonymous releases have their own lifecycle
  const source = observed(store)
  const rows = await inventory(source)
  for (const prefix of ['accounts/','projects/v1/']) {
    assert.ok(source.scanned.some(([name,cursor]) => name === prefix && cursor !== undefined))
  }
  assert.deepEqual([...rows.values()].map(r => r.table).sort(),
    ['credentials','credentials','handles','names','profiles','projects','quotas','statistics'])
  assert.equal(rows.get('accounts/handles/maker_1.json').data.id,creator.id)
  assert.equal(rows.get(projectPath(project.id)).data.active,version)
  assert.ok([...rows.values()].every(row => row.etag))
  assert.deepEqual(source.manifests,[])
  await verifySource(source,rows)
  // A deployment and its corresponding version reference the same manifest.
  assert.deepEqual(source.manifests,[manifestPath(version)])
})

test('inventory refuses unknown keys, disappearing records, missing ETags and duplicate pages', async () => {
  const { store } = await fixture()
  const path = 'accounts/profiles/' + 'a'.repeat(32) + '.json'
  await store.save(path,{ handle:'Maker' })
  for (const row of [null, { data:{ handle:'Maker' } }]) {
    await assert.rejects(inventory({ ...store, record:async () => row }),/Source changed/)
  }
  await assert.rejects(inventory({ ...store, scan:async (_,cursor) => ({
    keys:[path.slice('accounts/'.length)], cursor:cursor ? undefined : 'second',
  }) }),/Source changed/)
  for (const extra of ['accounts/unknown.json','projects/v1/unrecognized.json']) {
    await store.save(extra,{})
    await assert.rejects(inventory(store),/Unrecognized OpenVR metadata path/)
    await store.remove(extra)
  }
})

test('profile verification requires a matching case-insensitive reservation and accepts previously released handles', async () => {
  const { store,account } = await fixture()
  const owner = await account('a')
  await handleAction(store,owner,{ action:'claim',handle:'Old-Name' })
  await handleAction(store,owner,{ action:'claim',handle:'Current_Name' })
  const rows = await inventory(store)
  assert.equal(rows.get('accounts/handles/old-name.json').data.id,null)
  await verifySource(store,rows)
  const key = 'accounts/handles/current_name.json'
  rows.get(key).data.id = 'b'.repeat(32)
  await assert.rejects(verifySource(store,rows),/conflicting handle/)
  rows.delete(key)
  await assert.rejects(verifySource(store,rows),/conflicting handle/)
})

test('verification rejects mismatched project IDs, absent active versions and missing, foreign or anonymous release manifests', async () => {
  const { store,account } = await fixture()
  const project = await (await account('a')).create()
  const source = observed(store)
  const rows = await inventory(source)
  const data = rows.get(projectPath(project.id)).data
  data.id = newId()
  await assert.rejects(verifySource(source,rows),/Active version missing/)
  data.id = project.id
  data.active = newId()
  await assert.rejects(verifySource(source,rows),/Active version missing/)
  assert.deepEqual(source.manifests,[])
  const other = await saveBuild(store,files,newId())
  const anonymous = await oldRelease(store,files)
  for (const id of [newId(),other.id,anonymous.id]) {
    data.active = id
    data.versions = [{ id }]
    await assert.rejects(verifySource(source,rows),/manifest is missing or belongs to a different project/)
  }
})

test('verification checks in-flight deployments without downloading parts, and skips external and removed builds', async () => {
  const { store,account } = await fixture()
  const owner = await account('a')
  const project = await owner.create()
  const pending = await reserveBuild(store,project.id,[['index.html',128]])
  const source = observed(store)
  const rows = await inventory(source)
  const data = rows.get(projectPath(project.id)).data
  data.deployments = [{ releaseId:pending.id, stage:'uploading' }]
  await verifySource(source,rows)
  assert.deepEqual(source.manifests,[manifestPath(pending.id)])
  await store.remove(manifestPath(pending.id))
  await assert.rejects(verifySource(source,rows),/manifest is missing/)
  source.manifests.length = 0
  data.external = { url:'https://example.test/' }
  await verifySource(source,rows)
  delete data.external
  data.removed = true
  await verifySource(source,rows)
  assert.deepEqual(source.manifests,[])
})
