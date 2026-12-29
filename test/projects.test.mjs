import assert from 'node:assert/strict'
import test from 'node:test'
import { strToU8, zipSync } from 'fflate'
import { curate } from '../library/server/moderation.mjs'
import { newId, unpublish } from '../library/server/releases.mjs'
import { fixture, game, origin } from './project-fixture.mjs'

test('require an authenticated library request for every account operation', async () => {
  const { projects, account, catalog, rows } = await fixture()
  const a = await account('a')
  const url = origin + '/api/projects'
  const request = (site = origin, extra = {}) => new Request(site + '/api/projects', {
    method: 'POST', headers: { cookie: a.cookie, origin, ...extra }, body: '{}',
  })
  assert.equal((await projects(new Request(url))).status, 401)
  assert.equal((await projects(request(origin, { cookie: '' }))).status, 401)
  const hostile = 'https://' + newId() + '.play.openvr.dev'
  for (const req of [
    request(hostile), request(origin, { origin: hostile }), request(origin, { origin: 'null' }),
    request(origin, { 'x-forwarded-host': 'evil.example' }), request(origin, { 'sec-fetch-site': 'same-site' }),
    new Request(url, { method: 'POST', headers: { cookie: a.cookie } }),
    new Request(url, { headers: { cookie: a.cookie, 'sec-fetch-site': 'cross-site' } }),
  ]) assert.equal((await projects(req)).status, 403)
  assert.equal((await catalog(request(hostile))).status, 404)
  assert.equal((await catalog(request())).status, 405)
  assert.equal(rows.size, 1)
  await a.send({ action: 'create', title: '' }, 400)
  await a.send({ action: 'create', title: 'x'.repeat(5000) }, 413)
  await a.send({ action: 'create' }, 415, { 'content-type': 'text/plain' })
})

test('creator projects start private and ignore submitted authority and embed URLs', async () => {
  const { account, games } = await fixture()
  const a = await account('a'), b = await account('b')
  const p = await a.create({ owner: b.id, members: [b.id], publisher: 'Fake', visibility: 'public', featured: true, url: 'https://evil.example/' })
  assert.deepEqual([p.owner, p.publisher, p.members, p.active, p.visibility, p.url], [a.id, 'Author a', [], null, 'private', null])
  assert.deepEqual((await b.read()).projects, [])
  for (const op of ['delete', 'publish', 'preview', 'grant', 'remove']) await b.action(p, op, {}, 404)
  await b.upload(p, game(), 404)
  await a.action(p, 'grant', { member: 'bad' }, 400)
  await a.action(p, 'publish', { version: newId(), visibility: 'public' }, 404)
  await a.action(p, 'feature', {}, 400)
  await a.send({ action: 'upload', revision: p.revision, project: p.id }, 400)
  assert.deepEqual(await games('?scope=public'), [])
  await a.create()
  await a.create()
  assert.equal((await a.read()).projects.length, 3)
})

test('validate built archives, rights, source disclosures and input limits', async () => {
  const { account, rows } = await fixture()
  const a = await account('a')
  const p = await a.create()
  const initial = rows.size
  await a.upload(p, game(), 403, { 'x-openvr-rights': 'no' })
  await a.upload(p, game(), 413, { 'content-length': '5555555' })
  for (const bytes of [
    strToU8('broken zip'), zipSync({ 'nested/index.html': strToU8('') }),
    zipSync({ 'index.html': strToU8('<script src="https://x.example/game.js"></script>') }),
    ...['game.js.map', 'game.ts', 'answers.yaml', 'package.json', '.env', '../index.html', 'archive.zip'].map(path =>
      zipSync({ 'index.html': strToU8(''), [path]: strToU8('') })),
  ]) await a.upload(p, bytes, 422)
  assert.equal(rows.size, initial)
})

