import assert from 'node:assert/strict'
import test from 'node:test'
import { strToU8, zipSync } from 'fflate'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { createDraft, draftMinutes, memoryCache } from '../library/server/agent-drafts.mjs'
import { createMcp, maxHtml, quota } from '../library/server/agent-mcp.mjs'
import { convertGame } from '../porter/convert.mjs'

const endpoint = 'https://openvr.dev/mcp'
const guide = { prompts: { build: 'BUILD GUIDE', port: 'PORT GUIDE', publish: 'PUBLISH GUIDE' }, starter: '<!doctype html><title>Starter</title>' }
const game = (extra = '') => `<!doctype html><html><head><title>Cube</title></head><body><script type="module">
import * as THREE from 'three'
const renderer = new THREE.WebGLRenderer(), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100)
renderer.setAnimationLoop(() => renderer.render(scene, camera))
${extra}</script></body></html>`

// Stands in for porter/single.mjs, so these tests cover only the server.
const pack = html => zipSync({
  'index.html': strToU8(html.replace('<head>', '<head><script type="importmap">{"imports":{"three":"./three.module.min.js"}}</script>')),
  'three.module.min.js': strToU8('export class WebGLRenderer {} export class Scene {} export class PerspectiveCamera {}'),
})

function fixture(overrides = {}) {
  let time = 1_800_000_000_000
  const now = () => time, logs = [], cache = memoryCache(now)
  const services = { cache, adapter: strToU8('var OpenVRAdapter={}'), three: new Uint8Array(1), pack, convert: convertGame, secret: 'test', ...overrides }
  const options = { now, log: (...line) => logs.push(line.join(' ')), wait: async () => {} }
  const mcp = createMcp(guide, async () => overrides.missing ? undefined : services, options)
  const draft = createDraft(async () => services.cache, options)
  return {
    mcp, cache, logs, advance: ms => { time += ms },
    draft: (token, { origin = 'https://openvr.dev', url = 'https://openvr.dev/api/draft', method = 'POST', body = JSON.stringify({ token }), headers } = {}) =>
      draft(new Request(url, { method, headers: { 'Content-Type': 'application/json', ...(origin && { Origin: origin }), ...headers }, ...(method === 'POST' && { body }) })),
  }
}

const post = (mcp, message, { url = endpoint, method = 'POST', headers } = {}) => mcp(new Request(url, {
  method, headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers },
  ...(method === 'POST' && { body: typeof message === 'string' ? message : JSON.stringify(message) }),
}))
const prepare = async (mcp, args, headers) => {
  const response = await post(mcp, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'openvr_prepare_game', arguments: args } }, { headers })
  assert.equal(response.status, 200)
  return (await response.json()).result
}
const tokenOf = result => /^https:\/\/openvr\.dev\/#draft=([\w-]{43})$/.exec(result.structuredContent.url)[1]

test('the official client completes the whole flow against a stateless server', async () => {
  const { mcp, draft } = fixture()
  const client = new Client({ name: 'test', version: '1' })
  const statuses = []
  await client.connect(new StreamableHTTPClientTransport(new URL(endpoint), {
    fetch: async (url, init) => {
      const response = await mcp(new Request(url, init))
      statuses.push([init.method, response.status])
      assert.equal(response.headers.get('mcp-session-id'), null)
      assert.equal(response.headers.get('cache-control'), 'no-store')
      return response
    },
  }))
  assert.equal(client.getServerVersion().name, 'openvr')
  assert.match(client.getInstructions(), /openvr_starter/)
  await client.ping()
  const { tools } = await client.listTools()
  assert.deepEqual(tools.map(tool => tool.name), ['openvr_starter', 'openvr_prepare_game'])
  assert.deepEqual(tools[1].inputSchema.required, ['html', 'mode'])
  assert.deepEqual(tools[1].inputSchema.properties.mode.enum, ['first-person', 'third-person'])

  const starter = await client.callTool({ name: 'openvr_starter', arguments: {} })
  const said = starter.content.map(block => block.text).join('\n')
  for (const part of ['BUILD GUIDE', 'PORT GUIDE', guide.starter]) assert.ok(said.includes(part))
  const { prompts } = await client.listPrompts()
  assert.deepEqual(prompts.map(prompt => prompt.name), ['openvr_build', 'openvr_port', 'openvr_publish'])
  assert.equal((await client.getPrompt({ name: 'openvr_port' })).messages[0].content.text, 'PORT GUIDE')
  assert.equal((await client.getPrompt({ name: 'openvr_publish' })).messages[0].content.text, 'PUBLISH GUIDE')
  assert.match(client.getInstructions(), /cli\.tgz.*cannot publish/s)

  const result = await client.callTool({ name: 'openvr_prepare_game', arguments: { html: game(), mode: 'third-person', unitsPerMeter: 2.5 } })
  assert.ok(!result.isError, JSON.stringify(result))
  assert.ok(result.content[0].text.includes(result.structuredContent.url))
  assert.match(result.structuredContent.limitations.join(' '), /not run.*Nothing is published/s)
  const response = await draft(tokenOf(result))
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await response.json(), { html: game(), mode: 'third-person', unitsPerMeter: 2.5 })
  assert.ok(statuses.some(([method, status]) => method === 'GET' && status === 405))
  assert.ok(statuses.some(([method, status]) => method === 'POST' && status === 202))
  await client.close()
})

