// Turn one HTML game into a ZIP the converter accepts, with a local Three.js.
// The page is read as text. Nothing in it runs and nothing is downloaded.
import { parse } from 'acorn'
import { readArchive, writeArchive } from './archive.mjs'
import { applyEdits } from './edits.mjs'
import { PortError } from './error.mjs'
import { attr, quote, readTags } from './html.mjs'
import { directoryOf, encode, lineOf, relativeURL, resolveURL } from './project.mjs'
import { keyOf, walk } from './scope.mjs'

export const MAX_HTML = 4 * 1024 * 1024
const MAX_PACKAGE = 8 * 1024 * 1024
const MODULE = 'vendor/three.module.min.js', CORE = 'vendor/three.core.min.js', LICENSE = 'vendor/THREE-LICENSE.txt'

const useZip = 'Use the original ZIP with index.html and all of its files instead.'
const damaged = cause => new PortError('invalid-three', 'The local Three.js package is damaged or incomplete. Reload the page and try again.', { cause })

function readThree(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('Expected the Three.js ZIP as a Uint8Array')
  if (bytes.length > MAX_PACKAGE) throw damaged()
  let files
  try { files = readArchive(bytes).files } catch (error) { throw damaged(error) }
  const [module, core, license] = ['three.module.min.js', 'three.core.min.js', 'THREE-LICENSE.txt'].map(name => files[name])
  if (!module?.length || !core?.length || !license?.length) throw damaged()
  const text = bytes => new TextDecoder().decode(bytes)
  const revision = /["'](\d{3})["']/.exec(/\bREVISION\b/.test(text(module)) ? text(core) : '')?.[1]
  if (!revision || !text(module).includes('./three.core.min.js') || !/MIT License/i.test(text(license))) throw damaged()
  return { revision, files: { [MODULE]: module, [CORE]: core, [LICENSE]: license } }
}

// The standard full build of Three.js, by file name or on a well-known CDN.
const localBuild = /(?:^|\/)three(?:\.module)?(?:\.min)?\.js$/i
const cdnBuild = /^(?:https?:)?\/\/(?:(?:unpkg\.com|cdn\.jsdelivr\.net\/npm)\/three(?:@([^/?#]+))?(?:\/build\/three\.module(?:\.min)?\.js|\/\+esm)?|(?:esm\.sh|cdn\.skypack\.dev|esm\.run)\/three(?:@([^/?#]+))?|cdnjs\.cloudflare\.com\/ajax\/libs\/three\.js\/([^/?#]+)\/three\.module(?:\.min)?\.js)(?:\?module)?$/i
const anyThree = /(?:^|[/@])three(?:@|\/|\.js\/|$)/i

/** 'local' when the packed build can stand in for this address, 'remote' for any other Three.js address. */
function threeAddress(url, revision) {
  if (!/^(?:https?:)?\/\//i.test(url)) return undefined
  const match = cdnBuild.exec(url)
  if (match) {
    const version = match[1] ?? match[2] ?? match[3]
    if (version === undefined || version === 'latest' || new RegExp('^[~^]?0\\.' + revision + '(\\.\\d+)?$').test(version)) return 'local'
  }
  return anyThree.test(url) ? 'remote' : undefined
}

const assetName = /\.(?:glb|gltf|bin|obj|mtl|fbx|dae|stl|ply|usdz|png|jpe?g|webp|avif|gif|svg|hdr|exr|ktx2|basis|mp[34]|m4a|ogg|wav|webm|json|wasm|css|m?js|ttf|otf|woff2?)(?:[?#].*)?$/i
const isLocal = url => url.trim() && !url.trim().startsWith('#') && !resolveURL(url, '').remote
const importTypes = /^(ImportDeclaration|ExportNamedDeclaration|ExportAllDeclaration|ImportExpression)$/

/** Imports and literal asset addresses in one inline script, with offsets into the page. */
function readScript(html, tag, module) {
  const imports = [], assets = [], code = html.slice(...tag.body)
  let ast
  try { ast = parse(code, { ecmaVersion: 'latest', sourceType: module ? 'module' : 'script', allowHashBang: true }) }
  catch (error) {
    if (error instanceof RangeError || /stack space/.test(error.message)) throw new PortError('too-complex', 'The game is too large or deeply nested to convert', { cause: error })
    if (!(error instanceof SyntaxError)) throw error
    const line = lineOf(html, tag.body[0] + (error.pos ?? 0))
    const hint = !module && /sourceType: module/.test(error.message) ? 'Its script tag needs type="module".' : 'Check that the file is complete and was not cut off.'
    throw new PortError('invalid-script', 'Line ' + line + ' is not valid browser JavaScript. ' + hint, { file: 'index.html', line })
  }
  walk(ast, node => {
    if (importTypes.test(node.type) && typeof node.source?.value === 'string') {
      const { value, start, end } = node.source
      imports.push({ value, start: tag.body[0] + start, end: tag.body[0] + end })
    }
    if (node.type === 'AssignmentExpression' && node.left.type === 'MemberExpression' && keyOf(node.left) === 'src') {
      const { value } = node.right
      if (typeof value === 'string' && assetName.test(value) && isLocal(value)) assets.push(value)
    }
    if (node.type !== 'CallExpression' && node.type !== 'NewExpression') return
    const name = node.callee.type === 'Identifier' ? node.callee.name : node.callee.type === 'MemberExpression' ? keyOf(node.callee) : ''
    const url = node.arguments[0]?.value
    if (typeof url === 'string' && /^(load|loadAsync|fetch|Audio|Worker|URL)$/.test(name) && assetName.test(url) && isLocal(url)) assets.push(url)
  })
  return { imports, assets }
}

// Files a page needs before it can play. Icons and links to other pages can be absent.
function pageAssets(html, tags) {
  const found = []
  for (const tag of tags) {
    const add = name => { const url = attr(tag, name); if (url !== undefined && isLocal(url)) found.push(url) }
    if (/^(script|img|audio|video|source|track|iframe|embed)$/.test(tag.name)) add('src')
    if (tag.name === 'link' && /\bstylesheet\b/i.test(attr(tag, 'rel') ?? '')) add('href')
    if (tag.name !== 'style') continue
    for (const [, url] of html.slice(...tag.body).matchAll(/url\(\s*["']?([^"')\s]+)/gi)) if (assetName.test(url) && isLocal(url)) found.push(url)
  }
  return found
}

function readImportMap(html, tag) {
  try {
    const map = JSON.parse(html.slice(...tag.body))
    const isTable = value => value === undefined || (typeof value === 'object' && value !== null && !Array.isArray(value))
    if (map && isTable(map) && isTable(map.imports) && isTable(map.scopes)) return map
  } catch { /* reported below */ }
  throw new PortError('invalid-import-map', 'The game has an invalid import map', { file: 'index.html', line: lineOf(html, tag.start) })
}

/**
 * Package one HTML game with a local copy of Three.js, ready for convertGame.
 * @param {string} htmlString
 * @param {Uint8Array} threeZipBytes three.module.min.js, three.core.min.js and THREE-LICENSE.txt
 * @returns {Uint8Array}
 */
export function packHTML(htmlString, threeZipBytes) {
  if (typeof htmlString !== 'string' || !htmlString.trim()) throw new PortError('invalid-html', 'Choose an HTML file that contains the game.')
  const tooLarge = () => new PortError('too-large', 'The HTML file is over 4 MB. ' + useZip)
  if (htmlString.length > MAX_HTML || encode(htmlString).length > MAX_HTML) throw tooLarge()
  const html = htmlString, tags = readTags(html)
  if (/^\s*```/.test(html)) throw new PortError('invalid-html', 'Remove the ``` lines around the HTML and try again.')
  if (!tags.some(tag => tag.name === 'script')) throw new PortError('invalid-html', 'This is not a complete HTML game. It has no script.')
  const { revision, files } = readThree(threeZipBytes)

  const typeOf = tag => (attr(tag, 'type') ?? '').trim().toLowerCase()
  const scripts = tags.filter(tag => tag.name === 'script')
  const inline = scripts.filter(tag => attr(tag, 'src') === undefined && html.slice(...tag.body).trim() &&
    (typeOf(tag) === 'module' || !typeOf(tag) || /^(text|application)\/(x-)?(java|ecma)script$/.test(typeOf(tag))))
    .map(tag => readScript(html, tag, typeOf(tag) === 'module'))
  const imports = inline.flatMap(script => script.imports)

  // The converter reads the last import map, and older browsers allow only one.
  const mapTag = scripts.findLast(tag => typeOf(tag) === 'importmap')
  const map = mapTag ? readImportMap(html, mapTag) : {}
  const table = map.imports ?? {}
  const mapped = name => {
    const key = Object.keys(table).filter(key => key === name || (key.endsWith('/') && name.startsWith(key))).sort((a, b) => b.length - a.length)[0]
    return key && typeof table[key] === 'string' ? table[key] + name.slice(key.length) : undefined
  }

  // Two copies of Three.js break a game, so replace every remote address or none.
  const addresses = [...Object.values(table), ...Object.values(map.scopes ?? {}).flatMap(scope => Object.values(scope ?? {})),
    ...imports.map(({ value }) => value)].filter(url => typeof url === 'string').map(url => threeAddress(url, revision))
  const replaceRemote = !addresses.includes('remote')
  const standsIn = url => isLocal(url) ? localBuild.test(url) : replaceRemote && threeAddress(url, revision) === 'local'

  const base = tags.find(tag => tag.name === 'base' && attr(tag, 'href') !== undefined)
  const directory = directoryOf(resolveURL(base ? attr(base, 'href') : './', '').path ?? '')
  const threeURL = relativeURL(MODULE, directory)
  const edits = [], missing = pageAssets(html, tags).concat(inline.flatMap(script => script.assets))
  let mapThree = typeof table.three === 'string' && standsIn(table.three)

  for (const { value, start, end } of imports) {
    const target = mapped(value)
    if (target !== undefined) { if (isLocal(target) && !(value === 'three' && mapThree)) missing.push(value) }
    else if (value === 'three') mapThree = true
    else if (/^(\.{0,2}\/|https?:)/i.test(value)) {
      if (standsIn(value)) edits.push({ start, end, text: JSON.stringify(threeURL) })
      else if (isLocal(value)) missing.push(value)
    } else if (isLocal(value)) missing.push(value)
  }
  if (missing.length) {
    const names = [...new Set(missing)].map(name => name.slice(0, 80))
    throw new PortError('missing-file', 'This HTML file needs other files: ' + names.slice(0, 4).join(', ') + (names.length > 4 ? ' and more' : '') + '. ' + useZip, { file: 'index.html' })
  }

  if (mapThree) {
    const changed = { ...map, imports: { ...table, three: threeURL } }
    const json = JSON.stringify(changed).replaceAll('<', '\\u003c')
    if (mapTag) edits.push({ start: mapTag.body[0], end: mapTag.body[1], text: json })
    else {
      // An import map only counts when it comes before the first module.
      const first = tags.find(tag => tag.name === 'script' || (tag.name === 'link' && /\bmodulepreload\b/i.test(attr(tag, 'rel') ?? '')))
      edits.push({ start: first.start, end: first.start, text: '<script type=' + quote('importmap') + '>' + json + '</script>\n' })
    }
  }
  return writeArchive({ 'index.html': encode(applyEdits(html, edits)), ...files })
}
