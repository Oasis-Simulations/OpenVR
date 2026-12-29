import { fileURLToPath } from 'node:url'
import { portableGame } from './portable-game.mjs'

const tops = portableGame('tops', 'Tops', [
  'assets/NOTICE.txt',
  'assets/Exo2-OFL.txt',
  '../red-light-green-light/assets/Barlow-OFL.txt',
])

export const { buildPage: buildTops, serve: serveTops } = tops
if (fileURLToPath(import.meta.url) === process.argv[1]) await tops.run()
