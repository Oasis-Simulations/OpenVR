import { once } from 'node:events'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { build } from 'esbuild'
import { strToU8, zipSync } from 'fflate'

const root = fileURLToPath(new URL('../', import.meta.url))
const dist = root + 'dist/'

// Standalone games run on the headset or directly from a file. Keep all
// scripts, textures, fonts, audio and license notices inside the document.
export function portableGame(folder, title, credits) {
  const source = root + 'games/' + folder + '/'
  async function bundle(entry) {
    const { outputFiles } = await build({
      entryPoints: [source + entry],
      bundle: true,
      minify: true,
      write: false,
      loader: {
        '.webp': 'dataurl',
        '.woff2': 'dataurl',
        '.mp3': 'binary',
        '.bin': 'binary',
        '.hdr': 'binary',
        '.glb': 'binary',
        '.svg': 'text',
      },
      target: 'es2022',
      format: 'iife',
    })
    return outputFiles[0].text
  }
  async function buildPage() {
    const [js, css, template, ...notices] = await Promise.all([
      bundle('main.js'),
      bundle('game.css'),
      readFile(source + 'index.html', 'utf8'),
      ...credits.map((path) => readFile(source + path, 'utf8')),
      readFile(root + 'node_modules/three/LICENSE', 'utf8'),
      readFile(root + 'node_modules/fflate/LICENSE', 'utf8'),
    ])
    return template
      .replace('/* styles */', () => css)
      .replace('/* bundle */', () => js)
      .replace('<!-- notices -->', () => '<!--\n' + notices.join('\n').replaceAll('-->', '-- >') + '\n-->')
  }

  async function serve(port, html) {
    const server = createServer(async (req, res) => {
      if (!['/', '/index.html'].includes(req.url.split('?')[0])) return res.writeHead(404).end()
      try {
        const body = html ?? (await buildPage())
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

  async function run() {
    const { values } = parseArgs({
      options: { serve: { type: 'boolean' }, port: { type: 'string', default: '5173' } },
    })
    if (values.serve) {
      const server = await serve(Number(values.port))
      console.log(title + ' · http://localhost:' + server.address().port + '/')
    } else {
      const html = await buildPage()
      const name = title.replaceAll(' ', '-')
      await mkdir(dist, { recursive: true })
      await writeFile(dist + name + '.html', html)
      await writeFile(dist + name + '.zip', zipSync({ 'index.html': strToU8(html) }))
      console.log('Wrote dist/' + name + '.html and dist/' + name + '.zip')
    }
  }
  return { buildPage, serve, run }
}
