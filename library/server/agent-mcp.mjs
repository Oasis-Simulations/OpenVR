// A stateless MCP server that lets any agent start a game and hand it to a person
// for review. It never runs a game, fetches a URL, calls a model or publishes.
import { Limited } from './limits.mjs'
import { createHmac } from 'node:crypto'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { z } from 'zod'
import { createLimiter, draftMinutes, parseJSON, readBody, saveDraft } from './agent-drafts.mjs'
import { libraryHost, packFiles, ReleaseError, requestHost } from './releases.mjs'

export const maxHtml = 65_536
// JSON can escape one byte of HTML as six.
const maxBody = maxHtml * 6 + 16_384
export const quota = { perNetwork: 20, total: 120 }

const instructions = `OpenVR turns a Three.js browser game into a WebXR game for Meta Quest. This server gives you the starter game and conversion tools. It cannot sign in or publish. The OpenVR CLI does both, so use it when the user wants a finished link.
1. Call openvr_starter for a working single-file game and the build and port instructions.
2. Keep the original gameplay and perspective. For other engines or 2D games, adapt authorized source to Three.js first. Only submit compatible single-file builds with inline scripts that import from bare 'three'. Give multi-file builds to the creator as a ZIP.
3. Ask permission before sending the full HTML to OpenVR. Anyone with the link can read it for up to 30 minutes. If the user agrees, call openvr_prepare_game. Otherwise give them the file to drop at https://${libraryHost}/#port.
4. Give the user the returned link to review settings, convert the game and choose whether to download or publish it.
5. If the user wants you to publish the game and you can run commands on their computer, use the OpenVR CLI instead of a draft. Install it with npm i -g https://${libraryHost}/cli.tgz and follow https://${libraryHost}/agents.md or the openvr_publish prompt. The user approves a sign-in code in their browser. This server has no access to accounts and cannot publish.
Only send a game the user made or has permission to adapt.`

const limitations = [
  'The game was converted but not run. The user should play it in the browser and on a headset.',
  `The link expires in ${draftMinutes} minutes and lets anyone who has it read this draft.`,
  'Nothing is published, and this MCP server cannot publish. The user can publish from the review page after confirming their rights.',
  `To publish for the user, run commands on their computer with the OpenVR CLI. Install it with npm i -g https://${libraryHost}/cli.tgz and follow https://${libraryHost}/agents.md.`,
]

function rpcError(status, code, message, headers) {
  return Response.json({ jsonrpc: '2.0', error: { code, message }, id: null }, { status, headers })
}
const text = value => ({ type: 'text', text: value })
const problem = message => ({ isError: true, content: [text(message)] })
// Converter messages can quote names from the game. Keep them short and on one line.
const plain = value => String(value).replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').slice(0, 500)

/**
 * guide is { prompts: { build, port, publish }, starter }. setup() resolves to
 * { cache, adapter, three, pack, convert, secret }, or to nothing when the
 * deployment is not configured. Tests inject both.
 */
