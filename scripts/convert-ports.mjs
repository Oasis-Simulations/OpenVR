// Convert a static game you own into a standalone Quest ZIP. The archive is read
// as data. Nothing in it is extracted, installed or run on this computer.
import { readFile, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { buildAdapter } from './build-ports.mjs'

const usage = `npm run convert -- <game.zip> [output.zip] [options]

  --mode <first-person|third-person>   Camera style (default first-person)
  --units-per-meter <number>           Game units in one metre (default 1)
  --bindings <file.json>               Names for a scene the converter cannot find

Build your game to static files and ZIP them with index.html first. The original
stays untouched and an existing output is never replaced. Only convert games you
own or have permission to change.`

export const maxInput = 100 * 1024 * 1024

/** Resolves to { output, report }. Pass convertGame or adapter to substitute them. */
export async function convertFile(input, output, { mode = 'first-person', unitsPerMeter = 1, bindings, convertGame, adapter } = {}) {
  if (!['first-person', 'third-person'].includes(mode)) throw Error('Expected --mode first-person or third-person')
  if (!Number.isFinite(unitsPerMeter) || unitsPerMeter <= 0) throw Error('Expected a positive --units-per-meter')
  input = resolve(input)
  output = resolve(output ?? join(dirname(input), basename(input, extname(input)) + '-quest.zip'))
  const info = await stat(input)
  if (!info.isFile()) throw Error('Expected a ZIP file. Compress the folder that contains index.html.')
  if (info.size > maxInput) throw Error('The ZIP is over ' + maxInput / 1024 / 1024 + ' MB')
  // Fail early on a name collision. The exclusive write below still decides.
  if (await stat(output).catch(() => null)) throw Object.assign(Error(output + ' already exists'), { code: 'EEXIST' })

  convertGame ??= (await import('../porter/convert.mjs')).convertGame
  adapter ??= await buildAdapter()
  const port = await convertGame(new Uint8Array(await readFile(input)), {
    adapter, mode, unitsPerMeter, ...(bindings && { bindings }),
  })
  await writeFile(output, port.bytes, { flag: 'wx' })
  return { output, report: port.report }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { values, positionals } = parseArgs({
      options: {
        mode: { type: 'string' }, 'units-per-meter': { type: 'string', default: '1' },
        bindings: { type: 'string' }, help: { type: 'boolean', short: 'h' },
      },
      allowPositionals: true,
    })
    if (values.help) console.log(usage)
    else {
      if (positionals.length < 1 || positionals.length > 2) throw Error('Expected a game ZIP\n\n' + usage)
      const { output, report } = await convertFile(positionals[0], positionals[1], {
        mode: values.mode, unitsPerMeter: Number(values['units-per-meter']),
        bindings: values.bindings && JSON.parse(await readFile(values.bindings, 'utf8')),
      })
      console.log('Converted ' + (report.title || report.entry) + ' for ' + report.mode + ' play\n' + output)
      for (const warning of report.warnings ?? []) console.log('  ' + (warning.message ?? warning))
      console.log('Serve the extracted folder over HTTPS and open it in Quest Browser. Test it before sharing.')
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
