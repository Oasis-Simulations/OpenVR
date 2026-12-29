import * as THREE from 'three'
import { makeKit } from '../red-light-green-light/kit.js'
import { v } from './props.js'
import { clamp } from './parts.js'

const matrix = () => new THREE.Matrix4()

function uniform(faces, joints, team, crests, badge) {
  const jersey = new THREE.MeshPhongMaterial({
    specular: 0x222632,
    shininess: 24,
    side: THREE.DoubleSide,
  })
  jersey.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      joints: { value: joints },
      atlas: { value: faces },
      team: { value: team },
      crests: { value: crests },
      badge: { value: badge },
    })
    shader.vertexShader =
      /* glsl */ `
      uniform mat4 joints[22];
      attribute vec4 joint;
      varying vec3 part;
      varying vec3 body;
    ` +
      shader.vertexShader
        .replace(
          '#include <uv_vertex>',
          /* glsl */ `
        part = vec3(uv,joint.w);
        body = position;
        mat4 pose = joints[int(joint.x)] * (1. - joint.z) + joints[int(joint.y)] * joint.z;
      `,
        )
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = mat3(pose) * normal;')
        .replace('#include <begin_vertex>', 'vec3 transformed = (pose * vec4(position,1.)).xyz;')
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        /* glsl */ `
      uniform sampler2D atlas;
      uniform sampler2D crests;
      uniform vec2 badge;
      uniform vec3 team;
      varying vec3 part;
      varying vec3 body;
      vec3 costume(){
        int id = int(part.z+.5);
        vec3 dark = vec3(.009,.016,.036), white = vec3(.8,.89,1.);
        float x = abs(body.x);
        float h = body.y;
        float z = body.z;
        if (id == 7) {
          // Reinforced matte gloves with a stitched cuff.
          float band = abs(x-.761);
          if (band < .004) return white * .8;
          if (x < .77) return team * .68;
          if (h>1.44 && abs(x-.79)<.022) return .66*team;
          return dark + vec3(.012,.014,.02) * smoothstep(1.36,1.47,h);
        }
        if (id >= 4) {
          vec4 tex = texture2D(atlas,part.xy);
          if ((id==5 || id==6) && tex.a < .34) discard;
          if (id == 6) return tex.rgb * vec3(.42,.38,.4) + .003;
          return tex.rgb * vec3(1.16,.98,.9);
        }
        if (id == 3) return h > 1.51 ? team : dark;
        if (id == 2) return part.x < .19 ? team : dark;
        if (id == 1) {
          if (x > .704) return dark;
          if (x > .685) return team;
          if (x > .645 || (part.x < .24 && x < .52)) return white;
          if (abs(x-.581) < .013) return team;
          if (abs(x-.542) < .007) return white;
          return x > .368 ? dark : team;
        }
        // The crest is printed in the shirt's bind space, so it follows
        // the folds and stretches with the rival's breathing and lean.
        vec2 patchUV = (body.xy-vec2(.082,1.389)) / vec2(.044,.048);
        if (z>0. && length(patchUV)<1.14) {
          if (length(patchUV)>1.04) return dark;
          if (length(patchUV)>.97) return white;
          return texture2D(crests,badge + patchUV*vec2(.11125,.2225)).rgb*1.35;
        }
        float line = h - .61*x;
        if (x<.002 && z>0.) return white;
        if (x<.006 && z>0.) return dark;
        if (h > 1.443 || h<.975) return dark;
        if (abs(line-1.245)<.021 || abs(line-1.17)<.005) return white;
        if (line<1.18) return dark;
        return team;
      }
      void main() {
    `,
      )
      .replace('#include <map_fragment>', 'diffuseColor.rgb = costume();')
  }
  return jersey
}

const arms = [-1, 1].map((side) => ({
  side,
  bone: side === 1 ? 7 : 15,
  upper: v(side * 0.1919, 1.4408, -0.0654),
  forearm: v(side * 0.4663, 1.4408, -0.0701),
  wrist: v(side * 0.7389, 1.4408, -0.0654),
  grip: v(side * 0.812, 1.419, -0.067),
}))

