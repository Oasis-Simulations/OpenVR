import test from 'node:test'
import assert from 'node:assert/strict'
import { strToU8, zipSync } from 'fflate'
import { checkGame, limits, uploadGame } from '../cli/upload.mjs'
import { hash, profilePath, sessionPath, writeRecord } from '../library/server/auth.mjs'
import { publicGames } from '../library/server/projects.mjs'
import { fixture, game, origin } from './project-fixture.mjs'

const file = (path, data) => ({ path, file: new Blob([data]) })
const index = file('index.html', '<title>Game</title><script src="./game.js"></script>')
const files = [index, file('game.js', 'console.log(1)')]
const fetcher = (projects, account) => (url, init = {}) => projects(new Request(origin + url, {
  ...init, headers: { origin, cookie: account.cookie, ...init.headers },
}))
const zip = object => new Blob([zipSync(Object.fromEntries(Object.entries(object).map(([k, v]) => [k, strToU8(v)])))])
const posted = async (send, body) => send('/api/projects', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})

test('folder and ZIP use the same validation, root, metadata and actionable findings', async () => {
  const manifest = { title: 'My new game', genre: 'Auto', players: 1 }
  const page = '<title>Game</title><script type="module">import "./game.js"</script>'
  const json = JSON.stringify(manifest)
  const report = await checkGame({ zip: zip({ 'openvr.json': json, 'index.html': page, 'game.js': 'export {}' }) })
  assert.equal(report.valid, true)
  assert.equal(report.files, 2)
  assert.deepEqual(report.details, { title: manifest.title, players: '1' })
  assert.deepEqual(report, await checkGame({ files: [
    file('openvr.json', json), file('index.html', page), file('game.js', 'export {}'),
  ] }))
  for (const [input, code] of [
    [{ files: [file('folder/index.html', 'hi')] }, 'missing_index'],
    [{ files: [index, file('app.tsx', '')] }, 'unsupported_file'],
    [{ files: [index, file('.env', '')] }, 'unsafe_path'],
    [{ files: [index, file('openvr.json', '{"build":{}}')] }, 'bad_manifest'],
    [{ files: [index, index] }, 'duplicate_file'],
    [{ zip: new Blob(['broken']) }, 'invalid_zip'],
    [{ files: [index, { path: 'big.data', file: { size: limits.file + 1, stream() { throw Error() } } }] }, 'file_size'],
  ]) await assert.rejects(checkGame(input), error => error.code === code && !!error.fix)
  const missing = await checkGame({ files: [index] })
  assert.equal(missing.valid, false)
  assert.match(missing.findings[0].message, /game\.js/)
  const remote = await checkGame({ files: [index, file('game.js', 'import { b } from "https://cdn.example/a.js"')] })
  assert.equal(remote.valid, false)
})

