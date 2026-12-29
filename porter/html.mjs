// A small HTML tokenizer. It reports source offsets so a page can be edited in
// place, and follows the raw-text rules that decide where a script really ends.
const raw = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript'])
const entities = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' }

function decode(value) {
  return value.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(amp|quot|apos|lt|gt));/gi, (match, hex, number, name) => {
    if (name) return entities[name.toLowerCase()]
    const code = hex ? parseInt(hex, 16) : Number(number)
    return code && code <= 0x10ffff ? String.fromCodePoint(code) : match
  })
}

/** Returns opening tags as { name, start, end, attrs, body? }, where body is the raw text range. */
export function readTags(html) {
  const tags = [], open = /<!--|<([a-z][^\s/>]*)/gi
  let match
  while ((match = open.exec(html))) {
    if (!match[1]) {
      const close = html.indexOf('-->', match.index + 2)
      if (close < 0) break
      open.lastIndex = close + 3
      continue
    }
    const tag = { name: match[1].toLowerCase(), start: match.index, attrs: {} }
    const attribute = /[\s/]*(?:(>)|([^\s/>=][^\s/>=]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"'][^\s>]*)))?)/gy
    attribute.lastIndex = open.lastIndex
    let part, done = false
    while (!done && (part = attribute.exec(html))) {
      if (part[1]) done = true
      else {
        const name = part[2].toLowerCase(), text = part[3] ?? part[4] ?? part[5]
        if (!Object.hasOwn(tag.attrs, name)) {
          tag.attrs[name] = { value: decode(text ?? ''), start: part.index + part[0].indexOf(part[2]), end: attribute.lastIndex }
        }
      }
      tag.end = attribute.lastIndex
    }
    if (!done) { open.lastIndex = tag.end ?? open.lastIndex; continue }
    open.lastIndex = tag.end
    if (raw.has(tag.name)) {
      const close = new RegExp('</' + tag.name + '(?=[\\s/>])', 'gi')
      close.lastIndex = tag.end
      const stop = close.exec(html)?.index ?? html.length
      tag.body = [tag.end, stop]
      open.lastIndex = stop
    }
    tags.push(tag)
  }
  return tags
}

export const attr = (tag, name) => Object.hasOwn(tag.attrs, name) ? tag.attrs[name].value : undefined

export const quote = value => '"' + value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;') + '"'

export function pageTitle(html) {
  const tag = readTags(html).find(tag => tag.name === 'title')
  return tag ? decode(html.slice(...tag.body)).replace(/\s+/g, ' ').trim().slice(0, 120) : ''
}
