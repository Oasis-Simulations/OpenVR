import { once } from 'node:events'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { build } from 'esbuild'
import { strToU8, zipSync } from 'fflate'

const root = fileURLToPath(new URL('../', import.meta.url))
const source = root + 'games/red-light-green-light/'
const dist = root + 'dist/'

// Keep the exported game portable. All meshes, fonts, effects and textures
// load from the document itself, including when opened from a local file.
export async function buildRace() {
  const [js, css] = await Promise.all(
    ['main.js', 'game.css'].map(async (entry) => {
      const { outputFiles } = await build({
        entryPoints: [source + entry],
        bundle: true,
        minify: true,
        write: false,
        loader: { '.webp': 'dataurl', '.woff2': 'dataurl', '.mp3': 'binary', '.bin': 'binary' },
        target: 'es2022',
        format: 'iife',
      })
      return outputFiles[0].text
    }),
  )
  const notices = await Promise.all(
    [
      source + 'assets/NOTICE.txt',
      source + 'assets/Barlow-OFL.txt',
      root + 'node_modules/three/LICENSE',
      root + 'node_modules/fflate/LICENSE',
    ].map((path) => readFile(path, 'utf8')),
  )
  const html = (await readFile(source + 'index.html', 'utf8'))
    .replace('/* styles */', () => css)
    .replace('/* bundle */', () => js)
    .replace('<!-- notices -->', () => '<!--\n' + notices.join('\n').replaceAll('-->', '-- >') + '\n-->')
  return html
}

export async function serveRace(port, html) {
  const server = createServer(async (req, res) => {
    if (!['/', '/index.html'].includes(req.url.split('?')[0])) return res.writeHead(404).end()
    try {
      const body = html ?? (await buildRace())
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(body)
    } catch (error) {
      console.error(error)
      res.writeHead(500).end('Build failed. See the terminal for details.')
    }
  })
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  return server
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  const { values } = parseArgs({
    options: {
      serve: { type: 'boolean' },
      port: { type: 'string', default: '5173' },
    },
  })
  if (values.serve) {
    const server = await serveRace(Number(values.port))
    console.log('Red Light Green Light · http://localhost:' + server.address().port + '/')
  } else {
    const html = await buildRace()
    await mkdir(dist, { recursive: true })
    await writeFile(dist + 'Red-Light-Green-Light.html', html)
    await writeFile(dist + 'Red-Light-Green-Light.zip', zipSync({ 'index.html': strToU8(html) }))
    console.log('Wrote dist/Red-Light-Green-Light.html and dist/Red-Light-Green-Light.zip')
  }
}
