import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { zipSync, strToU8 } from 'fflate'
import { openvrLicense } from './license.mjs'
import { siteConfig } from './site-config.mjs'
import { buildFunctions } from './build-functions.mjs'
import { buildPorts, threeBanner, writeFiles, writePorts } from './build-ports.mjs'

// Assemble the toolkit and launcher before replacing the last good build.
const local = process.argv.includes('--local')
const config = local ? { define: { __OPENVR_HOST__: '"localhost"' } } : siteConfig(process.env.OPENVR_HOST)
const out = local ? 'dist/local' : 'dist/openvr'
const site = out + '/public'
const [ports, functions] = await Promise.all([
  buildPorts({ local, host: config.host }),
  local ? null : buildFunctions(undefined, config),
])
const options = {
  outdir: site, write: false,
  define: { ...config.define, __OPENVR_LOCAL__: String(local) },
  bundle: true, minify: true, format: 'esm', target: 'es2022',
}
// Share Three.js between immersive mode and the optional pairing player.
// Keep the conversion worker self-contained under its stricter CSP.
const [library, worker] = await Promise.all([
  build({ ...options, splitting: true, entryPoints: { library: 'library/app.js', 'picker-xr': 'library/picker-xr.js' } }),
  build({ ...options, entryPoints: { 'port-worker': 'library/port-worker.js' } }),
])
const banner = await threeBanner()
const notices = {
  'port-worker.js': '/*! OpenVR\n' + openvrLicense + '*/\n' + (await Promise.all(['acorn', 'fflate'].map(async name =>
    '/*! ' + name + '\n' + await readFile('node_modules/' + name + '/LICENSE', 'utf8') + '*/'))).join('\n'),
}

// Serve only these files. Local credentials, source files and extra artwork stay out.
const assets = [
  'icon.svg', 'SpaceGrotesk-LICENSE.txt', 'space-grotesk.woff2', 'Inter-LICENSE.txt', 'inter.woff2', 'twilight.webp',
]
const html = await readFile('library/index.html', 'utf8')
const staticFiles = await Promise.all(['style.css', ...assets.map(name => 'assets/' + name)]
  .map(async name => [name, await readFile('library/' + name)]))
await rm(site, { recursive: true, force: true })
await writeFiles(site, {
  ...Object.fromEntries(staticFiles),
  'index.html': local ? html.replace(/  <footer id="policies">[\s\S]*?<\/footer>\n/, '').replaceAll('https://openvr.dev', '').replaceAll('openvr.dev', 'the game library')
    : html.replaceAll('openvr.dev', config.host),
  'creator.css': local ? '' : (await Promise.all(['creator.css', 'upload.css'].map(name =>
    readFile('library/' + name, 'utf8')))).join('\n'),
  LICENSE: openvrLicense,
})
for (const file of [...library.outputFiles, ...worker.outputFiles]) {
  await writeFile(file.path, (notices[basename(file.path)] ?? banner) + '\n' + file.text)
}
await writePorts(out, ports)

if (local) await writeFile(site + '/catalog.json', JSON.stringify({ games: [] }))
else await stageServices()
console.log('Built ' + site + (local ? ' for local use' : ' with services for ' + config.host))

// A static build has no deployment manifest, API handlers or computer helper.
async function stageServices() {
  await rm(out + '/api', { recursive: true, force: true })
  for (const name of ['package.json', 'package-lock.json']) {
    await cp('library/' + name, out + '/' + name)
  }
  const routes = config.vercel(JSON.parse(await readFile('library/vercel.json', 'utf8')))
  await writeFile(out + '/vercel.json', JSON.stringify(routes, null, 2) + '\n')
  await writeFiles(out + '/api', functions)
  await writeFile(site + '/OpenVR-Helper.zip', await buildHelper(config.host))
  for (const page of ['about.html', 'terms.html', 'privacy.html']) await cp('library/' + page, site + '/' + page)
  await cp('library/assets/google.svg', site + '/assets/google.svg')
  await cp('cli/AGENTS.md', site + '/agents.md')
  const temp = await mkdtemp(join(tmpdir(), 'openvr-cli-'))
  try {
    const name = execFileSync('npm', ['pack', './cli', '--ignore-scripts', '--silent', '--pack-destination', temp],
      { encoding: 'utf8' }).trim()
    await cp(join(temp, basename(name)), site + '/cli.tgz')
  } finally { await rm(temp, { recursive: true, force: true }) }
}

// Ship only the computer-side code needed for one game session.
async function buildHelper(host) {
  const pkg = JSON.parse(await readFile('package.json', 'utf8'))
  const helper = {
    name: 'openvr-helper', version: pkg.version, private: true, type: 'module', engines: pkg.engines,
    scripts: { start: 'playwright install chromium && node scripts/pair.mjs' },
    dependencies: { playwright: pkg.devDependencies.playwright },
  }
  const files = {
    LICENSE: strToU8(openvrLicense),
    'package.json': strToU8(JSON.stringify(helper, null, 2) + '\n'),
    'README.txt': strToU8(`OpenVR computer helper

1. Install Node.js 22.13 or newer from https://nodejs.org and unzip this folder.
2. Open a terminal in the extracted folder. Run npm install, then npm start.
   The first start downloads the Chromium browser.
3. On the same network, visit https://${host} in Quest Browser. Choose
   Port game, then Use a computer instead. Enter the public game link and
   the code from your terminal.
4. Check the link in the terminal before pressing Enter. Only approve a game
   you trust and a connection you requested. Choose Enter VR on the headset.

The pairing service temporarily receives the link and WebRTC connection
details. Video and controls travel directly between your devices. Avoid
links containing secrets. Close game or press Ctrl+C to end the session.
Run npm start again to get a fresh code.
`),
  }
  for (const name of ['pair', 'game-host', 'game-controls', 'game-url', 'three-bridge']) {
    const file = 'scripts/' + name + '.mjs'
    files[file] = strToU8((await readFile(file, 'utf8')).replaceAll('https://openvr.dev', 'https://' + host))
  }
  return zipSync(files)
}
