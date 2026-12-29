// Port an authorized, already built Three.js game to WebXR. Works in browsers and
// Node. Nothing in the archive is executed, installed or fetched.
import { LIMITS, writeArchive } from './archive.mjs'
import { checkBindings, definitionPoint, describe, detect, simpleLoop } from './detect.mjs'
import { ADAPTER, RUNTIME, applyEdits, codeEdit, pageEdit } from './edits.mjs'
import { PortError } from './error.mjs'
import { attr, quote } from './html.mjs'
import { directoryOf, encode, isPage, loadPage, loadProject, readText, relativeURL, resolveURL } from './project.mjs'
import { portRuntime } from './runtime.mjs'

export { LIMITS, PortError }

// Very deep or huge input can exhaust the stack or memory. Report that calmly.
function guard(task) {
  try { return task() }
  catch (error) {
    if (error instanceof RangeError) throw new PortError('too-complex', 'The game is too large or deeply nested to convert', { cause: error })
    throw error
  }
}

// The first page is usually the game. Some games open it from a separate menu page.
function analyze(files, bindings) {
  let pages = ['index.html', ...Object.keys(files).filter(path => isPage(path) && path !== 'index.html').sort().slice(0, 20)]
  if (bindings) {
    if (!Object.hasOwn(files, bindings.file)) throw new PortError('invalid-bindings', 'The game has no file named ' + bindings.file.slice(0, 80))
    if (isPage(bindings.file)) pages = [bindings.file]
  }
  let problem
  for (const path of pages) {
    try {
      const page = loadPage(files, path)
      if (bindings && !page.units.some(unit => unit.file === bindings.file)) {
        throw new PortError('invalid-bindings', bindings.file + ' is not a script this game loads')
      }
      return { page, plan: detect(files, page, bindings) }
    } catch (error) {
      if (!(error instanceof PortError)) throw error
      // Prefer the main page's explanation, unless it has no Three.js at all.
      if (!problem || (['no-three', 'invalid-bindings'].includes(problem.code) && error.code !== problem.code && error.code !== 'no-three')) problem = error
    }
  }
  throw problem
}

/** Validate and normalize a game ZIP without converting it. */
export async function inspectGame(zipBytes) {
  return guard(() => {
    const { files, title, warnings, ported } = loadProject(zipBytes)
    const result = { title, entry: 'index.html', files, ported, warnings, page: undefined, scripts: [], detected: undefined, problem: undefined }
    try {
      const { page, plan } = analyze(files)
      result.page = page.page
      result.scripts = [...new Set(page.units.map(unit => unit.file))]
      const [target] = plan.targets
      if (target) {
        const text = role => plan.program.text(target[role])
        result.detected = { file: plan.program.unitOf(target.renderer).file, renderer: text('renderer'), scene: text('scene'), camera: text('camera') }
      }
    } catch (error) {
      if (!(error instanceof PortError)) throw error
      const { code, message, file, line, candidates, assistable = false } = error
      result.problem = { code, message, file, line, candidates, assistable }
      try { result.scripts = [...new Set(loadPage(files, 'index.html').units.map(unit => unit.file))] } catch { /* the problem already says why */ }
    }
    return result
  })
}

class Changes {
  constructor() { this.edits = new Map(); this.log = [] }
  add(file, start, end, text) {
    if (!this.edits.has(file)) this.edits.set(file, [])
    this.edits.get(file).push({ start, end, text })
  }
  code(program, node, start, end, text) {
    const unit = program.unitOf(node)
    this.add(unit.file, unit.offset + start, unit.offset + end, codeEdit(unit.code.slice(start, end), text))
  }
  note(program, node, change) {
    const { file, line } = describe(program, node)
    this.log.push({ file, line, change })
  }
}

// Offset just past the opening parenthesis of a call, skipping comments.
function argumentsStart(code, from) {
  for (let at = from; at < code.length; at++) {
    if (code.startsWith('/*', at)) at = code.indexOf('*/', at) + 1
    else if (code.startsWith('//', at)) at = code.indexOf('\n', at)
    else if (code[at] === '(') return at + 1
  }
}

