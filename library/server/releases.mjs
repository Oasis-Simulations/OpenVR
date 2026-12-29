import { hostingStore } from './metadata.mjs'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { limits } from '../../cli/review.mjs'
import { removeArchive } from './archive.mjs'
import { attr, readTags } from '../../porter/html.mjs'
import { safePath, zipLimits } from './zip.mjs'

import { libraryHost, playHost } from '../hosts.js'
export { libraryHost, playHost }

// 128 random bits in lowercase base32. DNS ignores case, so the alphabet must too.
const alphabet = 'abcdefghijklmnopqrstuvwxyz234567'
const idPattern = /^[a-z2-7]{26}$/
export const validId = value => typeof value === 'string' && idPattern.test(value)
export function newId() {
  let bits = BigInt('0x' + randomBytes(16).toString('hex')), id = ''
  for (let i = 0; i < 26; i++, bits >>= 5n) id += alphabet[Number(bits & 31n)]
  return id
}

// The hostname selects the publication. Require the URL and every host header
// to agree, so a proxy or a forged header cannot mix two origins.
export function requestHost(request) {
  const url = new URL(request.url)
  for (const name of ['host', 'x-forwarded-host']) {
    const value = request.headers.get(name)
    if (value !== null && value !== url.host) return
  }
  return url.protocol === 'https:' ? url.host : undefined
}
function playLabel(host) {
  const suffix = '.' + playHost
  return host?.endsWith(suffix) ? host.slice(0, -suffix.length) : undefined
}
export function releaseId(host) {
  const id = playLabel(host)
  if (validId(id)) return id
}
// Each game keeps one address for all its releases, so shared links and saves
// in the browser survive an update. The prefix means that a host is either a
// game or a single release, and a private build never shares the game's origin.
export const gameURL = id => 'https://g-' + id + '.' + playHost + '/'
export function gameId(host) {
  const label = playLabel(host)
  if (label?.startsWith('g-') && validId(label.slice(2))) return label.slice(2)
}

// Only formats a browser game needs. Anything else is refused at publication
// and again when serving, which keeps this from becoming a general file host.
const text = '; charset=utf-8'
const types = {
  html: 'text/html' + text, htm: 'text/html' + text, css: 'text/css' + text,
  ts: 'text/plain' + text, jsx: 'text/plain' + text, yml: 'text/plain' + text, yaml: 'text/plain' + text,
  js: 'text/javascript' + text, mjs: 'text/javascript' + text,
  json: 'application/json' + text, map: 'application/json' + text,
  webmanifest: 'application/manifest+json' + text, wasm: 'application/wasm',
  txt: 'text/plain' + text, md: 'text/plain' + text, csv: 'text/plain' + text,
  xml: 'application/xml' + text, tmx: 'application/xml' + text, tsx: 'application/xml' + text,
  fnt: 'text/plain' + text, atlas: 'text/plain' + text, obj: 'text/plain' + text, mtl: 'text/plain' + text,
  glsl: 'text/plain' + text, vert: 'text/plain' + text, frag: 'text/plain' + text, wgsl: 'text/plain' + text,
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  avif: 'image/avif', svg: 'image/svg+xml', ico: 'image/x-icon', ktx2: 'image/ktx2',
  glb: 'model/gltf-binary', gltf: 'model/gltf+json',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav',
  m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', weba: 'audio/webm',
  midi: 'audio/midi', mid: 'audio/midi', vtt: 'text/vtt', webvtt: 'text/vtt',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
}
for (const ext of ['bin', 'data', 'buf', 'drc', 'fbx', 'stl', 'ply', 'hdr', 'exr', 'ktx', 'dds', 'tga', 'basis', 'vox', 'vrm', 'cube', 'splat', 'pck', 'rpgmvp', 'bytes', 'unityweb', 'ske', 'skel', 'anim', 'pack', 'tilemap', 'shader', 'spv', 'cap', 'cbor']) {
  types[ext] = 'application/octet-stream'
}
export function contentType(path) {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase()
  if (/^(?:licen[cs]e|notice|copying|copyright|authors|readme)$/.test(name)) return types.txt
  const dot = name.lastIndexOf('.')
  const ext = name.slice(dot + 1)
  if (dot > 0 && Object.hasOwn(types, ext)) return types[ext]
}

export class ReleaseError extends Error {}

// One pack plus one manifest per game keeps publication to two writes. The
// manifest goes last: a game exists only once its manifest does.
const packPath = id => `releases/${id}/pack`
const manifestPath = id => `releases/${id}/manifest.json`
const digest = token => createHash('sha256').update(token).digest()

