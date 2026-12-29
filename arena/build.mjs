// Standalone, offline-capable build. Run with node arena/build.mjs [--serve].
import { build } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { zipSync } from 'fflate'
import mime from 'mime'
import { openvrLicense } from '../scripts/license.mjs'

const base = new URL('./', import.meta.url)
const out = new URL('../dist/tactical/', base)
const license = await readFile(new URL('../node_modules/three/LICENSE', base), 'utf8')
const bundle = await build({
  entryPoints: [fileURLToPath(new URL('standalone.js', base))], bundle: true, write: false,
  format: 'iife', minify: true, target: 'es2022', banner: { js: '/*! OpenVR\n' + openvrLicense + '*/\n/*! Three.js\n' + license + '*/' },
})
const files = { LICENSE: Buffer.from(openvrLicense), 'game.js': bundle.outputFiles[0].contents }
for (const file of ['index.html', 'fonts/barlow.woff2', 'fonts/condensed.woff2', 'fonts/OFL.txt']) {
  files[file] = await readFile(new URL(file, base))
}
await mkdir(new URL('fonts/', out), { recursive: true })
for (const [name, data] of Object.entries(files)) await writeFile(new URL(name, out), data)
await writeFile(new URL('../OpenVR-Tactical.zip', out), zipSync(files))
console.log('Built dist/tactical and dist/OpenVR-Tactical.zip')
if (process.argv.includes('--serve')) {
  const server = createServer((req, res) => {
    const path = req.url.split('?')[0]
    const name = path === '/' ? 'index.html' : path.slice(1)
    if (!Object.hasOwn(files, name)) return res.writeHead(404).end()
    res.writeHead(200, { 'Content-Type': mime.getType(name), 'Cache-Control': 'no-store' })
    res.end(files[name])
  })
  server.listen(Number(process.env.PORT ?? 5175), '127.0.0.1', () => {
    console.log('OpenVR Tactical · http://localhost:' + server.address().port)
  })
}
