import { cacheOptions, createDraft } from '../server/agent-drafts.mjs'

const handle = createDraft(async () => {
  const { getCache } = await import('@vercel/functions')
  return getCache(cacheOptions)
})

export default { fetch: request => handle(request) }
