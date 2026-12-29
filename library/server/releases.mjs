import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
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
export function releaseId(host) {
  const suffix = '.' + playHost
  const id = host?.endsWith(suffix) && host.slice(0, -suffix.length)
  if (validId(id)) return id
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
  mp4: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
}
for (const ext of ['bin', 'data', 'buf', 'drc', 'fbx', 'stl', 'ply', 'hdr', 'exr', 'ktx', 'dds', 'tga', 'basis', 'vox', 'vrm', 'cube', 'splat']) {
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

export async function publish(store, files) {
  const { entries, size, pack } = packFiles(files)
  const id = newId()
  const deleteToken = randomBytes(32).toString('base64url')
  // Store nothing about the publisher, and only a hash of the deletion token.
  const manifest = { version: 1, size, files: entries, deleteHash: digest(deleteToken).toString('hex') }
  try {
    await store.put(packPath(id), pack, 'application/octet-stream')
    await store.put(manifestPath(id), Buffer.from(JSON.stringify(manifest)), 'application/json')
  } catch (error) {
    // A timed-out write may still have landed. Withdraw the manifest first.
    await store.remove(manifestPath(id)).catch(() => {})
    await store.remove(packPath(id)).catch(() => {})
    throw error
  }
  return { id, deleteToken, url: `https://${id}.${playHost}/` }
}

export async function readManifest(store, id) {
  const data = await store.read(manifestPath(id))
  if (!data) return null
  const manifest = JSON.parse(Buffer.from(data).toString('utf8'))
  if (manifest.version !== 1) throw new Error('Unknown manifest version')
  return { size: manifest.size, deleteHash: manifest.deleteHash, files: new Map(manifest.files.map(([name, start, length]) => [name, { start, length }])) }
}

export const openRange = (store, id, manifest, start, length) => store.range(packPath(id), start, length, manifest.size)

export async function unpublish(store, id, token) {
  const manifest = await readManifest(store, id)
  if (!manifest || !timingSafeEqual(digest(token), Buffer.from(manifest.deleteHash, 'hex'))) return false
  // Remove the content first. If the second call fails, the manifest still
  // holds the hash and the publisher can retry with the same token.
  await store.remove(packPath(id))
  await store.remove(manifestPath(id))
  return true
}

// Adapter for a private Vercel Blob store. Pass the token explicitly because
// the SDK would otherwise prefer ambient OIDC credentials for another store.
export function blobStore({ put, get, del }, token) {
  const options = () => ({ token, abortSignal: AbortSignal.timeout(45_000) })
  return {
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
      const result = await get(path, { token, access: 'private', headers: range })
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
  }
}

export async function openStore() {
  const token = process.env.BLOB_READ_WRITE_TOKEN
  return token ? blobStore(await import('@vercel/blob'), token) : null
}