test('observe each stage, preview with an authorized session, publish, count signed-out plays and pull by version', async () => {
  const { projects, account, pick, exchange, get, games, store } = await fixture()
  const a = await account('a'), outsider = await account('b')
  const project = await a.create()
  const fetch = fetcher(projects, a)
  const stages = new Set()
  let observed = false
  const result = await uploadGame({ project, zip: new Blob([game()]), onProgress: e => stages.add(e.stage),
    fetch: async (url, init) => {
      const response = await fetch(url, init)
      const row = await response.clone().json()
      if (row.deployment.stage === 'preview') {
        observed = true
        const p = row.projects[0]
        const version = p.versions[0]
        assert.equal((await get(version)).status, 404)
        assert.equal((await a.action(p, 'publish', { version: version.id, visibility: 'public' }, 409)).code, 'needs_review')
      }
      return response
    } })
  assert.deepEqual([...stages], ['validating','packaging','uploading','checking','preview','reviewing','ready'])
  assert.equal(observed, true)
  const p = result.projects[0], d = result.deployment, v = p.versions[0]
  assert.equal(d.review, 'passed')
  assert.equal(d.previewUrl, origin + '/#preview/' + d.id)
  assert.equal(d.trackingUrl, origin + '/#deployment/' + d.id)
  assert.equal(v.number, '1.0.0')
  assert.equal(d.releaseId, v.id)
  assert.equal(p.active, null)
  const status = '/api/projects?deployment=' + d.id
  assert.deepEqual((await (await fetch(status)).json()).deployment, d)
  assert.equal((await fetcher(projects, outsider)(status)).status, 404)
  assert.equal((await get(v)).status, 404)
  const auth = (await exchange(await a.action(p, 'preview', { version: v.id }))).headers.get('set-cookie').split(';')[0]
  assert.equal((await get(v, '', { cookie: auth })).status, 200)
  const path = '/api/projects?project=' + project.id + '&version=' + v.id
  const stats = async () => (await (await fetch(path + '&stats=1')).json()).stats
  assert.equal((await stats()).plays, 0)
  const listed = (await a.action(p, 'publish', { version: v.id, visibility: 'public', details: { genre: 'Puzzle', controls: 'Arrows' } }))
  assert.equal(listed.deployment.stage, 'published')
  assert.equal(listed.deployment.publishedUrl, listed.projects[0].url)
  assert.equal((await get(listed.projects[0])).status, 200)
  assert.equal((await stats()).plays, 1)
  const { files } = await (await fetch(path + '&files=1')).json()
  assert.deepEqual(files.map(f => f.path), ['app.js', 'index.html'])
  const pulled = await fetch(path + '&file=index.html')
  assert.equal(pulled.headers.get('Content-Disposition'), 'attachment')
  assert.match(pulled.headers.get('Content-Security-Policy'), /sandbox/)
  assert.match(await pulled.text(), /<title>Private/)
  assert.equal((await fetcher(projects, outsider)(path + '&file=index.html')).status, 404)
  await pick(listed.projects[0])
  assert.equal((await games())[0].genre, 'Puzzle')
  await writeRecord(store, profilePath(a.id), { handle: 'newhandle' })
  assert.equal((await games())[0].publisher, 'newhandle')
  assert.deepEqual(await publicGames(store, a.id), await games())
  assert.deepEqual(await publicGames(store, outsider.id), [])
})

test('interruption resumes only server-verified parts, streams cross-part ranges, preserves hashes and cleans up', async () => {
  const { projects, account, get, rows } = await fixture()
  const a = await account('a')
  const project = await a.create()
  const fetch = fetcher(projects, a)
  const data = Buffer.alloc(limits.chunk + 1024)
  for (let i = 0; i < data.length; i++) data[i] = i % 251
  const list = [...files, file('data.bin', data)]
  let id
  await assert.rejects(uploadGame({ project, files: list, fetch: async (url, init) => {
    if (url.endsWith('part=1')) throw new Error('network unavailable')
    return await fetch(url, init)
  }, onProgress:e => { if (e.deploymentId) id = e.deploymentId } }), error => error.code === 'interrupted')
  const pending = (await a.read()).projects[0]
  assert.equal(pending.deployments[0].loaded, limits.chunk)
  assert.equal(pending.versions.length, 0)
  const part = '/api/projects?project=' + project.id + '&deployment=' + id + '&part=1'
  const invalid = await fetch(part, { method:'POST', headers: {
    'content-type': 'application/octet-stream', 'x-openvr-rights':'confirmed',
  }, body: new Uint8Array([7]) })
  assert.equal((await invalid.json()).code, 'part_changed')
  await assert.rejects(uploadGame({ project: pending, files, fetch }), error => error.code === 'upload_busy')
  const sent = []
  const result = await uploadGame({ project, files: list, fetch: async (url, init) => {
    if (url.includes('&part=')) sent.push(url)
    return fetch(url, init)
  } })
  assert.deepEqual(sent, [part])
  assert.equal(result.deployment.id, id)
  const p = result.projects[0], v = p.versions[0]
  const listed = (await a.action(p, 'publish', { visibility: 'unlisted', version: v.id })).projects[0]
  const start = limits.chunk - 100, end = limits.chunk + 100
  const range = await get(listed, 'data.bin', { range: 'bytes=' + start + '-' + end })
  assert.equal(range.status, 206)
  assert.deepEqual(Buffer.from(await range.arrayBuffer()), data.subarray(start, end + 1))
  assert.deepEqual(Buffer.from(await (await get(listed, 'data.bin')).arrayBuffer()), data)
  await a.action(listed, 'delete')
  assert.equal((await get(listed)).status, 404)
  assert(![...rows.keys()].some(key => key.startsWith('releases/')))
})

