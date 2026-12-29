// Find the render call that draws the game, and work out where OpenVR can attach.
import { PortError } from './error.mjs'
import { isThreeURL, lineOf, readText } from './project.mjs'
import { Program, classOf, enclosing, functionOf, isFunction, keyOf, walk } from './scope.mjs'

const nullish = node => node?.type === 'Literal' && node.value === null || node?.type === 'Identifier' && node.name === 'undefined'
const nameOf = node => node?.type === 'Identifier' ? node.name : node?.type === 'MemberExpression' ? keyOf(node) ?? '' : ''

const reserved = new Set(('await break case catch class const continue debugger default delete do else enum export extends false ' +
  'finally for function if implements import in instanceof interface let new null package private protected public return static ' +
  'super switch this throw true try typeof var void while with yield eval arguments').split(' '))
const isIdentifier = value => typeof value === 'string' && value.length <= 80 && !reserved.has(value) &&
  /^[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*$/u.test(value)

/** Check the shape of caller or AI supplied names before they touch any code. */
export function checkBindings(bindings) {
  const fail = message => new PortError('invalid-bindings', message)
  if (typeof bindings !== 'object' || !bindings || Array.isArray(bindings)) throw fail('Expected bindings with file, renderer, scene and camera')
  const { file, renderer, scene, camera, ...rest } = bindings
  if (Object.keys(rest).length) throw fail('Unknown binding ' + Object.keys(rest)[0].slice(0, 40))
  if (typeof file !== 'string' || !file) throw fail('Expected the binding file as a path inside the game')
  for (const [role, name] of Object.entries({ renderer, scene, camera })) {
    if (!isIdentifier(name)) throw fail('Expected the ' + role + ' binding to be a plain variable name')
  }
  if (new Set([renderer, scene, camera]).size < 3) throw fail('Expected three different variables for the renderer, scene and camera')
  return { file, renderer, scene, camera }
}

function describe(program, node) {
  const unit = program.unitOf(node)
  return { file: unit.file, line: lineOf(unit.source, unit.offset + node.start), expression: program.text(node).replace(/\s+/g, ' ').slice(0, 80) }
}
const place = ({ file, line }) => file + ' line ' + line

// Functions that run every frame, following calls out from the loop callbacks.
function frameFunctions(program, callbacks) {
  const reached = new Set(callbacks.flatMap(node => program.functions(node)))
  const inside = new Map()
  for (const call of program.calls) {
    for (let fn = functionOf(call); fn; fn = functionOf(fn)) {
      if (!inside.has(fn)) inside.set(fn, [])
      inside.get(fn).push(call)
    }
  }
  let budget = 20_000
  for (const fn of reached) {
    for (const call of inside.get(fn) ?? []) {
      if (budget-- < 0) return reached
      if (call.type === 'CallExpression') for (const target of program.functions(call.callee)) reached.add(target)
    }
  }
  return reached
}

// Thumbnails, reflections and minimaps draw to a target or are read back.
function isOffscreen(program, call, active) {
  const fn = functionOf(call)
  if (!fn) return false
  if (!active && /\b(toDataURL|toBlob|readRenderTargetPixels(Async)?)\b/.test(program.text(fn))) return true
  let target = false
  for (const other of program.callsByName.get('setRenderTarget') ?? []) {
    if (functionOf(other) === fn && other.start < call.start) target = other.arguments.length > 0 && !nullish(other.arguments[0])
  }
  return target
}

// A weapon, HUD or sky is often a second scene drawn around the world.
const layerName = /^(hud|ui|gui|sky|bg|fg)([^a-z]|$)|overlay|skybox|background|foreground|weapon|viewmodel|arms|hands|minimap|menu|title/i

/** How much a game puts into a scene, to tell the world from a layer when names do not. */
function sceneSize(program, site) {
  const origins = program.origins(site.scene, 'scene')
  return (program.callsByName.get('add') ?? []).filter(call => call.callee.type === 'MemberExpression' &&
    overlaps(program.origins(call.callee.object, 'scene'), origins)).reduce((sum, call) => sum + call.arguments.length, 0)
}

function findSites(program, reached) {
  const sites = [], composers = []
  for (const call of (program.callsByName.get('render') ?? []).slice(0, 2000)) {
    if (call.type !== 'CallExpression' || call.callee.type !== 'MemberExpression') continue
    const [scene, camera] = call.arguments, renderer = call.callee.object
    const kinds = program.kinds(renderer)
    let active = false
    for (let at = functionOf(call); at && !active; at = functionOf(at)) active = reached.has(at)
    if (kinds.has('composer')) { composers.push({ call, renderer, active }); continue }
    if (!scene || !camera || scene.type === 'SpreadElement' || camera.type === 'SpreadElement') continue
    const sceneKinds = program.kinds(scene), cameraKinds = program.kinds(camera)
    if (kinds.size && !kinds.has('renderer') && !kinds.has('webgpu')) continue
    if (sceneKinds.size && !sceneKinds.has('scene')) continue
    const perspective = cameraKinds.has('perspective'), orthographic = cameraKinds.has('orthographic')
    if (cameraKinds.size && !perspective && !orthographic) continue
    let score = kinds.size ? 4 : /renderer/i.test(nameOf(renderer)) ? 2 : 0
    score += sceneKinds.size ? 4 : /scene|world/i.test(nameOf(scene)) ? 2 : 0
    score += perspective ? 4 : orthographic ? 3 : /cam/i.test(nameOf(camera)) ? 2 : 0
    if (score < 8) continue
    const offscreen = isOffscreen(program, call, active)
    if (active) score += 3
    if (offscreen) score -= 8
    if (layerName.test(nameOf(scene)) || layerName.test(nameOf(camera))) score -= 2
    sites.push({
      call, renderer, scene, camera, score, offscreen, active,
      webgpu: kinds.has('webgpu') && !kinds.has('renderer'), orthographic: orthographic && !perspective,
    })
  }
  sites.sort((a, b) => b.score - a.score)
  return { sites, composers }
}

const blockOf = node => enclosing(node, at => /^(Program|BlockStatement|SwitchCase|IfStatement|ConditionalExpression)$/.test(at.type))
const overlaps = (a, b) => { for (const item of a) if (b.has(item)) return true; return false }
function sameScene(program, a, b) {
  const left = program.origins(a.scene, 'scene'), right = program.origins(b.scene, 'scene')
  return left.size && right.size ? overlaps(left, right) : nameOf(a.scene) === nameOf(b.scene)
}

// Name what the page really uses, so the message says why it cannot be ported.
function engineOf(files, page) {
  const names = Object.keys(files).join('\n').toLowerCase() + '\n' + page.remotes.join('\n').toLowerCase()
  const code = page.units.map(unit => unit.code.length > 4e6 ? unit.code.slice(0, 4e6) : unit.code).join('\n')
  const tags = new Set(page.tags.map(tag => tag.name))
  if (/createUnityInstance|UnityLoader/.test(code) || /\.unityweb|\.framework\.js/.test(names)) return 'Unity'
  if (/\.pck(\n|$)/.test(names) || /GODOT_CONFIG/.test(code)) return 'Godot'
  if (tags.has('a-scene')) return 'A-Frame'
  if (/BABYLON\.|babylon(\.min)?\.js/.test(code + names)) return 'Babylon.js'
  if (/playcanvas/.test(names) || /\bpc\.Application\b/.test(code)) return 'PlayCanvas'
  if (/phaser/.test(names) || /\bPhaser\.(Game|Scene)\b/.test(code)) return 'Phaser'
  if (/pixi(\.min|-legacy)?\.m?js|pixi\.js/.test(names) || /\bPIXI\.Application\b/.test(code)) return 'PixiJS'
  if (/c3runtime/.test(names)) return 'Construct'
  if (/p5(\.min)?\.js/.test(names)) return 'p5.js'
  if (/getContext\(\s*["'`]2d/.test(code)) return '2D canvas'
  if (/getContext\(\s*["'`](experimental-)?webgl/.test(code)) return 'its own WebGL renderer'
}

function noGame(files, page, program) {
  const code = page.units.map(unit => unit.code).join('\n')
  const usesThree = page.libraries.length || page.remotes.some(isThreeURL) || /isWebGLRenderer|WebGLRenderer/.test(code)
  if (!usesThree) {
    const engine = engineOf(files, page)
    return new PortError('no-three', engine ? 'This game uses ' + engine + '. OpenVR can port Three.js games.' :
      'No Three.js game was found. OpenVR can port browser games made with Three.js.', { engine })
  }
  if (/transferControlToOffscreen/.test(code)) {
    return new PortError('worker-renderer', 'This game draws from a web worker, where WebXR is unavailable. Move its Three.js renderer to the page.')
  }
  if (/__r3f\b/.test(code)) {
    return new PortError('no-render-call', 'This game uses React Three Fiber, which hides its render loop from the converter. Add @react-three/xr to the source instead.')
  }
  const near = (program.callsByName.get('render') ?? []).find(call => call.arguments.length >= 2 && call.callee.type === 'MemberExpression')
  return new PortError('no-render-call', 'This game uses Three.js, but no renderer.render(scene, camera) call could be traced to its renderer, scene and camera.' +
    (near ? ' The closest is ' + place(describe(program, near)) + '.' : ''), { assistable: true })
}

function revisionOf(files, page) {
  for (const url of page.remotes.filter(isThreeURL)) {
    const match = /three@(?:0\.)?(\d{2,3})|three\.js\/(?:r|0\.)(\d{2,3})/.exec(url)
    if (match) return Number(match[1] ?? match[2])
  }
  for (const code of [...page.libraries.map(path => readText(files, path)), ...page.units.map(unit => unit.code)]) {
    const direct = /(?:\bREVISION\s*=|\bdetail:\s*\{\s*revision:)\s*["'](\d{2,3})/.exec(code)
    if (direct) return Number(direct[1])
    const alias = (/\bdetail:\s*\{\s*revision:\s*([\w$]{1,40})/.exec(code) ?? /(?:^|[,{\s])([\w$]{1,40}) as REVISION\b/.exec(code))?.[1]
    const value = alias && new RegExp('(?:^|[^\\w$])' + alias.replaceAll('$', '\\$') + '\\s*=\\s*["\'](\\d{2,3})').exec(code)
    if (value) return Number(value[1])
  }
}

/**
 * One insertion point that runs once, after all three objects exist. Returns
 * undefined when that cannot be proven, and the caller attaches at render time.
 */
function definitionPoint(program, { renderer, scene, camera }) {
  const nodes = [renderer, scene, camera]
  let block, statements
  if (nodes.every(node => node.type === 'Identifier')) {
    const bindings = nodes.map(node => program.lookup(node))
    if (bindings.some(binding => !binding || binding.link || binding.defs.length !== 1 || !binding.defs[0].node || binding.defs[0].param)) return
    const depth = scope => { let n = 0; for (let at = scope; at; at = at.up) n++; return n }
    block = bindings.map(binding => binding.scope).sort((a, b) => depth(b) - depth(a))[0].node
    if (!block) block = bindings.map(binding => { let at = binding.defs[0].node; while (at.parent) at = at.parent; return at })
      .reduce((a, b) => a === b ? a : undefined) // classic scripts share one global scope
    statements = bindings.map(binding => binding.defs[0].node)
  } else if (nodes.every(node => node.type === 'MemberExpression' && !node.computed && node.object.type === 'ThisExpression')) {
    const owner = classOf(renderer)
    if (!owner) return
    const entries = nodes.map(node => (program.properties.get(keyOf(node)) ?? []).filter(entry => entry.owner === owner && !nullish(entry.value)))
    if (entries.some(list => list.length !== 1 || list[0].node.type !== 'AssignmentExpression')) return
    statements = entries.map(([entry]) => entry.node)
    block = functionOf(statements[0])
    if (block?.type === 'ArrowFunctionExpression') return
  }
  if (!block) return
  const body = isFunction(block) ? block.body : block
  if (!['Program', 'BlockStatement'].includes(body.type)) return
  const home = body.type === 'Program' ? undefined : isFunction(block) ? block : functionOf(block)
  let last
  for (let node of statements) {
    if (functionOf(node) !== home) return
    while (node && node.parent !== body) node = node.parent
    if (!node || node.type === 'ReturnStatement') return
    if (!last || node.end > last.end) last = node
  }
  return { node: last, offset: last.end }
}

// Resolve reviewed names to a render call, or to definitions in one scope.
function boundTarget(program, page, bindings, sites) {
  const { file, ...names } = bindings
  const units = page.units.filter(unit => unit.file === file)
  const roles = Object.keys(names)
  const matches = node => roles.every(role => nameOf(node[role]) === names[role] &&
    (node[role].type === 'Identifier' || node[role].object.type === 'ThisExpression'))
  const calls = (program.callsByName.get('render') ?? []).filter(call => units.includes(program.unitOf(call)) &&
    call.callee.type === 'MemberExpression' && call.arguments.length >= 2)
    .map(call => sites.find(site => site.call === call) ?? { call, renderer: call.callee.object, scene: call.arguments[0], camera: call.arguments[1], score: 0 })
    .filter(matches)

  const check = target => {
    const allowed = { renderer: ['renderer'], scene: ['scene'], camera: ['perspective'] }
    for (const role of roles) {
      const kinds = program.kinds(target[role])
      if (kinds.size && !allowed[role].some(kind => kinds.has(kind))) {
        throw new PortError('invalid-bindings', names[role] + ' in ' + file + ' is not a ' +
          { renderer: 'WebGLRenderer', scene: 'Scene', camera: 'PerspectiveCamera' }[role], { file })
      }
    }
    return target
  }
  if (calls.length) return calls.map(check)

  // No matching render call. Accept names defined together in exactly one scope.
  const scopes = new Set()
  for (const unit of units) {
    walk(unit.ast, node => {
      if (node.scope && roles.every(role => node.scope.vars.has(names[role]))) scopes.add(node.scope)
    })
  }
  const targets = [...scopes].slice(0, 100).map(scope => Object.fromEntries(roles.map(role => {
    const node = program.references.find(node => node.name === names[role] && program.lookup(node) === scope.vars.get(names[role]) && units.includes(program.unitOf(node)))
    return [role, node]
  }))).filter(target => roles.every(role => target[role]))
  for (const target of targets) if (definitionPoint(program, target)) target.defined = true
  const defined = targets.filter(target => target.defined)
  if (defined.length === 1) return [check(defined[0])]
  throw new PortError('invalid-bindings', roles.map(role => names[role]).join(', ') +
    (defined.length ? ' are defined more than once in ' : ' are not a renderer, scene and camera defined together in ') + file, { file })
}

/** Decide how to port one page. Throws a PortError that explains what is missing. */
export function detect(files, page, bindings) {
  const program = new Program(page.units), warnings = []
  const requests = program.globalUses('requestAnimationFrame'), cancels = program.globalUses('cancelAnimationFrame')
  const isCall = node => node.parent.type === 'CallExpression' && node.parent.callee === node
  const isTest = node => node.parent.type === 'UnaryExpression' || (node.parent.test === node)
  const references = [['requestAnimationFrame', requests], ['cancelAnimationFrame', cancels]]
    .flatMap(([name, uses]) => uses.filter(node => !isCall(node) && !isTest(node)).map(node => ({ name, node })))
  // A bundle also holds Three.js itself, whose internal animation objects have the same method.
  const loops = (program.callsByName.get('setAnimationLoop') ?? []).filter(call => {
    if (call.type !== 'CallExpression' || call.callee.type !== 'MemberExpression' || !call.arguments[0] || nullish(call.arguments[0])) return false
    return !program.evaluate(call.callee.object).length || program.kinds(call.callee.object).has('renderer')
  })
  const callbacks = [...loops, ...requests.map(node => node.parent).filter(node => node.type === 'CallExpression')]
    .map(call => call.arguments[0]).filter(Boolean)
  const reached = frameFunctions(program, callbacks)
  const { sites, composers } = findSites(program, reached)

  const revision = revisionOf(files, page)
  if (revision < 112) throw new PortError('old-three', 'This game uses Three.js r' + revision + ', which predates WebXR support. Update it to r152 or newer.')

  let targets, scenes = false // whether the game alternates between scenes
  if (bindings) targets = boundTarget(program, page, bindings, sites)
  else {
    const main = sites.filter(site => !site.offscreen)
    const usable = main.filter(site => !site.webgpu && !site.orthographic)
    const textured = sites.filter(site => site.offscreen && site.active && !site.webgpu && !site.orthographic)
    if (usable.length) {
      let [best] = usable
      // The adapter follows a game that moves between a menu, levels or cameras. Two
      // full views in the same frame are different: only one of them is the world.
      const others = usable.filter(site => site.score === best.score && !sameScene(program, site, best))
      const together = others.find(site => blockOf(site.call) === blockOf(best.call))
      const sizes = together && [best, together].map(site => sceneSize(program, site))
      if (together && Math.max(...sizes) >= 2 * Math.max(1, Math.min(...sizes))) {
        if (sizes[1] > sizes[0]) best = together
      } else if (together) {
        const candidates = [best, together].sort((a, b) => a.call.start - b.call.start).map(site => ({
          ...describe(program, site.call), renderer: program.text(site.renderer), scene: program.text(site.scene), camera: program.text(site.camera),
        }))
        throw new PortError('ambiguous', 'This game draws two different scenes in one frame, at ' + candidates.map(place).join(' and ') + '. Choose which one is the game.', { assistable: true, candidates })
      }
      scenes = !together && others.length > 0
      targets = usable.filter(site => (scenes && others.includes(site)) || sameScene(program, site, best))
    } else if (composers.length) targets = []
    // Hand-written postprocessing draws the world to a texture first.
    else if (textured.length) targets = textured
    else if (main.some(site => site.webgpu)) throw new PortError('webgpu', 'This game uses WebGPURenderer. OpenVR ports games that use WebGLRenderer.')
    else if (main.length) {
      const at = describe(program, main[0].camera)
      throw new PortError('orthographic-camera', 'This game views its world through a flat OrthographicCamera (' + place(at) + '). VR needs a PerspectiveCamera.', at)
    } else throw noGame(files, page, program)
  }

  // Postprocessing keeps its own scene and camera, usually built from RenderPass.
  if (composers.length && !targets.length) {
    const passes = program.calls.filter(call => call.type === 'NewExpression' && call.arguments.length >= 2 && program.kinds(call).has('renderpass'))
    if (!passes.length) throw new PortError('no-render-call', 'This game draws through postprocessing with no RenderPass to take its scene and camera from.', { assistable: true })
    const flat = passes.find(pass => { const kinds = program.kinds(pass.arguments[1]); return kinds.has('orthographic') && !kinds.has('perspective') })
    if (flat && passes.length === 1) throw new PortError('orthographic-camera', 'This game views its world through a flat OrthographicCamera. VR needs a PerspectiveCamera.', describe(program, flat))
  }
  if (composers.length || targets[0]?.offscreen) warnings.push('Postprocessing effects are skipped in the headset.')

  if (!loops.length && !requests.length) {
    const timer = ['setInterval', 'setTimeout'].find(name => program.globalUses(name).length)
    throw new PortError('no-frame-loop', 'This game has no animation loop OpenVR can follow.' +
      (timer ? ' It draws from ' + timer + '. Use requestAnimationFrame or renderer.setAnimationLoop.' : ' Draw from requestAnimationFrame or renderer.setAnimationLoop.'))
  }

  if (sites.some(site => !site.offscreen && !targets.includes(site)) && targets.length) warnings.push('The game draws a second layer, such as a HUD, weapon or map. Check how it looks in the headset.')
  return { program, targets, scenes, bound: !!bindings, composers, requests, cancels, references, loops, revision, warnings }
}

/**
 * Recognize the common function that requests itself once per frame. Anything
 * conditional, cancelled or shared keeps its own timing through the scheduler.
 */
export function simpleLoop({ program, targets, requests, cancels, loops }) {
  if (loops.length || cancels.length || !targets.length) return
  const { renderer } = targets[0]
  const target = renderer.type === 'Identifier' && program.lookup(renderer)
  if (!target || target.link || target.defs.length !== 1 || target.defs[0].param) return
  const inner = requests.find(node => {
    const call = node.parent, fn = functionOf(node)
    return call.type === 'CallExpression' && call.callee === node && call.parent.type === 'ExpressionStatement' && call.parent.parent === fn?.body &&
      call.arguments.length === 1 && call.arguments[0].type === 'Identifier' && program.functions(call.arguments[0])[0] === fn
  })
  if (!inner) return
  const fn = functionOf(inner), callback = inner.parent.arguments[0], binding = program.lookup(callback)
  if (fn.async || fn.generator || fn.params.length > 1 || !binding || binding.link || binding.defs.length !== 1 || binding.kind === 'param') return
  // The render call must run on every frame, or the renderer might not exist yet.
  const steady = targets.some(site => site.call && functionOf(site.call) === fn && site.call.parent.type === 'ExpressionStatement' && site.call.parent.parent === fn.body)
  if (!steady || !['const', 'let', 'var'].includes(target.kind)) return
  let early = false
  walk(fn.body, node => {
    if (isFunction(node)) return false
    if (node.type === 'ReturnStatement' && node.start < inner.start) early = true
  })
  if (early) return

  const starts = []
  for (const node of program.references) {
    if (node.name !== callback.name || program.lookup(node) !== binding || node === callback || node === fn.id || node.parent.id === node) continue
    let call = node.parent
    if (call.type !== 'CallExpression') return
    if (call.callee === node ? call.arguments.length : !(call.arguments.length === 1 && requests.includes(call.callee))) return
    if (call.parent.type !== 'ExpressionStatement' || program.lookup({ ...renderer, parent: call }) !== target) return
    if (enclosing(call, at => at === fn)) return
    starts.push(call)
  }
  if (!starts.length || requests.length !== 1 + starts.filter(call => requests.includes(call.callee)).length) return
  return { fn, request: inner.parent.parent, starts, callback: callback.name, renderer: renderer.name }
}

export { definitionPoint, describe, nameOf }
