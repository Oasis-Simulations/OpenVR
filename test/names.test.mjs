// Link names, as in https://duskwand.openvr.dev/, and who may hold one.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createAccounts } from '../library/api/accounts.mjs'
import { createRelease } from '../library/api/release.mjs'
import { cookieName } from '../library/server/auth.mjs'
import { curate, freeName, holdName, overview, takeOffline } from '../library/server/moderation.mjs'
import { candidates, hostName, isReserved, looksOfficial, reserved, validName } from '../library/server/names.mjs'
import { fixture, origin } from './project-fixture.mjs'

const closed = 'This game is not available. It may have been removed by its publisher.\n'
const at = name => ({ url: 'https://' + name + '.openvr.dev/' })
async function setup() {
  const f = await fixture()
  const owner = await f.account('a', { handle: 'Maker' }), other = await f.account('b', { handle: 'Second' })
  const publish = async (title, extra = {}, who = owner, status = 200) => {
    const project = (await who.upload(await who.create({ title }))).projects.find(p => p.title === title && !p.active)
    const result = await who.action(project, 'publish', { version: project.versions[0].id, visibility: 'public', ...extra }, status)
    return status === 200 ? result.projects.find(p => p.id === project.id) : { ...result, project }
  }
  const act = async (p, action, extra, status, who = owner) => {
    const current = (await who.read()).projects.find(row => row.id === p.id)
    const result = await who.action(current, action, extra, status)
    return status ? result : result.projects.find(row => row.id === p.id)
  }
  const check = async (query, status = 200, who = owner) => {
    const response = await who.api(undefined, '?' + new URLSearchParams(query))
    assert.equal(response.status, status)
    return (await response.json()).link
  }
  const visit = async (name, path = '', headers, method) => {
    const response = await f.get(at(name), path, headers, method)
    return [response.status, await response.text(), response.headers.get('location')]
  }
  return { ...f, owner, other, publish, act, check, visit }
}

test('names follow the rules, and reserved or look-alike names are refused', async () => {
  for (const name of ['abc', 'duskwand', 'a1b', '123', 'my-game-2', 'a'.repeat(40)]) assert(validName(name), name)
  for (const name of ['', 'ab', 'a'.repeat(41), 'Dusk', '-dusk', 'dusk-', 'dusk--wand', 'xn--dusk-abc', 'dusk_wand', 'dusk.wand', 'düsk', 'dusk wand', null, 5]) {
    assert(!validName(name), String(name))
  }
  for (const name of ['electrical', 'play', 'www', 'api', 'admin', 'app', 'login', 'signin', 'account', 'auth', 'mail', 'support', 'help', 'docs',
    'status', 'blog', 'security', 'openvr', 'g-force', 'g-abcdefghijklmnopqrstuvwxyz', 'my-openvr', '0penvr', 'open-vr', 'openvr-login', 'l0gin', 'log-in',
    'sign-in', 'game-sign-in', 'duskwand-login', 'supp0rt', 'adrnin', 'www2', 'oasis-simulations', 'verify-account']) assert(isReserved(name), name)
  for (const name of ['duskwand', 'tactical', 'gforce', 'hands-on-practice', 'signal', 'loginov', 'playground', 'design-inn']) assert(!isReserved(name), name)
  assert(['OpenVR', '0penVR', 'open_vr', 'ОpenVR', 'OpenVR Team'].every(looksOfficial))
  assert(!['Maker', 'cert', 'OpenWorld'].some(looksOfficial))
  assert.equal(hostName('duskwand.openvr.dev'), 'duskwand')
  for (const host of ['openvr.dev', 'a.b.openvr.dev', 'duskwand.openvr.dev.evil.example', 'duskwand.openvr.dev:8443', undefined]) assert.equal(hostName(host), undefined)
  // Every title leads to a name that would be accepted.
  for (const title of ['Duskwand', 'G-Force', 'Play', 'OpenVR Login', '日本', '!!', 'Crème Brûlée 2', 'x'.repeat(80), 'a '.repeat(40)]) {
    const names = [...candidates(title)]
    assert(names.length >= 2 && names.every(name => validName(name) && !isReserved(name)), title)
  }
  const { check, other } = await setup()
  assert.equal(other.id.length, 32)
  for (const [link, message] of [['No', /3 to 40/], ['xn--game', /single hyphens/], ['login', /reserved/], ['0penvr', /reserved/]]) {
    const answer = await check({ link, title: 'Night Garden' })
    assert.deepEqual([answer.available, answer.url, answer.suggestion], [false, null, 'night-garden'], link)
    assert.match(answer.message, message)
  }
  assert.deepEqual(await check({ link: 'duskwand' }), { name: 'duskwand', available: true, url: 'https://duskwand.openvr.dev/', message: 'Available', suggestion: null })
})