test('failed review blocks publication and rollback, website metadata survives a new upload', async () => {
  const { projects, account, get, games } = await fixture()
  const a = await account('a')
  const fetch = fetcher(projects, a)
  const first = await uploadGame({ project: await a.create(), files, fetch })
  const v = first.projects[0].versions[0]
  const live = (await a.action(first.projects[0], 'publish', {
    version:v.id, visibility:'public', details:{ title:'Website title' },
  })).projects[0]
  const failed = await uploadGame({ project: live, files:[index], fetch })
  const d = failed.deployment
  assert.equal(d.stage, 'failed')
  assert.equal(d.findings[0].path, 'index.html')
  assert(d.findings[0].fix)
  assert.equal((await get(live)).status, 200)
  for (const action of ['publish','rollback']) {
    await a.action(failed.projects[0], action, { version:d.releaseId, visibility:'public' }, 409)
  }
  const retry = await uploadGame({ project: failed.projects[0], files, fetch, metadata:{ title:'Stale local title' },
    update: { type:'major', title:'Level two', notes:'Added new enemies.' } })
  const p = retry.projects[0]
  assert.equal(p.title, 'Website title')
  assert.equal(p.versions[0].number, '2.0.0')
  assert.equal(p.versions[0].update.title, 'Level two')
  assert.equal(p.active, v.id)
  const updated = (await a.action(p, 'publish', { version:retry.deployment.releaseId, visibility:'public' })).projects[0]
  assert.equal(updated.title, 'Website title')
  assert.equal((await get(v)).status, 302)
  const restored = (await a.action(updated, 'rollback', { version: v.id })).projects[0]
  assert.equal(restored.active, v.id)
  const offline = (await a.action(restored, 'unpublish')).projects[0]
  for (const at of [offline, v]) assert.equal((await get(at)).status, 404)
  assert.deepEqual(await games(), [])
  const online = (await a.action(offline, 'restore')).projects[0]
  assert.equal(online.visibility, 'public')
  assert.equal((await get(online)).status, 200)
})

test('deploy-only bearer can upload but cannot publish, change live metadata or mint a preview cookie', async () => {
  const { store, projects, account } = await fixture()
  const a = await account('a')
  const token = 'c'.repeat(64)
  await writeRecord(store, sessionPath(hash(token)), {
    id: a.id, name:'Agent', terminal:true, scope:'deploy', expires:Date.now()+120000,
  })
  const fetch = (url, init = {}) => projects(new Request(origin + url, {
    ...init, headers:{ ...init.headers, authorization:'Bearer ' + token },
  }))
  const created = await posted(fetch, { action:'create', title:'From CLI' })
  const project = (await created.json()).projects[0]
  const result = await uploadGame({ project, files, fetch })
  const p = result.projects[0]
  for (const action of ['publish','listing','rollback','notes','details','grant','unpublish','preview','delete']) {
    const result = await posted(fetch, { action, project:p.id, revision:p.revision, visibility:'public', version:p.versions[0].id })
    assert.equal(result.status, 403, action)
  }
  assert.equal((await fetch('/api/projects', { headers:{ origin:'https://evil.example' } })).status, 403)
  assert.equal((await fetcher(projects,a)('/api/projects', { headers:{ authorization:'Bearer ' + 'd'.repeat(64) } })).status, 401)
  await store.remove(sessionPath(hash(token)))
  assert.equal((await fetch('/api/projects')).status, 401)
})

