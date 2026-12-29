// The homepage admins pick, hidden names, reports and the admin page.
import assert from 'node:assert/strict'
import test from 'node:test'
import { hash, sessionPath, writeRecord } from '../library/server/auth.mjs'
import { isAdmin } from '../library/server/admin.mjs'
import { createReport } from '../library/api/report.mjs'
import { reportRules } from '../library/server/limits.mjs'
import { curate, overview } from '../library/server/moderation.mjs'
import { fixture, game, origin } from './project-fixture.mjs'

const admin = 'admin@example.com', second = 'Second.Admin@example.com'
const post = (path, body, headers = {}) => new Request(origin + '/api/' + path, {
  method: 'POST', headers: { origin, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
})
const read = async (response, status) => {
  const body = await response.json()
  assert.equal(response.status, status, JSON.stringify(body))
  return body
}

async function setup() {
  const f = await fixture()
  f.admins.list = admin + ', ' + second
  const boss = await f.account('f', { email: admin, provider: 'google' })
  const owner = await f.account('a', { handle: 'Maker_1', email: 'maker@example.com', provider: 'google' })
  const act = async (body, status = 200, who = boss) => read(await f.admin(post('admin', body, { cookie: who.cookie })), status)
  const publish = async (extra = {}, project) => {
    const p = (await owner.upload(project || await owner.create())).projects.find(p => !project || p.id === project.id)
    const result = await owner.action(p, 'publish', { version: p.versions[0].id, visibility: 'public', ...extra })
    return result.projects.find(row => row.id === p.id)
  }
  const mine = async id => (await owner.read()).projects.find(p => p.id === id)
  const profile = async (handle = 'maker_1') =>
    (await read(await f.accounts(new Request(origin + '/api/accounts?profile=' + handle)), 200)).games
  const report = async (body, status = 201, headers) => read(await f.report(post('report', body, headers)), status)
  return { ...f, boss, owner, act, publish, mine, profile, sendReport: report }
}

test('a public game works at once and stays out of the catalog until an admin adds it', async () => {
  const { publish, get, games, act, mine, owner, profile, store } = await setup()
  const p = await publish()
  assert.equal(p.homepage, false)
  assert.equal((await get(p)).status, 200)
  assert.deepEqual((await profile()).map(g => g.id), [p.id], 'the profile needs no admin')
  for (const scope of ['', '?scope=public', '?scope=featured']) assert.deepEqual(await games(scope), [], scope)
  // A creator cannot pick or feature their own game.
  for (const action of ['add', 'feature']) await owner.action(p, action, { version: p.active }, 400)
  await owner.action(p, 'publish', { version: p.active, visibility: 'public', featured: p.active, homepage: { version: p.active } })
  assert.deepEqual(await games(), [])

  const [seen] = (await overview(store)).games
  assert.deepEqual([seen.id, seen.homepage, seen.loads, seen.handle], [p.id, false, 1, 'Maker_1'])
  assert(!Number.isNaN(Date.parse(seen.publishedAt)))
  const result = await act({ action: 'add', id: p.id, version: seen.version, revision: seen.revision })
  assert.equal(result.games[0].homepage, true)
  assert.deepEqual((await games()).map(g => g.id), [p.id])
  assert.deepEqual(await games('?scope=featured'), [])
  assert.equal((await mine(p.id)).homepage, true)

  // Adding covers the game. Its next release goes live without an admin.
  const next = await publish({}, await mine(p.id))
  assert.notEqual(next.active, p.active)
  assert.equal((await games())[0].url, p.url)
  const [row] = (await overview(store)).games
  assert.deepEqual([row.updated, row.homepage, row.version], [true, true, next.active])
  assert.equal(row.publishedAt, seen.publishedAt, 'an update does not make a game look new')
})

test('leaving Public also leaves the homepage and the admin’s list', async () => {
  const { publish, owner, pick, mine, games, act, store } = await setup()
  const p = await publish()
  const changes = [
    p => owner.action(p, 'listing', { visibility: 'unlisted' }), p => owner.action(p, 'unpublish'),
    p => owner.action(p, 'publish', { version: p.active, visibility: 'private' }),
  ]
  for (const change of changes) {
    await pick(await mine(p.id))
    await act({ action: 'feature', id: p.id, version: p.active, revision: (await mine(p.id)).revision })
    assert.equal((await games('?scope=featured')).length, 1)
    await change(await mine(p.id))
    assert.deepEqual([await games(), (await overview(store)).games], [[], []])
    const back = (await owner.action(await mine(p.id), 'publish', { version: p.active, visibility: 'public' })).projects[0]
    assert.equal(back.homepage, false)
    assert.deepEqual(await games(), [], 'only an admin can put it back')
    assert.deepEqual(await games('?scope=featured'), [])
  }
  const hidden = (await owner.action(await mine(p.id), 'listing', { visibility: 'unlisted' })).projects[0]
  assert.equal((await act({ action: 'add', id: p.id, version: hidden.active, revision: hidden.revision }, 409)).code, 'not_public')
})

test('a hidden name stays out of every public answer, while the owner and admins still see it', async () => {
  const { publish, owner, pick, account, act, games, profile, mine, store, catalog, sendReport, boss, admin: api } = await setup()
  const open = await publish({ details: { title: 'Open game' } })
  const hidden = await publish({ anonymous: true, details: { title: 'Hidden game' } })
  assert.equal(hidden.anonymous, true)
  assert.equal(hidden.publisher, 'Creator name hidden')
  await pick(open)
  await pick(hidden)
  await owner.action(await mine(open.id), 'related', { related: [hidden.id] })

  const listed = Object.fromEntries((await games()).map(g => [g.id, g]))
  assert.equal(listed[open.id].handle, 'Maker_1')
  assert.equal(listed[hidden.id].publisher, 'Creator name hidden')
  assert.equal('handle' in listed[hidden.id], false)
  // Nothing in the public entry may identify the account in any form.
  for (const path of ['?scope=public', '?scope=featured', '']) {
    const page = await (await catalog(new Request(origin + '/api/catalog' + path))).json()
    const text = JSON.stringify(page.games.filter(g => g.id === hidden.id))
    assert.doesNotMatch(text, new RegExp('maker_1|maker@|Author a|' + owner.id, 'i'))
  }
  assert.deepEqual((await profile()).map(g => g.id), [open.id])
  assert.doesNotMatch(JSON.stringify(await profile()), new RegExp(owner.id))
  const { data } = await store.record('projects/v1/records/' + hidden.id + '.json')
  assert.equal(data.publisher, 'Creator name hidden')
  assert.equal(data.owner, owner.id)

  await sendReport({ game: hidden.id, reason: 'other' })
  const seen = await read(await api(new Request(origin + '/api/admin', { headers: { cookie: boss.cookie } })), 200)
  const row = seen.games.find(g => g.id === hidden.id)
  assert.deepEqual([row.handle, row.owner, row.anonymous], ['Maker_1', owner.id, true])
  assert.equal(seen.reports[0].game.handle, 'Maker_1')

  // An editor's publication keeps the choice, and an editor cannot change it.
  const editor = await account('b', { handle: 'Editor' })
  const shared = (await owner.action(await mine(hidden.id), 'grant', { member: editor.id })).projects.find(p => p.id === hidden.id)
  await editor.action(shared, 'publish', { version: shared.active, visibility: 'public', anonymous: false }, 403)
  const kept = (await editor.action(shared, 'publish', { version: shared.active, visibility: 'public' })).projects[0]
  assert.equal(kept.publisher, 'Creator name hidden')
  await owner.action(await mine(hidden.id), 'publish', { version: shared.active, visibility: 'public', anonymous: 'yes' }, 400)
  const shown = (await owner.action(await mine(hidden.id), 'publish', { version: shared.active, visibility: 'public', anonymous: false }))
    .projects.find(p => p.id === hidden.id)
  assert.equal(shown.publisher, 'Maker_1')
  assert.equal((await profile()).length, 2)
  await act({ action: 'offline', id: hidden.id })
  assert.equal((await profile()).length, 1)
})

test('related titles name only games on the homepage', async () => {
  const { publish, owner, pick, mine, games } = await setup()
  const a = await publish(), b = await publish()
  await pick(a)
  await owner.action(await mine(a.id), 'related', { related: [b.id] })
  assert.deepEqual((await games())[0].related, [])
  await pick(b)
  assert.deepEqual((await games()).find(g => g.id === a.id).related, [b.id])
})

test('only a Google browser session with a listed address is an admin', async () => {
  const f = await setup()
  const { account, admins, store, boss, publish, mine } = f
  const p = await publish()
  const { revision } = await mine(p.id)
  const add = { action: 'add', id: p.id, version: p.active, revision }
  const attempt = async (headers, status) => {
    for (const request of [new Request(origin + '/api/admin', { headers }), post('admin', add, headers)]) {
      const response = await f.admin(request)
      assert.equal(response.status, status)
      assert.doesNotMatch(await response.text(), /maker|games|example\.com/i)
    }
    assert.equal((await mine(p.id)).homepage, false)
  }
  const me = async headers => (await (await f.accounts(new Request(origin + '/api/accounts', { headers }))).json()).user

  await attempt({}, 401)
  await attempt({ cookie: '__Host-openvr-session=' + '9'.repeat(64) }, 401)
  const ordinary = await account('b', { email: 'someone@example.com', provider: 'google' })
  await attempt({ cookie: ordinary.cookie }, 403)
  assert.equal('admin' in await me({ cookie: ordinary.cookie }), false)
  // Anyone can register a password account with an address they do not own.
  const password = await account('c', { email: admin, provider: 'password' })
  await attempt({ cookie: password.cookie }, 403)
  assert.equal('admin' in await me({ cookie: password.cookie }), false)
  const legacy = await account('d', { email: admin })
  await attempt({ cookie: legacy.cookie }, 403)
  // A terminal token never counts, even one that belongs to an admin.
  for (const [i, scope] of ['full', 'deploy'].entries()) {
    const token = String(i + 1).repeat(64)
    await writeRecord(store, sessionPath(hash(token)), { id: boss.id, email: admin, provider: 'google', name: 'CLI',
      terminal: true, scope, expires: Date.now() + 60_000 })
    await attempt({ authorization: 'Bearer ' + token }, 403)
    await attempt({ authorization: 'Bearer ' + token, cookie: boss.cookie }, 403)
    await attempt({ cookie: '__Host-openvr-session=' + token }, 401)
    assert.equal('admin' in await me({ authorization: 'Bearer ' + token }), false)
  }
  for (const list of ['', ' , ', undefined]) {
    admins.list = list ?? ''
    await attempt({ cookie: boss.cookie }, 403)
  }
  assert.equal('admin' in await me({ cookie: boss.cookie }), false)
  const google = { scope: 'full', provider: 'google', terminal: false }
  for (const [email, list, allowed] of [
    [admin, admin, true], ['ADMIN@Example.com', admin, true], [second, second.toUpperCase() + '\n' + admin, true],
    ['admin@example.com.evil.example', admin, false], ['xadmin@example.com', admin, false], ['admin@example.co', admin, false],
    ['admin+1@example.com', admin, false], ['*', admin, false], ['', ',', false], [undefined, 'undefined', false], [admin, undefined, false],
    ['admın@example.com', admin, false], [admin + ',' + second, admin + ',' + second, false],
  ]) assert.equal(isAdmin({ ...google, email }, list ?? ''), allowed, email)
  const { OPENVR_ADMIN_EMAILS } = process.env
  try {
    delete process.env.OPENVR_ADMIN_EMAILS
    assert.equal(isAdmin({ ...google, email: admin }), false, 'an unset list admits nobody')
    process.env.OPENVR_ADMIN_EMAILS = admin
    assert.equal(isAdmin({ ...google, email: admin }), true)
    assert.equal((await me({ cookie: boss.cookie })).admin, true)
    assert.equal('admin' in await me({ cookie: password.cookie }), false)
  } finally {
    if (OPENVR_ADMIN_EMAILS === undefined) delete process.env.OPENVR_ADMIN_EMAILS
    else process.env.OPENVR_ADMIN_EMAILS = OPENVR_ADMIN_EMAILS
  }

  admins.list = admin + ',' + second
  // Published games are same-site with the library, so a cookie is not enough.
  for (const headers of [{ origin: 'https://evil.example' }, { origin: p.url.slice(0, -1) }, { origin: 'null' }, { 'sec-fetch-site': 'same-site' }]) {
    await attempt({ cookie: boss.cookie, ...headers }, 403)
  }
  const noOrigin = new Request(origin + '/api/admin', { method: 'POST', headers: { cookie: boss.cookie, 'content-type': 'application/json' }, body: JSON.stringify(add) })
  assert.equal((await f.admin(noOrigin)).status, 403)
  await f.act(add, 200, await account('e', { email: 'second.admin@EXAMPLE.com', provider: 'google' }))
  assert.equal((await mine(p.id)).homepage, true)
})

test('add and feature apply only to the exact version the admin saw', async () => {
  const { publish, act, mine, owner, games, store } = await setup()
  const first = await publish()
  const seen = (await act({ action: 'dismiss', report: 'a'.repeat(26) }, 404), await overview(store)).games[0]
  assert.deepEqual([seen.version, seen.revision, seen.handle], [first.active, (await mine(first.id)).revision, 'Maker_1'])
  const second = await publish({}, await mine(first.id))
  for (const action of ['add', 'feature']) {
    assert.equal((await act({ action, id: seen.id, version: seen.version, revision: seen.revision }, 409)).code, 'version_changed')
    // Changed text without a new release also needs another look.
    assert.equal((await act({ action, id: seen.id, version: second.active, revision: seen.revision }, 409)).code, 'version_changed')
    await act({ action, id: seen.id, version: second.active }, 400)
  }
  assert.deepEqual(await games(), [])

  // A release that lands between the check and the save also wins.
  const { save } = store
  const fresh = await mine(first.id)
  let raced = false
  store.save = async (...args) => {
    if (!raced) {
      raced = true
      await owner.action(fresh, 'details', { details: { ...fresh, title: 'Swapped title' } })
    }
    return save(...args)
  }
  await act({ action: 'add', id: fresh.id, version: fresh.active, revision: fresh.revision }, 409)
  store.save = save
  assert.deepEqual(await games(), [])

  const now = await mine(first.id)
  const result = await act({ action: 'feature', id: now.id, version: now.active, revision: now.revision })
  assert.deepEqual([result.games[0].homepage, result.games[0].featured], [true, true])
  assert.deepEqual((await games('?scope=featured')).map(g => g.id), [now.id])
  // An update keeps the first place too.
  await publish({}, await mine(now.id))
  assert.equal((await games('?scope=featured')).length, 1)
  assert.equal((await act({ action: 'unfeature', id: now.id })).games[0].featured, false)
  assert.deepEqual(await games('?scope=featured'), [])
  assert.equal((await games()).length, 1, 'unfeaturing keeps the game on the homepage')
  // The audit trail names the admin, the time and the exact release.
  const { data } = await store.record('projects/v1/records/' + now.id + '.json')
  assert.deepEqual(data.moderation.map(m => [m.action, m.version, m.by.email]),
    [['feature', now.active, admin], ['unfeature', data.active, admin]])
  assert(data.moderation.every(m => !Number.isNaN(Date.parse(m.at)) && m.by.id === 'f'.repeat(32)))
  assert.doesNotMatch(JSON.stringify(await owner.read()), /moderation|admin@/, 'creators do not see who decided')
})

test('removing a game from the homepage keeps its link and profile, and an admin can add it again', async () => {
  const { publish, act, mine, get, games, pick, profile } = await setup()
  const p = await publish()
  await pick(p)
  const result = await act({ action: 'remove', id: p.id })
  assert.equal(result.games[0].homepage, false)
  assert.deepEqual(await games(), [])
  assert.equal((await get(p)).status, 200)
  assert.equal((await profile()).length, 1)
  await publish({}, await mine(p.id))
  assert.deepEqual(await games(), [], 'an update does not return it')
  await pick(await mine(p.id))
  assert.equal((await games()).length, 1)
  await act({ action: 'add', id: 'missing-game', version: p.active, revision: 1 }, 404)
  for (const action of ['approve', 'reject', 'erase']) await act({ action, id: p.id }, 400)
})

test('taking a game offline stops the link, blocks republishing and closes its reports', async () => {
  const { publish, act, mine, get, games, owner, sendReport, profile, store } = await setup()
  const p = await publish()
  await act({ action: 'add', id: p.id, version: p.active, revision: (await mine(p.id)).revision })
  await sendReport({ game: p.id, reason: 'harmful', details: 'Bad <b>content</b>' })
  await sendReport({ game: p.id, reason: 'rights' })
  const { data } = await store.record('projects/v1/records/' + p.id + '.json')
  // A busy creator cannot hold off a takedown by saving at the same time.
  const { save } = store
  let races = 0
  store.save = async (path, value, etag) => {
    if (path.includes(p.id) && races < 3) {
      races++
      const row = await store.record(path)
      await save(path, { ...row.data, revision: row.data.revision + 1 }, row.etag)
    }
    return save(path, value, etag)
  }
  const result = await act({ action: 'offline', id: p.id })
  store.save = save
  assert.equal(races, 3)
  assert.equal(data.id, p.id)
  assert.deepEqual([result.reports.length, result.games.length, result.offline[0].id], [0, 0, p.id])
  for (const at of [p, p.versions[0]]) for (const file of ['', 'app.js']) assert.equal((await get(at, file)).status, 404)
  assert.deepEqual(await games(), [])
  assert.deepEqual(await profile(), [])
  let blocked = await mine(p.id)
  assert.deepEqual([blocked.offline, blocked.visibility], [true, 'private'])
  for (const [action, extra] of [['publish', { version: p.active, visibility: 'public' }], ['publish', { version: p.active, visibility: 'unlisted' }],
    ['listing', { visibility: 'public' }], ['rollback', { version: p.active, visibility: 'unlisted' }]]) {
    assert.equal((await owner.action(blocked, action, extra, 403)).code, 'taken_offline', action)
  }
  await owner.action(blocked, 'restore', {}, 409)
  // Uploading a corrected build does not lift the block either.
  blocked = (await owner.upload(blocked, game('fixed'))).projects[0]
  await owner.action(blocked, 'publish', { version: blocked.versions[0].id, visibility: 'public' }, 403)
  await owner.action(blocked, 'preview', { version: blocked.versions[0].id })

  assert.deepEqual((await act({ action: 'allow', id: p.id })).offline, [])
  const back = (await owner.action(await mine(p.id), 'publish', { version: blocked.versions[0].id, visibility: 'public' })).projects[0]
  assert.equal(back.homepage, false, 'an allowed game does not return to the homepage by itself')
  await act({ action: 'allow', id: p.id }, 409)
  // History survives deletion, so a decision stays accountable.
  await owner.action(back, 'delete')
  const tomb = (await store.record('projects/v1/records/' + p.id + '.json')).data
  assert.deepEqual(tomb.moderation.map(m => m.action), ['add', 'offline', 'allow'])
  assert.equal(tomb.removed, true)
  assert.equal('title' in tomb, false)
})

test('anyone can report a public game, and only admins can read it', async () => {
  const { publish, act, sendReport, report, owner, store, rows, mine } = await setup()
  const p = await publish()
  const text = '<img src=x onerror=alert(1)>\nSecond line'
  assert.deepEqual(await sendReport({ game: p.id, reason: 'broken', details: '  ' + text + ' ' }, 201, { 'x-real-ip': '192.0.2.7' }), { ok: true })
  const saved = [...rows.entries()].filter(([key]) => key.startsWith('reports/')).map(([, row]) => row.bytes.toString())
  assert.equal(saved.length, 1)
  assert.doesNotMatch(saved[0], /192\.0\.2/)
  for (const [body, status] of [
    [{ game: p.id, reason: 'spam' }, 400], [{ game: '../x', reason: 'other' }, 400], [{ reason: 'other' }, 400], [null, 400],
    [{ game: 'no-such-game', reason: 'other' }, 404], [{ game: p.id, reason: 'other', details: 'x'.repeat(1001) }, 400],
    [{ game: p.id, reason: 'other', details: '\x1b[2J' }, 400], [{ game: p.id, reason: 'other', details: 5 }, 400],
    [{ game: p.id, reason: 'other', details: 'x'.repeat(9000) }, 413],
  ]) await sendReport(body, status)
  for (const headers of [{ origin: 'https://evil.example' }, { origin: p.url.slice(0, -1) }, { 'sec-fetch-site': 'same-site' }]) {
    await sendReport({ game: p.id, reason: 'other' }, 403, headers)
  }
  assert.equal((await report(new Request(origin + '/api/report', { headers: { origin } }))).status, 405)
  await sendReport({ game: p.id, reason: 'other' }, 415, { 'content-type': 'text/plain' })

  const [row] = (await overview(store)).reports
  assert.deepEqual([row.details, row.reason, row.version, row.game.id], [text, 'broken', p.active, p.id])
  assert.doesNotMatch(JSON.stringify(await owner.read()), /onerror|reports/)
  assert.deepEqual((await act({ action: 'dismiss', report: row.id })).reports, [])
  assert.doesNotMatch(rows.get('reports/' + row.id + '.json').bytes.toString(), /onerror/, 'handled reports drop their text')
  await act({ action: 'dismiss', report: row.id }, 404)
  const unlisted = (await owner.action(await mine(p.id), 'listing', { visibility: 'unlisted' })).projects[0]
  await sendReport({ game: p.id, reason: 'other' }, 404)
  assert.equal(unlisted.homepage, false)
})

test('report limits run before storage, and their failure is not a silent success', async () => {
  const { publish, store, rows } = await setup()
  const p = await publish()
  const request = () => post('report', { game: p.id, reason: 'other' }, { 'x-real-ip': '192.0.2.7' })
  let opened = 0
  const handler = budget => createReport(async () => { opened++; return store }, { budget })
  const seen = []
  assert.equal((await handler(async rules => { seen.push(rules) })(request())).status, 201)
  assert.deepEqual(seen, [reportRules(request(), p.id)])
  opened = 0
  assert.equal((await handler(async () => { throw Error('offline') })(request())).status, 503)
  assert.equal(opened, 0)
  assert.equal([...rows.keys()].filter(key => key.startsWith('reports/')).length, 1)
})

test('the operator script can still add, feature, remove, take offline and allow', async () => {
  const { publish, store, mine, games } = await setup()
  const p = await publish()
  await assert.rejects(curate(store, { id: p.id, action: 'add' }), /current public version/)
  await assert.rejects(curate(store, { id: p.id, action: 'add', version: 'b'.repeat(26) }), { code: 'version_changed' })
  await curate(store, { id: p.id, action: 'add', version: p.active })
  assert.equal((await games()).length, 1)
  await curate(store, { id: p.id, version: p.active })
  assert.equal((await games('?scope=featured')).length, 1)
  await curate(store, { id: p.id, action: 'remove' })
  assert.equal((await mine(p.id)).homepage, false)
  await curate(store, { id: p.id, action: 'offline' })
  assert.equal((await mine(p.id)).offline, true)
  await curate(store, { id: p.id, action: 'allow' })
  assert.equal((await mine(p.id)).offline, false)
  const { data } = await store.record('projects/v1/records/' + p.id + '.json')
  assert(data.moderation.every(m => m.by.name === 'operator script'))
})

test('only an admin makes a game official, and names that look like OpenVR never do', async () => {
  const { publish, owner, pick, act, games, profile, mine, store, accounts, account, boss } = await setup()
  const p = await publish({ details: { title: 'Default game' } }), own = await publish({ details: { title: 'My own' } })
  for (const row of [p, own]) await pick(row)
  const entry = async id => (await games()).find(g => g.id === id)
  assert.deepEqual([(await entry(p.id)).handle, 'official' in await entry(p.id)], ['Maker_1', false])
  // Creators and other accounts have no way to ask for it.
  await owner.action(await mine(p.id), 'official', { version: p.active }, 400)
  await owner.action(await mine(p.id), 'details', { details: { title: 'Default game', official: true, publisher: 'OpenVR' } })
  assert.equal('official' in await entry(p.id), false)
  const seen = (await overview(store)).games.find(g => g.id === p.id)
  const input = { action: 'official', id: p.id, version: seen.version, revision: seen.revision }
  await act(input, 403, owner)
  await act({ ...input, revision: seen.revision - 1 }, 409)
  await act(input)

  const item = await entry(p.id)
  assert.deepEqual([item.official, item.publisher, item.handle], [true, 'OpenVR', 'openvr'])
  assert.doesNotMatch(JSON.stringify(item), new RegExp('maker_1|' + owner.id, 'i'))
  assert.deepEqual((await profile()).map(g => g.id), [own.id], 'the account’s profile and count leave it out')
  const read = async name => (await accounts(new Request(origin + '/api/accounts?profile=' + name))).json()
  for (const name of ['openvr', 'OpenVR']) {
    const page = await read(name)
    assert.deepEqual([page.name, page.official, page.games.map(g => g.id)], ['OpenVR', true, [p.id]])
    assert.doesNotMatch(JSON.stringify(page), new RegExp('maker_1|' + owner.id, 'i'))
  }
  // Ownership stays. The next release is live and still official.
  assert.equal((await mine(p.id)).official, true)
  const next = await publish({}, await mine(p.id))
  assert.notEqual(next.active, p.active)
  assert.equal((await entry(p.id)).official, true)
  const { data } = await store.record('projects/v1/records/' + p.id + '.json')
  assert.deepEqual([data.owner, data.official.by.id], [owner.id, boss.id])

  await act({ action: 'unofficial', id: p.id })
  assert.deepEqual([(await entry(p.id)).handle, 'official' in await entry(p.id), (await read('openvr')).games], ['Maker_1', false, []])
  // A takedown also ends it.
  const again = (await overview(store)).games.find(g => g.id === p.id)
  await act({ ...input, version: again.version, revision: again.revision })
  await act({ action: 'offline', id: p.id })
  assert.equal((await mine(p.id)).official, false)

  // Look-alike handles are refused, and an old look-alike publisher is not shown.
  const { handleAction } = await import('../library/server/identity.mjs')
  const stranger = await account('c')
  for (const handle of ['openvr', 'OpenVR', '0penvr', 'open-vr', 'OpenVR_team']) {
    assert.deepEqual(await handleAction(store, stranger, { action: 'available', handle }), { available: false }, handle)
  }
  await curate(store, { id: 'outside', title: 'Outside', url: 'https://game.example/', publisher: 'OpenVR' })
  assert.deepEqual([(await entry('outside')).publisher, 'official' in await entry('outside')], ['Unverified creator', false])
  await curate(store, { id: 'workshop', title: 'Workshop', url: 'https://game.example/', publisher: 'OpenVR', official: true })
  assert.equal((await entry('workshop')).official, true)
  await curate(store, { id: 'workshop', title: 'Workshop', url: 'https://game.example/2', publisher: 'OpenVR' })
  assert.equal((await entry('workshop')).official, true, 'an updated entry stays official')
})

test('an official game never leaks a hidden name, and the count leaves hidden games out', async () => {
  const { publish, owner, pick, act, games, profile, store } = await setup()
  const hidden = await publish({ anonymous: true })
  await pick(hidden)
  assert.deepEqual(await profile(), [])
  const row = async () => (await overview(store)).games[0]
  const { version, revision } = await row()
  await act({ action: 'official', id: hidden.id, version, revision })
  assert.deepEqual([(await games())[0].publisher, 'anonymous' in (await games())[0]], ['OpenVR', false])
  await act({ action: 'unofficial', id: hidden.id })
  const [item] = await games()
  assert.deepEqual([item.publisher, item.anonymous, 'handle' in item, 'official' in item], ['Creator name hidden', true, false, false])
  assert.doesNotMatch(JSON.stringify(item), new RegExp('maker_1|' + owner.id, 'i'))
})
