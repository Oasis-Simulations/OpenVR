// Checks the deployed wiring with the real starter, packer, converter and assets.
import assert from 'node:assert/strict'
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { prompts, publishPrompt, starter } from '../library/agent-guide.js'
import { buildAdapter, buildAgentFiles } from '../scripts/build-ports.mjs'
import { buildFunctions } from '../scripts/build-functions.mjs'

const library = fileURLToPath(new URL('../library/', import.meta.url))

test('the bundled functions turn the starter into a draft the library can open', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'openvr-mcp-'))
  const home = process.cwd(), secret = process.env.BLOB_READ_WRITE_TOKEN
  t.after(async () => {
    process.chdir(home)
    if (secret === undefined) delete process.env.BLOB_READ_WRITE_TOKEN
    else process.env.BLOB_READ_WRITE_TOKEN = secret
    await rm(directory, { recursive: true, force: true })
  })
  const adapter = await buildAdapter()
  const [functions, assets] = await Promise.all([buildFunctions(['mcp', 'draft']), buildAgentFiles(adapter)])
  for (const name of ['api', 'public']) await mkdir(join(directory, name))
  await cp(join(library, 'package.json'), join(directory, 'package.json'))
  await symlink(join(library, '..', 'node_modules'), join(directory, 'node_modules'))
  for (const [name, bytes] of Object.entries(functions)) await writeFile(join(directory, 'api', name), bytes)
  await writeFile(join(directory, 'public/openvr-adapter.js'), adapter)
  await writeFile(join(directory, 'public/openvr-three.zip'), assets['openvr-three.zip'])

  process.chdir(directory)
  // A placeholder key. Nothing here contacts storage, and the cache stays in memory.
  process.env.BLOB_READ_WRITE_TOKEN = 'test'
  const load = async name => (await import(pathToFileURL(join(directory, 'api', name + '.mjs')).href)).default
  const { createHandler } = await import(pathToFileURL(join(directory, 'api', 'mcp.mjs')).href)
  let reservations = 0
  const mcp = { fetch: createHandler(async () => { reservations++ }) }, draft = await load('draft')
  const call = async (name, args) => {
    const response = await mcp.fetch(new Request('https://openvr.dev/mcp', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    }))
    assert.equal(response.status, 200)
    return (await response.json()).result
  }
  const said = (await call('openvr_starter', {})).content.map(block => block.text).join('\n')
  for (const part of [prompts.build, prompts.port, publishPrompt(), starter]) assert.ok(said.includes(part))

  const result = await call('openvr_prepare_game', { html: starter, mode: 'first-person' })
  assert.ok(!result.isError, result.content[0].text)
  assert.equal(reservations, 1)
  const token = result.structuredContent.url.split('#draft=')[1]
  const response = await draft.fetch(new Request('https://openvr.dev/api/draft', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://openvr.dev' }, body: JSON.stringify({ token }),
  }))
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { html: starter, mode: 'first-person', unitsPerMeter: 1 })
})