// Game hosts block other origins, so a page that needs a CDN would publish and
// then never start. Say so now. Imports inside scripts are not covered here.
function checkRemote(html) {
  const remote = url => typeof url === 'string' && /^\s*(?:https?:)?\/\//i.test(url)
  for (const tag of readTags(html)) {
    let urls = []
    if (tag.name === 'script') {
      urls = [attr(tag, 'src')]
      if (attr(tag, 'type')?.trim().toLowerCase() === 'importmap') {
        try { urls.push(...Object.values(JSON.parse(html.slice(...tag.body)).imports ?? {})) } catch {}
      }
    } else if (tag.name === 'link' && /\bstylesheet\b/i.test(attr(tag, 'rel'))) urls = [attr(tag, 'href')]
    const url = urls.find(remote)
    if (url) throw new ReleaseError(`This game loads ${url.trim().slice(0, 200)} from another site. Include that file in the ZIP to publish it.`)
  }
}

export function packFiles(files) {
  const names = Object.keys(files).sort()
  if (!names.includes('index.html')) throw new ReleaseError('The converted game has no index.html.')
  if (names.length > zipLimits.entries) throw new ReleaseError('The converted game contains too many files.')
  checkRemote(Buffer.from(files['index.html']).toString('utf8'))
  const entries = [], parts = []
  let size = 0
  for (const name of names) {
    const bytes = files[name]
    if (!(bytes instanceof Uint8Array)) throw new TypeError('Expected file bytes')
    const shown = name.slice(0, 120).replace(/[^\x20-\x7e]/g, '?')
    if (!safePath(name) || name.split('/').some(part => part.startsWith('.'))) {
      throw new ReleaseError(`The path “${shown}” cannot be published.`)
    }
    if (!contentType(name)) throw new ReleaseError(`The file type of “${shown}” cannot be published. Remove it from the ZIP and try again.`)
    if (bytes.length > zipLimits.file) throw new ReleaseError(`“${shown}” is larger than 16 MB.`)
    entries.push([name, size, bytes.length])
    parts.push(bytes)
    size += bytes.length
    if (size > zipLimits.total) throw new ReleaseError('The converted game is larger than 48 MB.')
  }
  return { entries, size, pack: Buffer.concat(parts, size) }
}

// A managed build has no anonymous deletion token. Even when just uploaded,
// it can only be served after checking the current project's membership.
export async function saveBuild(store, files, project) {
  const { entries, size, pack } = packFiles(files)
  const id = newId()
  const manifest = Buffer.from(JSON.stringify({ version: 2, project, size, files: entries }))
  try {
    await store.put(packPath(id), pack, 'application/octet-stream')
    await store.put(manifestPath(id), manifest, 'application/json')
  } catch (error) {
    // A timed-out write may still have landed. Withdraw the manifest first.
    await store.remove(manifestPath(id)).catch(() => {})
    await store.remove(packPath(id)).catch(() => {})
    throw error
  }
  return { id, size }
}

const partPath = (id, part) => `releases/${id}/parts/${part}`
export async function reserveBuild(store, project, entries, archive) {
  const id = newId()
  let size = 0
  const files = entries.map(([name, length]) => {
    if (!contentType(name)) throw new ReleaseError('Unsupported file type in ' + name)
    const start = size
    size += length
    return [name, start, length]
  })
  const data = { version: 3, project, size, files, chunk: limits.chunk, archive }
  await store.put(manifestPath(id), Buffer.from(JSON.stringify(data)), 'application/json')
  return { id, size }
}

export async function savePart(store, id, part, bytes) {
  const path = partPath(id, part)
  try { await store.put(path, bytes, 'application/octet-stream') }
  catch (error) {
    // Retrying a committed part after a lost response is safe only if the
    // existing immutable object contains exactly the verified bytes.
    const saved = await store.read(path)
    if (!saved || !Buffer.from(saved).equals(bytes)) throw error
  }
}
export async function removeBuild(store, id) {
  const manifest = await readManifest(store, id)
  if (manifest?.chunk) {
    await removeArchive(store, id, manifest.archiveBytes, manifest.chunk)
    const count = Math.ceil(manifest.size / manifest.chunk)
    for (let first = 0; first < count; first += 100) {
      const keys = Array.from({ length: Math.min(100, count - first) }, (_, i) => partPath(id, first + i))
      if (store.removeMany) await store.removeMany(keys)
      else await Promise.all(keys.map(key => store.remove(key)))
    }
  } else await store.remove(packPath(id))
  await store.remove(manifestPath(id))
}

export async function readManifest(store, id) {
  const data = await store.read(manifestPath(id))
  if (!data) return null
  const manifest = JSON.parse(Buffer.from(data).toString('utf8'))
  const files = new Map(manifest.files.map(([name, start, length]) => [name, { start, length }]))
  if (manifest.version === 1) return { size: manifest.size, deleteHash: manifest.deleteHash, files }
  if (manifest.version === 2 && validId(manifest.project)) return { size: manifest.size, project: manifest.project, files }
  if (manifest.version === 3 && validId(manifest.project) && manifest.chunk > 0) {
    return { size: manifest.size, project: manifest.project, chunk: manifest.chunk, files,
      archiveBytes: manifest.archive?.bytes || 0 }
  }
  throw new Error('Unknown manifest version')
}