/** Rewrite receiver.render(...) as OpenVRPort.method(receiver, ...), evaluating each part once. */
function wrapCall(changes, program, call, method) {
  const { code } = program.unitOf(call), receiver = call.callee.object
  const open = argumentsStart(code, call.callee.end)
  const name = method + (call.callee.optional ? 'If' : '')
  changes.code(program, call, call.start, receiver.start, 'globalThis.OpenVRPort.' + name + '(')
  changes.code(program, call, receiver.end, open, call.arguments.length ? ', ' : '')
}

function editGame(changes, plan, { mode, unitsPerMeter }) {
  const { program, targets, composers, references } = plan
  const loop = simpleLoop(plan)
  const [target] = targets
  const certain = target && (plan.bound || ['renderer', 'scene', 'camera'].every(role => program.kinds(target[role]).size))
  const point = certain && !plan.scenes && definitionPoint(program, target)

  if (point) {
    const text = role => role + ': ' + program.text(target[role])
    const settings = [text('renderer'), text('scene'), text('camera'), 'mode: ' + JSON.stringify(mode), 'unitsPerMeter: ' + unitsPerMeter]
    changes.code(program, point.node, point.offset, point.offset,
      ';globalThis.OpenVRAdapter.attachOpenVR({ ' + settings.join(', ') + ' });')
    changes.note(program, point.node, 'Attached OpenVR after the renderer, scene and camera are created')
  } else {
    for (const [method, sites] of [['render', targets], ['compose', targets.length ? [] : composers]]) {
      for (const { call } of sites) {
        wrapCall(changes, program, call, method)
        changes.note(program, call, 'Attached OpenVR at the first frame')
      }
    }
  }

  if (loop) {
    changes.code(program, loop.request, loop.request.start, loop.request.end, '')
    for (const call of loop.starts) changes.code(program, call, call.start, call.end, loop.renderer + '.setAnimationLoop(' + loop.callback + ')')
    changes.note(program, loop.request, 'Converted the requestAnimationFrame loop to renderer.setAnimationLoop')
  }
  // The adapter moves window frames into the headset, except through a copy of the
  // function that was saved before it attached. Look that up at call time instead.
  for (const { node, name } of references) {
    const shorthand = node.parent.type === 'Property' && node.parent.shorthand
    changes.code(program, node, node.start, node.end, (shorthand ? name + ': ' : '') + '((...args) => window.' + name + '(...args))')
    changes.note(program, node, 'Looks up ' + name + ' when it is called')
  }
  return { needsRuntime: !point, attach: point ? 'definition' : 'render', loop: loop ? 'converted' : plan.loops.length ? 'setAnimationLoop' : 'requestAnimationFrame' }
}