// Pose the existing humanoid mesh in meters. Hand targets are positions on
// the two halves of the launcher. Solve the arm chain back from each palm.
export function player(faces, crests, local) {
  const joints = Array.from({ length: 22 }, matrix)
  const team = new THREE.Color(local ? 0x1766e3 : 0xe52139)
  const portraits = [0, 7, 2, 4, 3, 1, 6, 5]
  let look = local ? 0 : 7
  const geo = makeKit(look, 0, local)
  if (local) {
    const tag = geo.attributes.joint
    geo.setIndex(Array.from(geo.index.array).filter((k) => [1, 7].includes(tag.getW(k))))
  }
  const badge = new THREE.Vector2()
  const mesh = new THREE.Mesh(geo, uniform(faces, joints, team, crests, badge))
  mesh.scale.setScalar(10)
  mesh.position.set(0, -10.07, local ? 8.76 : -8.29)
  mesh.rotation.y = local ? Math.PI : 0
  mesh.frustumCulled = false
  const inverse = matrix(),
    shift = matrix(),
    rotate = matrix()
  const direction = v(),
    elbow = v(),
    wrist = v(),
    shoulder = v(),
    center = v(),
    bend = v()
  const x = v(),
    y = v(),
    z = v(),
    spine = v(0, 1, 0),
    head = v(0, 1.5, -0.02)
  const euler = new THREE.Euler(0, 0, 0, 'YXZ')
  function pivot(m, origin, pitch, yaw) {
    m.makeRotationFromEuler(euler.set(pitch, yaw, 0)).setPosition(origin)
    return m.multiply(shift.makeTranslation(-origin.x, -origin.y, -origin.z))
  }
  function map(m, bind, goal) {
    m.setPosition(goal).multiply(shift.makeTranslation(-bind.x, -bind.y, -bind.z))
  }
  function segment(m, from, to, bind, side) {
    x.subVectors(to, from)
    const length = x.length()
    x.normalize().multiplyScalar(side)
    y.set(0, 1, 0)
    if (Math.abs(x.y) > 0.98) y.set(0, 0, 1)
    z.crossVectors(x, y).normalize()
    y.crossVectors(z, x)
    m.makeBasis(x.multiplyScalar(length / 0.274), y, z)
    map(m, bind, from)
  }
  function update(time, left, right, focus, teamId, lean, reaction, core) {
    if (!local && portraits[core] !== look) {
      look = portraits[core]
      mesh.geometry.dispose()
      mesh.geometry = makeKit(look, 0)
    }
    badge.set(((core % 4) + 0.5) / 4, 1 - (Math.floor(core / 4) + 0.5) / 2)
    team.set(teamId ? 0xec1c37 : 0x1364f3)
    mesh.updateMatrix()
    inverse.copy(mesh.matrix).invert()
    const breath = Math.sin(time * 2.8) * 0.012
    const pitch = 0.105 + breath + lean * 0.21
    for (const i of [1, 2, 3, 4]) pivot(joints[i], spine, pitch * (i === 1 ? 0.4 : 1), 0)
    pivot(rotate, head, clamp(0.11 + focus.y - pitch - reaction * 0.28, -0.32, 0.64), focus.x)
    joints[5].multiplyMatrices(joints[4], rotate)
    for (const { side, bone, upper, forearm, wrist: bind, grip } of arms) {
      center.copy(side === 1 ? left : right).applyMatrix4(inverse)
      shoulder.copy(upper).applyMatrix4(joints[3])
      direction.subVectors(center, shoulder)
      const len = direction.length()
      direction.normalize()
      bend.set(0.53 * side, -1, -0.7)
      bend.addScaledVector(direction, -bend.dot(direction)).normalize()
      elbow.lerpVectors(shoulder, center, 0.44)
      elbow.addScaledVector(bend, Math.sqrt(Math.max(0.002, 0.309 ** 2 - len * len * 0.25)))
      // Keep the knuckles above the grip and the fingertips turned inward.
      const reach = x.subVectors(center, elbow).normalize()
      y.set(0, 1, 0)
      if (Math.abs(reach.y) > 0.98) y.set(0, 0, 1)
      x.multiplyScalar(side)
      z.crossVectors(x, y).normalize()
      y.crossVectors(z, x)
      const hand = joints[bone + 2].makeBasis(x, y, z)
      map(hand, grip, center)
      wrist.copy(bind).applyMatrix4(hand)
      segment(joints[bone], shoulder, elbow, upper, side)
      segment(joints[bone + 1], elbow, wrist, forearm, side)
    }
  }
  return { mesh, update }
}
