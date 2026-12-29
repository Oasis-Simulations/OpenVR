// Supabase Postgres is authoritative for access, releases and identities.
// The old logical keys stay internal so existing identifiers and links survive.
// Binary content never goes through Postgres. No database error can switch
// an active installation back to stale Blob permissions.
let connection
export async function database(env = process.env) {
  let url
  try { url = new URL(env.OPENVR_DATABASE_URL) }
  catch { throw Error('Configure the OpenVR database connection') }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.search || url.hash ||
      !/^openvr_runtime(?:\.[a-z0-9]+)?$/.test(url.username)) throw Error('Use the restricted OpenVR database role')
  const ca = env.OPENVR_DATABASE_CA && Buffer.from(env.OPENVR_DATABASE_CA, 'base64').toString()
  const { default: postgres } = await import('postgres')
  return postgres(url.href, {
    prepare: false, ssl: { rejectUnauthorized: true, ...(ca ? { ca } : {}) },
    connect_timeout: 10, idle_timeout: 15, max_lifetime: 300, max: 4, onnotice() {},
  })
}

const objectKey = path => path.startsWith('releases/') || path.startsWith('projects/v1/images/')
export const indexKey = path => /^(?:accounts\/terminals\/[a-f0-9]{32}|projects\/v1\/(?:accounts\/[a-f0-9]{32}|public|listed|official|blocked|featured))\/[a-z0-9-]+$/.test(path)
const records = [
  ['projects', /^projects\/v1\/records\/([a-z0-9-]{1,64})\.json$/],
  ['statistics', /^projects\/v1\/stats\/([a-z0-9-]{1,64})\.json$/],
  ['quotas', /^projects\/v1\/quotas\/([a-f0-9]{32})\.json$/],
  ['credentials', /^accounts\/((?:sessions|devices|codes)\/[a-f0-9]{64})\.json$/],
  ['profiles', /^accounts\/profiles\/([a-f0-9]{32})\.json$/],
  ['handles', /^accounts\/handles\/([a-z0-9_-]{3,20})\.json$/],
  ['names', /^projects\/v1\/names\/((?=.{3,40}\.)[a-z0-9]+(?:-[a-z0-9]+)*)\.json$/],
  ['reports', /^reports\/([a-z2-7]{26})\.json$/],
]
export function metadataKey(path) {
  for (const [table, regex] of records) {
    const match = regex.exec(path)
    if (match) return { table, id: match[1] }
  }
  throw Error('Unrecognized OpenVR metadata path')
}

