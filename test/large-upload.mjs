// Opt in with node --max-old-space-size=128 test/large-upload.mjs --run
// Reads billions of bytes. No network, credentials or on-disk fixture.
// Only the File source and transport/storage are synthetic. Use the actual
// ZIP reader, shared packer, server part verification and review transitions.
import assert from 'node:assert/strict'
import { constants, crc32, deflateRawSync } from 'node:zlib'
import { uploadGame, limits } from '../cli/upload.mjs'
import { begin, receive, advance } from '../library/server/deployments.mjs'

const MiB = 1024 ** 2, GiB = 1024 * MiB
const log = message => console.log(Math.round(performance.now() / 1000) + 's', message)

// A fresh slice has its own cursor and retains no payload after consumption.
// Never allocate a buffer proportional to the full ZIP or to an asset.
function virtualFile(regions, start, end) {
  const size = end - start
  function read(position, length) {
    assert(length <= 32 * MiB)
    const bytes = new Uint8Array(length)
    for (const item of regions) {
      const from = Math.max(position, item.start)
      const to = Math.min(position + length, item.end)
      if (from >= to) continue
      if (item.data) bytes.set(item.data.subarray(from - item.start, to - item.start), from - position)
      else bytes.fill(item.fill, from - position, to - position)
    }
    return bytes
  }
  return {
    size,
    slice(a, b = size) {
      assert(a >= 0 && a <= b)
      return virtualFile(regions, Math.min(end, start + a), Math.min(end, start + b))
    },
    async arrayBuffer() { return read(start, size).buffer },
    stream() {
      let cursor = start
      return new ReadableStream({
        pull(controller) {
          if (cursor === end) return controller.close()
          const length = Math.min(MiB, end - cursor)
          controller.enqueue(read(cursor, length))
          cursor += length
        },
      })
    },
  }
}

function checksum(fill, size) {
  const chunk = Buffer.alloc(MiB, fill)
  let value = 0
  for (let left = size; left > 0; left -= MiB) value = crc32(chunk.subarray(0, left), value)
  return value
}

