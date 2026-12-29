import * as THREE from 'three'

const clamp = THREE.MathUtils.clamp
const tau = Math.PI * 2
const vertex = `
  varying vec2 st;
  void main() {
    st = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }`

// Fragment palettes are specified in display colors. Convert before letting
// Three.js apply the output transform for the current display or headset.
function surface(geometry, parent, source) {
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    uniforms: { clock: { value: 0 }, progress: { value: 0 }, mode: { value: 0 } },
    vertexShader: vertex,
    fragmentShader: `
      varying vec2 st;
      uniform float clock, progress, mode;
      float band(float x, float halfWidth) {
        float w = max(.001, fwidth(x) * .55);
        return 1. - smoothstep(halfWidth-w, halfWidth+w, abs(x));
      }
      ${source}
      void main() {
        vec4 c = paint(st * 2. - 1.);
        gl_FragColor = vec4(c.rgb * c.rgb, c.a);
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new THREE.Mesh(geometry, material)
  parent.add(mesh)
  return mesh
}

const fire = `
  // Two rising layers of distorted, hard-edged color, with a hot rim.
  vec4 paint(vec2 p) {
    bool wall = mode > 0.;
    vec2 q = wall ? vec2(p.x * mode, p.y * 3.) : p * 6.;
    q.y -= clock * 3.4;
    float wave = sin(q.x * 2.1 + sin(q.y * .87)) + .5 * sin(q.y * 1.33 + q.x * 3.3);
    float detail = sin(q.x * 5.4 + wave * 1.75 - q.y) + .68 * cos(q.y * 2.16 + wave - q.x * 1.89);
    float noise = wave * .35 + detail * .19;
    float d = wall ? st.y : length(p);
    float edge = (wall ? .885 : .926) + noise * (wall ? .128 : .072);
    float alpha = 1. - smoothstep(edge, edge + .016, d);
    float heat = 1. - d + noise * .36;
    if (!wall) heat = .35 + .21 * sin(d * 13. - clock * 3. + wave) + noise * .38;
    vec3 c = vec3(.81,.075,.23);
    c = mix(c, vec3(1.,.23,.098), smoothstep(.2,.26,heat));
    c = mix(c, vec3(1.,.49,.044), smoothstep(.47,.51,heat));
    c = mix(c, vec3(1.,.78,.166), smoothstep(.72,.77,heat));
    c = mix(c, vec3(1.,.94,.63), smoothstep(.97,1.06,heat));
    float rim = band(edge - d - .024, .016);
    c = mix(c, vec3(1.,.91,.44), rim * .9);
    if (!wall) alpha *= .82;
    return vec4(c, max(alpha, .33 * (1. - smoothstep(edge,edge+.075,d))));
  }`

const orb = `
  vec4 paint(vec2 p) {
    float r = length(p);
    float a = atan(p.y,p.x);
    float pulse = sin(clock * 4.);
    float spin = a + clock * 2.;
    float halo = pow(max(0.,1. - r), 2.);
    float arc = band(r - .64 - .04*sin(3.*spin),.019) * smoothstep(-.1,.2,sin(spin*3.));
    float outer = band(r - .78,.012) * smoothstep(.23,.5,cos(5.*(a-clock)));
    float shards = band(r - .84 + .035*cos(8.*spin),.037) * smoothstep(.84,.99,cos(8.*spin));
    float orbit = max(max(outer,shards),arc);
    if (mode < 2.) {
      vec3 c = mix(vec3(1.,.21,.06),vec3(1.,.88,.14),smoothstep(.53,.64,1.-r));
      float core = .23 + .05 * sin(4.*a - clock*7.) + .025 * pulse;
      c = mix(c, vec3(1.,.996,.86), 1. - smoothstep(core,core+.018,r));
      if (mode < 1.) c = mix(c, vec3(.37,.91,1.), band(r - .365,.073));
      float flame = 1. - smoothstep(.48,.53,r + .06 * sin(3.*spin));
      return vec4(mix(c,vec3(1.,.89,.43),orbit), max(max(halo,flame),orbit));
    }
    vec3 violet = vec3(.58,.08,.98);
    vec3 pink = vec3(1.,.32,.81);
    vec3 c = mix(violet,pink,orbit);
    float alpha = max(halo*1.25,orbit);
    if (mode < 3.) {
      // An almond-shaped portal with a rotating iris and a slit pupil.
      float lid = abs(p.y) + p.x*p.x*1.06;
      float border = band(lid - .38,.034);
      c = mix(c,vec3(.118,.018,.276),1.-smoothstep(.334,.36,lid));
      c = mix(c,vec3(1.,.72,.996),border);
      vec3 iris = mix(violet,pink,.7 + .25*sin(a*18.-clock*3.));
      c = mix(c,iris,1.-smoothstep(.282,.292,r));
      c = mix(c,vec3(1.,.91,1.),band(r-.272,.013));
      c = mix(c,vec3(.08,.013,.16),1.-smoothstep(.195,.206,abs(p.x)*2.4+abs(p.y)*.92));
      c = mix(c,vec3(1.),1.-smoothstep(.04,.057,length(p-vec2(-.076,.103))));
      alpha = max(alpha,1.-smoothstep(.401,.419,lid));
    } else {
      float gem = abs(p.x)*1.7 + abs(p.y);
      c = mix(c,vec3(.22,.08,.46),1.-smoothstep(.49,.53,gem));
      c = mix(c,pink,band(gem-.484,.032));
      c = mix(c,vec3(.99,.87,1.),1.-smoothstep(.274,.312,gem));
      alpha = max(alpha,1.-smoothstep(.5,.53,gem));
    }
    return vec4(c, min(alpha,1.));
  }`

const burst = `
  vec4 paint(vec2 p) {
    float q = progress;
    float d = length(p);
    float a = atan(p.y,p.x);
    float branch = cos(a*11. + sin(a*7.)*.9);
    float reach = (.58+.32*sin(a*13.)) * sqrt(q+.04);
    float rays = smoothstep(.85,1.,branch) * band(d - reach,.135*(1.-q));
    float core = 1.-smoothstep(.02,.21*(1.-q)+.025,d);
    float halo = .32*(1.-smoothstep(0.,.79,d));
    if (mode < 1.) {
      rays = max(rays,band(d - sqrt(q)*.91,.027*(1.-q)));
      core = max(core, (1.-smoothstep(.03,.49,d)) * (1.-q));
      halo += .6 * (1.-smoothstep(.015,.054,abs(p.y))) * (1.-smoothstep(.03,.98,d));
    }
    vec3 c = mode > 1.5 ? vec3(1.,.09,.23) : vec3(1.,.66,.11);
    return vec4(mix(c,vec3(1.,.97,.81),core),max(max(rays,core),halo)*(1.-q*q));
  }`

// A shared strip of tapered, intersecting facets for the moving foreground
// flames. Instance position, tilt and height vary as each new tongue rises.
function flameGeometry() {
  const points = [], colors = []
  for (const angle of [0, Math.PI/2]) {
    const c = Math.cos(angle), s = Math.sin(angle)
    const row = (x, h) => [x*c, h, x*s]
    const rings = [
      [row(-.55,0),row(.45,0)], [row(-.24,.4),row(.55,.4)],
      [row(-.29,.73),row(.04,.73)], [row(.11,1),row(.11,1)],
    ]
    const shades = [0xfff59a,0xffb42e,0xff5325,0xff2548].map(h => new THREE.Color(h))
    for (let k = 0; k < 3; k++) {
      for (const [a, b] of [[k,0],[k,1],[k+1,0],[k+1,0],[k,1],[k+1,1]]) {
        points.push(...rings[a][b])
        colors.push(...shades[a].toArray())
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points,3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors,3))
  return geometry
}

function instances(parent, geometry, count, options = {}) {
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({
    transparent: true, depthWrite: false, ...options,
  }), count)
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  mesh.frustumCulled = false
  parent.add(mesh)
  return mesh
}

function blaze(node, shapes, wall) {
  const field = surface(shapes.plane, node, fire)
  const flames = instances(node, shapes.flame, 52, {
    vertexColors: true, side: THREE.DoubleSide, forceSinglePass: true,
  })
  const sparks = instances(node, shapes.gem, 52, { color: 0xffed8b })
  const temp = new THREE.Object3D()
  return (e, viewer, time) => {
    const envelope = Math.min(1,e.age*7,(e.life-e.age)*5)
    const span = wall ? e.p.distanceTo(e.end) : e.radius * 2
    const height = 2.95 * envelope
    if (wall) {
      node.position.lerp(e.end,.5)
      node.position.y = .009
      node.rotation.y = -Math.atan2(e.end.z-e.p.z, e.end.x-e.p.x)
      field.position.y = height/2
      field.scale.set(span,height,1)
    } else {
      field.rotation.x = -Math.PI/2
      field.scale.setScalar(span*envelope)
    }
    field.material.uniforms.mode.value = wall ? span : 0
    field.material.uniforms.clock.value = time
    const count = wall ? Math.min(52, Math.ceil(span*6)) : 52
    flames.count = sparks.count = count
    for (let i = 0; i < count; i++) {
      const cycle = (e.age * (.85 + .27 * Math.cos(i)) + i*.618) % 1
      const amplitude = Math.sin(cycle * Math.PI)
      const radius = wall ? 0 : e.radius * (.88 - .061 * (i%3) ** 2)
      const x = wall ? span * ((i+.5)/count - .5) : radius*Math.cos(i*2.4)*envelope
      const z = wall ? .19*Math.sin(i*2.4) : radius*Math.sin(i*2.4)*envelope
      const h = wall ? (i%3 ? .82 : 1.87) : .31 + (i%6)*.072
      temp.position.set(x, .002, z)
      temp.rotation.set(.13*Math.cos(i), i*2.4, .21*Math.sin(time*3+i))
      temp.scale.set(.38, h*amplitude, .31).multiplyScalar(envelope)
      temp.updateMatrix()
      flames.setMatrixAt(i, temp.matrix)
      temp.position.set(x+.13*Math.sin(i+cycle*5), cycle*(wall ? 3.3 : 1.32)*envelope, z+.07)
      temp.scale.set(.024,.071,.024).multiplyScalar(envelope*amplitude)
      temp.updateMatrix()
      sparks.setMatrixAt(i, temp.matrix)
    }
    flames.instanceMatrix.needsUpdate = sparks.instanceMatrix.needsUpdate = true
  }
}

function sphere(node, shapes, type) {
  const index = ['curve','bomb','eye','soul'].indexOf(type)
  const icon = surface(shapes.plane, node, orb)
  icon.material.uniforms.mode.value = index
  const trail = index < 2 ? instances(node, shapes.gem, 11, { color: index ? 0xff9235 : 0xffdf83 }) : null
  const tail = Array.from({length: trail ? 11 : 0}, () => new THREE.Vector3())
  const temp = new THREE.Object3D()
  let lastTime = -1
  return (e, viewer, time, fresh) => {
    if (!trail) icon.position.y = .056*Math.sin(time*3.2)
    icon.lookAt(viewer)
    const scale = [.41,.53,1.34,.64][index] * (1 + .04*Math.sin(time*6))
    const grow = Math.min(1, e.age*8, trail ? 1 : (e.life-e.age)*6)
    icon.scale.setScalar(Math.min(scale*grow, viewer.distanceTo(e.p)*.68))
    icon.material.uniforms.clock.value = time
    if (!trail) return
    const ease = 1-Math.exp(-Math.max(0,e.age-lastTime)*105)
    for (let i = tail.length-1; i >= 0; i--) {
      const p = tail[i]
      if (fresh) p.copy(e.p)
      else p.lerp(i ? tail[i-1] : e.p, ease)
      temp.position.copy(p).sub(e.p)
      temp.rotation.set(time*6, i*.8, i+time)
      temp.scale.setScalar(.061*(1-i/tail.length)*grow)
      temp.updateMatrix()
      trail.setMatrixAt(i,temp.matrix)
    }
    trail.instanceMatrix.needsUpdate = true
    lastTime = e.age
  }
}

function blast(node, shapes, flash) {
  const pop = surface(shapes.plane, node, burst)
  return (e, viewer) => {
    const distance = viewer.distanceTo(e.p)
    const size = Math.min(flash ? 3.55 : .68, distance*(flash ? .86 : .35))
    node.position.lerp(viewer,Math.min(.12,.038/(distance+.001)))
    node.lookAt(viewer)
    node.scale.setScalar(size)
    pop.material.uniforms.mode.value = flash ? 0 : e.flesh ? 2 : 1
    pop.material.uniforms.progress.value = e.age/e.life
  }
}

function tracer(node, shapes) {
  const core = new THREE.Mesh(shapes.beam, new THREE.MeshBasicMaterial({transparent:true,depthWrite:false}))
  const glow = new THREE.Mesh(shapes.beam, core.material.clone())
  glow.scale.set(3.2,1,3.2)
  node.add(core,glow)
  const axis = new THREE.Vector3(), up = new THREE.Vector3(0,1,0)
  return e => {
    axis.subVectors(e.end,e.p)
    const width = e.enemy ? .013 : .007
    node.scale.set(width,axis.length(),width)
    node.position.lerp(e.end,.5)
    node.quaternion.setFromUnitVectors(up,axis.normalize())
    core.material.color.setHex(e.enemy ? 0xff6770 : 0xfff7b2)
    glow.material.color.setHex(e.enemy ? 0xff1a33 : 0xffb528)
    core.material.opacity = 1-e.age/e.life
    glow.material.opacity = core.material.opacity*.25
  }
}

function siphon(node, shapes) {
  const count = 32
  const strands = instances(node, shapes.beam, count*2)
  const temp = new THREE.Object3D()
  const color = new THREE.Color()
  for (let i = 0; i < count*2; i++) strands.setColorAt(i, color.setHex(i%2 ? 0x9542ff : 0xff87ec))
  const up = new THREE.Vector3(0,1,0), axis = new THREE.Vector3()
  const last = new THREE.Vector3(), next = new THREE.Vector3()
  return e => {
    const q = e.age/e.life
    axis.subVectors(e.end,e.p)
    const length = axis.length()
    node.quaternion.setFromUnitVectors(up,axis.normalize())
    for (let j = 0; j < 2; j++) {
      for (let i = 0; i <= count; i++) {
        const t = clamp(q*1.7-i/count*.7,0,1)
        const a = t*15 + j*Math.PI + q*3, s = Math.sin(Math.PI*t)
        next.set((Math.cos(a)*.17-.29)*s, t*length, Math.sin(a)*.17*s)
        if (i) {
          axis.subVectors(next,last)
          const radius = .022*s
          temp.position.copy(last).lerp(next,.5)
          temp.scale.set(radius,axis.length()*1.12,radius)
          temp.quaternion.setFromUnitVectors(up,axis.normalize())
          temp.updateMatrix()
          strands.setMatrixAt((i-1)*2+j,temp.matrix)
        }
        last.copy(next)
      }
    }
    strands.instanceMatrix.needsUpdate = true
  }
}

function build(type, shapes) {
  const node = new THREE.Group()
  let animate
  if (type === 'wall' || type === 'burn') animate = blaze(node, shapes, type === 'wall')
  else if (type === 'flash' || type === 'spark') animate = blast(node, shapes, type === 'flash')
  else if (type === 'tracer') animate = tracer(node, shapes)
  else if (type === 'drain') animate = siphon(node, shapes)
  else animate = sphere(node, shapes, type)
  return { node, animate }
}

export function createEffects(scene) {
  const shapes = {
    plane: new THREE.PlaneGeometry(1,1),
    flame: flameGeometry(),
    beam: new THREE.CylinderGeometry(1,1,1,6,1,true),
    gem: new THREE.OctahedronGeometry(1),
  }
  const viewer = new THREE.Vector3()
  // Pool by type so automatic fire and repeated ability casts do not allocate
  // new materials, geometry or instance buffers on each shot.
  const live = new Map(), pool = new Map()
  function update(effects, camera, time) {
    camera.getWorldPosition(viewer)
    for (const [effect, instance] of live) {
      if (effects.includes(effect)) continue
      scene.remove(instance.node)
      live.delete(effect)
      pool.get(effect.type).push(instance)
    }
    for (const e of effects) {
      const fresh = !live.has(e)
      if (fresh) {
        if (!pool.has(e.type)) pool.set(e.type, [])
        const instance = pool.get(e.type).pop() ?? build(e.type, shapes)
        scene.add(instance.node)
        live.set(e, instance)
      }
      const {node, animate} = live.get(e)
      node.position.copy(e.p)
      animate(e, viewer, time, fresh)
    }
  }
  update.dispose = () => {
    for (const {node} of [...live.values(), ...[...pool.values()].flat()]) {
      scene.remove(node)
      node.traverse(child => {
        child.material?.dispose()
        if (child.isInstancedMesh) child.dispose()
      })
    }
    for (const geometry of Object.values(shapes)) geometry.dispose()
    live.clear()
    pool.clear()
  }
  return update
}
