const failure = (message, details) => Object.assign(Error(message), details)
const retry = { retry: true } // Trying the same game again could work.

// Run one job in its own worker. Aborting ends the worker at once.
function run(job, { signal, onBindings }) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted()
    let worker
    const settle = (done, value) => {
      signal.removeEventListener('abort', abort)
      if (worker) {
        worker.onmessage = worker.onerror = worker.onmessageerror = null
        worker.terminate()
      }
      done(value)
    }
    const abort = () => settle(reject, signal.reason)
    signal.addEventListener('abort', abort)
    try { worker = new Worker('/port-worker.js', { type: 'module' }) } catch {
      return settle(reject, failure('This browser could not start the converter. Update it and try again.'))
    }
    worker.onmessage = ({ data }) => {
      if (data.failure) settle(reject, failure(data.failure.message, data.failure))
      else if (data.bytes) settle(resolve, data)
      else onBindings?.(data.bindings)
    }
    worker.onerror = event => {
      event.preventDefault()
      // A script that fails to load reports no message. A crash does.
      settle(reject, failure(event.message ? 'The converter stopped unexpectedly. Try again.' :
        'Could not load the converter. Check your connection and try again.', retry))
    }
    worker.onmessageerror = () => settle(reject, failure('Could not read the converted game. Try again.', retry))
    try { worker.postMessage(job) } catch {
      settle(reject, failure('There isn’t enough memory to convert this game. Close other tabs and try again.', retry))
    }
  })
}

/**
 * Put a single HTML page and our copy of Three.js into a ZIP. Nothing in the page runs.
 * @param {string} html
 * @param {Uint8Array} three
 * @param {{ signal: AbortSignal }} job
 * @returns {Promise<Uint8Array>}
 */
export const packInWorker = (html, three, job) => run({ html, three }, job).then(({ bytes }) => bytes)

/**
 * Convert a game. Aborting also ends any AI request.
 * The game and adapter are copied, so both stay usable for publishing or another try.
 * @param {Uint8Array} bytes
 * @param {{ adapter: Uint8Array, mode: string, unitsPerMeter: number, bindings?: object }} options
 * @param {{ signal: AbortSignal, useAI?: boolean, onBindings?: (bindings: object) => void }} job
 *   Set useAI only after the person agrees to send names from the game's code.
 * @returns {Promise<{ bytes: Uint8Array, report: object }>}
 */
export const convertInWorker = (bytes, options, { useAI = false, ...job }) => run({ bytes, options, useAI }, job)
