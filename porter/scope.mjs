// Lexical scopes and a small static evaluator. It answers one kind of question,
// "which Three.js object can this expression be?", without running any code.

const known = {
  WebGLRenderer: 'renderer', WebGL1Renderer: 'renderer', WebGPURenderer: 'webgpu',
  Scene: 'scene', PerspectiveCamera: 'perspective', OrthographicCamera: 'orthographic',
  EffectComposer: 'composer', RenderPass: 'renderpass',
}
const isKnown = name => Object.hasOwn(known, name)

// Bundlers rename classes but keep these assignments, which Three.js relies on. Code is
// untrusted, so each pattern must run in linear time.
const markers = [
  ['renderer', /\.isWebGLRenderer\s*=\s*(?:!0|true)|THREE\.WebGLRenderer: /],
  ['webgpu', /\.isWebGPURenderer\s*=\s*(?:!0|true)/],
  ['scene', /\bthis\.isScene\s*=\s*(?:!0|true)|\bthis\.type\s*=\s*["']Scene["']/],
  ['perspective', /\bthis\.isPerspectiveCamera\s*=\s*(?:!0|true)|\bthis\.type\s*=\s*["']PerspectiveCamera["']/],
  ['orthographic', /\bthis\.isOrthographicCamera\s*=\s*(?:!0|true)|\bthis\.type\s*=\s*["']OrthographicCamera["']/],
  ['composer', /\bthis\.writeBuffer\b/, /\bthis\.passes\s*=\s*\[\]/],
  ['renderpass', /\bthis\.clearDepth\b/, /\bthis\.overrideMaterial\b/],
]

export const isFunction = node => /^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(node.type)
const isClass = node => node.type === 'ClassDeclaration' || node.type === 'ClassExpression'
const makesScope = node => isFunction(node) || isClass(node) || node.type === 'Program' || node.type === 'StaticBlock' ||
  /^(For(In|Of)?Statement|SwitchStatement|CatchClause)$/.test(node.type) ||
  (node.type === 'BlockStatement' && !(node.parent && isFunction(node.parent)))

/** Visit nodes in source order without recursion, setting node.parent on the way. */
export function walk(root, visit) {
  const stack = [root]
  while (stack.length) {
    const node = stack.pop()
    if (visit(node) === false) continue
    const children = []
    for (const key in node) {
      if (key === 'parent' || key === 'scope') continue
      const child = node[key]
      if (Array.isArray(child)) { for (const item of child) if (item?.type) children.push(item) }
      else if (child && typeof child.type === 'string') children.push(child)
    }
    for (let i = children.length - 1; i >= 0; i--) {
      children[i].parent = node
      stack.push(children[i])
    }
  }
}

export const enclosing = (node, test) => {
  for (let at = node.parent; at; at = at.parent) if (test(at)) return at
}
export const functionOf = node => enclosing(node, isFunction)
/** The class that `this` refers to, looking through arrow functions. */
export function classOf(node) {
  let at = node
  while (at) {
    if (at.type === 'PropertyDefinition' || at.type === 'StaticBlock') return enclosing(at, isClass)
    if (isFunction(at) && at.type !== 'ArrowFunctionExpression') {
      return at.parent?.type === 'MethodDefinition' ? enclosing(at, isClass) : undefined
    }
    at = at.parent
  }
}

/** The static property name of a member, property or class element. */
export function keyOf(node) {
  const key = node.type === 'MemberExpression' ? node.property : node.key
  if (!key) return
  if (key.type === 'PrivateIdentifier') return '#' + key.name
  if (!node.computed && key.type === 'Identifier') return key.name
  return typeof key.value === 'string' ? key.value : undefined
}

function isReference(node) {
  const { parent } = node
  if (!parent) return false
  switch (parent.type) {
    case 'MemberExpression': return parent.object === node || parent.computed
    case 'Property': return parent.value === node || parent.computed
    case 'MethodDefinition': case 'PropertyDefinition': return parent.value === node || parent.computed
    case 'ImportSpecifier': case 'ImportDefaultSpecifier': case 'ImportNamespaceSpecifier':
    case 'LabeledStatement': case 'BreakStatement': case 'ContinueStatement': case 'MetaProperty': return false
    case 'ExportSpecifier': return parent.local === node && !parent.parent.source
    default: return true
  }
}

const isEmpty = node => (node.type === 'Literal' && node.value === null && !node.regex) || (node.type === 'Identifier' && node.name === 'undefined')
const isGlobalObject = node => node.type === 'Identifier' && /^(window|self|globalThis)$/.test(node.name)

export class Program {
  constructor(units) {
    this.units = units
    this.global = { vars: new Map() }
    this.properties = new Map() // name -> [{ value, node, owner, getter }]
    this.calls = [] // CallExpression and NewExpression nodes
    this.imports = [] // local import bindings
    this.references = []
    this.strings = []
    this.memo = new Map()
    this.classes = new Map()
    this.results = new Map() // function -> returned expressions
    this.callsByName = new Map()
    for (const unit of units) this.index(unit)
    this.assignments()
  }

  unitOf(node) {
    while (node.parent) node = node.parent
    return node.unit
  }
  text(node) { return this.unitOf(node).code.slice(node.start, node.end) }

  scopeOf(node) {
    for (let at = node; at; at = at.parent) if (at.scope) return at.scope
    return this.global
  }
  find(name, scope) {
    for (let at = scope; at; at = at.up) if (at.vars.has(name)) return at.vars.get(name)
  }
  lookup(identifier) { return this.find(identifier.name, this.scopeOf(identifier)) }

  declare(name, kind, scope, def) {
    let binding = scope.vars.get(name)
    if (!binding) scope.vars.set(name, binding = { name, kind, scope, defs: [] })
    if (def) binding.defs.push(def)
    return binding
  }

  /** Call back for each name in a pattern with the property it is read from. */
  pattern(node, visit, from = {}) {
    if (!node) return
    if (node.type === 'Identifier') visit(node, from)
    else if (node.type === 'AssignmentPattern') this.pattern(node.left, visit, { ...from, fallback: node.right })
    else if (node.type === 'RestElement') this.pattern(node.argument, visit, { opaque: true })
    else if (node.type === 'ArrayPattern') for (const item of node.elements) this.pattern(item, visit, { opaque: true })
    else if (node.type === 'ObjectPattern') {
      for (const item of node.properties) {
        if (item.type === 'RestElement') this.pattern(item, visit)
        else this.pattern(item.value, visit, { ...from, value: from.value, key: keyOf(item), nested: from.key !== undefined || from.nested })
      }
    }
  }

  property(name, entry) {
    if (name === undefined) return
    if (!this.properties.has(name)) this.properties.set(name, [])
    this.properties.get(name).push(entry)
  }

  index(unit) {
    const { ast } = unit
    ast.unit = unit
    unit.exports = new Map()
    walk(ast, node => {
      if (makesScope(node)) {
        const up = node.parent ? this.scopeOf(node.parent) : this.global
        node.scope = node.type === 'Program' && !unit.module ? this.global : { up, vars: new Map(), node }
      }
      const scope = this.scopeOf(node)
      const outer = () => this.scopeOf(node.parent)
      if (isFunction(node)) {
        if (node.type === 'FunctionDeclaration' && node.id) this.declare(node.id.name, 'function', outer(), { value: node, node })
        else if (node.id) this.declare(node.id.name, 'function', scope, { value: node, node })
        node.params.forEach((param, index) => this.pattern(param, (id, from) =>
          this.declare(id.name, 'param', scope, { ...from, node: id, param: { fn: node, index } })))
      } else if (isClass(node)) {
        if (node.id) this.declare(node.id.name, 'class', node.type === 'ClassDeclaration' ? outer() : scope, { value: node, node })
      } else if (node.type === 'VariableDeclaration') {
        let target = scope
        if (node.kind === 'var') while (target.node && target.node.type !== 'Program' && !isFunction(target.node)) target = target.up
        for (const item of node.declarations) {
          this.pattern(item.id, (id, from) => this.declare(id.name, node.kind, target,
            item.init && !isEmpty(item.init) ? { ...from, value: item.init, node: item } : undefined), { value: item.init })
        }
      } else if (node.type === 'CatchClause') this.pattern(node.param, id => this.declare(id.name, 'catch', scope))
      else if (node.type === 'ImportDeclaration') {
        for (const item of node.specifiers) {
          const name = item.type === 'ImportNamespaceSpecifier' ? '*' : item.type === 'ImportDefaultSpecifier' ? 'default' : item.imported.name ?? item.imported.value
          const binding = this.declare(item.local.name, 'import', scope)
          binding.link = { name, target: unit.imports.get(node.source.value) }
          this.imports.push(binding)
        }
      } else if (node.type === 'CallExpression' || node.type === 'NewExpression') {
        this.calls.push(node)
        const name = node.callee.type === 'Identifier' ? node.callee.name : node.callee.type === 'MemberExpression' ? keyOf(node.callee) : undefined
        if (name !== undefined) {
          if (!this.callsByName.has(name)) this.callsByName.set(name, [])
          this.callsByName.get(name).push(node)
        }
      } else if ((node.type === 'Literal' && typeof node.value === 'string') || node.type === 'TemplateLiteral') this.strings.push(node)
      else if (node.type === 'Property' && node.parent.type === 'ObjectExpression') this.property(keyOf(node), { value: node.value, node })
      else if (node.type === 'MethodDefinition' || node.type === 'PropertyDefinition') {
        if (node.value && node.kind !== 'constructor' && node.kind !== 'set') {
          this.property(keyOf(node), { value: node.value, node, owner: enclosing(node, isClass), getter: node.kind === 'get' })
        }
      } else if (node.type === 'AssignmentExpression') {
        if (node.left.type === 'MemberExpression' && /^(=|\|\|=|\?\?=)$/.test(node.operator)) {
          this.property(keyOf(node.left), {
            value: node.right, node, owner: node.left.object.type === 'ThisExpression' ? classOf(node) : undefined,
          })
        }
      } else if (node.type === 'ExportDefaultDeclaration') unit.exports.set('default', { value: node.declaration })
      else if (node.type === 'ExportAllDeclaration') {
        const target = unit.imports.get(node.source.value)
        if (node.exported) unit.exports.set(node.exported.name ?? node.exported.value, { link: { name: '*', target } })
        else (unit.stars ??= []).push(target)
      } else if (node.type === 'ExportNamedDeclaration') {
        for (const item of node.specifiers) {
          const local = item.local.name ?? item.local.value, exported = item.exported.name ?? item.exported.value
          unit.exports.set(exported, node.source ? { link: { name: local, target: unit.imports.get(node.source.value) } } : { name: local })
        }
        if (node.declaration?.id) unit.exports.set(node.declaration.id.name, { name: node.declaration.id.name })
        for (const item of node.declaration?.declarations ?? []) this.pattern(item.id, id => unit.exports.set(id.name, { name: id.name }))
      }
      if (node.type === 'Identifier' && isReference(node)) this.references.push(node)
    })
  }

  // Plain assignments resolve only after every declaration is known.
  assignments() {
    for (const node of this.references) {
      const top = node.parent.type === 'AssignmentExpression' && node.parent.left === node ? node.parent : undefined
      if (top && /^(=|\|\|=|\?\?=)$/.test(top.operator)) {
        const binding = this.lookup(node) ?? this.declare(node.name, 'implicit', this.global)
        if (!isEmpty(top.right)) binding.defs.push({ value: top.right, node: top })
      }
    }
  }

  isGlobal(node) { return isGlobalObject(node) && !this.lookup(node) }

  /** Every use of a browser global, written bare or as a window property. */
  globalUses(name) {
    const uses = []
    for (const node of this.references) {
      let use
      if (node.name === name && !this.lookup(node)) use = node
      else if (this.isGlobal(node) && node.parent.type === 'MemberExpression' && node.parent.object === node && keyOf(node.parent) === name) use = node.parent
      if (use && !(use.parent.type === 'AssignmentExpression' && use.parent.left === use)) uses.push(use)
    }
    return uses
  }

  classKind(node) {
    if (this.classes.has(node)) return this.classes.get(node)
    this.classes.set(node, undefined) // stops inheritance cycles
    let kind
    if (node.superClass) kind = this.evaluate(node.superClass).find(value => value.type === 'class')?.kind
    if (!kind) {
      const text = this.text(node)
      kind = markers.find(([, ...tests]) => tests.every(test => test.test(text)))?.[0]
    }
    this.classes.set(node, kind)
    return kind
  }

  /** Possible values: { type: 'instance' | 'class', kind, node }, functions, modules and the Three.js namespace. */
  evaluate(node) {
    if (!node) return []
    if (this.memo.has(node)) return this.memo.get(node)
    this.memo.set(node, []) // a value that depends on itself adds nothing
    const seen = new Set()
    const values = this.compute(node).filter(value => {
      const key = value.node ?? value.type + value.kind
      return !seen.has(key) && seen.add(key)
    }).slice(0, 32)
    this.memo.set(node, values)
    return values
  }
  each(nodes) { return nodes.flatMap(node => this.evaluate(node)) }

  compute(node) {
    switch (node.type) {
      case 'Identifier': return this.identifier(node)
      case 'ThisExpression': {
        const owner = classOf(node)
        return owner ? [{ type: 'instance', kind: this.classKind(owner), node: owner }] : []
      }
      case 'MemberExpression': return this.member(node)
      case 'NewExpression':
        return this.evaluate(node.callee).filter(value => value.type === 'class' || value.type === 'function').map(value =>
          ({ type: 'instance', kind: value.type === 'class' ? value.kind : this.classKind(value.node), node }))
      case 'FunctionDeclaration': case 'FunctionExpression': case 'ArrowFunctionExpression': return [{ type: 'function', node }]
      case 'ClassDeclaration': case 'ClassExpression': return [{ type: 'class', kind: this.classKind(node), node }]
      case 'ObjectExpression': return [{ type: 'object', node }]
      case 'AssignmentExpression': return this.evaluate(node.right)
      case 'LogicalExpression': return this.each([node.left, node.right])
      case 'ConditionalExpression': return this.each([node.consequent, node.alternate])
      case 'SequenceExpression': return this.evaluate(node.expressions.at(-1))
      case 'AwaitExpression': return this.evaluate(node.argument)
      case 'ChainExpression': return this.evaluate(node.expression)
      case 'ImportExpression': return this.linked({ name: '*', target: this.unitOf(node).imports.get(node.source.value) })
      case 'CallExpression': {
        if (node.callee.type === 'MemberExpression') {
          const name = keyOf(node.callee)
          if (name === 'bind' || name === 'clone') return this.evaluate(node.callee.object)
        }
        return this.functions(node.callee).flatMap(fn => this.returns(fn))
      }
      default: return []
    }
  }

  functions(node) { return this.evaluate(node).filter(value => value.type === 'function').map(value => value.node) }

  returns(fn) {
    if (fn.body.type !== 'BlockStatement') return this.evaluate(fn.body)
    if (!this.results.has(fn)) {
      const results = []
      walk(fn.body, node => {
        if (isFunction(node) || isClass(node)) return false
        if (node.type === 'ReturnStatement' && node.argument) results.push(node.argument)
      })
      this.results.set(fn, results)
    }
    return this.each(this.results.get(fn))
  }

  identifier(node) {
    const binding = this.lookup(node)
    if (!binding) {
      if (node.name === 'THREE') return [{ type: 'three' }]
      if (isKnown(node.name)) return [{ type: 'class', kind: known[node.name] }]
      return []
    }
    return this.binding(binding)
  }

  binding(binding) {
    if (binding.link) return this.linked(binding.link)
    return binding.defs.flatMap(def => {
      if (def.opaque) return []
      const sources = def.param ? this.arguments(def.param) : [def.value]
      const found = def.key === undefined ? this.each(sources) :
        def.nested ? this.named(def.key) : this.keyed(this.each(sources), def.key)
      return def.fallback ? [...found, ...this.evaluate(def.fallback)] : found
    })
  }

  linked({ name, target }) {
    if (!target) return isKnown(name) ? [{ type: 'class', kind: known[name] }] : []
    if (target.unit) {
      if (name === '*') return [{ type: 'module', unit: target.unit, node: target.unit.ast }]
      return this.exported(target.unit, name)
    }
    if (name === '*' || name === 'default') return target.three ? [{ type: 'three' }] : []
    return isKnown(name) ? [{ type: 'class', kind: known[name] }] : []
  }

  exported(unit, name, seen = new Set()) {
    if (seen.has(unit)) return []
    seen.add(unit)
    const entry = unit.exports.get(name)
    if (entry?.link) return this.linked(entry.link)
    if (entry?.value) return this.evaluate(entry.value)
    if (entry) {
      const binding = this.find(entry.name, unit.ast.scope)
      return binding ? this.binding(binding) : []
    }
    for (const target of unit.stars ?? []) {
      const found = target?.unit ? this.exported(target.unit, name, seen) : target ? this.linked({ name, target }) : []
      if (found.length) return found
    }
    return []
  }

  member(node) {
    const name = keyOf(node)
    if (name === undefined) return []
    if (this.isGlobal(node.object)) {
      if (name === 'THREE') return [{ type: 'three' }]
      const binding = this.global.vars.get(name)
      if (binding) return this.binding(binding)
    }
    const owner = node.object.type === 'ThisExpression' ? classOf(node) : undefined
    return this.keyed(this.evaluate(node.object), name, owner)
  }

  keyed(objects, name, owner) {
    if (objects.some(value => value.type === 'three')) return isKnown(name) ? [{ type: 'class', kind: known[name] }] : []
    const module = objects.find(value => value.type === 'module')
    if (module) return this.exported(module.unit, name)
    if (isKnown(name)) return [{ type: 'class', kind: known[name] }]
    return this.named(name, owner)
  }

  /** Values ever stored under a property name, preferring the same class. */
  named(name, owner) {
    let entries = this.properties.get(name) ?? []
    const own = owner && entries.filter(entry => entry.owner === owner)
    if (own?.length) entries = own
    return entries.slice(0, 64).flatMap(entry => entry.getter ? this.returns(entry.value) : this.evaluate(entry.value))
  }

  /** Expressions passed for a parameter at every call that can be traced. */
  arguments({ fn, index }) {
    const isConstructor = fn.parent.type === 'MethodDefinition' && fn.parent.kind === 'constructor'
    const target = isConstructor ? enclosing(fn, isClass) : fn
    const names = new Set([target.id?.name])
    const { parent } = target
    if (parent.type === 'VariableDeclarator' && parent.id.type === 'Identifier') names.add(parent.id.name)
    else if (parent.type === 'AssignmentExpression') names.add(parent.left.type === 'MemberExpression' ? keyOf(parent.left) : parent.left.name)
    else if (parent.type === 'Property' || parent.type === 'MethodDefinition' || parent.type === 'PropertyDefinition') names.add(keyOf(parent))
    const unit = this.unitOf(target)
    for (const item of this.imports) if (item.link.target?.unit === unit) names.add(item.name)
    names.delete(undefined)
    const calls = [...names].flatMap(name => this.callsByName.get(name) ?? []).slice(0, 256)
    return calls.filter(call => this.evaluate(call.callee).some(value => value.node === target))
      .map(call => call.arguments[index]).filter(argument => argument && argument.type !== 'SpreadElement')
  }

  kinds(node) { return new Set(this.evaluate(node).filter(value => value.type === 'instance' && value.kind).map(value => value.kind)) }
  origins(node, kind) {
    return new Set(this.evaluate(node).filter(value => value.type === 'instance' && (!kind || value.kind === kind)).map(value => value.node))
  }
}
