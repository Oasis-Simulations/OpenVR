import { fileURLToPath } from 'node:url'
import { portableGame } from './portable-game.mjs'

const basketball = portableGame('basketball', 'Parkside', [
  'assets/NOTICE.txt',
  '../red-light-green-light/assets/Barlow-OFL.txt',
])
export const { buildPage: buildBasketball, serve: serveBasketball } = basketball
if (fileURLToPath(import.meta.url) === process.argv[1]) await basketball.run()
