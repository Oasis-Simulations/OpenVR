// Opt in only on a migrated database with a restricted runtime connection.
// All projects are synthetic metadata. No assets are uploaded. Both concurrent
// transactions deliberately abort, even if an expected restriction is absent.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import { database } from '../library/server/metadata.mjs'

const GiB = 1024 ** 3
const ownerCap = 12 * GiB
const siteCap = 256 * GiB
const id = () => randomBytes(16).toString('hex')
const project = (owner, extra = {}) => ({
  id: id(), owner, visibility: 'private', members: [], revision: 1,
  title: 'Storage test', versions: [], deployments: [], ...extra,
})
const version = bytes => ({ id: id(), bytes })
const create = (tx, p) => tx`insert into openvr.projects(id,data) values(${p.id},${tx.json(p)})`
const update = (tx, p) => tx`update openvr.projects set data = ${tx.json(p)} where id = ${p.id}`
const remove = (tx, p) => update(tx, { id: p.id, revision: p.revision + 1, removed: true })
async function usage(tx, scope = '*') {
  const [row] = await tx`select used_bytes from openvr.storage_usage where scope = ${scope}`
  return Number(row?.used_bytes || 0)
}

test('storage reservations follow ownership and release lifecycle atomically', {
  skip: process.env.OPENVR_TEST_POSTGRES !== '1' && 'requires OPENVR_TEST_POSTGRES=1 and a restricted test connection',
}, async () => {
  const sql = await database()
  const rollback = new Error('roll back test reservations')
  const owner = id(), editor = id()
  const a = project(owner, { versions: [version(3 * GiB)] })
  const upload = { id: id(), releaseId: id(), uploader: editor, stage: 'uploading',
    loaded: 0, total: 9 * GiB, archiveBytes: 4 * GiB }
  const b = project(owner, { members: [editor], deployments: [upload] })
  try {
    await assert.rejects(sql.begin(async tx => {
      await tx`set local lock_timeout = '5s'`
      const [rights] = await tx`select current_user as role,
        has_table_privilege(current_user, 'openvr.storage_usage', 'INSERT,UPDATE,DELETE,TRUNCATE') as writable,
        has_table_privilege('anon', 'openvr.storage_usage', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') as exposed,
        has_table_privilege('authenticated', 'openvr.storage_usage', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') as exposed_user`
      assert.equal(rights.role, 'openvr_runtime')
      assert(!rights.writable && !rights.exposed && !rights.exposed_user)
      await create(tx, a)
      // The first reservation holds the global lock until this test rolls back.
      const baseline = await usage(tx) - 3 * GiB
      assert(baseline >= 0 && baseline + ownerCap <= siteCap, 'Run against a test database with 12 GiB free')
      await create(tx, b)
      assert.equal(await usage(tx, owner), ownerCap)
      assert.equal(await usage(tx, editor), 0)
      // A different game, actor and database connection cannot spend the same
      // last byte by reading a stale snapshot. It must wait on the common lock.
      await assert.rejects(sql.begin(async concurrent => {
        await concurrent`set local lock_timeout = '200ms'`
        await create(concurrent, project(id(), { versions: [version(1)] }))
        throw rollback
      }), { code: '55P03' })

      await assert.rejects(tx.savepoint(nested =>
        create(nested, project(owner, { versions: [version(1)] }))), { code: 'OV001' })
      upload.loaded = upload.total
      upload.stage = 'checking'
      await update(tx, b)
      assert.equal(await usage(tx, owner), ownerCap)
      b.versions = [{ id: upload.releaseId, bytes: upload.total, archiveBytes: upload.archiveBytes }]
      for (const stage of ['preview', 'reviewing', 'ready']) {
        upload.stage = stage
        await update(tx, b)
        assert.equal(await usage(tx, owner), ownerCap)
      }
      // External titles and independent cover images do not use build quota.
      await create(tx, project(owner, { external: { url: 'https://game.example/' }, versions: [version(1)] }))
      b.images = { cover: { bytes: 1234 } }
      b.active = upload.releaseId
      b.visibility = 'public'
      await update(tx, b)
      b.visibility = 'private'
      await update(tx, b)
      assert.equal(await usage(tx), baseline + ownerCap)
      b.owner = editor
      b.members = []
      await update(tx, b)
      assert.equal(await usage(tx, owner), 3 * GiB)
      assert.equal(await usage(tx, editor), 9 * GiB)
      assert.equal(await usage(tx), baseline + ownerCap)
      await remove(tx, b)
      assert.equal(await usage(tx, editor), 0)
      a.deployments.push({ ...upload, stage: 'uploading' })
      await update(tx, a)
      assert.equal(await usage(tx, owner), ownerCap)
      a.deployments = []
      await update(tx, a)
      assert.equal(await usage(tx, owner), 3 * GiB)
      await remove(tx, a)
      assert.equal(await usage(tx), baseline)

      // Reach the exact shared ceiling in a single statement. No account
      // exceeds its own allowance, including the one-byte failed attempt.
      const fill = []
      for (let remaining = siteCap - baseline; remaining > 0; remaining -= ownerCap) {
        const p = project(id(), { versions: [version(Math.min(ownerCap, remaining))] })
        fill.push(p)
      }
      await tx`insert into openvr.projects (id, data)
               select p->>'id', p from jsonb_array_elements(${tx.json(fill)}::jsonb) p`
      assert.equal(await usage(tx), siteCap)
      const overflow = project(owner, { versions: [version(1)] })
      await assert.rejects(tx.savepoint(nested => create(nested, overflow)), { code: 'OV002' })
      assert.equal(await usage(tx, owner), 0)
      assert.equal(await usage(tx), siteCap)
      await remove(tx, fill[0])
      await create(tx, overflow)
      assert.equal(await usage(tx), siteCap - ownerCap + 1)
      throw rollback
    }), error => error === rollback)
    assert.equal(await usage(sql, owner), 0)
    assert.equal(await usage(sql, editor), 0)
    assert.equal((await sql`select id from openvr.projects where id in (${a.id}, ${b.id})`).length, 0)
  } finally {
    await sql.end({ timeout: 5 })
  }
})