test('authorize every asset before lookup, range or revalidation and bind preview to one version and login', async () => {
  const { account, store, get, exchange, advance } = await fixture()
  const a = await account('a')
  const first = (await a.upload(await a.create())).projects[0]
  const p = (await a.upload(first, game('two'))).projects[0]
  const [current, other] = p.versions
  assert.notEqual(current.url, other.url)
  assert.equal(await unpublish(store, current.id, 'wrong'), false)
  assert.equal((await get(current, '', { cookie: a.cookie })).status, 404)
  const grant = () => a.action(p, 'preview', { version: current.id })
  const proof = await grant()
  assert.equal(proof.url, current.url)
  assert(!proof.token.includes(a.cookie.split('=')[1]))
  assert.equal((await exchange(proof, 'https://evil.example')).status, 405)
  assert.equal((await exchange({ ...proof, url: other.url })).status, 404)
  assert.equal((await exchange({ ...proof, token: proof.token + 'x' })).status, 404)
  const response = await exchange(proof)
  assert.equal(response.status, 303)
  assert.equal(response.headers.get('location'), '/')
  const set = response.headers.get('set-cookie')
  assert.match(set, /^__Host-OpenVRPreview=.+; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=600$/)
  const cookie = set.split(';')[0]
  const page = await get(current, '', { cookie })
  assert.equal(page.status, 200)
  assert.equal(page.headers.get('cache-control'), 'private, no-store')
  const js = await get(current, 'app.js', { cookie })
  assert.match(await js.text(), /two/)
  assert.equal((await get(current, 'app.js', { cookie, range: 'bytes=0-2' })).status, 206)
  assert.equal((await get(current, 'app.js', { cookie, 'if-none-match': js.headers.get('etag') })).status, 304)
  assert.equal((await get(other, 'app.js', { cookie })).status, 404)
  assert.equal((await get(current, 'app.js', { cookie: cookie.split('=')[0] + '=' + proof.token })).status, 404)
  for (const method of ['GET', 'HEAD']) {
    for (const headers of [{ range: 'bytes=0-1' }, { 'if-none-match': '*' }, {}]) {
      const denied = await get(current, 'app.js', headers, method)
      assert.equal(denied.status, 404)
      assert.equal(denied.headers.get('etag'), null)
    }
  }
  advance(31_000)
  assert.equal((await exchange(proof)).status, 404)
  assert.equal((await get(current, '', { cookie })).status, 200)
  advance(600_000)
  assert.equal((await get(current, '', { cookie })).status, 404)
  const latest = await grant()
  const fresh = (await exchange(latest)).headers.get('set-cookie').split(';')[0]
  await store.remove(a.session)
  assert.equal((await get(current, 'app.js', { cookie: fresh })).status, 404)
  assert.equal((await exchange(latest)).status, 404)
})

test('grant editor access, reserve ownership and revoke active previews immediately', async () => {
  const { account, get, exchange } = await fixture()
  const a = await account('a'), b = await account('b')
  const p = (await a.action(await a.create(), 'grant', { member: b.id })).projects[0]
  assert.deepEqual((await b.read()).projects, [p])
  const next = (await b.upload(p)).projects[0]
  const [version] = next.versions
  for (const op of ['grant', 'revoke', 'remove', 'delete']) await b.action(next, op, { version: version.id }, 403)
  const published = (await b.action(next, 'publish', { version: version.id, visibility: 'private' })).projects[0]
  const grant = await b.action(published, 'preview', { version: version.id })
  const cookie = (await exchange(grant)).headers.get('set-cookie').split(';')[0]
  assert.equal((await get(version, 'app.js', { cookie })).status, 200)
  const hidden = (await a.action(published, 'revoke', { member: b.id })).projects[0]
  assert.equal((await get(version, 'app.js', { cookie })).status, 404)
  assert.equal((await exchange(grant)).status, 404)
  assert.deepEqual((await b.read()).projects, [])
  await b.upload(hidden, game(), 404)
  await b.action(hidden, 'publish', { version: version.id, visibility: 'public' }, 404)
})

test('publish, update, roll back, withdraw and remove without leaving old versions accessible', async () => {
  const { account, rows, store, games, get, pick } = await fixture()
  const a = await account('a')
  const p = (await a.upload(await a.create())).projects[0]
  const [one] = p.versions
  const select = async (row, v, visibility) => (await a.action(row, 'publish', { version: v.id, visibility })).projects[0]
  const unlisted = await select(p, one, 'unlisted')
  assert.notEqual(unlisted.url, one.url)
  assert.equal((await get(unlisted)).status, 200)
  assert.deepEqual(await games('?scope=public'), [])
  const pub = await select(unlisted, one, 'public')
  assert.equal((await get(pub)).status, 200)
  assert.deepEqual(await games(), [])
  await pick(pub)
  assert.deepEqual(await games('?scope=featured'), [])
  assert.deepEqual(await games(), await games('?scope=public'))
  assert.deepEqual(await games('?scope=public'), [{
    id: p.id, title: p.title, genre: p.genre, category: 'Other', publishedAt: (await games())[0].publishedAt, description: p.description, publisher: p.publisher, url: pub.url, webxr: false,
  }])
  await curate(store, { id: p.id, version: one.id })
  assert.equal((await games())[0].url, pub.url)
  const uploaded = (await a.upload((await a.read()).projects[0], game('new'))).projects[0]
  const [two] = uploaded.versions
  assert.equal((await get(two)).status, 404)
  assert.equal((await get(pub, 'app.js')).status, 200)
  const changed = await select(uploaded, two, 'public')
  assert.equal((await games('?scope=featured')).length, 1, 'an update keeps its place')
  assert.equal((await games())[0].url, pub.url)
  assert.match(await (await get(changed, 'app.js')).text(), /new/)
  for (const v of [one, two]) assert.equal((await get(v)).status, 302)
  const rollback = await select(changed, one, 'private')
  assert.deepEqual(await games('?scope=public'), [])
  for (const at of [rollback, one, two]) assert.equal((await get(at)).status, 404)
  const live = await select(rollback, one, 'public')
  assert.match(await (await get(live, 'app.js')).text(), /ok/)
  const gone = (await a.action(live, 'remove', { version: one.id })).projects[0]
  assert.equal(gone.active, null)
  for (const at of [gone, live, one, two].filter(at => at.url)) assert.equal((await get(at)).status, 404)
  assert.deepEqual(await games(), [])
  assert.deepEqual((await a.action(gone, 'delete')).projects, [])
  assert.deepEqual((await a.read()).projects, [])
  assert.equal([...rows.keys()].filter(path => path.startsWith('releases/')).length, 0)
  assert.equal(pub.active, one.id)
})

