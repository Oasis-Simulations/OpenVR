import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { openAsBlob } from 'node:fs'
import { lstat, readdir, realpath, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fail, number, readJSON, safeDir, writeJSON } from './core.mjs'

export const manifestName = 'openvr.json'
export const fields = ['title', 'description', 'genre', 'controls', 'players']
export function details(data, keepAuto = false) {
  const result = {}
  for (const key of fields) {
    if (data[key] == null || data[key] === '') continue
    if (typeof data[key] !== 'string' && !(key === 'players' && typeof data[key] === 'number')) {
      fail('invalid_manifest', 'The ' + key + ' field must be text.')
    }
    const text = String(data[key]).trim()
    if (text && (keepAuto || !/^auto$/i.test(text))) result[key] = text
  }
  return result
}
export async function folder(path = '.') {
  const root = await realpath(path)
  if (!(await lstat(root)).isDirectory()) fail('invalid_directory', 'Choose a project folder.')
  return root
}
async function exists(path) {
  try { await lstat(path); return true } catch (error) { if (error.code !== 'ENOENT') throw error }
  return false
}
function nested(root, target) {
  const path = relative(root, target)
  return path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path)
}
function pathIn(root, child) {
  if (typeof child !== 'string' || !child.trim() || isAbsolute(child) || /^[a-z]:/i.test(child) ||
      /[\x00-\x1f\\]/.test(child) || child.split('/').includes('..') || !nested(root, resolve(root, child))) {
    fail('unsafe_path', 'Keep paths relative to the project folder.')
  }
  return resolve(root, child)
}

export async function readLink(root) {
  const dir = join(root, '.openvr')
  if (!await exists(dir)) return null
  if (!(await lstat(dir)).isDirectory()) fail('unsafe_path', 'The .openvr folder must not be a symlink.')
  return readJSON(join(dir, 'project.json'), null)
}
export async function linkProject(root, user, project, origin) {
  const dir = join(root, '.openvr')
  await safeDir(dir)
  if (!await exists(join(dir, '.gitignore'))) await writeFile(join(dir, '.gitignore'), '*\n', { flag: 'wx' })
  await writeJSON(join(dir, 'project.json'), { project: project.id, account: user.id, origin }, true)
}

async function managerFor(root) {
  for (const [lock, manager] of [['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn'], ['bun.lock', 'bun'], ['bun.lockb', 'bun']]) {
    if (await exists(join(root, lock))) return manager
  }
  return 'npm'
}
export async function init(root, o) {
  const manifest = join(root, manifestName)
  if (await exists(manifest)) fail('manifest_exists', 'This folder already has openvr.json.', 'Review the manifest, then run openvr check . --build.')
  const pkg = await readJSON(join(root, 'package.json'), {})
  const manager = await managerFor(root)
  const command = o.command ?? (pkg.scripts?.build ? manager + ' run build' : '')
  let output = o.output
  if (!output) {
    const folders = command ? ['dist','build','out','public'] : ['.','dist','build','out','public']
    for (const name of folders) {
      if (await exists(join(root, name, 'index.html'))) { output = name; break }
    }
    output ||= command ? (pkg.dependencies?.['react-scripts'] ? 'build' : pkg.dependencies?.next ? 'out' : 'dist') : '.'
  }
  pathIn(root, output)
  const value = Object.fromEntries(fields.map(field => [field, o[field] || 'Auto']))
  if (command || output !== '.') value.build = { command, output }
  await writeJSON(manifest, value)
  return { manifest, project: value, next: command ? 'openvr check . --build' : 'openvr check .',
    note: 'Review the build command and output directory. On a fresh checkout, use openvr link GAME_ID before deploying an existing game.' }
}

