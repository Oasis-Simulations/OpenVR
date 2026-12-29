// The dashboard and CLI share this bounded packer. A first pass fingerprints
// immutable parts. Retry reuses only the parts the server actually committed.
import { BuildError, limits, scanExport, scanText, suggestions, validateEntries } from './review.mjs'
export { limits }

const invalidZip = () => new BuildError('invalid_zip', 'Could not read the ZIP.', 'Create a new ZIP without encryption, links or nested archives.')
function checked(blob) {
  if (!blob || typeof blob.stream !== 'function' || !Number.isSafeInteger(blob.size)) throw new BuildError('bad_input', 'Choose a game folder or ZIP.')
  return blob
}
async function inputFiles({ files, zip, signal }) {
  const list = []
  let close = async () => {}
  if (zip) {
    if (checked(zip).size > limits.zip) throw new BuildError('zip_size', 'ZIP exceeds 4 GB.', 'Reduce the web export or choose a folder.')
    const { ZipReader, BlobReader } = await import('@zip.js/zip.js/index-native.js')
    // Cap an individual directory/metadata read before an untrusted ZIP
    // header can request an allocation the size of the entire file.
    class BoundedReader extends BlobReader {
      readUint8Array(start, length) {
        if (!Number.isSafeInteger(length) || length > 32 * 1024 ** 2) throw invalidZip()
        return super.readUint8Array(start, length)
      }
    }
    const reader = new ZipReader(new BoundedReader(zip), { useWebWorkers: false, checkSignature: true, strictness: 'strict' })
    close = () => reader.close()
    try {
      let seen = 0
      for await (const entry of reader.getEntriesGenerator({ signal })) {
        if (++seen > 2 * limits.entries || entry.encrypted || entry.symlink) throw invalidZip()
        if (entry.directory) continue
        list.push({ path: entry.filename, size: entry.uncompressedSize,
          async write(sink) { await entry.getData(new WritableStream({ write: sink }), { signal }) },
        })
      }
    } catch (error) { await close(); signal?.throwIfAborted(); throw invalidZip() }
  } else {
    const roots = new Set()
    for (const item of files || []) {
      const file = checked(item.file || item)
      if (!item.path && file.webkitRelativePath) roots.add(file.webkitRelativePath.split('/')[0])
      const path = item.path || (file.webkitRelativePath ? file.webkitRelativePath.split('/').slice(1).join('/') : file.name)
      list.push({ path, size: file.size, write: sink => file.stream().pipeTo(new WritableStream({ write: sink }), { signal }) })
    }
    if (roots.size > 1) throw new BuildError('folder_count', 'Choose one game folder at a time.')
  }
  // Pack reviewable text together so review needs at most 22 Blob reads.
  list.sort((a, b) => Number(scanText(b.path)) - Number(scanText(a.path)) ||
    (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  return { list, close }
}

async function writeEntry(entry, sink, signal) {
  let written = 0
  try {
    await entry.write(async value => {
      signal?.throwIfAborted()
      if ((written += value.length) > entry.size) throw invalidZip()
      await sink(value)
    })
    if (written !== entry.size) throw invalidZip()
  } catch (error) {
    signal?.throwIfAborted()
    if (error instanceof BuildError) throw error
    throw new BuildError('read_error', 'Could not read “' + String(entry.path).slice(0, 140) + '”.', 'Re-export the game and select the new folder or ZIP.')
  }
}

async function metadataFor(list, signal) {
  const manifest = list.filter(f => f.path === 'openvr.json')
  if (!manifest.length) return {}
  if (manifest.length > 1 || manifest[0].size > 65536) throw new BuildError('bad_manifest', 'Use a single openvr.json up to 64 KB.')
  const text = new Uint8Array(manifest[0].size)
  let cursor = 0
  await writeEntry(manifest[0], bytes => { text.set(bytes, cursor); cursor += bytes.length }, signal)
  let data
  try { data = JSON.parse(new TextDecoder().decode(text)) } catch {}
  if (!data || typeof data !== 'object' || Array.isArray(data) || data.build !== undefined) {
    throw new BuildError('bad_manifest', 'Use openvr.json without build settings inside the export.', 'Keep the build command in your source project only.')
  }
  return suggestions(data)
}
const fingerprint = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2,'0')).join('')

async function pack(list, signal, part, scan) {
  let index = 0, cursor = 0
  const buffer = new Uint8Array(limits.chunk)
  for (const entry of list) {
    const text = scan && scanText(entry.path) ? new Uint8Array(entry.size) : null
    let position = 0
    await writeEntry(entry, async value => {
      if (text) { text.set(value, position); position += value.length }
      for (let offset = 0; offset < value.length;) {
        const length = Math.min(buffer.length - cursor, value.length - offset)
        buffer.set(value.subarray(offset, offset + length), cursor)
        cursor += length
        offset += length
        if (cursor === buffer.length) { await part(index++, buffer); cursor = 0 }
      }
    }, signal)
    if (text) scan.inspect(entry.path, new TextDecoder().decode(text))
  }
  if (cursor) await part(index, buffer.subarray(0, cursor))
}
// Keep the actual selected file. Repacking extracted entries would lose ZIP
// metadata, ordering, comments and the optional openvr.json manifest.
async function archiveParts(zip, signal, offset, part) {
  for (let i = Math.ceil(offset / limits.chunk); i * limits.chunk < zip.size; i++) {
    signal?.throwIfAborted()
    const start = i * limits.chunk
    let bytes
    try { bytes = new Uint8Array(await zip.slice(start, start + limits.chunk).arrayBuffer()) }
    catch { throw new BuildError('read_error', 'Could not read the original ZIP.', 'Choose the same ZIP again to resume.') }
    signal?.throwIfAborted()
    await part(i, bytes)
  }
}