export function createMcp(guide, setup, { now = Date.now, log = console.error, wait, network = ip => ip || 'unknown' } = {}) {
  const allow = createLimiter(now)
  let active = 0

  async function prepare({ html, mode, unitsPerMeter }, address) {
    if (!html.isWellFormed()) return problem('The HTML contains invalid Unicode.')
    if (Buffer.byteLength(html) > maxHtml) return problem('The HTML is larger than 64 KiB. Generate textures and geometry in code, or shorten the file.')
    let started = false
    try {
      const services = await setup()
      if (!services) return problem('Preparing games is not set up on this server yet.')
      const { cache, adapter, three, pack, convert, secret } = services
      await services.budget?.([['draft', network(address), quota.perNetwork], ['draft-site', '*', quota.total]])
      const who = createHmac('sha256', secret).update(network(address)).digest('hex').slice(0, 24)
      if (!await allow(cache, [['prepare/' + who, quota.perNetwork], ['prepare', quota.total]])) {
        return problem('Too many games were prepared recently. Wait ten minutes and try again.')
      }
      if (active >= 2) return problem('The converter is busy. Try again in a few seconds.')
      active++
      started = true
      // The publisher accepts six decimal places.
      const units = Math.max(0.001, Math.round(unitsPerMeter * 1e6) / 1e6)
      const { files, report } = await convert(await pack(html, three), { adapter, mode, unitsPerMeter: units })
      if (report.requiresRemoteScripts) return problem('This game imports scripts from another site. Import Three.js from bare \'three\' and put everything else in the HTML file.')
      packFiles(files)
      const warnings = report.warnings.slice(0, 20).map(plain)
      const { token, expiresAt } = await saveDraft(cache, { html, mode, unitsPerMeter: units }, { now, wait })
      const result = { url: `https://${libraryHost}/#draft=${token}`, expiresAt: new Date(expiresAt).toISOString(), warnings, limitations }
      const list = items => items.map(item => '- ' + item).join('\n')
      return {
        structuredContent: result,
        content: [text(`Ready to review. Give the user this link:\n${result.url}\n\n` +
          (warnings.length ? `Warnings:\n${list(warnings)}\n\n` : '') + `Limitations:\n${list(limitations)}`)],
      }
    } catch (error) {
      // Only these messages are written for creators. Never log the others'
      // text either, because it can quote the draft.
      if (error instanceof Limited) return problem(error.message)
      if (error?.name === 'PortError' || error instanceof ReleaseError) return problem(plain(error.message))
      log('Preparing a game failed:', error?.name)
      return problem('The game could not be prepared. Try again later.')
    } finally { if (started) active-- }
  }

  function createServer(address) {
    const server = new McpServer({ name: 'openvr', title: 'OpenVR', version: '1.0.0', websiteUrl: 'https://' + libraryHost }, { instructions })
    server.registerTool('openvr_starter', {
      title: 'Get the OpenVR starter game',
      description: 'Returns a working single-file Three.js game to build on, with instructions for building a new game, porting an existing one and publishing from a terminal. Call this first.',
      annotations: { readOnlyHint: true, openWorldHint: false },
    }, () => ({
      content: [
        text('Instructions for building a new game:\n\n' + guide.prompts.build),
        text('Instructions for porting an existing game:\n\n' + guide.prompts.port),
        text('Instructions for publishing a finished game from a terminal:\n\n' + guide.prompts.publish),
        text('Starter game (index.html):\n\n' + guide.starter),
      ],
    }))
    server.registerTool('openvr_prepare_game', {
      title: 'Prepare a game for review',
      description: 'With permission, send the full HTML to OpenVR to check conversion and get a review link. Anyone with it can read the code for up to 30 minutes. ' +
        'Does not run or publish the game. To publish, use the OpenVR CLI. Only send a game the user made or has permission to adapt.',
      inputSchema: {
        html: z.string().min(1).max(maxHtml).describe('The complete HTML file, up to 64 KiB of UTF-8. Use inline module scripts that import from bare \'three\'. No other files or remote scripts.'),
        mode: z.enum(['first-person', 'third-person']).describe('first-person when the camera is the player\'s eyes. third-person keeps the game\'s chase or overhead camera.'),
        unitsPerMeter: z.number().min(0.001).max(10_000).default(1).describe('World units in one real metre. Defaults to 1.'),
      },
      outputSchema: { url: z.string(), expiresAt: z.string(), warnings: z.array(z.string()), limitations: z.array(z.string()) },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    }, input => prepare(input, address))
    for (const [name, title, description] of [
      ['build', 'Build a VR game', 'Instructions for building a new Three.js game for OpenVR.'],
      ['port', 'Port a game to VR', 'Adapt authorized 2D or 3D game source to a Three.js build for OpenVR.'],
      ['publish', 'Publish a game', 'Test, upload and publish a game on this computer with the OpenVR CLI.'],
    ]) {
      server.registerPrompt('openvr_' + name, { title, description }, () => ({
        messages: [{ role: 'user', content: text(guide.prompts[name]) }],
      }))
    }
    return server
  }

  async function respond(request) {
    if (requestHost(request) !== libraryHost) return rpcError(403, -32000, `Connect to https://${libraryHost}/mcp.`)
    // Agents send no Origin. Published games run on subdomains and must not get in.
    const origin = request.headers.get('origin')
    if (origin !== null && origin !== 'https://' + libraryHost) return rpcError(403, -32000, 'This origin is not allowed.')
    // No sessions and no server-initiated messages, so there is nothing to stream or delete.
    if (request.method !== 'POST') return rpcError(405, -32000, 'Use POST.', { Allow: 'POST' })
    let message
    try {
      const body = await readBody(request, maxBody)
      if (!body) return rpcError(413, -32000, 'Request too large.')
      message = parseJSON(body)
    } catch { return rpcError(400, -32700, 'Parse error: Invalid JSON') }
    // Current MCP versions have no batches, and one here could multiply the work.
    if (Array.isArray(message)) return rpcError(400, -32600, 'Send one message per request.')

    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    const server = createServer(request.headers.get('x-vercel-forwarded-for') || request.headers.get('x-real-ip'))
    try {
      await server.connect(transport)
      return await transport.handleRequest(new Request(request.url, { method: 'POST', headers: request.headers }), { parsedBody: message })
    } finally { await server.close() }
  }

  return async function handleMcp(request) {
    let response
    try { response = await respond(request) } catch (error) {
      log('MCP request failed:', error?.name)
      response = rpcError(500, -32603, 'Internal error')
    }
    response.headers.set('Cache-Control', 'no-store')
    response.headers.set('X-Content-Type-Options', 'nosniff')
    return response
  }
}
