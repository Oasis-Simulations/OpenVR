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

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv[2] === '--site') {
    const dir = new URL('../dist/wake-rush/', import.meta.url)
    await mkdir(dir, { recursive: true })
    await writeFile(new URL('index.html', dir), forLauncher(await buildBoats()))
    await copyFile(new URL('../games/boats/assets/cover.webp', import.meta.url), new URL('cover.webp', dir))
    console.log('Wrote dist/wake-rush/ for the Oasis launcher')
  } else await boats.run()
}
