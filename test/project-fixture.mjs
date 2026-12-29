// In-memory Blob SDK, exercising the same storage adapter as the functions.
// Listing paginates two objects at a time to expose missing cursor handling.
import assert from 'node:assert/strict'
import { strToU8, zipSync } from 'fflate'
import { createCatalog } from '../library/api/catalog.mjs'
import { createPlay } from '../library/api/play.mjs'
import { createProjects } from '../library/api/projects.mjs'
import { cookieName, hash, sessionPath, writeRecord } from '../library/server/auth.mjs'
import { blobStore } from '../library/server/releases.mjs'

export const origin = 'https://openvr.dev'
export const game = (label = 'ok') => zipSync({
  'index.html': strToU8('<!doctype html><title>Private</title><script src="app.js"></script>'),
  'app.js': strToU8('window.statusText = ' + JSON.stringify(label)),
})
export async function fixture() {
  const rows = new Map()
  let at = Date.now(), count = 0
  class Conflict extends Error {}
  const secret = 'local-fixture'
  const store = blobStore({
    BlobPreconditionFailedError: Conflict,
    async put(path, body, options) {
      assert.equal(options.access, 'private')
      assert.equal(options.addRandomSuffix, false)
      if (options.ifMatch && rows.get(path)?.etag !== options.ifMatch) throw new Conflict()
      assert(options.ifMatch || options.allowOverwrite || !rows.has(path))
      rows.set(path, { bytes: Buffer.from(body), etag: 'etag-' + ++count })
    },
    async get(path, options) {
      assert.equal(options.access, 'private')
      if (!path.endsWith('/pack')) assert.equal(options.useCache, false)
      const record = rows.get(path)
      if (!record) return null
      return { blob: { etag: record.etag }, stream: new Response(record.bytes).body, headers: new Headers() }
    },
    async list({ prefix, cursor }) {
      const all = [...rows.keys()].filter(k => k.startsWith(prefix))
      const first = Number(cursor ?? 0)
      const blobs = all.slice(first, first + 2).map(pathname => ({ pathname }))
      return { blobs, cursor: first + 2 < all.length ? String(first + 2) : undefined }
    },
    async del(path) { for (const key of [path].flat()) rows.delete(key) },
  }, secret)
  const now = () => at
  const open = async () => store
  const projects = createProjects({ open, secret, now })
  const catalog = createCatalog(open)
  const play = createPlay(open, { now, secret })
  async function account(letter) {
    const raw = letter.repeat(64)
    const id = letter.repeat(32)
    const session = sessionPath(hash(raw))
    await writeRecord(store, session, { id, name: 'Author ' + letter, expires: Date.now() + 86_400_000 })
    const cookie = cookieName + '=' + raw
    const api = (body, query = '', extra = {}) => projects(new Request(origin + '/api/projects' + query, {
      method: body ? 'POST' : 'GET', body, headers: { cookie, origin, 'content-type': 'application/json', ...extra },
    }))
    const json = async (response, expected) => {
      const data = await response.json()
      assert.equal(response.status, expected, JSON.stringify(data))
      return data
    }
    const send = async (input, expected = 200, overrides) => json(await api(JSON.stringify(input), '', overrides), expected)
    const action = (row, action, more, expected) => send({ project: row.id, revision: row.revision, action, ...more }, expected)
    const upload = async (row, bytes = game(), status = 200, headers) =>
      json(await api(bytes, '?project=' + row.id + '&revision=' + row.revision,
        { 'content-type': 'application/zip', 'x-openvr-rights': 'confirmed', ...headers }), status)
    const create = async (extra = {}) => (await send({ action: 'create', title: 'My game', ...extra })).projects[0]
    return { id, cookie, session, api, action, send, upload, create, read: async () => json(await api(), 200) }
  }
  const games = async (query = '') => (await (await catalog(new Request(origin + '/api/catalog' + query))).json()).games
  const get = (v, file = '', headers, method = 'GET') => play(new Request(v.url + file, { headers, method }))
  const exchange = ({ url, token }, source = origin) => play(new Request(url, {
    method: 'POST', body: new URLSearchParams({ token }), headers: { origin: source },
  }))
  return { store, rows, projects, catalog, play, games, account, get, exchange, advance: delta => { at += delta } }
}