test('the reserved list in the migration is the same', async () => {
  const sql = await readFile(new URL('../supabase/migrations/202612290006_homepage_picks_reports.sql', import.meta.url), 'utf8')
  const list = /\$reserved\$([^$]+)\$reserved\$/.exec(sql)[1].trim().split(/\s+/)
  assert.deepEqual(list.sort(), [...reserved].sort())
})

test('a game gets the chosen or suggested name, and a taken one is refused with an alternative', async () => {
  const { publish, act, check, visit, other, owner } = await setup()
  const first = await publish('Night Garden')
  assert.deepEqual([first.url, first.link], ['https://night-garden.openvr.dev/', 'night-garden'])
  assert.equal((await visit('night-garden'))[0], 200)
  const chosen = await publish('Second game', { link: 'garden' })
  assert.equal(chosen.url, 'https://garden.openvr.dev/')
  // The answer never says who holds a name.
  const taken = await check({ link: 'garden' }, 200, other)
  assert.deepEqual([taken.available, taken.message, taken.suggestion], [false, 'This name is taken.', 'garden-game'])
  assert.doesNotMatch(JSON.stringify(taken), new RegExp(owner.id + '|Maker|' + chosen.id))
  const refused = await publish('Third', { link: 'garden' }, other, 409)
  assert.equal(refused.code, 'link_taken')
  assert.match(refused.fix, /garden-game/)
  assert.equal((await other.read()).projects[0].visibility, 'private', 'nothing is published without the chosen link')
  assert.equal((await publish('Night Garden', {}, other)).link, 'night-garden-game')
  for (const [link, code] of [['Bad Name', 'invalid_link'], ['login', 'link_reserved'], [7, 'invalid_link']]) {
    assert.equal((await act(first, 'publish', { version: first.active, visibility: 'public', link }, link === 'login' ? 409 : 400)).code, code)
  }
  // Private games claim nothing.
  const quiet = await publish('Quiet', { visibility: 'private' })
  assert.deepEqual([quiet.url, quiet.link], ['https://g-' + quiet.id + '.play.openvr.dev/', null])
  assert.equal((await act(quiet, 'publish', { version: quiet.active, visibility: 'private', link: 'quiet' }, 400)).code, 'link_private')
  assert.equal((await check({ link: 'quiet' })).available, true)
  // An update without a choice keeps the name, also with a new title.
  assert.equal((await act(first, 'publish', { version: first.active, visibility: 'public', details: { title: 'Other title' } })).link, 'night-garden')
})

test('two simultaneous claims give a name to one game', async () => {
  const { owner, other, store } = await setup()
  const ready = async who => (await who.upload(await who.create({ title: 'Race' }))).projects[0]
  const [one, two] = [await ready(owner), await ready(other)]
  const claim = (who, p) => who.api(JSON.stringify({ project: p.id, revision: p.revision, action: 'publish', version: p.versions[0].id, visibility: 'public', link: 'race' }))
  const statuses = (await Promise.all([claim(owner, one), claim(other, two)])).map(r => r.status)
  assert.deepEqual(statuses.sort(), [200, 409])
  const { data } = await store.record('projects/v1/names/race.json')
  const winner = [(await owner.read()).projects[0], (await other.read()).projects[0]].filter(p => p.link === 'race')
  assert.deepEqual(winner.map(p => p.id), [data.project])
})

