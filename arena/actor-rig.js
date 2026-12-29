import * as T from 'three'

const v = (x, y, z) => new T.Vector3(x, y, z)
const Y = v(0, 1, 0)
const turn = (x, y, z) => new T.Quaternion().setFromEuler(new T.Euler(x, y, z))

// A tileable fabric swatch shared by all the models. The low frequencies
// create overlapping dye shapes. The fine threads disappear into the mipmaps.
function fieldCloth() {
  const n = 256, data = new Uint8Array(n * n * 4)
  let seed = 372
  function random() {
    seed = Math.imul(seed, 1664525) + 1013904223 >>> 0
    return seed / 4294967296
  }
  const layers = [5, 9, 20, 33, 61, 98].map(size => {
    const a = Float32Array.from({ length: size * size }, () => random() - .5)
    const sample = (x, y) => a[(y % size) * size + x % size]
    return (u, w) => {
      const x = Math.floor(u *= size), y = Math.floor(w *= size)
      const dx = u - x, dy = w - y
      const row = j => sample(x, j) * (1 - dx) + sample(x + 1, j) * dx
      return row(y) * (1 - dy) + row(y + 1) * dy
    }
  })
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n, w = y / n
    const f = layers.reduce((sum, level, i) => sum + level(u, w) / (1 + i * .56), 0)
    const dye = f < -.31 ? 67 : f < -.06 ? 107 : f < .25 ? 144 : 182
    const thread = random() * 27 - 13.5 + ((x + y) % 4 === 0 ? 8 : 0)
    data.set([dye + thread, 127 + thread, 0, 255], (y * n + x) * 4)
  }
  const texture = new T.DataTexture(data, n, n)
  texture.wrapS = texture.wrapT = T.RepeatWrapping
  texture.generateMipmaps = true
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.magFilter = T.LinearFilter
  texture.needsUpdate = true
  return texture
}
let tile, clothUsers = 0