export async function runCommand(command, root) {
  // Build scripts and package lifecycle hooks are the creator's own programs.
  // Don't copy the CLI's bearer token to their environment.
  const env = { ...process.env }
  for (const name of ['OPENVR_TOKEN', 'OPENVR_CUSTOM_TOKEN', 'OPENVR_CONFIG_DIR']) delete env[name]
  return new Promise((done, reject) => {
    const child = spawn(command, { shell: true, cwd: root, env, stdio: ['ignore', 2, 2] })
    child.once('error', reject)
    child.once('exit', (status, signal) => {
      if (!status && !signal) return done()
      reject(Object.assign(new Error('Command failed (' + (signal || status) + ') in ' + root + '.'), {
        code: 'build_error', fix: 'Check the command output. Install missing dependencies first or enable --install.',
      }))
    })
  })
}

async function readOutput(root, o, deploy, log) {
  const data = await readJSON(join(root, manifestName), {})
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail('invalid_manifest', 'openvr.json must contain an object.')
  const build = data.build || {}
  if (typeof build !== 'object' || Array.isArray(build) || (build.command != null && typeof build.command !== 'string')) {
    fail('invalid_manifest', 'Use build.command and build.output in openvr.json.')
  }
  const output = pathIn(root, o.output || build.output || '.')
  const command = o.command ?? build.command
  const shouldBuild = o.build || (deploy && !o['no-build'])
  const steps = []
  if (o.install && !shouldBuild) fail('needs_build', '--install requires a build.', 'Add --build or remove --install.')
  if (shouldBuild) {
    if (o.install) {
      const manager = await managerFor(root)
      steps.push(manager === 'npm' && await exists(join(root, 'package-lock.json')) ? 'npm ci' : manager + ' install')
    }
    if (command) steps.push(command)
    for (const step of steps) {
      log('Running project code, which can write files and install packages: ' + step)
      await runCommand(step, root)
    }
  }
  if (!await exists(output)) fail('missing_output', 'Missing build folder ' + output, 'Check build.output and run openvr check . --build.')
  const actual = await realpath(output)
  if (!nested(root, actual) || actual !== output || !(await lstat(output)).isDirectory()) {
    fail('invalid_output', 'Choose a folder inside this project without symbolic links.')
  }
  const meta = actual === root ? data : await readJSON(join(actual, manifestName), {})
  if (actual !== root && meta.build) fail('export_manifest', 'The exported openvr.json contains build settings.', 'Keep build commands in the project manifest only.')
  return { output, metadata: { ...details(data), ...details(meta) }, steps }
}

export async function collect(root, o, deploy, log) {
  const { output, metadata, steps } = await readOutput(root, o, deploy, log)
  const files = [], ignored = []
  async function walk(path = '') {
    const dir = join(output, path)
    const entries = await readdir(dir, { withFileTypes: true })
    entries.sort((a,b) => a.name < b.name ? -1 : a.name === b.name ? 0 : 1)
    for (const item of entries) {
      const name = item.name, relative = path + name
      // Reserved local files never become executable content on the game host.
      if (['.git','.openvr','.gitignore','.DS_Store'].includes(name) || relative === manifestName) {
        ignored.push(relative)
        continue
      }
      if (name.startsWith('.') || name === 'node_modules' || /^(package(-lock)?\.json|AGENTS\.md|\.env.*)$/i.test(name) ||
          /\.(pem|p12|pfx|key|env|map|tsx?|jsx|ya?ml)$/i.test(name)) {
        fail('private_files', 'Found a project or private file at ' + relative + '.',
          'Point build.output at a separate web export. Remove files only with the owner’s permission.')
      }
      const absolute = join(dir, name)
      if (item.isDirectory()) { await walk(relative + '/'); continue }
      if (!item.isFile()) fail('unsupported_file', 'Expected a regular file at ' + relative + '.', 'Replace links with standalone web assets.')
      files.push({ path: relative, file: await openAsBlob(absolute) })
    }
  }
  await walk()
  if (!files.some(f => f.path === 'index.html')) fail('missing_index', 'No index.html at the root of ' + output, 'Choose the finished web export with --output FOLDER.')
  const { checkGame } = await import('./upload.mjs')
  const result = await checkGame({ files })
  const report = { ...result, output, metadata, steps, ignored }
  if (!result.valid) fail('check_failed', 'The export failed validation.', 'Correct the listed findings and check the game again.', report)
  return { report, files, metadata }
}