test('the server says it cannot publish and points to the CLI, before and after preparing a game', async () => {
  const { mcp } = fixture()
  const call = async (method, params) => (await (await post(mcp, { jsonrpc: '2.0', id: 1, method, params })).json()).result
  const { instructions } = await call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })
  assert.match(instructions, /cannot sign in or publish\. The OpenVR CLI does both/)
  assert.match(instructions, /npm i -g https:\/\/openvr\.dev\/cli\.tgz/)
  assert.match(instructions, /https:\/\/openvr\.dev\/agents\.md/)
  assert.match(instructions, /user approves a sign-in code in their browser/)
  const { tools } = await call('tools/list')
  assert.ok(!tools.some(tool => /publish|deploy/.test(tool.name)))
  assert.match(tools.find(tool => tool.name === 'openvr_prepare_game').description, /not run or publish.*To publish, use the OpenVR CLI/)
  assert.ok((await call('tools/call', { name: 'openvr_starter', arguments: {} })).content.some(block => /publishing.*PUBLISH GUIDE/s.test(block.text)))
  const result = await prepare(mcp, { html: game(), mode: 'first-person' })
  // Some clients show only the text, others only the structured result.
  for (const said of [result.content[0].text, result.structuredContent.limitations.join('\n')]) {
    assert.match(said, /this MCP server cannot publish/)
    assert.match(said, /OpenVR CLI.*npm i -g https:\/\/openvr\.dev\/cli\.tgz.*agents\.md/)
  }
})

test('only the exact host and trusted origins reach the server', async () => {
  const { mcp } = fixture()
  const ping = { jsonrpc: '2.0', id: 1, method: 'ping' }
  const status = async options => (await post(mcp, ping, options)).status
  assert.equal(await status(), 200)
  assert.equal(await status({ url: 'https://openvr.dev/api/mcp' }), 200)
  assert.equal(await status({ headers: { Origin: 'https://openvr.dev' } }), 200)
  for (const origin of ['https://evil.example', 'https://abc.play.openvr.dev', 'http://openvr.dev', 'null']) {
    assert.equal(await status({ headers: { Origin: origin } }), 403, origin)
  }
  for (const url of ['https://play.openvr.dev/mcp', 'http://openvr.dev/mcp', 'https://preview.vercel.app/mcp', 'https://openvr.dev:8443/mcp']) {
    assert.equal(await status({ url }), 403, url)
  }
  assert.equal(await status({ headers: { 'X-Forwarded-Host': 'evil.example' } }), 403)
  for (const method of ['GET', 'DELETE', 'OPTIONS']) {
    const response = await post(mcp, null, { method })
    assert.equal(response.status, 405)
    assert.equal(response.headers.get('allow'), 'POST')
    assert.equal(response.headers.get('access-control-allow-origin'), null)
  }
})

test('malformed and oversized messages get protocol errors', async () => {
  const { mcp, logs } = fixture()
  const error = async (message, options) => {
    const response = await post(mcp, message, options)
    return [response.status, (await response.json()).error?.code]
  }
  assert.deepEqual(await error('{'), [400, -32700])
  assert.deepEqual(await error([{ jsonrpc: '2.0', id: 1, method: 'ping' }]), [400, -32600])
  assert.deepEqual(await error({ hello: 1 }), [400, -32700])
  assert.deepEqual(await error('x'.repeat(500_000)), [413, -32000])
  assert.deepEqual(await error({ jsonrpc: '2.0', id: 1, method: 'nope' }), [200, -32601])
  assert.equal((await error({ jsonrpc: '2.0', id: 1, method: 'ping' }, { headers: { 'MCP-Protocol-Version': '1999-01-01' } }))[0], 400)
  assert.equal((await error({ jsonrpc: '2.0', id: 1, method: 'ping' }, { headers: { Accept: 'text/html' } }))[0], 406)
  assert.equal((await error({ jsonrpc: '2.0', id: 1, method: 'ping' }, { headers: { 'Content-Type': 'text/plain' } }))[0], 415)
  assert.deepEqual(logs, [])
})

