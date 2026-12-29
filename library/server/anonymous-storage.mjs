import { sharedDatabase } from './metadata.mjs'

// Defer opening Postgres until the operation. A token holder must still be
// able to remove an anonymous game if the database is unavailable.
export function anonymousStorage(open = sharedDatabase) {
  return {
    async reserve(hash, bytes) {
      const sql = await open()
      const [row] = await sql`select openvr.reserve_anonymous(${hash}, ${bytes}::bigint) as reserved`
      return row?.reserved === true
    },
    async release(hash) {
      const sql = await open()
      await sql`select openvr.release_anonymous(${hash})`
    },
  }
}
