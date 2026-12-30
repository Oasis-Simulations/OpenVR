import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { portableGame } from './portable-game.mjs'

const boats = portableGame('boats', 'Wake Rush', [
  'assets/NOTICE.txt',
  '../tops/assets/Exo2-OFL.txt',
  '../red-light-green-light/assets/Barlow-OFL.txt',
])

export const { buildPage: buildBoats, serve: serveBoats } = boats

export function forLauncher(html) {
  const hosted = html.replace('<html lang="en">', '<html lang="en" data-home="/">')
  if (hosted === html) throw new Error('Could not add the launcher link to Wake Rush')
  return hosted
}

export async function buildBoatsSite() {
  const site = { base: '/wake-rush/', assets: new Map() }
  const html = forLauncher(await buildBoats(site))
  // Queue the large textures while parsing the game. TextureLoader sets
  // crossOrigin to anonymous. The card thumbnails are plain CSS images.
  const preload = [...site.assets.keys()]
    .filter((file) => file.endsWith('.webp') && !file.startsWith('assets/venues-'))
    .sort()
    .map((file) => `<link rel="preload" as="image" crossorigin href="${site.base}${file}"/>`)
    .join('\n  ')
  return { html: html.replace('<style>', preload + '\n  <style>'), assets: site.assets }
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv[2] === '--site') {
    const dir = new URL('../dist/wake-rush/', import.meta.url)
    const { html, assets } = await buildBoatsSite()
    await mkdir(new URL('assets/', dir), { recursive: true })
    for (const [file, data] of assets) await writeFile(new URL(file, dir), data)
    await writeFile(new URL('index.html', dir), html)
    await copyFile(new URL('../games/boats/assets/cover.webp', import.meta.url), new URL('cover.webp', dir))
    console.log('Wrote dist/wake-rush/ for the Oasis launcher')
  } else await boats.run()
}
