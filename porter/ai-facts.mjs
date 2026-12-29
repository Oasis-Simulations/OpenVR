import { hasChoice, isGamePath, isIdentifier, limits, reserved, roles, strongUses, uses, validateFacts } from './ai-schema.mjs'

// A small reader for scope and naming. It never runs a game. String contents
// are read only to match an import to another file in the same archive.
const maxSource = 8_000_000, maxTokens = 1_500_000
const library = /(?:^|\/)(?:node_modules|jsm)\/|(?:^|\/)three(?:[._-](?:module|core|webgpu|tsl|min|global))*\.[cm]?js$/i
const wordStart = /[A-Za-z_$#\u0080-￿]/
const word = /[A-Za-z_$#\u0080-￿][\w$\u0080-￿]*/y
const number = /0[xXbBoO][\da-fA-F_]+n?|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d+)?n?/y
const punctuation = /=>|\.\.\.|\?\.(?!\d)|[=!]==?|(?:\*\*|<<|>>>?|&&|\|\||\?\?|[-+*\/%&|^<>])=|\+\+|--|\*\*|&&|\|\||\?\?|<<|>>>?|[\s\S]/y
const beforeExpression = new Set('return typeof case in of delete void throw new else do instanceof yield await'.split(' '))
const control = new Set(['if', 'while', 'for', 'with', 'switch', 'catch'])
// Three.js sets these on its instances. Property names survive minification when class names don't.
const markers = new Map(['WebGLRenderer', 'WebGPURenderer', 'Scene', 'PerspectiveCamera', 'OrthographicCamera', 'ArrayCamera', 'Camera']
  .map(name => ['is' + name, name]))
const closing = { '(': ')', '[': ']', '{': '}' }

// Token types: w word, p punctuation, s string, n number, r regular expression, t template.
function tokenize(source, budget) {
  const type = [], value = [], newline = [], parens = [], braces = [], templates = []
  let at = source.startsWith('#!') ? source.indexOf('\n') : 0, fresh = true, closedExpression = false
  if (at < 0) at = source.length
  function push(kind, text) {
    if (type.length >= budget) throw new RangeError('This game has too much code to describe.')
    type.push(kind)
    value.push(text)
    newline.push(fresh)
    fresh = false
  }
  function template() {
    while (at < source.length) {
      const c = source[at++]
      if (c === '\\') at++
      else if (c === '`') return
      else if (c === '$' && source[at] === '{') {
        at++
        templates.push(braces.length)
        push('p', '(')
        return
      }
    }
  }
  while (at < source.length) {
    const c = source[at]
    if (c === '\n' || c === '\r' || c === ' ' || c === ' ') { fresh = true; at++; continue }
    if (/\s/.test(c)) { at++; continue }
    if (c === '/' && source[at + 1] === '/') {
      while (at < source.length && source[at] !== '\n' && source[at] !== '\r') at++
      continue
    }
    if (c === '/' && source[at + 1] === '*') {
      const end = source.indexOf('*/', at + 2)
      const stop = end < 0 ? source.length : end + 2
      if (source.slice(at, stop).includes('\n')) fresh = true
      at = stop
      continue
    }
    if (wordStart.test(c)) {
      word.lastIndex = at
      const [text] = word.exec(source)
      at += text.length
      push('w', text)
      continue
    }
    if (/\d/.test(c) || c === '.' && /\d/.test(source[at + 1] ?? '')) {
      number.lastIndex = at
      at += number.exec(source)[0].length
      push('n', '')
      continue
    }
    if (c === '"' || c === "'") {
      const start = ++at
      while (at < source.length && source[at] !== c && source[at] !== '\n') at += source[at] === '\\' ? 2 : 1
      push('s', at - start < 400 ? source.slice(start, at) : '')
      at++
      continue
    }
    if (c === '`') { at++; push('t', ''); template(); continue }
    if (c === '/') {
      const last = type.length - 1, before = value[last]
      const expression = last < 0 ||
        type[last] === 'w' && beforeExpression.has(before) && value[last - 1] !== '.' ||
        type[last] === 'p' && (before === ')' || before === '}' ? closedExpression : before !== ']' && before !== '++' && before !== '--')
      if (expression) {
        let end = at + 1, group = false
        while (end < source.length && source[end] !== '\n' && (group || source[end] !== '/')) {
          if (source[end] === '\\') end++
          else if (source[end] === '[') group = true
          else if (source[end] === ']') group = false
          end++
        }
        if (source[end] === '/') {
          at = end + 1
          while (/[a-z]/.test(source[at] ?? '')) at++
          push('r', '')
          continue
        }
      }
    }
    if (c === '}' && templates.at(-1) === braces.length) {
      at++
      templates.pop()
      push('p', ')')
      closedExpression = false
      template()
      continue
    }
    punctuation.lastIndex = at
    const [text] = punctuation.exec(source)
    const last = type.length - 1
    // Remember whether a closing bracket ends a statement, where a slash starts a regular expression.
    if (text === '(') parens.push(type[last] === 'w' && control.has(value[last]) && value[last - 1] !== '.')
    else if (text === ')') closedExpression = parens.pop() ?? false
    else if (text === '{') braces.push(last < 0 || type[last] === 'w' ? !beforeExpression.has(value[last]) || value[last] === 'else' || value[last] === 'do'
      : type[last] === 'p' && [')', ';', '{', '}', '=>'].includes(value[last]))
    else if (text === '}') closedExpression = braces.pop() ?? true
    at += text.length
    push('p', text)
  }
  const match = new Array(type.length), open = []
  for (let i = 0; i < type.length; i++) {
    if (type[i] !== 'p') continue
    if (closing[value[i]]) open.push(i)
    else if (open.length && value[i] === closing[value[open.at(-1)]]) match[open.pop()] = i
  }
  for (const i of open) match[i] = type.length
  return { type, value, newline, match }
}

function analyze(source, budget) {
  const { type, value, newline, match } = tokenize(source, budget)
  const size = type.length
  const punct = (i, text) => type[i] === 'p' && value[i] === text
  const member = i => punct(i - 1, '.') || punct(i - 1, '?.')
  const name = i => type[i] === 'w' && !reserved.has(value[i])
  const scopes = [{ parent: -1, kind: 'script', end: Infinity, depth: 0, names: new Map() }]
  const imports = [], exports = new Map(), classes = new Map(), marked = new Map(), assigned = [], used = [], calls = []
  const braceKind = new Map(), classNames = new Map()
  let current = 0, onObjects = false

  function open(kind, end) {
    scopes.push({ parent: current, kind, end, className: '', depth: scopes[current].depth + (kind === 'function' ? 1 : 0), names: new Map() })
    current = scopes.length - 1
  }
  function declare(text, kind, scope = current) {
    const { names } = scopes[scope]
    if (!names.has(text)) names.set(text, { name: text, scope, declared: kind, made: 'unknown', uses: new Set(), called: 0 })
  }
  // The end of an expression, including one ended by a line break.
  function expressionEnd(i) {
    for (let k = i; k < size; k++) {
      if (k > i && newline[k] && type[k] === 'w' && !['in', 'of', 'instanceof'].includes(value[k]) &&
          (type[k - 1] === 'w' ? !beforeExpression.has(value[k - 1]) || member(k - 1)
            : type[k - 1] !== 'p' || [')', ']', '}', '++', '--'].includes(value[k - 1]))) return k
      if (type[k] !== 'p') continue
      if (closing[value[k]]) k = match[k]
      else if ([')', ']', '}', ',', ';'].includes(value[k])) return k
    }
    return size
  }
  function bodyEnd(i) {
    if (!punct(i, '{')) return expressionEnd(i)
    braceKind.set(i, null)
    return match[i]
  }
  function pattern(from, to, kind, scope) {
    for (let k = from; k < to; k++) {
      if (!name(k) || member(k) || punct(k + 1, ':')) continue
      if (k === from || type[k - 1] === 'p' && ['{', '[', ',', ':', '...', '('].includes(value[k - 1])) declare(value[k], kind, scope)
    }
  }
  function args(i) {
    const found = []
    for (let k = i + 1; k < match[i] && found.length < 4;) {
      let end = k
      while (end < match[i] && !punct(end, ',')) end = (type[end] === 'p' && closing[value[end]] ? match[end] : end) + 1
      found.push(end === k + 1 && name(k) ? value[k] : null)
      k = end + 1
    }
    return found
  }
  // `new THREE.Scene()` gives Scene.
  function constructed(i) {
    let k = i + 1
    while (type[k] === 'w' && punct(k + 1, '.')) k += 2
    return type[k] === 'w' ? { name: value[k], at: k + 1 } : null
  }
  function initial(i) {
    if (type[i] === 'w' && value[i] === 'await') i++
    if (type[i] !== 'w') return 'other'
    if (value[i] === 'new') return { name: constructed(i)?.name }
    while (punct(i + 1, '.') || punct(i + 1, '?.')) i += 2
    return punct(i + 1, '(') ? 'call' : 'other'
  }
  function call(kind, [renderer = null, scene = null, camera = null]) {
    if (kind === 'render' && !(renderer && scene && camera)) onObjects = true
    if (renderer || scene || camera) calls.push({ kind, scope: current, renderer, scene, camera })
  }

  for (let i = 0; i < size; i++) {
    while (scopes[current].end <= i) current = scopes[current].parent
    const text = value[i]
    if (type[i] === 'p') {
      if (text === '(') {
        const after = match[i] + 1
        const keyword = type[i - 1] === 'w' && control.has(value[i - 1]) && !member(i - 1) ? value[i - 1] : ''
        if (keyword === 'for') open('block', Math.max(match[i], bodyEnd(after)))
        else if (keyword === 'catch' || !keyword && (punct(after, '=>') || punct(after, '{'))) {
          open(keyword ? 'block' : 'function', bodyEnd(punct(after, '=>') ? after + 1 : after))
          pattern(i + 1, match[i], 'param', current)
        }
      } else if (text === '{') {
        const kind = braceKind.has(i) ? braceKind.get(i) : 'block'
        if (kind) open(kind, match[i])
        if (classNames.has(i)) scopes[current].className = classNames.get(i)
      }
      continue
    }
    if (type[i] !== 'w') continue
    if (member(i)) {
      if ((text === 'render' || text === 'renderAsync') && punct(i + 1, '(')) {
        const found = args(i + 1)
        const own = name(i - 2) && !member(i - 2) ? value[i - 2] : null
        if (found.length > 1) call('render', [own, found[0], found[1]])
      } else if (markers.has(text) && value[i - 2] === 'this' && punct(i + 1, '=')) {
        let scope = current
        while (scope > 0 && scopes[scope].kind !== 'class') scope = scopes[scope].parent
        if (scopes[scope].className) marked.set(scopes[scope].className, markers.get(text))
      }
      continue
    }
    if (text === 'const' || text === 'let' || text === 'var') {
      let scope = current
      if (text === 'var') while (scopes[scope].kind !== 'function' && scopes[scope].kind !== 'script') scope = scopes[scope].parent
      for (let k = i + 1; k < size;) {
        if (name(k)) declare(value[k++], text, scope)
        else if (punct(k, '{') || punct(k, '[')) {
          pattern(k, match[k], 'pattern', scope)
          k = match[k] + 1
        } else break
        if (punct(k, '=')) k = expressionEnd(k + 1)
        if (!punct(k, ',')) break
        k++
      }
    } else if (text === 'function') {
      const k = punct(i + 1, '*') ? i + 2 : i + 1
      if (name(k)) declare(value[k], 'function')
    } else if (text === 'class') {
      let k = i + 1
      const own = name(k) && value[k] !== 'extends' ? value[k] : ''
      while (k < size && !punct(k, '{')) k = (type[k] === 'p' && closing[value[k]] ? match[k] : k) + 1
      braceKind.set(k, 'class')
      if (own) declare(own, 'class')
      // Bundlers often write `X = class extends Y {`.
      const known = own || (punct(i - 1, '=') && name(i - 2) ? value[i - 2] : '')
      classNames.set(k, known)
      if (known && type[k - 1] === 'w' && k - 1 > i + (own ? 1 : 0)) classes.set(known, value[k - 1])
    } else if (text === 'import' && !punct(i + 1, '(') && !punct(i + 1, '.')) {
      const first = imports.length
      for (let k = i + 1; k < size && k < i + 3000; k++) {
        if (type[k] === 's') {
          for (const item of imports.slice(first)) item.from = value[k]
          i = k
          break
        }
        if (type[k] !== 'w' || value[k] === 'as' || value[k] === 'from') continue
        const alias = value[k + 1] === 'as' && type[k + 1] === 'w' && type[k + 2] === 'w'
        const local = alias ? value[k + 2] : value[k]
        if (alias) k += 2
        if (reserved.has(local)) continue
        const inner = punct(k + 1, ',') || punct(k + 1, '}')
        imports.push({ local, imported: alias ? value[k - 2] : inner && !(k === i + 1) ? local : 'default', from: '' })
        declare(local, 'import', 0)
      }
    } else if (text === 'export' && punct(i + 1, '{')) {
      for (let k = i + 2; k < match[i + 1]; k++) {
        if (type[k] !== 'w') continue
        const alias = value[k + 1] === 'as' && type[k + 1] === 'w' && type[k + 2] === 'w'
        exports.set(alias ? value[k + 2] : value[k], value[k])
        if (alias) k += 2
      }
    } else if (text === 'new') {
      const made = constructed(i)
      if (made && punct(made.at, '(')) {
        const found = args(made.at)
        if (made.name === 'RenderPass') call('pass', [null, found[0], found[1]])
        else if (made.name === 'EffectComposer') call('composer', [found[0]])
        else if (made.name.endsWith('Controls')) call('controls', [null, null, found[0]])
      }
    } else if (!reserved.has(text)) {
      if (punct(i + 1, '=>')) {
        open('function', bodyEnd(i + 2))
        declare(text, 'param')
      } else if (punct(i + 1, '=') && scopes[current].kind !== 'class') assigned.push([text, current, initial(i + 2)])
      else if ((punct(i + 1, '.') || punct(i + 1, '?.')) && uses.has(value[i + 2])) used.push([text, current, value[i + 2]])
      else if (text === 'pass' && punct(i + 1, '(')) {
        const found = args(i + 1)
        if (found.length > 1) call('pass', [null, found[0], found[1]])
      }
    }
  }

  // Resolve after the whole file so declarations can follow their uses.
  function resolve(text, scope) {
    for (let at = scope; at !== -1; at = scopes[at].parent) {
      const found = scopes[at].names.get(text)
      if (found) return found
    }
  }
  for (const item of calls) for (const part of ['renderer', 'scene', 'camera']) {
    if (!item[part]) continue
    if (!resolve(item[part], item.scope)) declare(item[part], 'global', 0)
    item[part] = resolve(item[part], item.scope)
    item[part].called++
  }
  const aliases = new Map(imports.map(item => [item.local, item.imported]))
  return {
    scopes, imports, exports, calls, onObjects, classes, marked, size,
    finish(known, identified) {
      const className = text => {
        for (let i = 0; i < 6 && text; i++) {
          if (marked.has(text)) return marked.get(text)
          if (Object.hasOwn(roles, text)) return text
          if (aliases.has(text) && identified.has(aliases.get(text))) return identified.get(aliases.get(text))
          text = aliases.get(text) !== text && aliases.has(text) ? aliases.get(text) : classes.get(text) ?? known.get(text)
        }
        return 'other'
      }
      for (const [text, scope, start] of assigned) {
        const made = typeof start === 'string' ? start : className(start.name)
        if (!resolve(text, scope) && Object.hasOwn(roles, made)) declare(text, 'global', 0)
        const found = resolve(text, scope)
        if (found && !Object.hasOwn(roles, found.made)) found.made = made
      }
      for (const [text, scope, use] of used) resolve(text, scope)?.uses.add(use)
    },
  }
}

// Inline scripts share one scope when they are classic scripts. Each module has its own.
function htmlScripts(html) {
  const classic = [], modules = []
  for (const [, attributes, body] of html.replace(/<!--[\s\S]*?(?:-->|$)/g, '').matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (/(?:^|\s)src\s*=/i.test(attributes)) continue
    const kind = /(?:^|\s)type\s*=\s*["']?([^\s"'>]*)/i.exec(attributes)?.[1].toLowerCase() ?? ''
    if (kind === 'module') modules.push(body)
    else if (!kind || /^(?:text|application)\/(?:x-)?(?:java|ecma)script$/.test(kind)) classic.push(body)
  }
  return classic.length ? [classic.join('\n;\n'), ...modules] : modules
}

function importedPath(from, spec) {
  if (!/^\.{0,2}\//.test(spec)) return ''
  try { return decodeURIComponent(new URL(spec, 'http://game/' + from).pathname.slice(1)) } catch { return '' }
}

/** Describe likely Three.js variables in an archive's own scripts, without source text. */
export function describeGame(files) {
  const scripts = []
  let budget = maxTokens
  for (const [path, bytes] of Object.entries(files)) {
    if (!isGamePath(path) || library.test(path) || !(bytes instanceof Uint8Array) || bytes.length > maxSource) continue
    const text = new TextDecoder().decode(bytes)
    for (const source of /\.html?$/i.test(path) ? htmlScripts(text) : [text]) {
      const script = analyze(source, budget)
      budget -= script.size
      scripts.push({ path, ...script })
    }
  }
  const known = new Map(scripts.flatMap(script => [...script.classes]))
  // A bundle may export a shortened class under its real name or another short one.
  const identified = new Map(scripts.flatMap(script => [...script.exports].flatMap(([outside, inside]) =>
    script.marked.has(inside) ? [[outside, script.marked.get(inside)]] : [])))
  for (const script of scripts) script.finish(known, identified)

  // Carry what is known about a shared variable to the file that uses it.
  for (const script of scripts) {
    for (const item of script.scopes[0].names.values()) {
      const source = item.declared === 'import' && script.imports.find(({ local }) => local === item.name)
      const path = source && importedPath(script.path, source.from)
      for (const other of scripts) {
        if (other === script || !(path ? other.path === path : item.declared === 'global')) continue
        const original = other.scopes[0].names.get(path ? other.exports.get(source.imported) ?? source.imported : item.name)
        if (!original || original.declared === 'global') continue
        if (!Object.hasOwn(roles, item.made) && original.made !== 'unknown') item.made = original.made
        for (const use of original.uses) item.uses.add(use)
      }
    }
  }

  const ranked = [], calls = []
  for (const script of scripts) {
    const usable = item => !item || isIdentifier(item.name) && !['function', 'class'].includes(item.declared)
    for (const item of script.calls) {
      const found = [item.renderer, item.scene, item.camera]
      if (!found.every(usable)) continue
      const score = found.reduce((sum, part) => sum + (part ? 4 + (Object.hasOwn(roles, part.made) ? 3 : 0) : 0), 0) -
        3 * script.scopes[item.scope].depth
      calls.push({ script, item, found: found.filter(Boolean), score })
    }
    for (const scope of script.scopes) for (const item of scope.names.values()) {
      const role = Object.hasOwn(roles, item.made), strong = [...item.uses].filter(use => strongUses.has(use)).length
      if (!usable(item) || !(item.called || role || strong)) continue
      ranked.push({ script, item, score: (role ? 6 : 0) + 2 * strong + Math.min(item.called, 3) - 3 * scope.depth })
    }
  }
  const top = (a, b) => b.score - a.score
  calls.sort(top)
  ranked.sort(top)

  const paths = new Set(), chosen = new Set(), needed = new Map(), kept = []
  function keep(script, items, scope) {
    const fresh = items.filter(item => !chosen.has(item))
    const places = needed.get(script) ?? new Set([0])
    const added = new Set([...items.map(item => item.scope), ...scope === undefined ? [] : [scope]].filter(id => !places.has(id)))
    let total = added.size + (needed.has(script) ? 0 : 1)
    for (const set of needed.values()) total += set.size
    if (chosen.size + fresh.length > limits.variables || total > limits.scopes ||
        !paths.has(script.path) && paths.size >= limits.files) return false
    paths.add(script.path)
    for (const item of fresh) chosen.add(item)
    for (const id of added) places.add(id)
    needed.set(script, places)
    return true
  }
  for (const item of calls) if (kept.length < limits.calls && keep(item.script, item.found, item.item.scope)) kept.push(item)
  for (const item of ranked) keep(item.script, [item.item])

  const facts = { version: 1, consent: true, files: [...paths], scopes: [], variables: [], calls: [] }
  const ids = new Map()
  const scopeIds = new Map()
  for (const [script, places] of needed) {
    const map = new Map()
    for (const id of [...places].sort((a, b) => a - b)) {
      let parent = script.scopes[id].parent
      while (parent !== -1 && !map.has(parent)) parent = script.scopes[parent].parent
      map.set(id, facts.scopes.length)
      facts.scopes.push({ file: facts.files.indexOf(script.path), parent: map.get(parent) ?? -1, kind: script.scopes[id].kind })
    }
    scopeIds.set(script, map)
    for (const id of places) for (const item of script.scopes[id].names.values()) {
      if (!chosen.has(item)) continue
      ids.set(item, facts.variables.length)
      const evidence = [...item.uses].sort((a, b) => strongUses.has(b) - strongUses.has(a) || (a < b ? -1 : 1))
      facts.variables.push({ name: item.name, scope: map.get(id), declared: item.declared, made: item.made, uses: evidence.slice(0, limits.uses) })
    }
  }
  const seen = new Set()
  for (const { script, item } of kept) {
    const row = { kind: item.kind, scope: scopeIds.get(script).get(item.scope) }
    for (const part of ['renderer', 'scene', 'camera']) row[part] = item[part] ? ids.get(item[part]) : -1
    const key = JSON.stringify(row)
    if (!seen.has(key)) facts.calls.push(row)
    seen.add(key)
  }
  if (facts.variables.length < 3 || !hasChoice(facts)) {
    throw new Error(scripts.some(script => script.onObjects)
      ? 'This game keeps its renderer, scene or camera inside objects such as this.scene, so AI repair can’t connect them. Expose all three as variables in one file and try again.'
      : 'AI repair couldn’t find Three.js renderer, scene and camera variables that one file can use. Check that the zip contains the built game.')
  }
  return validateFacts(facts)
}