// Root-relative URLs break as soon as a game is served from a folder. Only
// addresses that match files in this game are changed.
function relativePaths(changes, files, page, program) {
  const names = Object.keys(files)
  const exists = path => path && !isPage(path) && (path.endsWith('/') ? names.some(name => name.startsWith(path)) : Object.hasOwn(files, path))
  const local = url => /^\/[^/]/.test(url) && exists(resolveURL(url, '').path)
  const up = directory => '../'.repeat(directory.split('/').length - 1) || './'
  let count = 0

  for (const tag of page.tags) {
    if (tag.name === 'base') continue
    for (const name of ['src', 'href', 'poster']) {
      const value = attr(tag, name)
      if (value === undefined || !local(value)) continue
      const { start, end } = tag.attrs[name]
      changes.add(page.page, start, end, name + '=' + quote(up(page.directory) + value.slice(1)))
      count++
    }
    if (tag.name === 'script' && attr(tag, 'type')?.trim().toLowerCase() === 'importmap') {
      for (const match of page.html.slice(...tag.body).matchAll(/:\s*"(\/[^"\\]+)"/g)) {
        if (!local(match[1])) continue
        const at = tag.body[0] + match.index + match[0].length - match[1].length - 1
        changes.add(page.page, at, at + 1, up(page.directory))
        count++
      }
    }
  }
  for (const node of program.strings) {
    const start = node.type === 'Literal' ? node.value : node.quasis[0].value.cooked
    if (!start || start.length > 1000 || !/^\/[^/]/.test(start)) continue
    if (node.type === 'TemplateLiteral' && node.expressions.length ? !exists(start.slice(1, start.lastIndexOf('/') + 1)) : !local(start)) continue
    const unit = program.unitOf(node), { parent } = node
    let moduleRelative = /^(Import|Export)/.test(parent.type)
    if (parent.type === 'NewExpression' && parent.callee.name === 'URL' && parent.arguments[1]) {
      if (!program.text(parent.arguments[1]).includes('import.meta')) continue
      moduleRelative = true
    }
    if (unit.code[node.start + 1] !== '/') continue
    const from = moduleRelative && !unit.inline ? directoryOf(unit.file) : page.directory
    changes.add(unit.file, unit.offset + node.start + 1, unit.offset + node.start + 2, up(from))
    count++
  }
  for (const name of names.filter(name => /\.css$/i.test(name))) {
    let text
    try { text = readText(files, name) } catch { continue }
    for (const match of text.matchAll(/(?:url\(\s*|@import\s+)["']?(\/[^"')\s]+)/gi)) {
      if (!local(match[1])) continue
      const at = match.index + match[0].length - match[1].length
      changes.add(name, at, at + 1, up(directoryOf(name)))
      count++
    }
  }
  return count
}

function editPage(changes, files, page, needsRuntime) {
  const script = page.tags.find(tag => tag.name === 'script')
  const load = name => '<script src=' + quote(relativeURL(name, page.directory)) + '></script>'
  changes.add(page.page, script.start, script.start, pageEdit(load(ADAPTER) + (needsRuntime ? load(RUNTIME) : '')))
  changes.log.push({ file: page.page, line: page.html.slice(0, script.start).split('\n').length, change: 'Loads the OpenVR adapter' })

  // A page may leave out <head>. Hosts that add a <base> need a real one.
  if (!page.tags.some(tag => tag.name === 'head')) {
    const root = page.tags.find(tag => tag.name === 'html')
    const doctype = /^\uFEFF?(?:\s|<!--(?:(?!-->)[^])*-->)*<!doctype[^>]*>/i.exec(page.html)
    const at = root?.end ?? doctype?.[0].length ?? 0
    changes.add(page.page, at, at, '<head>')
  }
  // A base that only names the page's own folder is redundant.
  const { baseTag } = page
  if (baseTag && page.directory === directoryOf(page.page) && !attr(baseTag, 'target')) changes.add(page.page, baseTag.start, baseTag.end, '')

  // Checksums of files that changed would stop the browser from running them.
  for (const tag of page.tags) {
    if (attr(tag, 'integrity') === undefined) continue
    const url = attr(tag, 'src') ?? attr(tag, 'href')
    const { path } = url === undefined ? {} : resolveURL(url, page.directory)
    if (path && changes.edits.has(path)) changes.add(page.page, tag.attrs.integrity.start, tag.attrs.integrity.end, '')
  }
  const policy = page.tags.find(tag => tag.name === 'meta' && /^content-security-policy$/i.test(attr(tag, 'http-equiv') ?? ''))
  const rules = policy && attr(policy, 'content')
  const scripts = rules && (/(?:^|;)\s*script-src\s([^;]*)/i.exec(rules) ?? /(?:^|;)\s*default-src\s([^;]*)/i.exec(rules))?.[1]
  if (scripts && (!/'self'|\*/.test(scripts) || (/'(sha\d+|nonce)-/.test(scripts) && page.units.some(unit => unit.inline)))) {
    throw new PortError('content-policy', page.page + ' has a Content-Security-Policy that blocks added scripts. Allow \'self\' in script-src and remove script hashes.', { file: page.page })
  }
}

function advice(page) {
  const warnings = [], code = page.units.map(unit => unit.code).join('\n')
  if (/\b(VR|XR|AR)Button\b/.test(code) || /\.xr\.enabled\s*=\s*(true|!0)/.test(code)) warnings.push('The game already has WebXR code. OpenVR steps aside if the game turns on its own VR mode.')
  if (page.tags.some(tag => /^(button|input|select|dialog|progress)$/.test(tag.name))) warnings.push('Text drawn with HTML is not shown in the headset. The VR menu lists the buttons on the page.')
  const hosts = new Set(page.remotes.map(url => /^(?:https?:)?\/\/([^/?#]+)/i.exec(url)?.[1]).filter(Boolean))
  if (hosts.size) warnings.push('The game still loads scripts from ' + [...hosts].slice(0, 4).join(', ') + ' and needs an internet connection.')
  if (/\bnew\s+WebSocket\b/.test(code)) warnings.push('The game connects to a multiplayer or live server. It must be reachable from wherever you host the port.')
  if (/serviceWorker\s*\.\s*register/.test(code)) warnings.push('The game installs a service worker, which can keep showing an older copy. Publish the port at a new address.')
  return warnings
}

/**
 * Convert a static Three.js game into a standalone WebXR ZIP.
 * @param {Uint8Array} zipBytes
 * @param {{ adapter: Uint8Array, mode?: 'first-person' | 'third-person', unitsPerMeter?: number,
 *   bindings?: { file: string, renderer: string, scene: string, camera: string } }} options
 */
export async function convertGame(zipBytes, { adapter, mode = 'first-person', unitsPerMeter = 1, bindings } = {}) {
  if (!(adapter instanceof Uint8Array) || !adapter.length) throw new TypeError('Expected the OpenVR adapter bundle as a Uint8Array')
  if (!['first-person', 'third-person'].includes(mode)) throw new PortError('invalid-options', 'Expected the mode first-person or third-person')
  if (!Number.isFinite(unitsPerMeter) || unitsPerMeter < 0.001 || unitsPerMeter > 10_000) {
    throw new PortError('invalid-options', 'Expected units per metre between 0.001 and 10,000')
  }
  const names = bindings === undefined || bindings === null ? undefined : checkBindings(bindings)

  return guard(() => {
    const project = loadProject(zipBytes)
    const { page, plan } = analyze(project.files, names)
    const changes = new Changes()
    const { needsRuntime, attach, loop } = editGame(changes, plan, { mode, unitsPerMeter })
    const moved = relativePaths(changes, project.files, page, plan.program)
    editPage(changes, project.files, page, needsRuntime)

    const files = { ...project.files }
    for (const [file, edits] of changes.edits) files[file] = encode(applyEdits(readText(files, file), edits))
    files[ADAPTER] = adapter.slice()
    if (needsRuntime) files[RUNTIME] = encode(portRuntime({ mode, unitsPerMeter }))

    const [target] = plan.targets
    const role = name => target && describe(plan.program, target[name])
    return {
      bytes: writeArchive(files),
      files,
      report: {
        title: project.title, entry: 'index.html', mode, unitsPerMeter, page: page.page, adapter: ADAPTER,
        three: plan.revision, renderer: role('renderer'), scene: role('scene'), camera: role('camera'),
        attach, loop, changes: changes.log,
        requiresRemoteScripts: page.remotes.some(url => /^(?:https?:)?\/\//i.test(url)),
        warnings: [...project.warnings, ...page.warnings, ...plan.warnings, ...advice(page),
          ...(moved ? [moved + ' root-relative address' + (moved > 1 ? 'es were' : ' was') + ' made relative so the game runs from any folder.'] : [])],
      },
    }
  })
}
