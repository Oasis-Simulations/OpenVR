// Read an untrusted ZIP into memory. fflate inflates; everything that decides
// whether an entry is safe happens here, before any memory is reserved for it.
import { inflateSync, zipSync } from 'fflate'
import { PortError } from './error.mjs'

const MB = 1024 * 1024
export const LIMITS = Object.freeze({
  archive: 100 * MB, // compressed upload
  total: 250 * MB, // all files once inflated
  file: 100 * MB,
  files: 5000,
  path: 240,
  script: 16 * MB, // any one file that must be parsed
  code: 32 * MB, // everything that must be parsed for one page
})

const unsafe = message => new PortError('unsafe-archive', message)
const broken = () => new PortError('invalid-archive', 'The ZIP is damaged or incomplete. Compress the game folder again.')
const size = bytes => Math.round(bytes / MB) + ' MB'

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  return value
})
function crc32(bytes) {
  let crc = ~0
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8)
  return ~crc >>> 0
}

function decodeName(bytes) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
  catch { return new TextDecoder('latin1').decode(bytes) } // archives that predate UTF-8 names
}

/** Normalize an entry name to a relative URL path, or refuse it. */
export function safePath(name) {
  const path = name.replaceAll('\\', '/').replace(/^(\.\/)+/, '')
  const shown = JSON.stringify(name.slice(0, 80))
  if (!path || path.startsWith('/') || /^[a-z]:/i.test(path) || path.split('/').includes('..')) {
    throw unsafe('The ZIP contains a file outside its folder ' + shown)
  }
  if (path.length > LIMITS.path) throw unsafe('The ZIP contains a file path that is too long ' + shown)
  // eslint-disable-next-line no-control-regex
  if (/[\0-\x1f\x7f?#]/.test(path)) throw unsafe('Rename ' + shown + '. File names cannot contain ? # or control characters.')
  if (path.split('/').some(part => !part || part === '.' || part === '__proto__')) throw unsafe('The ZIP contains an invalid path ' + shown)
  return path
}

// Skipped quietly. Other dot files are reported because they may hold secrets.
const clutter = /(^|\/)(__MACOSX\/|\.DS_Store$|\._|Thumbs\.db$|desktop\.ini$)/i
const hidden = path => path.split('/').some(part => part.startsWith('.'))

export function readArchive(zip) {
  if (!(zip instanceof Uint8Array)) throw new TypeError('Expected the game ZIP as a Uint8Array')
  if (zip.length > LIMITS.archive) throw new PortError('too-large', 'The ZIP is over ' + size(LIMITS.archive))
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  let end = zip.length - 22
  const last = Math.max(0, end - 65535)
  while (end >= last && !(view.getUint32(end, true) === 0x06054b50 && end + 22 + view.getUint16(end + 20, true) === zip.length)) end--
  if (end < last || end < 0) throw new PortError('invalid-archive', 'This is not a ZIP file. Compress the folder that contains index.html.')
  const count = view.getUint16(end + 10, true)
  const length = view.getUint32(end + 12, true), directory = view.getUint32(end + 16, true)
  if (count === 0xffff || length === 0xffffffff || directory === 0xffffffff) throw unsafe('ZIP64 archives are not supported')
  if (view.getUint16(end + 4, true) || view.getUint16(end + 8, true) !== count) throw unsafe('Split ZIP archives are not supported')
  if (directory + length > end) throw broken()
  if (count > LIMITS.files) throw new PortError('too-large', 'The ZIP has more than ' + LIMITS.files + ' files')

  const entries = [], seen = new Set(), dropped = []
  let at = directory, total = 0
  for (let i = 0; i < count; i++) {
    if (at + 46 > directory + length || view.getUint32(at, true) !== 0x02014b50) throw broken()
    const flags = view.getUint16(at + 8, true), method = view.getUint16(at + 10, true)
    const crc = view.getUint32(at + 16, true)
    const packed = view.getUint32(at + 20, true), unpacked = view.getUint32(at + 24, true)
    const nameLength = view.getUint16(at + 28, true)
    const next = at + 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
    if (next > directory + length) throw broken()
    const rawName = zip.subarray(at + 46, at + 46 + nameLength)
    const type = zip[at + 5] === 3 ? view.getUint16(at + 40, true) & 0xf000 : 0
    const local = view.getUint32(at + 42, true)
    at = next

    const name = decodeName(rawName)
    if (/[\\/]$/.test(name)) { safePath(name.slice(0, -1)); continue }
    const path = safePath(name)
    if (type && type !== 0x8000) throw unsafe('The ZIP contains a link or special file ' + JSON.stringify(path))
    if (flags & 0x2041) throw unsafe('The ZIP is password protected')
    if (method !== 0 && method !== 8) throw unsafe('The ZIP uses an unsupported compression method. Use standard ZIP compression.')
    if (seen.has(path)) throw unsafe('The ZIP contains ' + JSON.stringify(path) + ' twice')
    seen.add(path)

    if (local + 30 > directory || view.getUint32(local, true) !== 0x04034b50) throw broken()
    const localName = view.getUint16(local + 26, true)
    const start = local + 30 + localName + view.getUint16(local + 28, true)
    if (localName !== nameLength || rawName.some((byte, j) => byte !== zip[local + 30 + j])) throw unsafe('The ZIP lists conflicting file names')
    if (start + packed > directory) throw broken()
    if (method === 0 && packed !== unpacked) throw broken()
    if (unpacked > LIMITS.file) throw new PortError('too-large', path + ' is over ' + size(LIMITS.file))
    total += unpacked
    if (total > LIMITS.total) throw new PortError('too-large', 'The game is over ' + size(LIMITS.total) + ' once unpacked')
    entries.push({ path, method, crc, unpacked, local, start, stop: start + packed })
  }

  // Overlapping entries let a small archive expand without limit.
  let previous = 0
  for (const entry of [...entries].sort((a, b) => a.local - b.local)) {
    if (entry.local < previous) throw unsafe('The ZIP contains overlapping files')
    previous = entry.stop
  }

  const files = {}
  for (const { path, method, crc, unpacked, start, stop } of entries) {
    if (clutter.test(path)) continue
    if (hidden(path)) { dropped.push(path); continue }
    const source = zip.subarray(start, stop)
    let data
    try { data = method ? inflateSync(source, { out: new Uint8Array(unpacked) }) : source.slice() }
    catch { throw broken() }
    if (data.length !== unpacked || crc32(data) !== crc) throw broken()
    files[path] = data
  }
  for (const path of Object.keys(files)) {
    const parts = path.split('/')
    while (parts.pop() && parts.length) {
      if (Object.hasOwn(files, parts.join('/'))) throw unsafe('The ZIP uses ' + JSON.stringify(parts.join('/')) + ' as a file and a folder')
    }
  }
  return { files, dropped }
}

const compressed = /\.(png|jpe?g|webp|avif|gif|mp[34]|m4a|ogg|webm|woff2?|zip|gz|br|ktx2|basis)$/i
const created = new Date(2000, 0, 1) // the same input always gives the same ZIP

export function writeArchive(files) {
  return zipSync(Object.fromEntries(Object.entries(files).map(([path, data]) =>
    [path, [data, { level: compressed.test(path) ? 0 : 6, mtime: created }]])))
}
