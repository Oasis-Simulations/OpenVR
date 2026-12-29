// The only data that AI repair may send, shared by the browser and the server.
// Everything is an integer, a word from a fixed list, a JavaScript identifier
// or a safe relative path. There is deliberately no free-text field.
export const limits = { files: 8, scopes: 96, variables: 64, calls: 32, uses: 10, bytes: 32_768 }

export const roles = {
  WebGLRenderer: 'renderer', WebGL1Renderer: 'renderer', WebGPURenderer: 'renderer',
  Scene: 'scene',
  PerspectiveCamera: 'camera', OrthographicCamera: 'camera', ArrayCamera: 'camera', Camera: 'camera',
  CubeCamera: 'other', StereoCamera: 'other', EffectComposer: 'other', PostProcessing: 'other',
  CSS2DRenderer: 'other', CSS3DRenderer: 'other', SVGRenderer: 'other',
}
export const strongUses = new Set([
  'setPixelRatio', 'setClearColor', 'setRenderTarget', 'setAnimationLoop', 'shadowMap', 'toneMapping',
  'outputColorSpace', 'outputEncoding', 'fov', 'aspect', 'updateProjectionMatrix', 'projectionMatrix',
  'matrixWorldInverse', 'background', 'fog', 'environment', 'overrideMaterial',
])
export const uses = new Set([
  ...strongUses, 'setSize', 'domElement', 'compile', 'xr', 'render', 'near', 'far', 'lookAt',
  'getWorldDirection', 'position', 'rotation', 'quaternion', 'add', 'remove', 'traverse', 'getObjectByName',
])
const made = new Set([...Object.keys(roles), 'call', 'other', 'unknown'])
const declared = new Set(['const', 'let', 'var', 'param', 'import', 'pattern', 'global'])
const scopeKinds = new Set(['script', 'function', 'block', 'class'])
const callKinds = new Set(['render', 'pass', 'composer', 'controls'])
const parts = ['renderer', 'scene', 'camera']

export const reserved = new Set(('await break case catch class const continue debugger default delete do else enum ' +
  'export extends false finally for function if implements import in instanceof interface let new null package ' +
  'private protected public return static super switch this throw true try typeof var void while with yield ' +
  'arguments eval undefined NaN Infinity').split(' '))
export const isIdentifier = value => typeof value === 'string' && /^[A-Za-z_$][\w$]{0,63}$/.test(value) &&
  !reserved.has(value) && value !== '__proto__'

export const isGamePath = value => typeof value === 'string' && value.length <= 160 &&
  /^[\w@+()\[\]., -]+(?:\/[\w@+()\[\]., -]+)*$/.test(value) && /\.(?:[cm]?js|html?)$/i.test(value) &&
  value.split('/').every(part => part === part.trim() && !/^\.+$/.test(part))

function requireThat(condition) {
  if (!condition) throw new TypeError('Invalid game description.')
}
function record(value, keys) {
  requireThat(value && typeof value === 'object' && !Array.isArray(value))
  const own = Object.keys(value)
  requireThat(own.length === keys.length && keys.every(key => Object.hasOwn(value, key)))
}
function list(value, max, min = 0) {
  requireThat(Array.isArray(value) && value.length >= min && value.length <= max)
  return value
}
const index = (value, length, min = 0) => {
  requireThat(Number.isInteger(value) && value >= min && value < length)
  return value
}

/** Resolve a variable name from a scope, as JavaScript would. */
function lookup(facts, name, scope) {
  for (let at = scope; at !== -1; at = facts.scopes[at].parent) {
    const found = facts.variables.findIndex(item => item.scope === at && item.name === name)
    if (found !== -1) return found
  }
  return -1
}

/** Return a rebuilt copy containing only allowed values, or throw a TypeError. */
export function validateFacts(value) {
  record(value, ['version', 'consent', 'files', 'scopes', 'variables', 'calls'])
  requireThat(value.version === 1 && value.consent === true)
  const files = list(value.files, limits.files, 1).map(path => {
    requireThat(isGamePath(path))
    return path
  })
  requireThat(new Set(files).size === files.length)
  const scopes = []
  for (const item of list(value.scopes, limits.scopes, 1)) {
    record(item, ['file', 'parent', 'kind'])
    const file = index(item.file, files.length)
    const parent = index(item.parent, scopes.length, -1)
    requireThat(scopeKinds.has(item.kind) && (parent === -1) === (item.kind === 'script'))
    requireThat(parent === -1 || scopes[parent].file === file)
    scopes.push({ file, parent, kind: item.kind })
  }
  const names = new Set()
  const variables = list(value.variables, limits.variables, 3).map(item => {
    record(item, ['name', 'scope', 'declared', 'made', 'uses'])
    const scope = index(item.scope, scopes.length)
    requireThat(isIdentifier(item.name) && declared.has(item.declared) && made.has(item.made))
    const found = list(item.uses, limits.uses)
    requireThat(found.every(use => typeof use === 'string' && uses.has(use)) && new Set(found).size === found.length)
    const key = scope + ' ' + item.name
    requireThat(!names.has(key))
    names.add(key)
    return { name: item.name, scope, declared: item.declared, made: item.made, uses: [...found] }
  })
  const facts = { version: 1, consent: true, files, scopes, variables, calls: [] }
  facts.calls = list(value.calls, limits.calls).map(item => {
    record(item, ['kind', 'scope', ...parts])
    requireThat(callKinds.has(item.kind))
    const call = { kind: item.kind, scope: index(item.scope, scopes.length) }
    for (const part of parts) {
      const id = call[part] = index(item[part], variables.length, -1)
      requireThat(id === -1 || lookup(facts, variables[id].name, call.scope) === id)
    }
    return call
  })
  return facts
}

/** Turn three candidate numbers into names, only if one place in one file can see all three. */
export function toBinding(facts, choice) {
  const ids = parts.map(part => choice?.[part])
  if (!ids.every(id => Number.isInteger(id) && id >= 0 && id < facts.variables.length)) return
  if (new Set(ids).size !== 3) return
  const found = ids.map(id => facts.variables[id])
  // A camera can't stand in for a scene, whatever the answer says.
  if (found.some((item, i) => Object.hasOwn(roles, item.made) && roles[item.made] !== parts[i])) return
  const visible = found.some(({ scope }) => ids.every(id => lookup(facts, facts.variables[id].name, scope) === id))
  if (!visible) return
  const [renderer, scene, camera] = found.map(item => item.name)
  return { file: facts.files[facts.scopes[found[0].scope].file], renderer, scene, camera }
}

/** Check a named answer against the candidates. Returns a fresh object or undefined. */
export function checkBinding(facts, value) {
  try { record(value, ['file', ...parts]) } catch { return }
  const candidates = parts.map(part => facts.variables.flatMap((item, id) =>
    item.name === value[part] && facts.files[facts.scopes[item.scope].file] === value.file ? [id] : []))
  for (const renderer of candidates[0]) for (const scene of candidates[1]) for (const camera of candidates[2]) {
    const binding = toBinding(facts, { renderer, scene, camera })
    if (binding) return binding
  }
}

/** Is there anything here for a model to choose? */
export function hasChoice(facts) {
  return facts.scopes.some((_, scope) => {
    const visible = new Set()
    for (let at = scope; at !== -1; at = facts.scopes[at].parent) {
      for (const item of facts.variables) if (item.scope === at) visible.add(item.name)
    }
    return visible.size >= 3
  })
}
