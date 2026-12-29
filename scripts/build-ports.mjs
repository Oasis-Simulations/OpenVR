import { build } from 'esbuild'
import { openvrLicense } from './license.mjs'
import { strToU8, zipSync } from 'fflate'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

/** Add attribution for the copy of Three.js in a browser bundle. */
export async function threeBanner(title = 'Includes Three.js') {
  return '/*! OpenVR\n' + openvrLicense + '*/\n/*! ' + title + '\n' + await readFile(join(root, 'node_modules/three/LICENSE'), 'utf8') + '*/'
}

/** The one runtime file every converted game loads. Exposes OpenVRAdapter.attachOpenVR. */
export async function buildAdapter() {
  const result = await build({
    absWorkingDir: root, entryPoints: ['src/adapter.ts'], write: false, bundle: true,
    format: 'iife', globalName: 'OpenVRAdapter', target: 'es2022', minify: true,
    banner: { js: await threeBanner('OpenVR adapter for games made with Three.js') },
  })
  return result.outputFiles[0].contents
}

/** The file picker and MCP server use the same pinned Three.js files and starter. */
export async function buildAgentFiles(adapter, { local = false, host = 'openvr.dev' } = {}) {
  const [{ hostedPrompts, localPrompts, publishPrompt, starter }, { packHTML }, { convertGame }] = await Promise.all([
    import('../library/agent-guide.js'), import('../porter/single.mjs'), import('../porter/convert.mjs'),
  ])
  const three = join(root, 'node_modules/three')
  const threeZip = zipSync({
    'three.module.min.js': await readFile(join(three, 'build/three.module.min.js')),
    'three.core.min.js': await readFile(join(three, 'build/three.core.min.js')),
    'THREE-LICENSE.txt': await readFile(join(three, 'LICENSE')),
  }, { level: 9, mtime: new Date(2026, 0, 1) })
  if (!starter.includes(openvrLicense.trim())) throw Error('Missing OpenVR license in the downloadable starter')
  const source = await packHTML(starter, threeZip)
  const { report } = await convertGame(source, { adapter })
  if (report.requiresRemoteScripts || strToU8(starter).length > 65536) throw Error('The starter must fit in an offline MCP draft')
  const prompts = local ? localPrompts : hostedPrompts(host)
  const guide = [
    '# OpenVR', 'Build or port an authorized Three.js game for standalone Quest Browser.',
    ...(local ? [
      'Give the player an HTML file or a finished ZIP to drop in the local OpenVR window. Keep the game on their device.',
      'The starter is available at /openvr-starter.html on the same local server.',
    ] : [
      'The player can drop an HTML file or a finished game ZIP at https://openvr.dev/#port.',
      'The agent setup page is https://openvr.dev/#agent. The Streamable HTTP MCP endpoint is https://openvr.dev/mcp.',
      'Use openvr_starter to get an example. With permission to send the HTML, use openvr_prepare_game for a 30-minute review link. The user chooses whether to publish.',
      'For an HTML example, read https://openvr.dev/openvr-starter.html.',
      'If you can run commands on the creator’s computer, you can also publish their game. Install the CLI with npm i -g https://openvr.dev/cli.tgz and read https://openvr.dev/agents.md. The creator approves a sign-in code in their browser. A request to publish a game covers uploading and publishing it once. The steps are under Publish a game.',
    ].map(line => line.replaceAll('openvr.dev', host))),
    ...(local ? [] : ['## Publish a game', publishPrompt({ host })]),
    '## Build a game', prompts.build, '## Port a game', prompts.port,
  ]
  return {
    'openvr-three.zip': threeZip, 'openvr-starter.html': strToU8(starter),
    'llms.txt': strToU8(guide.join('\n\n') + '\n'),
    'build-prompt.txt': strToU8(prompts.build), 'port-prompt.txt': strToU8(prompts.port),
  }
}

/** Reject any path that could leave its folder on this disk or on a static host. */
export function checkPath(path) {
  if (typeof path !== 'string' || !path || /[\\\0?#]/.test(path) || /^[a-z]:/i.test(path) ||
      path.split('/').some(part => !part || part.startsWith('.'))) {
    throw Error('Unsafe path in converted game ' + JSON.stringify(path))
  }
  return path
}

// Neither creator projects nor published games are build inputs.
export async function buildPorts(options) {
  const adapter = await buildAdapter()
  return { adapter, agentFiles: await buildAgentFiles(adapter, options) }
}

export async function writeFiles(directory, files) {
  for (const [name, data] of Object.entries(files)) {
    const path = join(directory, checkPath(name))
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, data)
  }
}

export async function writePorts(out, { adapter, agentFiles }) {
  await rm(join(out, 'public/ports'), { recursive: true, force: true })
  await rm(join(out, 'public/starter'), { recursive: true, force: true })
  await writeFiles(join(out, 'public'), { 'openvr-adapter.js': adapter, ...agentFiles })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ports = await buildPorts()
  await writePorts(join(root, 'dist/openvr'), ports)
  console.log('Built adapter, Three.js and agent toolkit')
}
