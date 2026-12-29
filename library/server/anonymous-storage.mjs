import { sharedDatabase } from './metadata.mjs'

// Credits the shared allowance when an earlier anonymous game is removed.
// Defer opening Postgres until then. A token holder must still be able to
// remove a game if the database is unavailable.
export function anonymousStorage(open = sharedDatabase) {
  return {
    async release(hash) {
      const sql = await open()
      await sql`select openvr.release_anonymous(${hash})`
    },
  }
}
