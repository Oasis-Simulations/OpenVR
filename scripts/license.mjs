import { readFileSync } from 'node:fs'

export const openvrLicense = readFileSync(new URL('../LICENSE', import.meta.url), 'utf8')
