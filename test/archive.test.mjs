import assert from 'node:assert/strict'
import test from 'node:test'
import { strToU8, zipSync } from 'fflate'
import { limits, uploadGame } from '../cli/upload.mjs'
import { hash } from '../library/server/auth.mjs'
import { begin } from '../library/server/deployments.mjs'
import { fixture, game, origin } from './project-fixture.mjs'

const entry = strToU8('<title>Example</title>')
const source = (size, title = 'Drop') => zipSync({
  'openvr.json': strToU8(JSON.stringify({ title })),
  'index.html': entry,
  'board.bin': new Uint8Array(size).fill(42),
}, { level: 0, comment: 'Keep this comment too.' })
const sendAs = (projects, account) => (url, init = {}) => projects(new Request(origin + url, {
  ...init, headers: { origin, cookie: account.cookie, ...init.headers },
}))
const parts = (rows, release) => [...rows.keys()].filter(key => key.startsWith('releases/' + release + '/archive/'))
const confirmed = { 'x-openvr-rights': 'confirmed' }

test('ZIP retention preserves all bytes and excludes raw ZIPs from every download and catalog path', async () => {
  const { projects, account, get, games, rows } = await fixture()
  const a = await account('a')
  const project = await a.create()
  const fetch = sendAs(projects, a)
  const input = source(23)
  const zip = new Blob([input])
  const result = await uploadGame({ project, zip, fetch })
  const p = result.projects[0], v = p.versions[0]
  const total = input.byteLength + entry.byteLength + 23
  assert.equal(result.deployment.total,total)
  assert.equal(result.deployment.loaded,total)
  assert.equal(result.deployment.archiveBytes,input.byteLength)
  assert.equal(v.archiveBytes,input.byteLength)
  assert.equal(v.bytes,total)
  assert.equal(result.limits.usedBytes,total)
  const keys = parts(rows,v.id)
  assert.equal(keys.length,1)
  assert.deepEqual(rows.get(keys[0]).bytes,Buffer.from(input))
  const manifest = JSON.parse(rows.get('releases/' + v.id + '/manifest.json').bytes)
  assert.deepEqual(manifest.archive,{ bytes:input.length, hashes:[hash(input)] })
  const published = (await a.action(p,'publish',{ version:v.id,visibility:'public' })).projects[0]
  assert.equal((await get(published)).status,200)
  for (const path of ['archive/0','original.zip','openvr.json','manifest.json']) {
    assert.equal((await get(published,path)).status,404)
    assert.equal((await fetch('/api/projects?project='+p.id+'&version='+v.id+'&file='+path)).status,404)
  }
  const listed = await (await fetch('/api/projects?project='+p.id+'&files=1')).json()
  assert.deepEqual(listed.files.map(f => f.path), ['index.html','board.bin'])
  assert(!JSON.stringify(await games()).includes('archive'))
  assert(!JSON.stringify(await a.read()).includes(hash(input)))
  const privateProject = (await a.action(published,'unpublish')).projects[0]
  assert.deepEqual(parts(rows,v.id),keys,'retained until release removal')
  const removed = await a.action(privateProject,'remove',{ version:v.id })
  assert.equal(removed.limits.usedBytes,0)
  assert.deepEqual(parts(rows,v.id),[])
  const again = await uploadGame({ project:removed.projects[0], zip, fetch })
  await a.action(again.projects[0],'delete')
  assert(![...rows.keys()].some(k => k.startsWith('releases/')))
})

test('resume includes archive identity, verifies every part and skips committed parts of both streams', async () => {
  const { projects, account, rows } = await fixture()
  const a = await account('a')
  const project = await a.create()
  const fetch = sendAs(projects,a)
  const input = source(limits.chunk + 80)
  const zip = new Blob([input])
  let retry
  await assert.rejects(uploadGame({ project,zip,fetch:async (url,init) => {
    if (url.includes('part=1&archive=1')) {
      retry = { url,init }
      throw Error('interrupt')
    }
    return fetch(url,init)
  } }),e => e.code === 'interrupted')
  const data = await a.read(), p = data.projects[0], d = p.deployments[0]
  assert.equal(d.stage,'uploading')
  assert.equal(d.loaded,d.total - input.length + limits.chunk)
  assert.equal(data.limits.usedBytes,d.total)
  assert.equal(parts(rows,d.releaseId).length,1)
  await a.action(p,'advance',{ deployment:d.id,stage:'uploading' },409)
  const corrupted = retry.init.body.slice()
  corrupted[0] ^= 1
  const failed = await fetch(retry.url,{...retry.init,body:corrupted})
  assert.equal((await failed.json()).code,'part_changed')
  const changed = new Blob([source(limits.chunk + 80,'Same game, different archive')])
  await assert.rejects(uploadGame({ project:p,zip:changed,fetch }), e => e.code === 'upload_busy')
  const sent = []
  const result = await uploadGame({ project,zip,fetch:async (url,init) => {
    if (url.includes('&part=')) sent.push(url)
    return fetch(url,init)
  } })
  assert.deepEqual(sent,[retry.url])
  assert.equal(result.deployment.id,d.id)
  assert.equal(result.deployment.review,'passed')
  const retained = Buffer.concat(parts(rows,d.releaseId).map(key => rows.get(key).bytes))
  assert.deepEqual(retained,Buffer.from(input))
})

