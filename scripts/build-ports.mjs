// Turns the original sample games into standalone Quest ports, and bundles the
// adapter that every conversion uses. Everything is assembled in
// memory and checked first, so a failed port never leaves half a site behind.
import { build } from 'esbuild'
import { openvrLicense } from './license.mjs'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
export const portCount = 10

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
  const [{ hostedPrompts, localPrompts, starter }, { packHTML }, { convertGame }] = await Promise.all([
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
  const { report, files } = await convertGame(source, { adapter })
  if (report.requiresRemoteScripts || strToU8(starter).length > 65536) throw Error('The starter must fit in an offline MCP draft')
  const prompts = local ? localPrompts : hostedPrompts(host)
  const guide = [
    '# OpenVR', 'Build or port an authorized Three.js game for standalone Quest Browser.',
    ...(local ? [
      'Give the player an HTML file or a finished ZIP to drop in the local OpenVR window. Keep the game on their device.',
      'The starter is available at /openvr-starter.html and /openvr-starter.zip on the same local server.',
    ] : [
      'The player can drop an HTML file or a finished game ZIP at https://openvr.dev/#port.',
      'The agent setup page is https://openvr.dev/#agent. The Streamable HTTP MCP endpoint is https://openvr.dev/mcp.',
      'Use openvr_starter to get an example. With permission to send the HTML, use openvr_prepare_game for a 30-minute review link. The user chooses whether to publish.',
      'For an HTML example, read https://openvr.dev/openvr-starter.html. For a complete build with Three.js, download https://openvr.dev/openvr-starter.zip.',
    ].map(line => line.replaceAll('openvr.dev', host))),
    '## Build a game', prompts.build, '## Port a game', prompts.port,
  ]
  // Only this repository's own starter is hosted on the library origin.
  const playable = Object.fromEntries(Object.entries(files).map(([name, bytes]) => ['starter/' + checkPath(name), bytes]))
  playable['starter/index.html'] = strToU8(withBase(new TextDecoder().decode(files['index.html']), '/starter/'))
  return {
    ...playable,
    'openvr-three.zip': threeZip, 'openvr-starter.html': strToU8(starter), 'openvr-starter.zip': source,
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

// Vercel serves /ports/<id> without adding a slash, so relative assets need a base.
// Only the hosted copy gets one. The downloadable ZIP works from any folder.
export function withBase(html, base) {
  if (/<base[\s>]/i.test(html)) throw Error('The page already sets its own base URL')
  const head = /<head(?:\s[^>]*)?>/i.exec(html)
  if (!head) throw Error('The page needs a <head> element')
  const end = head.index + head[0].length
  return html.slice(0, end) + '<base href="' + base + '">' + html.slice(end)
}

const equal = (a, b) => Buffer.compare(a, b) === 0

/** Convert trusted samples with the public converter. Returns paths relative to /ports/. */
export async function portSamples({ samples, convertGame, adapter, count = portCount }) {
  if (!Array.isArray(samples) || samples.length !== count) {
    throw Error('Expected ' + count + ' sample games, got ' + samples?.length)
  }
  const files = {}, catalog = [], reports = []
  for (const { id, title, mode, description, controls, bytes } of samples) {
    try {
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) throw Error('Expected a lowercase hyphenated id')
      if (files[id + '.zip']) throw Error('Duplicate id')
      for (const [name, value] of Object.entries({ title, description, controls })) {
        if (typeof value !== 'string' || !value.trim()) throw Error('Missing ' + name)
      }
      if (!['first-person', 'third-person'].includes(mode)) throw Error('Unknown mode ' + mode)
      if (!(bytes instanceof Uint8Array) || !bytes.length) throw Error('Missing the original ZIP')

      // Hand over copies so the published source is exactly what the creator supplied.
      const port = await convertGame(bytes.slice(), { adapter: adapter.slice(), mode, unitsPerMeter: 1 })
      const names = Object.keys(port.files)
      if (!names.includes('index.html')) throw Error('Conversion produced no index.html')
      if (port.report?.mode !== mode) throw Error('Conversion changed the mode to ' + port.report?.mode)
      const packed = unzipSync(port.bytes)
      if (Object.keys(packed).filter(name => !name.endsWith('/')).length !== names.length) {
        throw Error('The download differs from the hosted files')
      }
      for (const name of names) {
        checkPath(name)
        if (name.endsWith('.map')) throw Error('Source map in public output ' + name)
        if (!packed[name] || !equal(packed[name], port.files[name])) throw Error('The download differs at ' + name)
        files[id + '/' + name] = port.files[name]
      }
      if (!names.some(name => Buffer.from(port.files[name]).includes('attachOpenVR'))) {
        throw Error('The conversion does not attach the OpenVR adapter')
      }
      const html = new TextDecoder('utf-8', { fatal: true }).decode(port.files['index.html'])
      files[id + '/index.html'] = new TextEncoder().encode(withBase(html, '/ports/' + id + '/'))
      files[id + '.zip'] = bytes
      catalog.push({ id, title, mode, description, controls, source: '/ports/' + id + '.zip', url: '/ports/' + id + '/' })
      reports.push({ id, ...port.report })
    } catch (error) {
      throw Error('Could not port ' + (id ?? 'an unnamed sample') + '. ' + error.message, { cause: error })
    }
  }
  files['catalog.json'] = new TextEncoder().encode(JSON.stringify(catalog, null, 2) + '\n')
  return { files, catalog, reports }
}

/** Build everything the porter adds to the library, without touching dist. */
export async function buildPorts(options) {
  const [{ buildSamples }, { convertGame }, adapter] = await Promise.all([
    import('../samples/build.mjs'), import('../porter/convert.mjs'), buildAdapter(),
  ])
  const [ports, agentFiles] = await Promise.all([
    portSamples({ samples: await buildSamples(), convertGame, adapter }), buildAgentFiles(adapter, options),
  ])
  return { adapter, agentFiles, ...ports }
}

export async function writeFiles(directory, files) {
  for (const [name, data] of Object.entries(files)) {
    const path = join(directory, checkPath(name))
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, data)
  }
}

export async function writePorts(out, { adapter, files, agentFiles }) {
  await rm(join(out, 'public/ports'), { recursive: true, force: true })
  await writeFiles(join(out, 'public/ports'), files)
  await writeFiles(join(out, 'public'), { 'openvr-adapter.js': adapter, ...agentFiles })
}

export function describePorts({ reports }) {
  return reports.map(({ id, mode, warnings = [] }) =>
    '  ' + id + ' · ' + mode + warnings.map(w => '\n    ' + (w.message ?? w)).join('')).join('\n')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ports = await buildPorts()
  await writePorts(join(root, 'dist/openvr'), ports)
  console.log('Built ' + ports.catalog.length + ' standalone ports\n' + describePorts(ports))
}