test('media, achievements and active events respect public access and WebXR detection', async t => {
  const { projects, account, games, catalog, pick } = await fixture()
  const before = process.env.OPENVR_JAMS
  t.after(() => {
    if (before === undefined) delete process.env.OPENVR_JAMS
    else process.env.OPENVR_JAMS = before
  })
  process.env.OPENVR_JAMS = JSON.stringify([
    { id:'future', title:'Future', startsAt:'2999-01-01', endsAt:'2999-02-01' },
    { id:'live', title:'Current', endsAt:'2999-02-01' },
    { id:'past', title:'Past', endsAt:'2000-01-01' },
  ])
  const a = await account('a')
  assert.deepEqual((await a.read()).jams.map(j => j.id), ['live'])
  const fetch = fetcher(projects, a)
  const result = await uploadGame({ project:await a.create(), files:[index, file('game.js', 'navigator.xr?.isSessionSupported("immersive-vr")')], fetch })
  let p = result.projects[0]
  const version = p.versions[0].id
  await a.action(p,'media',{kind:'cover',image:'data:image/svg+xml;base64,PHN2Zz4='},400)
  const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
  p = (await a.action(p,'media',{kind:'cover',image})).projects[0]
  const media = () => catalog(new Request(p.media.cover))
  assert.equal((await media()).status,404)
  const achievements = [{id:'hello',title:'Started',description:'Opened the game'}]
  p = (await a.action(p,'achievements',{achievements})).projects[0]
  await a.action(p,'publish',{version,visibility:'public',jam:'past'},400)
  await a.action(p,'publish',{version,visibility:'unlisted',jam:'live'},400)
  p = (await a.action(p,'publish',{version,visibility:'public',jam:'live'})).projects[0]
  await pick(p)
  p = (await a.read()).projects[0]
  const listed = (await games())[0]
  assert.equal(listed.webxr,true)
  assert.equal(listed.jam,'live')
  assert.equal(listed.cover,p.media.cover)
  assert.deepEqual(listed.achievements,achievements)
  const shown = await media()
  assert.equal(shown.status,200)
  assert.equal(shown.headers.get('X-Content-Type-Options'),'nosniff')
  assert.equal(shown.headers.get('Content-Type'),'image/png')
  assert.match(shown.headers.get('Content-Security-Policy'), /sandbox/)
  await a.action(p,'listing',{ visibility:'unlisted' })
  assert.equal((await media()).status,404)
})

test('discard a partial upload, revoke a team uploader and reject JSON attempts to spoof verified parts', async () => {
  const { projects, account, rows } = await fixture()
  const a = await account('a'), b = await account('b')
  const p = (await a.action(await a.create(),'grant',{ member:b.id })).projects[0]
  const fetch = fetcher(projects, b)
  let pending
  await assert.rejects(uploadGame({ project:p, files, fetch:async (url,init) => {
    if (url.includes('part=')) { pending = { url,init }; throw Error('interrupted') }
    return fetch(url,init)
  }}), e => e.code === 'interrupted')
  const uploading = (await a.read()).projects[0], deployment = uploading.deployments[0].id
  await b.action(uploading,'part',{ deployment, part:0, loaded:100 },400)
  await b.action(uploading,'advance',{ deployment,stage:'uploading' },409)
  const revoked = (await a.action(uploading,'revoke',{ member:b.id })).projects[0]
  assert.equal((await fetch(pending.url,pending.init)).status,404)
  const clean = (await a.action(revoked,'discard',{ deployment })).projects[0]
  assert.deepEqual(clean.deployments,[])
  assert(![...rows.keys()].some(key => key.startsWith('releases/')))
  const result = await uploadGame({ project:clean,files,fetch:fetcher(projects,a) })
  assert.equal(result.deployment.stage,'ready')
})

test('the last account slot cannot be claimed twice, and deletion frees capacity', async () => {
  const { account } = await fixture()
  const a = await account('a')
  const first = await a.create()
  for (let i = 1; i < limits.projects - 1; i++) await a.create()
  const create = () => a.api(JSON.stringify({ action:'create', title:'Race' }))
  const pair = await Promise.all([create(), create()])
  assert.deepEqual(pair.map(r => r.status).sort(), [200,409])
  assert.equal((await a.read()).limits.usedProjects,limits.projects)
  await a.action(first,'delete')
  assert.equal((await create()).status,200)
  assert.equal((await (await create()).json()).code,'project_limit')
})
