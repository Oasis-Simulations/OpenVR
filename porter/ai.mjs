import { inspectGame } from './convert.mjs'
import { requestBindings } from './ai-client.mjs'

/**
 * Ask AI which variables hold a game's renderer, scene and camera.
 * Call this only after the user agrees to send the described names and paths.
 * @param {Uint8Array} zipBytes
 * @returns {Promise<{file: string, renderer: string, scene: string, camera: string}>}
 */
export async function suggestBindings(zipBytes) {
  if (!(zipBytes instanceof Uint8Array) || !zipBytes.length) throw new Error('Choose a game zip first.')
  const { files } = await inspectGame(zipBytes)
  return requestBindings(files)
}