test('a stale ACL cannot publish or overwrite another editor’s changes, even after upload has started', async () => {
  const { account, store, rows } = await fixture()
  const a = await account('a'), b = await account('b')
  const p = (await a.action(await a.create(), 'grant', { member: b.id })).projects[0]
  const save = store.save
  let race = true
  store.save = async (...args) => {
    if (race) {
      race = false
      await a.action(p, 'revoke', { member: b.id })
    }
    return save(...args)
  }
  await b.upload(p, game(), 409)
  await a.upload(p, game(), 409)
  assert.equal([...rows.keys()].filter(path => path.startsWith('releases/')).length, 0)
  assert.deepEqual((await a.read()).projects[0].versions, [])
})

test('only the offline curator can set a featured external deployment and cross-origin preview', async () => {
  const { store, account, games, projects } = await fixture()
  const a = await account('a')
  const entry = {
    id: 'practice', title: 'Practice', description: 'A room', publisher: 'Studio', genre: 'Training',
    url: 'https://game.example/?practice', preview: 'https://scene.example/', cover: 'https://game.example/cover.webp',
  }
  await curate(store, entry)
  const { publishedAt } = (await games())[0], shown = { ...entry, category: 'Training', featured: true, publishedAt }
  assert(Date.parse(publishedAt))
  assert.deepEqual(await games(), [shown])
  assert.deepEqual((await a.read()).projects, [])
  await curate(store, { ...entry, owner: a.id })
  assert.deepEqual(await games(), [shown])
  const p = (await a.read()).projects[0]
  assert.equal(p.external, true)
  await a.upload(p, game(), 403)
  await a.action(p, 'publish', { version: p.active, visibility: 'private' }, 403)
  await a.action(p, 'preview', { version: p.active }, 404)
  for (const bad of [{ url: 'javascript:alert(1)' }, { preview: 'data:,X' }, { cover: 'https://elsewhere.example/' }, { owner: 'f'.repeat(32) }]) {
    await assert.rejects(curate(store, { ...entry, ...bad }))
  }
  assert.deepEqual(await games(), [shown])
  await curate(store, { id: entry.id, action: 'unfeature' })
  assert.deepEqual(await games(), [])
  assert.deepEqual(await games('?scope=public'), [])
  assert.equal((await a.read()).projects[0].url, entry.url)
  await curate(store, entry)
  assert.deepEqual(await games(), [shown])
  await a.action((await a.read()).projects[0], 'delete')
  assert.deepEqual(await games(), [])
  assert.equal((await projects(new Request(origin + '/api/projects'))).status, 401)
})

test('a large community directory paginates without exposing a private entry or changing the featured feed', async () => {
  const { account, games, catalog, pick } = await fixture()
  const a = await account('a')
  const expected = []
  for (let i = 0; i < 3; i++) {
    const row = (await a.upload(await a.create({ title: 'Game ' + i }))).projects[0]
    const v = row.versions[0]
    const live = (await a.action(row, 'publish', { version: v.id, visibility: 'public' })).projects[0]
    await pick(live)
    if (i === 1) await a.action({ ...live, revision: live.revision + 1 }, 'publish', { version: v.id, visibility: 'private' })
    else expected.push(live.url)
  }
  const first = await (await catalog(new Request(origin + '/api/catalog?scope=public'))).json()
  assert(first.cursor)
  const second = await games('?scope=public&cursor=' + encodeURIComponent(first.cursor))
  assert.deepEqual([...first.games, ...second].map(g => g.url), expected)
  assert.deepEqual(await games(), first.games)
  assert.deepEqual(await games('?scope=featured'), [])
})
