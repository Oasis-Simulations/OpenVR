import * as THREE from 'three'

// Pebbled grain as a tileable normal map: a jittered hexagonal field of
// domes about 1.9 mm apart, like the moulded surface of a game ball.
function pebbles() {
  const size = 256,
    cells = 30
  const height = new Float32Array(size * size)
  let seed = 11
  const next = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
  const rowHeight = size / Math.round(cells * 1.1547)
  const rows = Math.round(size / rowHeight),
    pitch = size / cells
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cells; i++) {
      const cx = (i + (j % 2) * 0.5 + (next() - 0.5) * 0.22) * pitch,
        cy = (j + (next() - 0.5) * 0.22) * rowHeight
      const r = pitch * (0.43 + next() * 0.07),
        top = 0.8 + next() * 0.2
      for (let y = Math.floor(cy - r); y <= cy + r; y++)
        for (let x = Math.floor(cx - r); x <= cx + r; x++) {
          const d = Math.hypot(x - cx, y - cy) / r
          if (d >= 1) continue
          const o = ((y + size) % size) * size + ((x + size) % size)
          height[o] = Math.max(height[o], top * Math.sqrt(1 - d * d))
        }
    }
  const data = new Uint8Array(size * size * 4)
  const at = (x, y) => height[((y + size) % size) * size + ((x + size) % size)]
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 2.2,
        dy = (at(x, y + 1) - at(x, y - 1)) * 2.2
      const n = 1 / Math.hypot(dx, dy, 1)
      const o = (y * size + x) * 4
      data[o] = (-dx * n * 0.5 + 0.5) * 255
      data[o + 1] = (-dy * n * 0.5 + 0.5) * 255
      data[o + 2] = (n * 0.5 + 0.5) * 255
      data[o + 3] = at(x, y) * 255
    }
  const t = new THREE.DataTexture(data, size, size)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  t.generateMipmaps = true
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}

const LOOKS = {
  leather: { color: 0xb4582a, roughness: 0.66 },
  rubber: { color: 0xd4601f, roughness: 0.74 },
  six: { color: 0xb4582a, roughness: 0.66 },
}

let grain
export function ballMaterial(kind = 'leather') {
  grain ??= pebbles()
  const look = LOOKS[kind]
  const material = new THREE.MeshStandardMaterial({ color: look.color, roughness: look.roughness, metalness: 0 })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.grain = { value: grain }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBall;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBall = normalize(position);')
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D grain;
        uniform mat3 normalMatrix;
        varying vec3 vBall;
        float channel;
        // Eight panels: two great circles through the poles and a closed
        // curve around each side, the layout of a standard game ball.
        float seams(vec3 p) {
          float a = abs(p.x), b = abs(p.y);
          float f = a - (0.4 + 0.52 * p.y * p.y);
          vec3 g = vec3(sign(p.x), -1.04 * p.y, 0.0);
          g -= dot(g, p) * p;
          return min(min(a, b), abs(f) / max(length(g), 0.2));
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 ball = normalize(vBall);
        float gap = seams(ball);
        float soft = fwidth(gap) * 1.2;
        channel = 1.0 - smoothstep(0.021 - soft, 0.021 + soft, gap);
        // Sweat and street dust darken the middle of each panel a touch.
        float worn = 0.9 + 0.1 * smoothstep(0.02, 0.2, gap);
        diffuseColor.rgb = mix(diffuseColor.rgb * worn, vec3(0.012, 0.011, 0.01), channel);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.5, channel);',
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          vec3 w = pow(abs(ball), vec3(4.0));
          w /= w.x + w.y + w.z;
          float scale = 2.1;
          vec3 tx = texture2D(grain, ball.zy * scale).xyz * 2.0 - 1.0;
          vec3 ty = texture2D(grain, ball.xz * scale).xyz * 2.0 - 1.0;
          vec3 tz = texture2D(grain, ball.xy * scale).xyz * 2.0 - 1.0;
          tx = vec3(tx.xy + ball.zy, abs(tx.z) * ball.x);
          ty = vec3(ty.xy + ball.xz, abs(ty.z) * ball.y);
          tz = vec3(tz.xy + ball.xy, abs(tz.z) * ball.z);
          vec3 bumped = normalize(tx.zyx * w.x + ty.xzy * w.y + tz.xyz * w.z);
          // The channel is a shallow rounded groove with no grain.
          float wall = smoothstep(0.004, 0.021, gap) * (1.0 - smoothstep(0.021, 0.03, gap));
          vec3 slope = vec3(dFdx(gap), dFdy(gap), 0.0);
          bumped = mix(bumped, ball, channel);
          vec3 local = mix(ball, bumped, 0.62);
          normal = normalize(normalMatrix * local - normalize(slope + 1e-6) * wall * 0.45);
        }`,
      )
  }
  material.customProgramCacheKey = () => 'ball'
  return material
}

const geometry = new THREE.SphereGeometry(1, 56, 40)
export function ballMesh(ball) {
  const mesh = new THREE.Mesh(geometry, ballMaterial(ball.kind))
  mesh.castShadow = true
  mesh.receiveShadow = true
  mesh.scale.setScalar(ball.r)
  return mesh
}
