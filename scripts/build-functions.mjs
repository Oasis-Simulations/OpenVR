import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'
import { isBuiltin } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { siteConfig } from './site-config.mjs'
import { writeFiles } from './build-ports.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))

/** Self-contained functions. Only the packages in library/package.json stay external. */
export async function buildFunctions(names = ['release', 'play', 'assist', 'mcp', 'draft', 'accounts', 'projects', 'catalog', 'report', 'admin', 'pair'], config = siteConfig()) {
  const shared = Object.keys(JSON.parse(await readFile(join(root, 'library/package.json'), 'utf8')).dependencies)
  const files = {}
  for (const name of names) {
    const { outputFiles, metafile } = await build({
      absWorkingDir: root, entryPoints: ['library/api/' + name + '.mjs'], outfile: name + '.mjs',
      write: false, bundle: true, format: 'esm', platform: 'node', target: 'node22',
      define: config.define, minifySyntax: true, external: shared, metafile: true,
    })
    const [output] = Object.values(metafile.outputs)
    const missing = output.imports.filter(i => i.external && !isBuiltin(i.path) &&
      !shared.some(pkg => i.path === pkg || i.path.startsWith(pkg + '/')))
    if (missing.length) throw Error(name + '.mjs needs undeployed packages ' + missing.map(i => i.path).join(', '))
    if (!output.exports.length) throw Error('library/api/' + name + '.mjs has no request handler')
    files[name + '.mjs'] = outputFiles[0].contents
  }
  return files
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await writeFiles(join(root, 'dist/openvr/api'), await buildFunctions(undefined, siteConfig(process.env.OPENVR_HOST)))
}
