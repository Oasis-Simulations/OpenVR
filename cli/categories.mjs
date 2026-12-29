// The one list of game categories. The server, site, command line and agent
// prompts all use it. A game stores the genre its creator gave, which can be
// any short text, so older clients keep working.
export const categories = ['Action', 'Shooter', 'Adventure', 'Puzzle', 'Simulation', 'Sports & Racing', 'Strategy', 'Sandbox',
  'Training', 'Party & Casual', 'Other']
export const other = 'Other'

// Checked in this order, so "Racing simulator" is about racing.
const words = {
  'Sports & Racing': 'sport sports racing race racer driving kart football soccer basketball golf tennis boxing fitness bowling',
  Shooter: 'shooter shooting shooters fps tps shmup',
  Training: 'training practice electrical education educational learning tutorial workshop safety',
  Puzzle: 'puzzle puzzles escape logic trivia',
  Strategy: 'strategy tactics tactical rts tower',
  Sandbox: 'sandbox building crafting creative',
  Simulation: 'simulation simulator sim flight tycoon management',
  Adventure: 'adventure rpg exploration story horror mystery narrative quest',
  'Party & Casual': 'party casual social music rhythm card cards board idle family',
  Action: 'action arcade platformer platform fighting fighter combat roguelike survival hack',
}
const tokens = text => String(text ?? '').toLowerCase().split(/[^a-z]+/).filter(Boolean)
const known = Object.entries(words).map(([name, list]) => [name, new Set(list.split(' '))])

export const isCategory = value => categories.includes(value)
/** Where a game with this genre is listed. */
export function categoryOf(genre) {
  const parts = tokens(genre), text = parts.join(' ')
  const exact = categories.find(name => tokens(name).join(' ') === text)
  return exact ?? known.find(([, set]) => parts.some(part => set.has(part)))?.[0] ?? other
}