test('discard clears an upload interrupted after storing the archive, folder and older clients do not create one', async () => {
  const { projects, account, rows } = await fixture()
  const a = await account('a')
  const project = await a.create()
  const fetch = sendAs(projects,a)
  await assert.rejects(uploadGame({ project,zip:new Blob([game()]),fetch:async (url,init) => {
    if (init.body instanceof Uint8Array && url.includes('archive=1')) {
      assert((await fetch(url,init)).ok)
      throw Error('lost response')
    }
    return fetch(url,init)
  } }),e => e.code === 'interrupted')
  const p = (await a.read()).projects[0], d = p.deployments[0]
  assert.equal(parts(rows,d.releaseId).length,1)
  const clean = await a.action(p,'discard',{deployment:d.id})
  assert.deepEqual(parts(rows,d.releaseId),[])
  assert.equal(clean.limits.usedBytes,0)
  const folder = await uploadGame({project:clean.projects[0],files:[{path:'index.html',file:new Blob([entry])}],fetch})
  assert.equal(folder.deployment.total,entry.length)
  assert.equal(folder.deployment.archiveBytes,undefined)
  assert.deepEqual(parts(rows,folder.deployment.releaseId),[])
  const old = await a.upload(folder.projects[0],game())
  assert(![...rows.keys()].some(k => k.includes('/archive/')))
  assert.equal(old.projects[0].versions.length,2)
})

test('enforce the 4 GiB ZIP boundary and combined project quota with bounded descriptors', async () => {
  const { account } = await fixture()
  const a = await account('a')
  const p = await a.create()
  const max = 4 * 1024 ** 3
  assert.equal(limits.zip,max)
  const request = bytes => ({
    action:'begin', project:p.id, revision:p.revision, entries:[['index.html', entry.length]], hashes:[hash(entry)],
    archive:{ bytes,hashes:Array(Math.ceil(max/limits.chunk)).fill('a'.repeat(64)) },
  })
  for (const bytes of [max + 1, 0, -1, max - 0.1, String(max), null]) {
    assert.equal((await a.send(request(bytes),413,confirmed)).code,'zip_size')
  }
  const broken = request(max)
  broken.archive.hashes.pop()
  assert.equal((await a.send(broken,400,confirmed)).code,'bad_archive_parts')
  // A fake file with an oversized size must fail before any bytes are read.
  await assert.rejects(uploadGame({ project:p,zip:{ size:max + 1,stream(){ throw Error('unexpected read') } } }),e => e.code === 'zip_size')
  const atLimit = await a.send(request(max),200,confirmed)
  const d = atLimit.deployment
  assert.equal(d.total,max + entry.length)
  assert.equal(atLimit.limits.usedBytes,d.total)
  const early = await a.api(entry, '?project=' + p.id + '&deployment=' + d.id + '&part=0&archive=1',
    { ...confirmed, 'content-type':'application/octet-stream' })
  assert.equal((await early.json()).code,'part_order')
  const over = { ...p, versions:[{ bytes:limits.projectBytes-max }] }
  await assert.rejects(begin({},over,{ id:a.id },request(max),Date.now),e => e.code === 'project_size')
  await a.action(atLimit.projects[0],'discard',{deployment:d.id})
})

test('discard racing the last ZIP write cannot leave a late archive part behind', async () => {
  const { projects, account, rows, store } = await fixture()
  const a = await account('a')
  const project = await a.create()
  const save = store.put
  let discarded = false
  store.put = async (key, ...args) => {
    if (key.includes('/archive/')) {
      const p = (await a.read()).projects[0]
      await a.action(p, 'discard', { deployment:p.deployments[0].id })
      discarded = true
    }
    return save(key, ...args)
  }
  await assert.rejects(uploadGame({ project,zip:new Blob([game()]),fetch:sendAs(projects,a) }), e => e.code === 'stale_revision')
  assert(discarded)
  assert(![...rows.keys()].some(k => k.startsWith('releases/')))
})
