import { checkBinding, limits } from './ai-schema.mjs'
import { describeGame } from './ai-facts.mjs'

const unavailable = 'AI repair is unavailable right now. Try again later or adjust the game’s code yourself.'

/** Send a game's description, not its code, and return bindings that exist in that game. */
export async function requestBindings(files, { fetch = globalThis.fetch, timeout = 110_000 } = {}) {
  const facts = describeGame(files)
  const body = JSON.stringify(facts)
  if (new TextEncoder().encode(body).length > limits.bytes) throw new Error('This game is too complex for AI repair.')
  let response, data
  try {
    response = await fetch('/api/assist', {
      method: 'POST', mode: 'same-origin', credentials: 'omit', cache: 'no-store', redirect: 'error',
      headers: { 'Content-Type': 'application/json' }, body, signal: AbortSignal.timeout(timeout),
    })
    data = JSON.parse((await response.text()).slice(0, 4096))
  } catch (error) {
    throw new Error(error?.name === 'TimeoutError' ? 'AI repair took too long. Try again later.' : unavailable)
  }
  if (!response.ok) throw new Error(typeof data?.error === 'string' && data.error.length <= 300 ? data.error : unavailable)
  const binding = checkBinding(facts, data)
  if (!binding) throw new Error('AI repair returned an answer that doesn’t match this game. Nothing was changed.')
  return binding
}
