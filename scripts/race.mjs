import { fileURLToPath } from 'node:url'
import { portableGame } from './portable-game.mjs'

const race = portableGame('red-light-green-light', 'Red Light Green Light', [
  'assets/NOTICE.txt',
  'assets/Barlow-OFL.txt',
])

export const { buildPage: buildRace, serve: serveRace } = race
if (fileURLToPath(import.meta.url) === process.argv[1]) await race.run()
