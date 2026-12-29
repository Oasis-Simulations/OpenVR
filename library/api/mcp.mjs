import { readFile } from 'node:fs/promises'
import { prompts, publishPrompt, starter } from '../agent-guide.js'
import { convertGame } from '../../porter/convert.mjs'
import { packHTML } from '../../porter/single.mjs'
import { cacheOptions } from '../server/agent-drafts.mjs'
import { createMcp } from '../server/agent-mcp.mjs'
import { consume, network } from '../server/limits.mjs'

const asset = async name => new Uint8Array(await readFile(process.cwd() + '/public/' + name))

export const createHandler = (budget = consume) => createMcp({ prompts: { ...prompts, publish: publishPrompt() }, starter }, async () => {
  // Only keys the network hash, so addresses are not kept in the cache.
  const secret = process.env.BLOB_READ_WRITE_TOKEN
  if (!secret) return
  const [adapter, three, { getCache }] = await Promise.all([
    asset('openvr-adapter.js'), asset('openvr-three.zip'), import('@vercel/functions'),
  ])
  return { budget, cache: getCache(cacheOptions), adapter, three, pack: packHTML, convert: convertGame, secret }
}, { network })

export default { fetch: createHandler() }
