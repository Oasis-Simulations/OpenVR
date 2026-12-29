import { fileURLToPath } from 'node:url'
import { portableGame } from './portable-game.mjs'

const boats = portableGame('boats', 'Wake Rush', [
  'assets/NOTICE.txt',
  '../tops/assets/Exo2-OFL.txt',
  '../red-light-green-light/assets/Barlow-OFL.txt',
])

export const { buildPage: buildBoats, serve: serveBoats } = boats
if (fileURLToPath(import.meta.url) === process.argv[1]) await boats.run()
