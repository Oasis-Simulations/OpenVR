// Edits to code carry the text they replaced, so porting a ported game first
// restores the original source exactly, even if other lines changed since.
import { PortError } from './error.mjs'

export const ADAPTER = 'openvr-adapter.js'
export const RUNTIME = 'openvr-port.js'

const pack = text => encodeURIComponent(text).replaceAll('*', '%2A').replaceAll('-', '%2D')
export const codeEdit = (original, text) => '/*openvr:' + pack(original) + '*/' + text + '/*:openvr*/'
export const pageEdit = text => '<!--openvr:-->' + text + '<!--:openvr-->'

/** Undo every edit. Returns the same string when there is nothing to undo. */
export function restore(text) {
  try {
    return text
      .replace(/<!--openvr:-->[\s\S]*?<!--:openvr-->/g, '')
      .replace(/\/\*openvr:([^*]*)\*\/[\s\S]*?\/\*:openvr\*\//g, (_, original) => decodeURIComponent(original))
  } catch {
    throw new PortError('already-ported', 'This looks like a damaged port. Upload the original game.')
  }
}

/** Apply non-overlapping { start, end, text } edits. Insertions at one place keep their order. */
export function applyEdits(source, edits) {
  const sorted = edits.map((edit, order) => ({ ...edit, order }))
    .sort((a, b) => a.start - b.start || a.end - b.end || a.order - b.order)
  let result = '', at = 0
  for (const { start, end, text } of sorted) {
    if (start < at) throw new PortError('internal', 'Two changes overlap in the same place. Please report this game.')
    result += source.slice(at, start) + text
    at = end
  }
  return result + source.slice(at)
}
