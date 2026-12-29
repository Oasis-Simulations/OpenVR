import { fileURLToPath } from 'node:url'
import { portableGame } from './portable-game.mjs'

const cooking = portableGame('cooking', 'Cooking Simulator', [
  'assets/NOTICE.txt',
  'assets/manrope-OFL.txt',
  'assets/fraunces-OFL.txt',
])
export const { buildPage: buildCooking, serve: serveCooking } = cooking
if (fileURLToPath(import.meta.url) === process.argv[1]) await cooking.run()