test('unusable games return an explanation the agent can act on', async () => {
  const { mcp, cache } = fixture()
  const fails = async (args, message) => {
    const result = await prepare(mcp, { mode: 'first-person', ...args })
    assert.equal(result.isError, true)
    assert.match(result.content[0].text, message)
  }
  await fails({ html: '<!doctype html><title>Empty</title>' }, /./)
  await fails({ html: game('const = 1') }, /not valid browser JavaScript/)
  await fails({ html: '\ud800' }, /invalid Unicode/)
  // Under the character limit but over the byte limit.
  await fails({ html: game('// ' + 'é'.repeat(maxHtml / 2)) }, /64 KiB/)
  await fails({ html: 'x'.repeat(maxHtml + 1) }, /html/)
  await fails({ html: game(), mode: 'sideways' }, /mode/)
  await fails({ html: game(), unitsPerMeter: 0 }, /unitsPerMeter/)
  await fails({ html: game("import 'https://cdn.example/x.js'") }, /another site/)
  assert.ok(![...cache.data.keys()].some(key => key.startsWith('draft/')))
  // The largest file still fits after JSON escapes every character.
  const full = game('// ').replace('// ', () => '// ' + '"'.repeat(maxHtml - game('// ').length) )
  assert.equal(Buffer.byteLength(full), maxHtml)
  assert.ok(!(await prepare(mcp, { html: full, mode: 'first-person' })).isError)
})

test('drafts are random, keyed by hash, bound to the library page and expire', async () => {
  const { mcp, draft, cache, advance } = fixture()
  const token = tokenOf(await prepare(mcp, { html: game(), mode: 'first-person' }))
  assert.notEqual(token, tokenOf(await prepare(mcp, { html: game(), mode: 'first-person' })))
  assert.ok(![...cache.data].some(([key, row]) => (key + row.value).includes(token)))
  assert.equal((await (await draft(token)).json()).unitsPerMeter, 1)
  for (const origin of [null, 'https://evil.example', 'https://abc.play.openvr.dev']) assert.equal((await draft(token, { origin })).status, 403)
  assert.equal((await draft(token, { headers: { 'Sec-Fetch-Site': 'same-site' } })).status, 403)
  assert.equal((await draft(token, { url: 'https://play.openvr.dev/api/draft', origin: 'https://play.openvr.dev' })).status, 403)
  assert.equal((await draft(token, { method: 'GET' })).status, 405)
  assert.equal((await draft(token, { headers: { 'Content-Type': 'text/plain' } })).status, 415)
  assert.equal((await draft(token, { body: '{' })).status, 400)
  assert.equal((await draft(token, { body: 'null' })).status, 400)
  assert.equal((await draft('short')).status, 400)
  assert.equal((await draft(token, { body: ' '.repeat(2000) })).status, 413)
  assert.equal((await draft('A'.repeat(43))).status, 410)
  advance(draftMinutes * 60_000)
  assert.equal((await draft(token)).status, 410)
})

test('preparing is limited by network and in total', async () => {
  const { mcp, advance } = fixture()
  const attempt = async ip => (await prepare(mcp, { html: '<p>no game', mode: 'first-person' }, { 'X-Real-IP': ip })).content[0].text
  const limited = /Wait ten minutes/
  const burst = await Promise.all(Array.from({ length: quota.perNetwork + 1 }, () => attempt('192.0.2.1')))
  assert.equal(burst.filter(text => limited.test(text)).length, 1)
  for (let i = quota.perNetwork; i < quota.total; i++) assert.doesNotMatch(await attempt('198.51.100.' + i), limited)
  assert.match(await attempt('203.0.113.1'), limited)
  advance(600_000)
  assert.doesNotMatch(await attempt('192.0.2.1'), limited)
})

test('internal failures reveal nothing about the game or the server', async () => {
  const args = { html: game('// private'), mode: 'first-person' }
  const broken = fixture({ convert: async () => { throw new Error('private /var/task') } })
  const result = await prepare(broken.mcp, args)
  assert.equal(result.isError, true)
  assert.doesNotMatch(JSON.stringify([result, broken.logs]), /private|var\/task/)
  assert.equal(broken.logs.length, 1)
  // A cache that silently drops writes must not produce a dead link.
  const lost = await prepare(fixture({ cache: { get: async () => null, set: async () => {} } }).mcp, args)
  assert.equal(lost.isError, true)
  assert.match((await prepare(fixture({ missing: true }).mcp, args)).content[0].text, /not set up/)
})