test('a lost race for the project gives its new name back', async () => {
  const { publish, owner, store, check } = await setup()
  const p = await publish('Slow')
  const { save } = store
  store.save = async (path, ...args) => path.startsWith('projects/v1/records/') ? false : save(path, ...args)
  await owner.action(p, 'rename', { link: 'faster' }, 409)
  store.save = save
  assert.equal((await check({ link: 'faster' })).available, true)
})

test('a renamed game keeps its old links, for itself alone', async () => {
  const { publish, act, visit, other, check, get } = await setup()
  const p = await publish('First name')
  const renamed = await act(p, 'rename', { link: 'second-name' })
  assert.deepEqual([renamed.url, renamed.links], ['https://second-name.openvr.dev/', ['first-name']])
  assert.deepEqual(await visit('first-name', 'app.js?x=1'), [302, '', 'https://second-name.openvr.dev/app.js?x=1'])
  assert.equal((await visit('second-name'))[0], 200)
  assert.equal((await get({ url: 'https://g-' + p.id + '.play.openvr.dev/' })).headers.get('location'), 'https://second-name.openvr.dev/')
  assert.equal((await get(p.versions[0])).headers.get('location'), 'https://second-name.openvr.dev/')
  assert.equal((await check({ link: 'first-name' }, 200, other)).available, false)
  const back = await act(p, 'rename', { link: 'first-name' })
  assert.deepEqual([back.link, back.links], ['first-name', ['second-name']])
  assert.deepEqual((await visit('second-name'))[2], 'https://first-name.openvr.dev/')
  await act(p, 'rename', {}, 400)
  await act(p, 'unpublish')
  assert.equal((await act(p, 'rename', { link: 'hidden-now' }, 409)).code, 'link_private')
})

test('a private, offline or deleted game’s name answers like one nobody claimed', async () => {
  const { publish, act, visit, store, other, owner, check } = await setup()
  const unclaimed = await visit('never-used')
  assert.deepEqual(unclaimed, [404, closed, null])
  const p = await publish('Hidden place')
  await act(p, 'rename', { link: 'hidden-spot' })
  const same = async label => {
    for (const name of ['hidden-place', 'hidden-spot', 'play', 'www']) for (const [path, headers, method] of [['', {}, 'GET'], ['app.js', { range: 'bytes=0-1' }, 'GET'], ['', {}, 'HEAD']]) {
      assert.deepEqual((await visit(name, path, headers, method)).slice(0, 3), method === 'HEAD' ? [404, closed, null] : unclaimed, label + ' ' + name)
    }
  }
  await act(p, 'unpublish')
  await same('private')
  await act(p, 'restore')
  await takeOffline(store, p.id)
  await same('offline')
  await act(p, 'delete')
  await same('deleted')
  // After a takedown not even the owner gets the name again.
  for (const who of [owner, other]) assert.equal((await check({ link: 'hidden-spot' }, 200, who)).available, false)
  await freeName(store, 'hidden-spot')
  assert.equal((await check({ link: 'hidden-spot' }, 200, other)).available, true)

  const mine = await publish('Old game')
  await act(mine, 'delete')
  assert.equal((await check({ link: 'old-game' }, 200, other)).available, false)
  assert.equal((await publish('Old game', { link: 'old-game' })).link, 'old-game', 'its owner may use it again')
})

