import { build } from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'
import { zipSync } from 'fflate'

const license = await readFile('node_modules/three/LICENSE', 'utf8')
async function bundle(entry, outfile) {
  await build({
    entryPoints: [entry],
    bundle: true,
    format: 'iife',
    globalName: entry === 'src/browser.ts' ? 'OpenVR' : undefined,
    target: 'es2022',
    minify: true,
    outfile,
    banner: { js: '/*! Includes Three.js\n' + license + '*/' },
    logLevel: 'info',
  })
}

await bundle('src/browser.ts', 'dist/openvr.js')
await bundle('examples/three.js', 'demo/scene.js')

// Both demos run as ordinary files after extraction, with no third-party downloads.
const files = { 'openvr.js': await readFile('dist/openvr.js') }
for (const name of ['index.html', 'demo.js', 'style.css', 'scene.html', 'scene.js']) {
  files[name] = await readFile('demo/' + name)
}
await writeFile('dist/OpenVR-demo.zip', zipSync(files))
