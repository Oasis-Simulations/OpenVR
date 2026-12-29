import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import test from 'node:test'
import { createRelease } from '../library/api/release.mjs'
import { anonymousStorage } from '../library/server/anonymous-storage.mjs'
import { database } from '../library/server/metadata.mjs'
import { saveBuild, unpublish } from '../library/server/releases.mjs'
import { oldRelease } from './old-release.mjs'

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
    async release(key) { events.push('refund'); return reservations.delete(key) },
  }
  const handle = createRelease(async () => ({ store, secret: 'fixture', cache: counts }), { ledger, log() {} })
  const send = data => handle(new Request('https://openvr.dev/api/release', {
    method: 'DELETE', headers: { origin: 'https://openvr.dev', 'content-type': 'application/json' }, body: JSON.stringify(data),
  }))
  // Earlier releases reserved their exact size when they were made.
  const host = () => oldRelease(store, files, reservations)
  return { blobs, events, reservations, store, ledger, send, host }
}

test('an earlier anonymous release returns its capacity only after authorized, complete deletion', async () => {
  const { events, reservations, blobs, store, send, host } = fixture()
  const game = await host()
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

test('an unavailable ledger never blocks removal', async () => {
  const { ledger, send, host, events, blobs } = fixture()
  const game = await host()
  events.length = 0
  Object.assign(ledger, anonymousStorage(async () => { throw Error('offline') }))
  assert.equal((await send(game)).status, 200)
  assert.deepEqual(events, ['remove', 'remove'])
  assert.equal(blobs.size, 0)
})

test('releases from before the ledger and managed builds never change its capacity', async () => {
  const { store, ledger, reservations, host } = fixture()
  await host()
  const old = await oldRelease(store, files)
  await saveBuild(store, files, old.id)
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
      // Nothing reserves space any more. Existing reservations still need the
      // same exact accounting when their owner removes the game.
      const reserving = db => ({ ...anonymousStorage(() => db),
        reserve: async (key, bytes) => (await db`select openvr.reserve_anonymous(${key}, ${bytes}::bigint) as ok`)[0].ok })
      const ledger = reserving(tx)
      assert.equal(await ledger.reserve(a, 1), true)
      await assert.rejects(sql.begin(async other => {
        await other`set local lock_timeout = '200ms'`
        await reserving(other).reserve(b, 1)
        throw rollback
      }), { code: '55P03' })
      await assert.rejects(tx.savepoint(inner => reserving(inner).reserve(a, 1)), { code: '23505' })
      await assert.rejects(tx.savepoint(inner => reserving(inner).reserve(id(), -1)), /Invalid reservation/)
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
