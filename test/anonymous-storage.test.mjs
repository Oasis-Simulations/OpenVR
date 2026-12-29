import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import test from 'node:test'
import { zipSync } from 'fflate'
import { createRelease } from '../library/api/release.mjs'
import { anonymousStorage } from '../library/server/anonymous-storage.mjs'
import { database } from '../library/server/metadata.mjs'
import { publish, saveBuild, unpublish } from '../library/server/releases.mjs'

const files = { 'index.html': Buffer.from('<p>Test</p>'), 'café.txt': Buffer.from('🦊') }
const hash = id => createHash('sha256').update(id).digest('hex')
function fixture() {
  const blobs = new Map(), events = [], reservations = new Map(), counts = new Map()
  const store = {
    async put(key, bytes) { events.push('write'); blobs.set(key, bytes) },
    async read(key) { return blobs.get(key) },
    async remove(key) { events.push('remove'); blobs.delete(key) },
  }
  const ledger = {
    async reserve(key, bytes) { events.push('reserve'); reservations.set(key, bytes); return true },
    async release(key) { events.push('refund'); return reservations.delete(key) },
  }
  const handle = createRelease(async () => ({
    store, secret: 'fixture', cache: counts, convert: async () => ({ files }),
  }), { ledger, log() {} })
  const send = data => handle(new Request('https://openvr.dev/api/release', {
    method: data ? 'DELETE' : 'POST',
    headers: { origin: 'https://openvr.dev', 'content-type': data ? 'application/json' : 'application/zip',
      'x-openvr-rights': 'confirmed', 'x-openvr-mode': 'first-person', 'x-openvr-units': '1' },
    body: data ? JSON.stringify(data) : zipSync(files),
  }))
  return { blobs, events, reservations, store, ledger, send }
}

test('anonymous API reserves exact bytes and credits only after authorized, complete deletion', async () => {
  const { events, reservations, blobs, store, send } = fixture()
  const response = await send()
  assert.equal(response.status, 201)
  const game = await response.json()
  assert.deepEqual(events, ['reserve', 'write', 'write'])
  assert.deepEqual([...reservations], [[hash(game.id), [...blobs.values()].reduce((sum, b) => sum + b.length, 0)]])
  assert.equal((await send({ ...game, deleteToken: 'x'.repeat(43) })).status, 404)
  assert.equal(reservations.size, 1)
  const remove = store.remove
  store.remove = async key => {
    if (key.endsWith('.json')) throw Error('Interrupted')
    return remove(key)
  }
  assert.equal((await send(game)).status, 503)
  assert.equal(reservations.size, 1)
  store.remove = remove
  assert.equal((await send(game)).status, 200)
  assert.equal(blobs.size, 0)
  assert.equal(reservations.size, 0)
  assert.deepEqual(events.slice(-3), ['remove', 'remove', 'refund'])
  assert.equal((await send(game)).status, 404)
  assert.equal(events.filter(e => e === 'refund').length, 1)
})

test('storage full or offline prevents both writes, but offline credits never block removal', async () => {
  const { ledger, send, events, blobs } = fixture()
  const game = await (await send()).json()
  events.length = 0
  ledger.reserve = async () => false
  const denial = await send()
  assert.equal(denial.status, 503)
  assert.match((await denial.json()).error, /storage is full/)
  Object.assign(ledger, anonymousStorage(async () => { throw Error('offline') }))
  assert.equal((await send()).status, 503)
  assert.deepEqual(events, [])
  assert.equal((await send(game)).status, 200)
  assert.equal(blobs.size, 0)
})

test('legacy deletes and managed builds never consume capacity, uncertain writes keep it reserved', async () => {
  const { store, ledger, reservations } = fixture()
  const old = await publish(store, files)
  await saveBuild(store, files, old.id)
  store.put = async () => { throw Error('uncertain write') }
  await assert.rejects(publish(store, files, ledger), /uncertain write/)
  assert.equal(reservations.size, 1)
  assert.equal(await unpublish(store, old.id, old.deleteToken, ledger), true)
  assert.equal(reservations.size, 1)
})

test('anonymous SQL ledger serializes concurrent reservations and refunds once', {
  skip: process.env.OPENVR_TEST_POSTGRES !== '1' && 'requires a disposable database with an empty anonymous ledger',
}, async () => {
  const sql = await database()
  const rollback = new Error('roll back synthetic reservations')
  const cap = 16 * 1024 ** 3, id = () => randomBytes(32).toString('hex')
  const a = id(), b = id()
  try {
    await assert.rejects(sql.begin(async tx => {
      await tx`set local lock_timeout = '5s'`
      const [grants] = await tx`select current_user as role,
        bool_or(has_table_privilege(r, t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')) as exposed,
        bool_or(has_function_privilege(r, 'openvr.reserve_anonymous(text,bigint)', 'execute') or
                has_function_privilege(r, 'openvr.release_anonymous(text)', 'execute'))
          filter (where r <> current_user) as callable
        from unnest(array['anon','authenticated','openvr_runtime']) as r
        cross join unnest(array['openvr.anonymous_storage','openvr.anonymous_reservations']) as t`
      assert.deepEqual({ ...grants }, { role: 'openvr_runtime', exposed: false, callable: false })
      const ledger = anonymousStorage(() => tx)
      assert.equal(await ledger.reserve(a, 1), true)
      await assert.rejects(sql.begin(async other => {
        await other`set local lock_timeout = '200ms'`
        await anonymousStorage(() => other).reserve(b, 1)
        throw rollback
      }), { code: '55P03' })
      await assert.rejects(tx.savepoint(inner => anonymousStorage(() => inner).reserve(a, 1)), { code: '23505' })
      await assert.rejects(tx.savepoint(inner => anonymousStorage(() => inner).reserve(id(), -1)), /Invalid reservation/)
      assert.equal(await ledger.reserve(b, cap - 1), true, 'Use an isolated database with an empty anonymous ledger')
      await ledger.release(id())
      assert.equal(await ledger.reserve(id(), 1), false)
      await ledger.release(a)
      await ledger.release(a)
      assert.equal(await ledger.reserve(id(), 2), false)
      assert.equal(await ledger.reserve(a, 1), true)
      await ledger.release(a)
      await ledger.release(b)
      assert.equal(await ledger.reserve(b, cap), true)
      throw rollback
    }), e => e === rollback)
  } finally {
    await sql.end({ timeout: 5 })
  }
})