async function prepare(options, next, retain = false) {
  const { signal, onProgress } = options
  signal?.throwIfAborted()
  onProgress?.({ stage: 'validating', loaded: 0, total: 0 })
  const source = await inputFiles(options)
  try {
    const manifest = await metadataFor(source.list, signal)
    const list = source.list.filter(f => f.path !== 'openvr.json')
    const entries = list.map(f => [f.path, f.size])
    const bytes = validateEntries(entries), scan = scanExport(entries), hashes = []
    const archive = retain && options.zip ? { bytes: options.zip.size, hashes: [] } : undefined
    const total = bytes + (archive?.bytes || 0)
    let loaded = 0
    onProgress?.({ stage: 'packaging', loaded, total })
    await pack(list, signal, async (_, chunk) => {
      hashes.push(await fingerprint(chunk))
      onProgress?.({ stage: 'packaging', loaded: loaded += chunk.length, total })
    }, scan)
    if (archive) await archiveParts(options.zip, signal, 0, async (_, chunk) => {
      archive.hashes.push(await fingerprint(chunk))
      onProgress?.({ stage: 'packaging', loaded: loaded += chunk.length, total })
    })
    const report = scan.result()
    const details = { ...report.details, ...manifest, ...suggestions(options.metadata) }
    return await next({ list, entries, bytes, hashes, archive, total, report: { ...report, details, files: list.length, bytes } })
  } finally { await source.close() }
}
export function checkGame(options) { return prepare(options, ({ report }) => report) }

export function uploadGame(options) {
  const { signal, onProgress, endpoint = '/api/projects', fetch: request = globalThis.fetch } = options
  async function send(input, query, chunk) {
    signal?.throwIfAborted()
    let res
    try {
      res = await request(endpoint + (query ? '?' + new URLSearchParams(query) : ''), {
        method: 'POST', body: chunk || JSON.stringify(input), signal,
        headers: { ...(options.account ? { 'X-OpenVR-Account': options.account } : {}),
          'Content-Type': chunk ? 'application/octet-stream' : 'application/json', 'X-OpenVR-Rights': 'confirmed' },
      })
    } catch {
      signal?.throwIfAborted()
      throw new BuildError('interrupted', 'Upload interrupted.', 'Choose the same build again to resume.')
    }
    const body = await res.json().catch(() => null)
    if (!res.ok || !body) {
      const error = new BuildError(body?.code || 'upload_error', body?.error || 'Upload failed (' + res.status + ').', body?.fix || 'Retry with the same build to resume.')
      error.status = res.status
      throw error
    }
    return body
  }
  return prepare(options, async ({ list, entries, bytes: playable, total, archive, hashes, report }) => {
    const project = options.project || await options.resolveProject(report)
    const started = await send({ action: 'begin', project: project.id, revision: project.revision,
      entries, hashes, archive, metadata: report.details, update: options.update })
    let deployment = started.deployment
    if (deployment.total !== total || deployment.archiveBytes !== archive?.bytes) {
      throw new BuildError('incompatible_upload', 'The server did not confirm the requested storage.', 'Check the active deployment before retrying.')
    }
    const emit = (stage, loaded) => onProgress?.({ stage, loaded, total, deploymentId: deployment.id,
      projectId: project.id, releaseId: deployment.releaseId })
    const resumed = deployment.loaded
    if (deployment.stage === 'uploading') {
      emit('uploading', resumed)
      if (resumed < playable) await pack(list, signal, async (index, bytes) => {
        if (index * limits.chunk < resumed) return
        await send(null, { project: project.id, deployment: deployment.id, part: index }, bytes)
        emit('uploading', Math.min(playable, (index + 1) * limits.chunk))
      })
      if (archive) await archiveParts(options.zip, signal, Math.max(0, resumed - playable), async (index, bytes) => {
        await send(null, { project: project.id, deployment: deployment.id, part: index, archive: 1 }, bytes)
        emit('uploading', playable + index * limits.chunk + bytes.length)
      })
    }
    let result = started
    // Only server transitions advance this workflow. Each request can be
    // repeated after interruption, including the last step of the review.
    while (['uploading','checking','preview','reviewing'].includes(deployment.stage)) {
      const prior = deployment.stage
      result = await send({ action: 'advance', project: project.id, deployment: deployment.id, stage: prior })
      deployment = result.deployment
      if (deployment.stage === prior) throw new BuildError('stalled', 'Processing did not advance.', 'Retry the same upload to continue.')
      emit(deployment.stage, deployment.loaded)
    }
    return result
  }, true)
}
