import { readdir, readFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { zipSync } from 'fflate'
import { toolkitLicense } from '../scripts/license.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const three = join(here, '../node_modules/three')

// `three` is where each project keeps its own copy of the library. Layouts differ
// on purpose: folder names, minified or readable builds, one file or several.
const catalog = [
  {
    id: 'ember-isles', title: 'Ember Isles', mode: 'third-person',
    description: 'Sail a lantern skiff across a darkening archipelago and relight five lighthouses before your flame dies.',
    controls: 'W/S sail and brake, A/D steer, Space or click throws an ember, Shift trims the sail for speed, R restarts',
    three: 'vendor/three.module.js',
  },
  {
    id: 'night-curator', title: 'Night Curator', mode: 'first-person',
    description: 'Slip through a moonlit museum, recover four relics and leave without the sentry drones seeing you.',
    controls: 'WASD walk, mouse look, C or Shift crouch, E or click takes a relic, R restarts',
    three: 'three/three.module.min.js',
  },
  {
    id: 'crow-keeper', title: 'Crow Keeper', mode: 'first-person',
    description: 'Guard a pumpkin patch from three waves of thieving crows with a cork popgun.',
    controls: 'WASD walk, mouse aim, click or Space fires, R reloads or restarts',
    three: 'lib/three.module.js',
  },
  {
    id: 'moonbowl', title: 'Moonbowl', mode: 'first-person',
    description: 'Run a tiny night-market noodle stall: fill the bowl to match each hanging ticket and serve before customers leave.',
    controls: 'Look with the mouse or step with A/D, click or Space picks and serves, R empties the bowl or restarts',
    three: 'vendor/three.module.min.js',
  },
  {
    id: 'marble-cloister', title: 'Marble Cloister', mode: 'third-person',
    description: 'Roll a marble along a floating cloister, gather the gold and reach the bell without falling three times.',
    controls: 'WASD roll, Space or click jumps, R restarts',
    three: 'three.module.js',
  },
  {
    id: 'desk-derby', title: 'Desk Derby', mode: 'third-person',
    description: 'Race three wind-up rivals for two laps around a cluttered desk and finish in the top two.',
    controls: 'W/S throttle and brake, A/D steer, Space or click spends a boost, R restarts',
    three: 'libs/three/three.module.min.js',
  },
  {
    id: 'halo-salvage', title: 'Halo Salvage', mode: 'first-person',
    description: 'Fly a cramped salvage pod, cut crystal out of drifting rock and dock before the oxygen runs out.',
    controls: 'W/S thrust, A/D turn, mouse steers, hold click or Space to cut, Shift boosts, R restarts',
    three: 'vendor/three.module.js',
  },
  {
    id: 'petal-siege', title: 'Petal Siege', mode: 'third-person',
    description: 'Plant thornblooms and frostbells beside a garden path to stop four waves of hungry snails.',
    controls: 'WASD or pointer moves the trowel, Space or click plants, E changes flower, R restarts',
    three: 'js/lib/three.module.min.js',
  },
  {
    id: 'floe-rumble', title: 'Floe Rumble', mode: 'third-person',
    description: 'Belly-slide three rival penguins off a crumbling ice floe. First to win two rounds takes it.',
    controls: 'WASD waddle, Space or click slides, R restarts',
    three: 'vendor/three.module.min.js',
  },
  {
    id: 'sunken-prism', title: 'Sunken Prism', mode: 'first-person',
    description: 'Turn temple mirrors to carry coloured light into matching crystals before you run out of turns.',
    controls: 'WASD walk, mouse look, E or click turns the mirror you face, R restarts the chamber',
    three: 'scripts/three.module.js',
  },
]

async function filesUnder(dir) {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true })
  return entries.filter(entry => entry.isFile() && !entry.name.startsWith('.'))
    .map(entry => join(entry.parentPath, entry.name)).sort()
}

/** Pack each desktop project as the plain static ZIP a person would upload. Writes nothing. */
export async function buildSamples() {
  // A fixed local timestamp keeps the archives byte-identical between builds.
  const options = { level: 9, mtime: new Date(2026, 0, 1) }
  return Promise.all(catalog.map(async ({ three: module, ...sample }) => {
    const root = join(here, 'projects', sample.id)
    const files = { 'LICENSE.txt': new TextEncoder().encode(toolkitLicense) }
    for (const file of await filesUnder(root)) {
      files[relative(root, file).split(sep).join('/')] = new Uint8Array(await readFile(file))
    }
    const folder = module.slice(0, module.lastIndexOf('/') + 1)
    const name = module.slice(folder.length)
    for (const part of [name, name.replace('module', 'core')]) {
      files[folder + part] = new Uint8Array(await readFile(join(three, 'build', part)))
    }
    files[folder + 'THREE-LICENSE.txt'] = new Uint8Array(await readFile(join(three, 'LICENSE')))
    return { ...sample, bytes: zipSync(files, options) }
  }))
}
