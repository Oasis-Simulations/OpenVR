import assert from 'node:assert/strict'
import test from 'node:test'
import { randomBytes } from 'node:crypto'
import { createAccounts } from '../library/api/accounts.mjs'
import { createCatalog } from '../library/api/catalog.mjs'
import { createProjects } from '../library/api/projects.mjs'
import { createPlay } from '../library/api/play.mjs'
import { createRelease } from '../library/api/release.mjs'
import { accountRules, clientNetwork, consume, deliveryRules, dimensions, Limited, network, projectRules } from '../library/server/limits.mjs'
import { database } from '../library/server/metadata.mjs'
import { fixture, origin } from './project-fixture.mjs'

const req = (path, body, headers = {}) => new Request(origin + '/api/' + path, {
  method: 'POST', headers: { origin, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
})
const key = randomBytes(32).toString('hex')
const denied = async () => { throw new Limited(91) }
async function throttled(response) {
  assert.equal(response.status, 429)
  assert.equal(response.headers.get('retry-after'), '91')
  assert.match(response.headers.get('cache-control'), /no-store/)
}
test('separate windows for network, account, email and service, with no plaintext key material', () => {
  const a = req('accounts', {}, { 'x-vercel-forwarded-for':'2001:db8::a', 'x-real-ip':'192.0.2.1' })
  const email = 'Player@example.test'
  assert.equal(clientNetwork(a), '2001:db8:0:0')
  assert.equal(network('2001:0db8:0000:0000:abcd::c'), clientNetwork(a))
  assert.equal(network('::ffff:192.0.2.1'), network('::ffff:c000:201'))
  assert.equal(network('not an address'), 'unknown')
  const rules = accountRules(a, 'password', { email })
  const hashed = dimensions(key, rules)
  assert.deepEqual(hashed, dimensions(key, accountRules(a, 'password', { email: ' '+ email.toLowerCase() })))
  assert.equal(new Set(hashed.map(r => r.bucket)).size, 3)
  assert.doesNotMatch(JSON.stringify(hashed), /example|2001:db8|192\.0\.2/)
  assert.throws(() => dimensions('', rules))
  const units = 3 * 1024 ** 2
  const upload = projectRules(a, { id:'account' }, { action:'part' }, 'owner', units)
  assert.equal(upload.filter(r => r[4] === units).length, 4)
  assert(deliveryRules(a, units).every(r => r[4] === units))
  assert(projectRules(a, { id:'account' }, { action:'delete' }, 'owner').every(r => !r[4]))
})
test('account and project limits apply before provider or storage work and give actionable retries', async () => {
  const { store, account } = await fixture()
  const who = await account('b')
  let called = false
  const open = async () => store
  const accounts = createAccounts({ open, key, limiter: denied, provider: { password() { called = true } } })
  await throttled(await accounts(req('accounts', { action:'password', email:'player@example.test', password:'test password' })))
  assert.equal(called, false)
  const projects = createProjects({ open, budget: denied, secret:key })
  await throttled(await projects(req('projects', { action:'create', title:'No project' }, { cookie:who.cookie })))
  assert.equal((await who.read()).projects.length, 0)
  const unavailable = createProjects({ open, budget: async () => { throw Error('private database error') }, secret:key })
  const response = await unavailable(req('projects', { action:'create', title:'No project' }, { cookie:who.cookie }))
  assert.equal(response.status, 503)
  assert.doesNotMatch(await response.text(), /database error/)
  assert.equal((await who.read()).projects.length, 0)
  const release = createRelease(async () => ({}), { budget:denied })
  await throttled(await release(req('release', {}, { 'content-type':'application/zip', 'x-openvr-mode':'first-person',
    'x-openvr-units':'1', 'x-openvr-rights':'confirmed' })))
})
test('delivery checks current visibility before spending transfer bytes and bills only the requested range', async () => {
  const { store, account } = await fixture()
  const author = await account('a')
  const game = (await author.upload(await author.create())).projects[0]
  const v = game.versions[0]
  const amounts = []
  const handler = createPlay(async () => store, { budget: async rules => { amounts.push(rules[0][4]); await denied() } })
  const file = () => handler(new Request(v.url + 'app.js', { headers: { Range:'bytes=2-8' } }))
  assert.equal((await file()).status, 404)
  assert.deepEqual(amounts, [])
  await author.action(game, 'publish', { version:v.id, visibility:'unlisted' })
  await throttled(await file())
  assert.deepEqual(amounts, [7])
  assert.equal((await handler(new Request(v.url, { method:'HEAD' }))).status, 200)
  assert.deepEqual(amounts, [7])
})
test('owner and site storage refusals remove unlinked binary objects', async () => {
  for (const code of ['OV001', 'OV002']) {
    const { account, rows, store } = await fixture()
    const author = await account('a')
    const game = await author.create()
    store.save = async () => { throw Object.assign(Error('private details'), { code }) }
    const result = await author.upload(game, undefined, code === 'OV001' ? 413 : 503)
    assert.equal(result.code, code === 'OV001' ? 'owner_storage' : 'storage_full')
    assert(![...rows.keys()].some(k => k.startsWith('releases/')))
  }
})
// Opt in on an isolated database. Synthetic buckets expire at the next UTC day boundary.
test('concurrent transactions cannot overspend or partially debit a rejected request', {
  skip: process.env.OPENVR_TEST_POSTGRES !== '1',
}, async () => {
  const sql = await database()
  try {
    const charge = n => consume([['shared', '*', 7, 86400], ['player', n, 10, 86400]], sql, key)
    const results = await Promise.allSettled(Array.from({length:20}, (_,i) => charge(i)))
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 7)
    for (const result of results.filter(r => r.status === 'rejected')) {
      assert(result.reason instanceof Limited)
      assert(result.reason.seconds > 0 && result.reason.seconds <= 86400)
    }
    const i = results.findIndex(r => r.status === 'rejected')
    assert(await consume([['player', i, 10, 86400, 10]], sql, key))
    await assert.rejects(sql`select spent from openvr.request_limits`, { code:'42501' })
  } finally { await sql.end() }
})


test('catalog media uses the transfer budget only after a visibility check and before reading Blob', async () => {
  const { account, store } = await fixture()
  const creator = await account('a')
  const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
  const game = (await creator.upload(await creator.create())).projects[0]
  const cover = (await creator.action(game, 'media', { kind: 'cover', image })).projects[0]
  const budgets = []
  let reads = 0
  const handler = createCatalog(async () => ({
    ...store, read(path) { reads++; return store.read(path) },
  }), { budget: rules => { budgets.push(rules); return denied() } })
  const request = new Request(cover.media.cover)
  assert.equal((await handler(request)).status, 404)
  assert.equal(budgets.length, 0)
  await creator.action(cover, 'publish', { version: cover.versions[0].id, visibility: 'public' })
  await throttled(await handler(request))
  assert.equal(reads, 0)
  assert.deepEqual(budgets, [deliveryRules(request, Buffer.from(image.split(',')[1], 'base64').length)])
})
