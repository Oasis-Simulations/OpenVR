import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { portableGame } from './portable-game.mjs'

const trains = portableGame('trains', 'Train Simulator', [
  'assets/NOTICE.txt',
  'assets/overpass-OFL.txt',
  'assets/b612mono-OFL.txt',
])
export const { buildPage: buildTrains, serve: serveTrains } = trains

/** The hosted edition links back to the launcher and keeps its artwork in cacheable files. */
export async function buildTrainsSite() {
  const site = { base: '/train-simulator/', assets: new Map() }
  const page = await buildTrains(site), html = page.replace('<html lang="en">', '<html lang="en" data-home="/">')
  if (html === page) throw new Error('Could not add the launcher link to Train Simulator')
  return { html, assets: site.assets }
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv[2] === '--site') {
    const dir = new URL('../dist/train-simulator/', import.meta.url)
    const { html, assets } = await buildTrainsSite()
    await rm(dir, { recursive: true, force: true })
    await mkdir(new URL('assets/', dir), { recursive: true })
    for (const [file, data] of assets) await writeFile(new URL(file, dir), data)
    await writeFile(new URL('index.html', dir), html)
    await copyFile(new URL('../games/trains/assets/cover.webp', import.meta.url), new URL('cover.webp', dir))
    console.log('Wrote dist/train-simulator/ for the Oasis launcher')
  } else await trains.run()
}
