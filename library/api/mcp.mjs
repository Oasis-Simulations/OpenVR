import { readFile } from 'node:fs/promises'
import { prompts, starter } from '../agent-guide.js'
import { convertGame } from '../../porter/convert.mjs'
import { packHTML } from '../../porter/single.mjs'
import { cacheOptions } from '../server/agent-drafts.mjs'
import { createMcp } from '../server/agent-mcp.mjs'
import { network } from './release.mjs'

const asset = async name => new Uint8Array(await readFile(process.cwd() + '/public/' + name))

const handle = createMcp({ prompts, starter }, async () => {
  // Only keys the network hash, so addresses are not kept in the cache.
  const secret = process.env.BLOB_READ_WRITE_TOKEN
  if (!secret) return
  const [adapter, three, { getCache }] = await Promise.all([
    asset('openvr-adapter.js'), asset('openvr-three.zip'), import('@vercel/functions'),
  ])
  return { cache: getCache(cacheOptions), adapter, three, pack: packHTML, convert: convertGame, secret }
}, { network })

export default { fetch: request => handle(request) }