function uniformMaterial() {
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: .77 })
  clothUsers++
  material.addEventListener('dispose', () => {
    if (--clothUsers === 0) {
      tile?.dispose()
      tile = undefined
    }
  })
  // The fabric, polymer, metal and mirrored lenses share a single skinned draw.
  material.onBeforeCompile = shader => {
    shader.uniforms.cloth = { value: tile ??= fieldCloth() }
    shader.vertexShader = 'attribute vec3 surface; varying vec3 finish; varying vec2 sampleAt;\n' +
      shader.vertexShader.replace('#include <uv_vertex>', 'finish = surface; sampleAt = uv;')
    shader.fragmentShader = 'uniform sampler2D cloth; varying vec3 finish; varying vec2 sampleAt;\n' +
      shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        vec2 swatch = texture2D(cloth, sampleAt).rg;
        float grain = mix(swatch.g, swatch.r, finish.y);
        diffuseColor.rgb *= 1.0 + 1.58 * (grain - .5);
        if (finish.z > .5) {
          vec3 view = normalize(vViewPosition);
          vec3 reflection = reflect(-view, normalize(vNormal));
          float sky = smoothstep(-.25, .26, reflection.y);
          diffuseColor.rgb *= .4 + 1.35 * sky;
          diffuseColor.rgb += vec3(.34,.42,.46) * pow(max(reflection.y,0.), 6.);
          diffuseColor.rgb += vec3(.25,.16,.08) * (1. - smoothstep(.0,.05,abs(reflection.y-.04)));
        }
      `).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = finish.x;')
  }
  return material
}

export const fabric = [.88, 1, 0], rubber = [.81, 0, 0], lens = [.19, 0, 1], metal = [.4, 0, 0]
export const shade = (color, value) => new T.Color(color).multiplyScalar(value)

// Build indexed sections with shared normals. Offsets and radii are in metres,
// in each joint's local frame. Keep seams sharp at material boundaries.
export function rig() {
  const joints = [], xyz = [], normals = [], colors = [], surfaces = [], uv = [], indices = [], weights = [], faces = []
  function part(parent, x = 0, y = 0, z = 0) {
    const bone = new T.Bone()
    bone.position.set(x, y, z)
    if (parent) parent.bone.add(bone)
    const origin = bone.position.clone()
    if (parent) origin.add(parent.origin)
    const joint = joints.push(bone) - 1

    function append(color, g, center, q, finish = rubber, shades) {
      if (q) g.applyQuaternion(q)
      const rgb = new T.Color(color)
      const { position, normal } = g.attributes
      const offset = xyz.length / 3
      for (let i = 0; i < position.count; i++) {
        const px = center.x + position.getX(i), py = center.y + position.getY(i), pz = center.z + position.getZ(i)
        xyz.push(origin.x + px, origin.y + py, origin.z + pz)
        normals.push(normal.getX(i), normal.getY(i), normal.getZ(i))
        const light = (shades?.[i] ?? 1) * (.92 + .08 * normal.getY(i))
        colors.push(rgb.r * light, rgb.g * light, rgb.b * light)
        surfaces.push(...finish)
        uv.push((px + pz * .57) * 2.53 + joint * .052, (py + pz * .27) * 2.81)
        indices.push(joint, 0, 0, 0)
        weights.push(1, 0, 0, 0)
      }
      for (let i = 0; i < g.index.count; i++) faces.push(offset + g.index.getX(i))
    }
    function box(color, x, y, z, w, h, d, rx = 0, ry = 0, rz = 0, finish) {
      append(color, new T.BoxGeometry(w, h, d), v(x, y, z), turn(rx, ry, rz), finish)
    }
    function oval(color, x, y, z, w, h, d, finish, rx = 0, ry = 0, rz = 0) {
      append(color, new T.SphereGeometry(1, 12, 8).scale(w, h, d), v(x, y, z), turn(rx, ry, rz), finish)
    }
    function rod(color, from, to, r, end = r, sides = 8, finish = metal) {
      const a = v(...from), b = v(...to)
      const axis = b.clone().sub(a)
      append(color, new T.CylinderGeometry(end, r, axis.length(), sides), a.lerp(b, .5),
        new T.Quaternion().setFromUnitVectors(Y, axis.normalize()), finish)
    }

    // Superellipse cross sections [y, xRadius, zRadius, z, x, shade, crease].
    function loft(color, sections, exponent = 1, finish, sides = 12) {
      const points = [], elements = [], shades = []
      const shape = n => Math.sign(n) * Math.abs(n) ** exponent
      for (const [y, w, d, z = 0, x = 0, shade = 1, crease = 0] of sections) {
        const j = points.length / 3
        for (let k = 0; k < sides; k++) {
          const a = 2 * Math.PI * (k + .5) / sides
          const u = shape(Math.sin(a)), t = shape(Math.cos(a))
          points.push(x + u * w, y + crease * (u + t * .38), z + t * d)
          shades.push(shade)
          if (j) {
            const p = j + k, q = j + (k + 1) % sides
            elements.push(p - sides, q - sides, q, p - sides, q, p)
          }
        }
      }
      const top = points.length / 3 - sides
      for (let k = 1; k < sides - 1; k++) elements.push(0, k + 1, k, top, top + k, top + k + 1)
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.Float32BufferAttribute(points, 3))
      g.setIndex(elements)
      g.computeVertexNormals()
      append(color, g, v(0, 0, 0), null, finish, shades)
    }
    function pad(color, x, y, z, w, h, d, finish = rubber) {
      const t = Math.min(w, h, d) * .14
      loft(color, [[y - h / 2, w / 2 - t, d / 2 - t, z, x, .58],
        [y - h / 2 + t, w / 2, d / 2, z, x], [y + h / 2 - t, w / 2, d / 2, z, x],
        [y + h / 2, w / 2 - t, d / 2 - t, z, x, 1.12]], .32, finish, 8)
    }
    return { bone, origin, box, oval, loft, rod, pad }
  }

  function skin() {
    const g = new T.BufferGeometry()
    for (const [key, data, size] of [['position', xyz, 3], ['normal', normals, 3], ['color', colors, 3],
      ['surface', surfaces, 3], ['uv', uv, 2], ['skinWeight', weights, 4]]) {
      g.setAttribute(key, new T.Float32BufferAttribute(data, size))
    }
    g.setAttribute('skinIndex', new T.Uint16BufferAttribute(indices, 4))
    g.setIndex(faces)
    const body = new T.SkinnedMesh(g, uniformMaterial())
    body.add(joints[0])
    body.bind(new T.Skeleton(joints))
    body.boundingSphere = new T.Sphere(v(0, .9, 0), 1.85)
    return body
  }
  return { part, skin }
}

// Two-link inverse kinematics. The elbow/knee is placed in the pole plane.
// The hand/foot can keep an independent orientation without sliding off target.
export function limb(first, second, tip, length, endLength) {
  const axis = v(), bend = v(), normal = v(), vertical = v(), forward = v(), middle = v()
  const matrix = new T.Matrix4()
  const upper = new T.Quaternion(), lower = new T.Quaternion()
  function rotate(target, q) {
    vertical.copy(target).normalize().negate()
    forward.crossVectors(normal, vertical).normalize()
    q.setFromRotationMatrix(matrix.makeBasis(normal, vertical, forward))
  }
  const verticalBend = v(), lateral = v()
  return (target, pole, orientation, ground = -Infinity) => {
    axis.subVectors(target, first.position)
    const d = T.MathUtils.clamp(axis.length(), .01, length + endLength - .0001)
    axis.normalize()
    bend.copy(pole).addScaledVector(axis, -axis.dot(pole)).normalize()
    const tangent = (d * d + length * length - endLength * endLength) / (2 * d)
    const radius = Math.sqrt(Math.max(0, length * length - tangent * tangent))
    middle.copy(axis).multiplyScalar(tangent)
    // Rotate the knee around the ankle axis when the proposed pole would put
    // it through the ground in a deep crouch. Both segment lengths stay fixed.
    if (middle.y + radius * bend.y < ground && radius > .00001) {
      verticalBend.copy(Y).addScaledVector(axis, -axis.y).normalize()
      const h = T.MathUtils.clamp((ground - middle.y) / (radius * verticalBend.y), -1, 1)
      lateral.crossVectors(axis, verticalBend).normalize()
      const side = bend.dot(lateral) < 0 ? -1 : 1
      bend.copy(verticalBend).multiplyScalar(h).addScaledVector(lateral, side * Math.sqrt(1 - h*h))
    }
    normal.crossVectors(bend, axis).normalize()
    middle.addScaledVector(bend, radius)
    rotate(middle, upper)
    rotate(axis.multiplyScalar(d).sub(middle), lower)
    first.quaternion.copy(upper)
    second.quaternion.copy(upper).invert().multiply(lower)
    tip.quaternion.copy(lower).invert().multiply(orientation)
  }
}