test('OpenVR can take a name back while the game stays online', async () => {
  const { publish, act, visit, store, get, check, pick } = await setup()
  const p = await publish('Brand name')
  await pick(p)
  await curate(store, { id: p.id, action: 'unlink' })
  assert.deepEqual(await visit('brand-name'), [404, closed, null])
  const [row] = (await overview(store)).games
  assert.deepEqual([row.link, row.homepage], [null, true])
  assert.equal(row.url, 'https://g-' + p.id + '.play.openvr.dev/')
  assert.equal((await get(row)).status, 200)
  assert.equal((await check({ link: 'brand-name' })).available, false)
  const again = await act(p, 'rename', { link: 'my-own-name' })
  assert.deepEqual([again.linkTaken, again.url], [null, 'https://my-own-name.openvr.dev/'])
  assert.equal((await get(row)).headers.get('location'), 'https://my-own-name.openvr.dev/')
  await assert.rejects(freeName(store, 'my-own-name'), /still uses/)
  await holdName(store, 'never-claimed')
  assert.equal((await check({ link: 'never-claimed' })).available, false)
})

test('a game’s address cannot reach the library, its API or its cookies', async () => {
  const f = await setup()
  const p = await f.publish('Sibling'), game = new URL(p.url).origin
  // Every host except the library's own goes to the game handler, for any path.
  const [route] = JSON.parse(await readFile(new URL('../library/vercel.json', import.meta.url))).routes
  assert.deepEqual([route.src, route.dest, route.missing[0].type], ['/(.*)', '/api/play', 'host'])
  for (const path of ['api/catalog', 'api/projects', 'api/accounts', 'api/admin', '#creator', 'privacy', 'app.js/../../index.html']) {
    const response = await f.get(p, path, { cookie: f.owner.cookie })
    assert.doesNotMatch(await response.text(), /OpenVR home|"projects"|"games"|"user"/, path)
  }
  const accounts = createAccounts({ open: async () => f.store, key: 'k'.repeat(64) })
  const release = createRelease(async () => f.store)
  const services = { accounts, projects: request => f.projects(request), admin: request => f.admin(request), report: f.report, release }
  const input = { accounts: { action: 'logout' }, projects: { project: p.id, revision: p.revision, action: 'unpublish' },
    admin: { action: 'offline', id: p.id }, report: { game: p.id, reason: 'other' }, release: { id: 'a'.repeat(26), token: 'x' } }
  for (const [name, handle] of Object.entries(services)) {
    const method = name === 'release' ? 'DELETE' : 'POST'
    const send = (host, headers) => handle(new Request(host + '/api/' + name, { method, body: JSON.stringify(input[name]),
      headers: { 'content-type': 'application/json', cookie: f.owner.cookie, ...headers } }))
    // A sibling is same-site, so only the exact origin counts.
    assert.equal((await send(origin, { origin: game, 'sec-fetch-site': 'same-site' })).status, 403, name + ' from a game')
    assert.equal((await send(origin, { origin: game })).status, 403, name + ' without fetch metadata')
    assert([403, 404].includes((await send(game, { origin: game, 'sec-fetch-site': 'same-origin' })).status), name + ' on a game host')
  }
  assert.equal((await f.owner.read()).projects[0].visibility, 'public')
  assert.match(cookieName, /^__Host-/)
  for (const file of ['auth', 'preview']) {
    const source = await readFile(new URL('../library/server/' + file + '.mjs', import.meta.url), 'utf8')
    assert.doesNotMatch(source, /Domain=/i)
  }
  const policy = JSON.parse(await readFile(new URL('../library/vercel.json', import.meta.url))).headers[0].headers.find(h => h.key === 'Content-Security-Policy').value
  assert.match(policy, /frame-src https:\/\/electrical\.openvr\.dev;/)
})

test('only a terminal that can publish may ask about names', async () => {
  const { owner, store } = await setup()
  const { terminalAction } = await import('../library/server/identity.mjs')
  const { createProjects } = await import('../library/api/projects.mjs')
  for (const [scope, status] of [['deploy', 403], ['publish', 200]]) {
    const { token } = await terminalAction(store, { ...owner, handle: 'Maker', scope: 'full' }, { action: 'token-create', name: scope, scope })
    const response = await createProjects({ open: async () => store, secret: 'x' })(new Request(origin + '/api/projects?link=free-name', { headers: { authorization: 'Bearer ' + token } }))
    assert.equal(response.status, status, scope)
  }
})