const mime = {
  html: 'text/html', htm: 'text/html', js: 'text/javascript', mjs: 'text/javascript', wasm: 'application/wasm',
  json: 'application/json', css: 'text/css', svg: 'image/svg+xml', webp: 'image/webp', png: 'image/png',
  gif: 'image/gif', jpeg: 'image/jpeg', jpg: 'image/jpeg', avif: 'image/avif', mp3: 'audio/mpeg', wav: 'audio/wav',
  ogg: 'audio/ogg', mp4: 'video/mp4', webm: 'video/webm', gltf: 'model/gltf+json', glb: 'model/gltf-binary',
  woff2: 'font/woff2', woff: 'font/woff', txt: 'text/plain', xml: 'application/xml',
}

export async function serve(files, port) {
  const index = new Map(files.map(({path, file}) => [path, file]))
  const server = createServer(async (req, res) => {
    try {
      if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405).end(); return }
      if (req.headers.host !== '127.0.0.1:' + server.address().port) { res.writeHead(403).end(); return }
      const path = decodeURIComponent((req.url || '').split('?')[0]).slice(1) || 'index.html'
      const blob = index.get(path)
      if (!blob) { res.writeHead(404).end(); return }
      res.writeHead(200, { 'content-type': mime[path.split('.').pop().toLowerCase()] || 'application/octet-stream',
        'content-length': blob.size, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
      if (req.method === 'HEAD') res.end()
      else await pipeline(blob.stream(), res)
    } catch { if (!res.headersSent) res.writeHead(400); res.end() }
  })
  await new Promise((resolve, reject) => server.once('error', reject).listen(number(port || 4173, 0, 65535, '--port'), '127.0.0.1', resolve))
  return { url: 'http://127.0.0.1:' + server.address().port + '/', server }
}

export function uploadTitle(root, metadata, report) {
  const generated = report.details?.title || basename(root)
  return String(metadata.title || generated || 'My game').trim().slice(0,80)
}

export async function pull(ctx, root, project, version) {
  const data = details(project)
  if (ctx.o.metadata) {
    const file = join(root, manifestName)
    const local = await readJSON(file, {})
    await ctx.confirm('Update the description and game details in ' + file + '? Build settings are preserved.')
    await writeJSON(file, { ...local, ...data }, true)
    return { manifest: file, details: data }
  }
  if (project.external) fail('external_game', 'External game builds stay with their publisher.')
  const selected = version || project.versions[0]?.id
  if (!selected) fail('no_build', 'There are no versions to download.')
  const api = '/api/projects?' + new URLSearchParams({ project: project.id, version: selected })
  const { files } = await ctx.request(api + '&files=1')
  const output = resolve(ctx.args[0] || 'openvr-' + selected)
  if (await exists(output)) fail('exists', 'Destination already exists.', 'Pass an unused directory to openvr pull.')
  if (!files?.length) fail('empty_build', 'There are no files to download.')
  const targets = files.map(({path}) => {
    if (path.split('/').some(s => !s || s.startsWith('.')) || path === manifestName) fail('invalid_file', 'Refusing unsafe path in release.')
    return pathIn(output, path)
  })
  await safeDir(output)
  for (const [i, entry] of files.entries()) {
    const response = await ctx.send(api + '&file=' + encodeURIComponent(entry.path))
    if (!response.ok || !response.body) fail('pull_failed', 'Could not load ' + entry.path + '.', 'Check your access. An incomplete folder remains at ' + output)
    await safeDir(dirname(targets[i]))
    await writeFile(targets[i], response.body, { flag: 'wx' })
  }
  await writeJSON(join(output, manifestName), data)
  return { output, releaseId: selected, files: files.length, message: 'Downloaded the published web files. The original source project remains with its creator.' }
}