function fixture() {
  const html = Buffer.from('<!doctype html><title>Large export</title><p>Ready</p>')
  const names = ['index.html', 'a.bin', 'b.bin', 'c.bin', 'd.bin', 'e.bin', 'f.bin']
  const overhead = names.reduce((n, name) => n + 30 + 46 + 2 * name.length, 22)
  // Full flush produces byte-aligned non-final DEFLATE blocks. Concatenate
  // 1023 identical blocks and a final block to inflate to exactly one GiB.
  const zeros = Buffer.alloc(MiB)
  const block = deflateRawSync(zeros, { finishFlush: constants.Z_FULL_FLUSH })
  const packed = Buffer.concat([...Array(1023).fill(block), deflateRawSync(zeros)])
  // The final compressed asset and ZIP comment balance the two limits
  // independently. All local offsets still fit in standard ZIP32 headers.
  const tail = packed.length + overhead + 8192
  const packedTail = deflateRawSync(Buffer.alloc(tail))
  const comment = 8192 - packedTail.length
  assert(comment > 0)
  const sizes = [html.length, GiB, GiB, GiB, GiB - html.length - tail, GiB, tail]
  const payloads = [html, null, null, null, null, packed, packedTail]
  const regions = [], directory = []
  let cursor = 0
  function append(data, length = data.length, fill = 0) {
    regions.push({ start: cursor, end: cursor + length, data, fill })
    cursor += length
  }
  for (const [i, name] of names.entries()) {
    const data = payloads[i], fill = data ? 0 : i
    const local = Buffer.alloc(30 + name.length)
    local.writeUInt32LE(0x04034b50)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(i >= 5 ? 8 : 0, 8)
    local.writeUInt16LE(0x5821, 12)
    local.writeUInt32LE(i ? checksum(fill, sizes[i]) : crc32(html), 14)
    local.writeUInt32LE(data?.length ?? sizes[i], 18)
    local.writeUInt32LE(sizes[i], 22)
    local.writeUInt16LE(name.length, 26)
    local.write(name, 30)
    const central = Buffer.alloc(46 + name.length)
    central.writeUInt32LE(0x02014b50)
    central.writeUInt16LE(20, 4)
    local.copy(central, 6, 4, 30)
    central.writeUInt32LE(cursor, 42)
    central.write(name, 46)
    directory.push(central)
    append(local)
    append(data, data?.length ?? sizes[i], fill)
  }
  const offset = cursor
  append(Buffer.concat(directory))
  const end = Buffer.alloc(22 + comment)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(names.length, 8)
  end.writeUInt16LE(names.length, 10)
  end.writeUInt32LE(cursor - offset, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(comment, 20)
  append(end)
  assert.equal(cursor, 4 * GiB)
  assert.equal(sizes.reduce((sum, n) => sum + n), 5 * GiB)
  return { zip: virtualFile(regions, 0, cursor), entries: names.map((name, i) => [name, sizes[i]]) }
}

async function verify() {
  const { zip, entries } = fixture()
  const owner = { id: 'a'.repeat(32) }
  const project = { id: 'b'.repeat(26), owner: owner.id, revision: 1, versions: [] }
  // Keep just the manifest and the first playable chunk needed for code review.
  // Every other part is still sent in full and checked by receive().
  const retained = new Map()
  const crossing = Math.ceil(4 * GiB / limits.chunk)
  let playable = 0, archive = 0, begins = 0, resumeAt = 0, resumed = 0, error
  const store = {
    async put(key, bytes, type) {
      if (type === 'application/json' || key.endsWith('/parts/0')) retained.set(key, Buffer.from(bytes))
    },
    async read(key) { return retained.get(key) },
    async range(key, start, length) {
      return new Response(retained.get(key).subarray(start, start + length)).body
    },
  }
  async function send(endpoint, { body }) {
    const query = new URL(endpoint, 'https://offline.invalid').searchParams
    if (typeof body === 'string') {
      const input = JSON.parse(body)
      if (input.action === 'begin') {
        assert.deepEqual(input.entries, entries)
        assert.equal(input.archive.bytes, 4 * GiB)
        const build = await begin(store, project, owner, input, Date.now)
        if (++begins === 1) assert(build)
        else {
          assert.equal(build, null)
          assert.equal(project.deployments[0].loaded, resumeAt)
        }
        log('Verified manifest for pass ' + begins)
      } else {
        assert.equal(input.action, 'advance')
        assert(await advance(store, project, owner, input))
      }
    } else {
      const isArchive = query.get('archive') === '1'
      const part = Number(query.get('part'))
      assert.equal(part, isArchive ? archive : playable, 'duplicate or missing part')
      assert.equal(query.get('project'), project.id)
      const input = { deployment: query.get('deployment'), archive: isArchive, part }
      assert(await receive(store, project, owner, input, body))
      if (isArchive) archive++
      else playable++
      if (isArchive ? archive === 5 : playable === crossing) {
        // Lose this acknowledgment AFTER the server committed the part.
        resumeAt = project.deployments[0].loaded
        log('Simulating interruption at byte ' + resumeAt)
        return null
      }
    }
    return Response.json({ deployment: project.deployments[0] })
  }
  const options = {
    project, zip,
    async fetch(...args) {
      let response
      // uploadGame translates transport exceptions. Retain assertion details.
      try { response = await send(...args) } catch (e) { error = e; throw e }
      if (!response) throw Error('Simulated network interruption')
      return response
    },
    onProgress(event) {
      if (event.stage === 'uploading' && resumed < begins - 1) {
        assert.equal(event.loaded, resumeAt)
        resumed++
      }
    },
  }
  log('Starting the 4 GiB ZIP and 5 GiB export check')
  try {
    await assert.rejects(uploadGame({ ...options, zip: { ...zip, size: zip.size + 1 } }), { code: 'zip_size' })
    await assert.rejects(uploadGame(options), { code: 'interrupted' })
    assert.equal(resumeAt, crossing * limits.chunk)
    assert.equal(archive, 0)
    await assert.rejects(uploadGame(options), { code: 'interrupted' })
    assert.equal(resumeAt, 5 * GiB + 5 * limits.chunk)
    assert.equal(playable, Math.ceil(5 * GiB / limits.chunk))
    const { deployment } = await uploadGame(options)
    assert.equal(resumed, 2)
    assert.equal(begins, 3)
    assert.equal(archive, Math.ceil(4 * GiB / limits.chunk))
    assert.equal(deployment.total, 9 * GiB)
    assert.equal(deployment.loaded, deployment.total)
    assert.equal(deployment.stage, 'ready')
    assert.equal(deployment.review, 'passed')
    assert.equal(project.deployments.length, 1)
    assert.equal(project.versions.length, 1)
    assert.equal(project.versions[0].archiveBytes, 4 * GiB)
  } catch (failure) { throw error || failure }
  log('Passed ' + playable + ' playable parts and ' + archive + ' archive parts. Peak RSS ' +
    Math.ceil(process.resourceUsage().maxRSS / 1024) + ' MiB.')
}

if (process.argv.includes('--run')) await verify()
else console.log('Opt in with node --max-old-space-size=128 test/large-upload.mjs --run')
