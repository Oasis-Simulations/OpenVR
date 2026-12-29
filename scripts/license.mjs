// The standalone repository carries the notice at its root. The platform
// keeps it scoped to the toolkit so it cannot be mistaken for a site license.
import { existsSync, readFileSync } from 'node:fs'

const scoped = new URL('../toolkit/LICENSE', import.meta.url)
export const toolkitLicense = readFileSync(existsSync(scoped) ? scoped : new URL('../LICENSE', import.meta.url), 'utf8')
