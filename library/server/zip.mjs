import { crc32, inflateRawSync } from 'node:zlib'

// Check an uploaded archive before any converter sees it. Every entry is
// inflated once against a hard output cap, so later stages can rely on the
// declared sizes instead of trusting them.
export const zipLimits = {
  upload: 4 * 1024 * 1024,
  entries: 1024,
  file: 16 * 1024 * 1024,
  total: 48 * 1024 * 1024,
}

export class ZipError extends Error {}
const reject = message => { throw new ZipError(message) }
const damaged = () => reject('The ZIP file is damaged or uses an unsupported format.')

export function safePath(path) {
  return typeof path === 'string' && path.length > 0 && path.length <= 512 &&
    !/[\0-\x1f\x7f\\]/.test(path) && !/^[a-z]:/i.test(path) &&
    path.split('/').every(part => part && part !== '.' && part !== '..')
}

export function inspectZip(bytes, limits = zipLimits, onFile) {
  const zip = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (zip.length > limits.upload) reject('The ZIP file is larger than 4 MB.')
  if (zip.length < 22 || zip.readUInt32LE(0) !== 0x04034b50) reject('Choose a ZIP file containing the built game.')

  // The end record must close the file exactly, so there is only one
  // plausible directory for this check and the converter to read.
  let end = zip.length - 22
  const first = Math.max(0, end - 65_535)
  while (end >= first && !(zip.readUInt32LE(end) === 0x06054b50 && end + 22 + zip.readUInt16LE(end + 20) === zip.length)) end--
  if (end < first) damaged()
  const count = zip.readUInt16LE(end + 10)
  const directory = zip.readUInt32LE(end + 16)
  if (zip.readUInt32LE(end + 4) !== 0 || zip.readUInt16LE(end + 8) !== count ||
      directory + zip.readUInt32LE(end + 12) !== end) damaged()
  if (!count) reject('The ZIP file is empty.')
  if (count > limits.entries) reject('The ZIP file contains too many files.')

  const names = new Set(), entries = []
  let total = 0
  let at = directory
  for (let i = 0; i < count; i++) {
    if (at + 46 > end || zip.readUInt32LE(at) !== 0x02014b50) damaged()
    const nameEnd = at + 46 + zip.readUInt16LE(at + 28)
    const next = nameEnd + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32)
    if (next > end) damaged()
    const rawName = zip.subarray(at + 46, nameEnd)
    // Compare bytes, whatever encoding the names use. Windows tools may write
    // backslashes and others a leading ./, which the converter normalizes.
    const name = rawName.toString('latin1').replaceAll('\\', '/').replace(/^(?:\.\/)+/, '')
    const entry = {
      rawName, flags: zip.readUInt16LE(at + 8), method: zip.readUInt16LE(at + 10), crc: zip.readUInt32LE(at + 16),
      packed: zip.readUInt32LE(at + 20), size: zip.readUInt32LE(at + 24), offset: zip.readUInt32LE(at + 42),
    }
    if (!safePath(name.replace(/\/$/, ''))) reject('The ZIP file contains an unsafe file path.')
    if (names.has(name)) reject('The ZIP file contains the same path twice.')
    names.add(name)
    if (entry.flags & 0x2041) reject('Password-protected ZIP files are not supported.')
    if (entry.method !== 0 && entry.method !== 8) reject('The ZIP file uses an unsupported compression method.')
    // The upper half of the external attributes holds the Unix file type.
    if ((zip.readUInt32LE(at + 38) >>> 28) === 0xa) reject('The ZIP file contains a symbolic link.')
    if (entry.size > limits.file) reject('A file in the ZIP is larger than 16 MB.')
    total += entry.size
    if (total > limits.total) reject('The unpacked game is larger than 48 MB.')
    entries.push(entry)
    at = next
  }
  if (at !== end) damaged()

  // Overlapping entries let a small archive expand the same bytes repeatedly.
  let free = 0
  for (const entry of entries.sort((a, b) => a.offset - b.offset)) {
    const { offset, rawName, method, packed, size, crc } = entry
    if (offset < free || offset + 30 > directory || zip.readUInt32LE(offset) !== 0x04034b50) damaged()
    const nameEnd = offset + 30 + zip.readUInt16LE(offset + 26)
    const start = nameEnd + zip.readUInt16LE(offset + 28)
    free = start + packed
    if (free > directory || zip.readUInt16LE(offset + 8) !== method ||
        !zip.subarray(offset + 30, nameEnd).equals(rawName)) damaged()
    let data = zip.subarray(start, free)
    if (method === 8) {
      try { data = inflateRawSync(data, { maxOutputLength: Math.max(1, size) }) } catch { damaged() }
    }
    if (data.length !== size || crc32(data) !== crc) damaged()
    if (onFile && rawName.at(-1) !== 47) {
      let name
      try { name = new TextDecoder('utf-8', { fatal: true }).decode(rawName) }
      catch { reject('Use UTF-8 filenames in the game ZIP.') }
      onFile(name.replaceAll('\\', '/').replace(/^(?:\.\/)+/, ''), data)
    }
  }
  return { entries: count, size: total }
}
