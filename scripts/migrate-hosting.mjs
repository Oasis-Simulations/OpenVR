// Operator-only, never shipped in the browser or as a function. Do not print
// customer identifiers, object keys, database errors or connection strings.
import { isDeepStrictEqual } from 'node:util'
import { pathToFileURL } from 'node:url'
import { database, indexKey, metadataKey, migrationWindow, postgresStore } from '../library/server/metadata.mjs'
import { openObjects, readManifest, validId } from '../library/server/releases.mjs'

class MigrationError extends Error {}
function requireState(ok, reason) { if (!ok) throw new MigrationError(reason) }

export async function inventory(objects) {
  const rows = new Map()
  for (const prefix of ['accounts/', 'projects/v1/']) {
    let cursor
    do {
      const page = await objects.scan(prefix, cursor)
      for (const key of page.keys) {
        const path = prefix + key
        if (indexKey(path) || path.startsWith('projects/v1/images/')) continue
        const { table, id } = metadataKey(path)
        const row = await objects.record(path)
        requireState(row?.etag && !rows.has(path), 'Source changed during listing. Try again.')
        rows.set(path, { table, id, data: row.data, etag: row.etag })
      }
      cursor = page.cursor
    } while (cursor)
  }
  return rows
}

export async function verifySource(objects, rows) {
  for (const { table, id, data } of rows.values()) {
    if (table === 'profiles') {
      const claim = rows.get('accounts/handles/' + data.handle.toLowerCase() + '.json')
      requireState(claim?.data.id === id, 'Fix the conflicting handle reservation before importing.')
    }
    if (table !== 'projects' || data.removed) continue
    requireState(data.id === id && (!data.active || data.versions.some(v => v.id === data.active)),
      'Active version missing from project.')
    if (data.external) continue
    const releases = new Set([...data.versions.map(v => v.id), ...(data.deployments || []).map(d => d.releaseId)])
    for (const release of releases) {
      requireState(validId(release), 'Invalid release identifier.')
      const manifest = await readManifest(objects, release)
      requireState(manifest?.project === id, 'A release manifest is missing or belongs to a different project.')
    }
  }
}

export async function migrate(objects, sql, mode = '--dry-run') {
  requireState(['--apply', '--dry-run', '--window'].includes(mode), 'Choose --dry-run, --window or --apply.')
  const result = { mode, imported: 0, expired: 0 }
  const dry = new Error('Dry run')
  try {
    return await sql.begin(async tx => {
      await tx`select pg_advisory_xact_lock(1738006595, 1)`
      if ((await tx`select id from openvr.activation where id = 1`).length) return { active: true }
      const [state] = await tx`select exists (
        select from openvr.projects union all select from openvr.profiles union all
        select from openvr.credentials union all select from openvr.quotas union all
        select from openvr.statistics) as populated`
      requireState(!state.populated, 'Unactivated database has existing rows. Inspect before importing.')
      if (mode === '--window') {
        const existing = await objects.record(migrationWindow)
        const until = Date.now() + 30 * 60_000
        requireState(await objects.save(migrationWindow, { until }, existing?.etag), 'Already opening a migration window.')
        return { mode, legacyReadsUntil: new Date(until).toISOString() }
      }
      const rows = await inventory(objects)
      if (mode === '--apply' && rows.size) {
        requireState((await objects.record(migrationWindow))?.data.until > Date.now(),
          'Open the maintenance window and drain all legacy writers before applying.')
      }
      await verifySource(objects, rows)
      const target = postgresStore(objects, tx)
      // Profiles replace the old two-object handle reservation. Projects must
      // exist before their statistics. All remaining indexes derive from rows.
      const order = ['profiles', 'projects', 'statistics', 'quotas', 'credentials']
      for (const table of order) {
        for (const [path, row] of rows) {
          if (row.table !== table) continue
          if (table === 'credentials' && row.data.expires <= Date.now()) {
            result.expired++
            continue
          }
          const profile = table === 'profiles'
          const expected = profile ? { handle: row.data.handle } : row.data
          const saved = profile ? await target.claimHandle(row.id, expected.handle) : await target.save(path, expected)
          requireState(saved && isDeepStrictEqual((await target.record(path))?.data, expected), 'Record verification failed.')
          result.imported++
        }
      }
      requireState(isDeepStrictEqual(await inventory(objects), rows), 'Legacy data changed. Drain old writers and retry.')
      await tx`insert into openvr.activation (id, imported) values (1, ${result.imported})`
      if (mode !== '--apply') throw dry
      return { ...result, active: true }
    })
  } catch (error) {
    if (error === dry) return result
    throw error
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let sql
  try {
    requireState(process.argv.length <= 3, 'Pass just one migration option.')
    const objects = await openObjects()
    requireState(objects, 'Set the private Blob credential.')
    sql = await database()
    const result = await migrate(objects, sql, process.argv[2])
    console.log(JSON.stringify(result))
    if (result.active && process.argv[2] === '--apply') await objects.remove(migrationWindow)
  } catch (error) {
    console.error(error instanceof MigrationError ? error.message : 'Hosting migration failed. Check credentials, schema and source data.')
    process.exitCode = 1
  } finally { await sql?.end() }
}
