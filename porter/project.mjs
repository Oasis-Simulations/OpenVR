// Turn an archive into a static site rooted at index.html, and load the scripts
// each page runs. Files are only ever read as text.
import { parse } from 'acorn'
import { LIMITS, readArchive } from './archive.mjs'
import { ADAPTER, RUNTIME, restore } from './edits.mjs'
import { PortError } from './error.mjs'
import { attr, pageTitle, readTags } from './html.mjs'

export const isPage = path => /\.html?$/i.test(path)
export const isScript = path => /\.(m|c)?js$/i.test(path)
export const directoryOf = path => path.slice(0, path.lastIndexOf('/') + 1)
const encoder = new TextEncoder()
export const encode = text => encoder.encode(text)

export function readText(files, path) {
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(files[path]) }
  catch { throw new PortError('invalid-text', path + ' is not UTF-8 text. Save it as UTF-8 and try again.', { file: path }) }
}

const buildHint = 'Build the game first (often npm run build), then ZIP the folder it creates, such as dist.'

// Prefer the page a static host would serve: the shallowest index.html, or the
// build output when the archive is a source project.
function findRoot(files) {
  const pages = Object.keys(files).filter(isPage)
  if (!pages.length) {
    if (Object.keys(files).some(path => /(^|\/)package\.json$/.test(path))) {
      throw new PortError('not-built', 'This is a source project with no web page. ' + buildHint)
    }
    throw new PortError('no-page', 'The ZIP has no index.html. Compress the folder that contains your finished web game.')
  }
  const depth = path => path.split('/').length
  const indexes = pages.filter(path => /(^|\/)index\.html?$/i.test(path) && !/(^|\/)node_modules\//.test(path))
    .sort((a, b) => depth(a) - depth(b) || (a < b ? -1 : 1))
  const built = indexes.filter(path => /(^|\/)(dist|build|out|www)\/index\.html?$/i.test(path))
  if (indexes.length) {
    const top = indexes.filter(path => depth(path) === depth(indexes[0]))
    if (top.length === 1) return needsBuild(files, top[0]) && built.length ? built[0] : top[0]
    const builtTop = top.filter(path => built.includes(path))
    if (builtTop.length === 1) return builtTop[0]
    throw new PortError('many-games', 'The ZIP contains several games (' + top.slice(0, 4).join(', ') + '). Compress one at a time.')
  }
  const shallow = pages.filter(path => depth(path) === Math.min(...pages.map(depth)))
  if (shallow.length === 1) return shallow[0]
  throw new PortError('no-page', 'The ZIP has several pages but no index.html. Rename the page that starts the game to index.html.')
}

function needsBuild(files, page) {
  return readTags(readText(files, page)).some(tag => tag.name === 'script' && /\.(tsx?|jsx|vue|svelte)([?#]|$)/i.test(attr(tag, 'src') ?? ''))
}

/** Validate a ZIP and return the original game rooted at index.html. */
export function loadProject(zip) {
  const { files: all, dropped } = readArchive(zip)
  const entry = findRoot(all), root = directoryOf(entry)
  const files = {}, warnings = []
  let outside = 0
  for (const [path, data] of Object.entries(all)) {
    if (!path.startsWith(root)) { outside++; continue }
    files[path === entry ? 'index.html' : path.slice(root.length)] = data
  }
  if (outside) warnings.push(outside + ' file' + (outside > 1 ? 's' : '') + ' outside ' + root + ' were left out.')
  if (dropped.length) warnings.push('Hidden files were left out: ' + dropped.slice(0, 5).join(', ') + (dropped.length > 5 ? '…' : ''))

  let ported = false
  for (const path of Object.keys(files)) {
    if (path === ADAPTER || path === RUNTIME || !(isPage(path) || isScript(path))) continue
    const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(files[path])
    if (!text.includes('openvr:')) continue
    const original = restore(text)
    if (original !== text) { files[path] = encode(original); ported = true }
  }
  if (!ported && (files[ADAPTER] || files[RUNTIME])) {
    throw new PortError('already-ported', 'This game already includes an OpenVR adapter that cannot be replaced safely. Upload the original game.')
  }
  delete files[ADAPTER]
  delete files[RUNTIME]
  return { files, warnings, ported, title: pageTitle(readText(files, 'index.html')) || 'Untitled game' }
}

/** Resolve a URL to a site path. Returns { path }, { remote } or { outside }. */
export function resolveURL(url, directory) {
  url = url.trim()
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(url)) return { remote: url }
  let path = url.replace(/[?#].*$/s, '')
  try { path = decodeURIComponent(path) } catch { /* keep the literal name */ }
  const parts = path.startsWith('/') ? [] : directory.split('/').filter(Boolean)
  for (const part of path.split('/')) {
    if (part === '..') { if (!parts.length) return { outside: url }; parts.pop() }
    else if (part && part !== '.') parts.push(part)
  }
  return { path: parts.join('/') + (path.endsWith('/') && parts.length ? '/' : '') }
}

/** The shortest relative URL from a directory to a site path. */
export function relativeURL(path, directory) {
  const from = directory.split('/').filter(Boolean), to = path.split('/')
  while (from.length && to.length > 1 && from[0] === to[0]) { from.shift(); to.shift() }
  return (from.length ? '../'.repeat(from.length) : './') + to.map(encodeURIComponent).join('/')
}

const threeName = /(^|[/@])three(?:[@/]|(?:\.(?:module|core|webgpu|tsl))?(?:\.min)?\.(?:m|c)?js|r?\d+(?:\.min)?\.js)/i
const threeFile = /(^|\/)three(?:[.-]?r?\d+)?(?:\.(?:module|core|webgpu|tsl|cjs))*(?:\.min)?\.(?:m|c)?js$/i
/** Three.js itself or one of its official add-ons, judged by name. */
export const isThreeURL = url => url === 'three' || url.startsWith('three/') || threeName.test(url)
const isLibrary = path => threeFile.test(path) || /(^|\/)(node_modules|addons|jsm)\//.test(path)

const missing = (files, path) => {
  const other = Object.keys(files).find(name => name.toLowerCase() === path.toLowerCase())
  return other ? 'the file is named ' + other + ' (names are case sensitive)' : 'the ZIP does not include it'
}

export function lineOf(source, offset) {
  let line = 1
  for (let i = source.indexOf('\n'); i >= 0 && i < offset; i = source.indexOf('\n', i + 1)) line++
  return line
}

function parseUnit(unit) {
  if (unit.code.length > LIMITS.script) throw new PortError('too-large', unit.file + ' is too large to convert', { file: unit.file })
  try {
    unit.ast = parse(unit.code, {
      ecmaVersion: 'latest', sourceType: unit.module ? 'module' : 'script', allowHashBang: true,
    })
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    if (/stack space/.test(error.message)) throw new RangeError(error.message)
    const line = lineOf(unit.source, unit.offset + (error.pos ?? 0))
    const hint = !unit.module && /sourceType: module/.test(error.message) ? ' Its script tag needs type="module".' : ''
    throw new PortError('invalid-script', unit.file + ' line ' + line + ' is not valid browser JavaScript: ' +
      error.message.replace(/ \(\d+:\d+\)$/, '').replace(/ with 'sourceType: module'/, ' in a module') + '.' + hint, { file: unit.file, line })
  }
}

function* moduleRequests(ast) {
  const stack = [ast]
  while (stack.length) {
    const node = stack.pop()
    if (/^(Import|ExportNamed|ExportAll)Declaration$/.test(node.type) && node.source) yield { node: node.source, value: node.source.value }
    if (node.type === 'ImportExpression' && typeof node.source.value === 'string') yield { node: node.source, value: node.source.value, dynamic: true }
    for (const key in node) {
      const child = node[key]
      if (Array.isArray(child)) for (const item of child) { if (item?.type) stack.push(item) }
      else if (child?.type) stack.push(child)
    }
  }
}

/** Load and parse every script a page runs, following literal module imports. */
export function loadPage(files, page) {
  const html = readText(files, page), tags = readTags(html), warnings = []
  const baseTag = tags.find(tag => tag.name === 'base' && attr(tag, 'href') !== undefined)
  const base = resolveURL(baseTag && attr(baseTag, 'href').trim() || './', directoryOf(page))
  if (base.remote || base.outside) throw new PortError('unsupported-base', page + ' sets a base URL outside the game. Remove its <base> tag.', { file: page })
  const directory = directoryOf(base.path)

  const units = [], modules = new Map(), libraries = new Set(), remotes = new Set(), pending = []
  let importMap = { imports: {}, scopes: {} }, codeSize = 0
  const add = unit => {
    codeSize += unit.code.length
    if (codeSize > LIMITS.code) throw new PortError('too-large', 'The game has too much code to convert')
    unit.imports = new Map()
    parseUnit(unit)
    units.push(unit)
    pending.push(unit)
  }

  function mapped(specifier, from) {
    const url = resolveURL(specifier, directoryOf(from))
    const isPath = /^(\.{0,2}\/)/.test(specifier)
    const tables = Object.entries(importMap.scopes)
      .filter(([scope]) => from.startsWith(resolveURL(scope, directory).path ?? '\0')).map(([, table]) => table)
    for (const table of [...tables, importMap.imports]) {
      if (typeof table !== 'object' || !table) continue
      const keys = Object.keys(table).filter(key => key === specifier || (key.endsWith('/') && specifier.startsWith(key)))
      const key = keys.sort((a, b) => b.length - a.length)[0]
      if (key && typeof table[key] === 'string') return resolveURL(table[key] + specifier.slice(key.length), directory)
    }
    if (url.remote || isPath) return url
    return { bare: specifier }
  }

  function follow(unit) {
    for (const { node, value, dynamic } of moduleRequests(unit.ast)) {
      // Relative inline imports resolve against the page, others against their own file.
      const target = mapped(value, unit.inline ? directory : unit.file)
      const where = unit.file + ' line ' + lineOf(unit.source, unit.offset + node.start)
      const link = { three: isThreeURL(value), node }
      unit.imports.set(value, link)
      if (target.remote) { remotes.add(target.remote); link.three ||= isThreeURL(target.remote); continue }
      if (target.bare) {
        if (dynamic) continue
        throw new PortError('not-built', where + ' imports ' + JSON.stringify(value) + ', which browsers cannot find without an import map. ' + buildHint, { file: unit.file })
      }
      if (target.outside || !Object.hasOwn(files, target.path)) {
        const problem = where + ' imports ' + JSON.stringify(value) + ', but ' + (target.outside ? 'it is outside the game folder' : missing(files, target.path))
        if (!dynamic) throw new PortError('missing-file', problem + '.', { file: unit.file })
        warnings.push(problem + '.')
        continue
      }
      link.path = target.path
      if (isLibrary(target.path)) {
        libraries.add(target.path)
        link.three = true
        // The revision may live in a neighbouring core build.
        for (const [, name] of readText(files, target.path).slice(-4000).matchAll(/from\s*["']\.\/(three[\w.]*\.js)["']/g)) {
          if (Object.hasOwn(files, directoryOf(target.path) + name)) libraries.add(directoryOf(target.path) + name)
        }
        const core = directoryOf(target.path) + 'three.core' + (/\.min\.js$/.test(target.path) ? '.min.js' : '.js')
        if (Object.hasOwn(files, core)) libraries.add(core)
      } else if (/\.(json|css|wasm)$/i.test(target.path)) continue
      else if (!modules.has(target.path)) loadModule(target.path)
      link.unit = modules.get(target.path)
    }
  }
  function loadModule(path) {
    const source = readText(files, path)
    const unit = { file: path, source, code: source, offset: 0, module: true }
    modules.set(path, unit) // before following imports, which may be circular
    add(unit)
  }

  for (const tag of tags.filter(tag => tag.name === 'script')) {
    const type = (attr(tag, 'type') ?? '').trim().toLowerCase(), src = attr(tag, 'src')
    if (type === 'importmap') {
      try {
        const map = JSON.parse(html.slice(...tag.body))
        importMap = { imports: map.imports ?? {}, scopes: map.scopes ?? {} }
      } catch { throw new PortError('invalid-import-map', page + ' has an invalid import map', { file: page }) }
      continue
    }
    const isModule = type === 'module'
    if (!isModule && type && !/^(text|application)\/(x-)?(java|ecma)script$/.test(type)) {
      if (/babel|jsx|typescript/.test(type)) throw new PortError('not-built', page + ' compiles ' + type + ' in the browser. ' + buildHint, { file: page })
      continue
    }
    if (src === undefined) {
      const code = html.slice(...tag.body)
      if (!code.trim()) continue
      add({ file: page, source: html, code, offset: tag.body[0], module: isModule, inline: true })
      continue
    }
    const target = resolveURL(src, directory)
    if (target.remote) { if (!target.remote.startsWith('data:')) remotes.add(target.remote); continue }
    if (/\.(tsx?|jsx|vue|svelte)$/i.test(target.path ?? '')) throw new PortError('not-built', page + ' loads the source file ' + src + '. ' + buildHint, { file: page })
    if (target.outside || !Object.hasOwn(files, target.path)) {
      const problem = page + ' loads ' + src + ', but ' + (target.outside ? 'it is outside the game folder' : missing(files, target.path)) + '.'
      if (isModule) throw new PortError('missing-file', problem, { file: page })
      warnings.push(problem)
      continue
    }
    if (isLibrary(target.path)) { libraries.add(target.path); continue }
    if (modules.has(target.path)) continue
    if (isModule) loadModule(target.path)
    else {
      const source = readText(files, target.path)
      const unit = { file: target.path, source, code: source, offset: 0, module: false }
      modules.set(target.path, unit)
      add(unit)
    }
  }
  // A missing classic script may be optional when the other scripts contain a
  // game. When there is no code to inspect, tell the creator which file to add.
  if (!units.length && warnings.length) throw new PortError('missing-file', warnings[0], { file: page })
  while (pending.length) follow(pending.shift())
  return { page, html, tags, directory, baseTag, units, libraries: [...libraries], remotes: [...remotes], warnings }
}
