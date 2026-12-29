// Packs or converts one game away from the page, so a large game never freezes the browser.
// The page starts this worker for each job and ends it afterwards.
import { convertGame } from '../porter/convert.mjs'
import { packHTML } from '../porter/single.mjs'

self.onmessage = async ({ data: { html, three, bytes, useAI, options } }) => {
  let bindings = options?.bindings, asking = useAI
  try {
    if (html !== undefined) {
      const packed = await packHTML(html, three)
      return self.postMessage({ bytes: packed }, [packed.buffer])
    }
    if (useAI) {
      // Inline this check so the static worker never bundles the AI client.
      if (typeof __OPENVR_LOCAL__ !== 'undefined' && __OPENVR_LOCAL__) {
        throw Error('AI repair is unavailable in local mode.')
      } else {
        const { suggestBindings } = await import('../porter/ai.mjs')
        bindings = await suggestBindings(bytes)
      }
      asking = false
      self.postMessage({ bindings })
    }
    // The unpacked files stay here. Only the finished ZIP moves back.
    const converted = await convertGame(bytes, { ...options, ...(bindings && { bindings }) })
    self.postMessage({ bytes: converted.bytes, report: converted.report }, [converted.bytes.buffer])
  } catch (error) {
    // Cloning an Error drops its extra fields, so send the ones the page needs.
    const { message, code, engine, file, line, assistable = false } = error ?? {}
    self.postMessage({ failure: { message, code, engine, file, line, assistable: !!asking || assistable } })
  }
}