// The same adapter runs during import, inside a single database transaction.
// Each subsequent conditional write checks the tag observed at authorization,
// including part uploads where the user-facing revision does not change.
export function postgresStore(objects, sql) {
  async function record(path) {
    const { table, id } = metadataKey(path)
    if (table === 'handles') {
      const [data] = await sql`select id from openvr.profiles where lower(handle) = lower(${id})`
      return data ? { data } : null
    }
    if (table === 'profiles') {
      const [data] = await sql`select handle from openvr.profiles where id = ${id}`
      return data ? { data } : null
    }
    const [row] = await sql`select data, tag::text as etag from ${sql('openvr.' + table)} where id = ${id}`
    return row || null
  }
  async function save(path, data, tag) {
    const { table, id } = metadataKey(path)
    if (table === 'handles' || table === 'profiles') throw Error('Use the atomic handle operation')
    const relation = sql('openvr.' + table)
    const result = tag
      ? await sql`update ${relation} set data = ${sql.json(data)}, tag = gen_random_uuid(), updated_at = now()
                  where id = ${id} and tag = ${tag}::uuid returning id`
      : await sql`insert into ${relation} (id, data) values (${id}, ${sql.json(data)})
                  on conflict (id) do nothing returning id`
    return result.length === 1
  }
  async function claimHandle(id, handle) {
    // Uniqueness on lower(handle) covers simultaneous claims and renames.
    try {
      await sql`insert into openvr.profiles (id, handle) values (${id}, ${handle})
                on conflict (id) do update set handle = excluded.handle, updated_at = now()`
      return true
    } catch (error) {
      if (error.code === '23505') return false
      throw error
    }
  }
  async function scan(prefix, after = '') {
    if (typeof after !== 'string' || !/^[a-z0-9-]{0,64}$/.test(after)) throw Error('Invalid page cursor')
    const account = /^projects\/v1\/accounts\/([a-f0-9]{32})\/$/.exec(prefix)?.[1]
    const terminals = /^accounts\/terminals\/([a-f0-9]{32})\/$/.exec(prefix)?.[1]
    let rows
    if (terminals) {
      rows = await sql`select split_part(id, '/', 2) as id from openvr.credentials
        where terminal and account_id = ${terminals} and id > ${'sessions/' + after}
        and expires_ms > extract(epoch from now()) * 1000 order by 1 limit 51`
    } else if (prefix === 'reports/') {
      rows = await sql`select id from openvr.reports where not data ? 'closed' and id > ${after} order by id limit 51`
    } else {
      let condition
      if (account) condition = sql`(owner_id = ${account} or (data->'members') ? ${account}::text)`
      else if (prefix === 'projects/v1/public/') condition = sql`visibility = 'public'`
      // Must match the openvr_listed index and onHomepage() in projects.mjs.
      else if (prefix === 'projects/v1/listed/') condition = sql`visibility = 'public' and data ? 'homepage'`
      else if (prefix === 'projects/v1/official/') condition = sql`visibility = 'public' and data ? 'official'`
      else if (prefix === 'projects/v1/blocked/') condition = sql`data ? 'blocked'`
      else if (prefix === 'projects/v1/featured/') condition = sql`visibility = 'public' and data ? 'homepage' and featured_release is not null`
      else throw Error('Unsupported project index')
      rows = await sql`select id from openvr.projects where not removed and id > ${after} and ${condition}
                       order by id limit 51`
    }
    const keys = rows.slice(0, 50).map(r => r.id)
    return { keys, cursor: rows.length > 50 ? keys.at(-1) : undefined }
  }
  async function remove(path) {
    if (indexKey(path)) return
    if (objectKey(path)) return objects.remove(path)
    const { table, id } = metadataKey(path)
    if (!['credentials', 'statistics', 'names'].includes(table)) throw Error('Remove projects with an authorized tombstone')
    await sql`delete from ${sql('openvr.' + table)} where id = ${id}`
  }
  return {
    record, save, scan, claimHandle, remove,
    // Indexes derive from the same row as the ACL. No secondary writes.
    async point(path) { if (!indexKey(path)) throw Error('Invalid index key') },
    async read(path) {
      if (objectKey(path)) return objects.read(path)
      const row = await record(path)
      return row ? Buffer.from(JSON.stringify(row.data)) : null
    },
    async put(path, bytes, type) {
      if (objectKey(path)) return objects.put(path, bytes, type)
      if (metadataKey(path).table !== 'credentials' || !await save(path, JSON.parse(Buffer.from(bytes))))
        throw Error('Credential could not be reserved')
    },
    async removeMany(paths) {
      if (!paths.every(objectKey)) throw Error('Expected game content')
      return objects.removeMany(paths)
    },
    range(path, ...args) {
      if (!objectKey(path)) throw Error('Expected game content')
      return objects.range(path, ...args)
    },
  }
}

// The migration deployment freezes account/project writes until the import
// commits. Binary operations for anonymous one-off releases remain independent.
export function frozenStore(objects) {
  const blocked = () => { throw Error('Creator storage is being upgraded') }
  return { ...objects, save: blocked, point: blocked, claimHandle: blocked,
    put: (path, ...args) => objectKey(path) ? objects.put(path, ...args) : blocked(),
    remove: path => objectKey(path) ? objects.remove(path) : blocked(),
    removeMany: paths => paths.every(objectKey) ? objects.removeMany(paths) : blocked(),
  }
}

export const migrationWindow = 'platform/migration-window.json'
export function sharedDatabase() {
  return connection ??= database().catch(error => { connection = undefined; throw error })
}
let active = false
export async function hostingStore(objects) {
  const sql = await sharedDatabase()
  if (!active) {
    const [entry] = await sql`select id from openvr.activation where id = 1`
    if (!entry) {
      // Legacy reads need a short-lived, explicit operator opt-in. Even a
      // restore of an empty database must not revive stale permissions.
      const window = await objects.record(migrationWindow)
      if (window?.data?.until > Date.now()) return frozenStore(objects)
      throw Error('OpenVR database has not been activated')
    }
    active = true
  }
  return postgresStore(objects, sql)
}