// Each read is limited to the requested file range, even when it crosses
// parts. Only one storage stream is open at a time, respecting backpressure.
export async function openRange(store, id, manifest, start, length) {
  const { chunk, size } = manifest
  if (!length) return new Response(new Uint8Array()).body
  function next() {
    if (!chunk) {
      const bytes = length
      length = 0
      return store.range(packPath(id), start, bytes, size)
    }
    const index = Math.floor(start / chunk)
    const offset = start % chunk
    const bytes = Math.min(length, chunk - offset)
    start += bytes
    length -= bytes
    return store.range(partPath(id, index), offset, bytes, Math.min(size - index * chunk, chunk))
  }
  let stream = await next()
  if (!stream) return stream
  // Take the reader at once. Node cancels the unread body of a fetch when its
  // response is garbage collected, which can happen before a caller sends it.
  let reader = stream.getReader(), closed = false
  return new ReadableStream({
    async pull(controller) {
      while (!closed) {
        const { done, value } = await reader.read()
        if (closed) return
        if (!done) { controller.enqueue(value); return }
        if (!length) { controller.close(); return }
        stream = await next()
        if (!stream) throw new Error('Missing part')
        if (closed) { await stream.cancel(); return }
        reader = stream.getReader()
      }
    },
    cancel() { closed = true; return reader.cancel() },
  })
}

// Anonymous version 1 releases are no longer created. Links published before
// sign-in was required keep playing and stay removable with their token.
export async function unpublish(store, id, token, ledger, log = console.error) {
  const manifest = await readManifest(store, id)
  if (!manifest?.deleteHash || !timingSafeEqual(digest(token), Buffer.from(manifest.deleteHash, 'hex'))) return false
  // Remove the content first. If the second call fails, the manifest still
  // holds the hash and the publisher can retry with the same token.
  await removeBuild(store, id)
  // A failed credit leaves a conservative reservation for operator review.
  try { await ledger?.release(digest(id).toString('hex')) }
  catch { log('Anonymous storage credit failed after removal. Reconcile reservations.') }
  return true
}

// Adapter for a private Vercel Blob store. Pass the token explicitly because
// the SDK would otherwise prefer ambient OIDC credentials for another store.
export function blobStore({ put, get, del, list, BlobPreconditionFailedError }, token) {
  const options = () => ({ token, abortSignal: AbortSignal.timeout(45_000) })
  return {
    async record(path) {
      // Compressed responses can carry a weak ETag (W/...), which cannot
      // satisfy Blob's conditional write. Request the original representation.
      const result = await get(path, { ...options(), access: 'private', useCache: false,
        headers: { 'Accept-Encoding': 'identity' } })
      if (!result) return null
      if (!result.blob.etag || result.blob.etag.startsWith('W/')) throw new Error('Missing strong revision')
      return { data: await new Response(result.stream).json(), etag: result.blob.etag }
    },
    async save(path, data, etag) {
      try {
        await put(path, JSON.stringify(data), {
          ...options(), access: 'private', addRandomSuffix: false, contentType: 'application/json',
          ...(etag ? { ifMatch: etag } : { allowOverwrite: false }),
        })
        return true
      } catch (error) {
        if (BlobPreconditionFailedError && error instanceof BlobPreconditionFailedError) return false
        throw error
      }
    },
    // Index entries are hints only. They hold no titles, links or permissions.
    async point(path) {
      await put(path, '1', { ...options(), access: 'private', addRandomSuffix: false, allowOverwrite: true })
    },
    async scan(prefix, cursor) {
      const page = await list({ ...options(), prefix, cursor, limit: 50 })
      return { keys: page.blobs.filter(blob => blob.pathname.startsWith(prefix)).map(blob => blob.pathname.slice(prefix.length)), cursor: page.cursor }
    },
    async put(path, bytes, type) {
      await put(path, bytes, { ...options(), access: 'private', contentType: type, addRandomSuffix: false, allowOverwrite: false })
    },
    // Skip the CDN copy: this read decides whether a game still exists.
    async read(path) {
      const result = await get(path, { ...options(), access: 'private', useCache: false })
      return result && new Uint8Array(await new Response(result.stream).arrayBuffer())
    },
    async range(path, start, length, size) {
      const range = { Range: `bytes=${start}-${start + length - 1}` }
      const result = await get(path, { token, access: 'private', headers: range, useCache: false })
      if (!result) return null
      const returned = result.headers.get('content-range')
      if (returned === `bytes ${start}-${start + length - 1}/${size}`) return result.stream
      // Never pass through bytes from a different part of the pack.
      if (returned !== null) {
        await result.stream.cancel()
        throw new Error('Unexpected range from storage')
      }
      const pack = new Uint8Array(await new Response(result.stream).arrayBuffer())
      if (pack.length !== size) throw new Error('Unexpected pack size')
      return new Response(pack.subarray(start, start + length)).body
    },
    remove: path => del(path, options()),
    removeMany: paths => del(paths, options()),
  }
}

export async function openObjects() {
  const token = process.env.BLOB_READ_WRITE_TOKEN
  if (!token) return null
  return blobStore(await import('@vercel/blob'), token)
}

export async function openStore() {
  const objects = await openObjects()
  return objects && hostingStore(objects)
}
