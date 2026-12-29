import * as T from 'three'
import { swell } from './waves.js'

// The four parts share one transform buffer. Compact the nearby buoys into
// its prefix, and only evaluate the six wave components within sight.
export function markers(group, locations, chop, night, cascades) {
  const layer = (a, b, h, y, material, open = false) => {
    const geo = new T.CylinderGeometry(a, b, h, 10, 1, open)
    geo.translate(0, y, 0)
    const layer = new T.InstancedMesh(geo, material, locations.length)
    layer.frustumCulled = false
    group.add(layer)
    return layer
  }
  const body = layer(0.45, 0.72, 1.53, 1.12, new T.MeshLambertMaterial())
  const light = new T.MeshBasicMaterial({ color: 0xf4faff })
  const base = layer(0.69, 0.94, 1.53, 0.09, new T.MeshLambertMaterial({ color: 0x0a1720 }))
  const stripe = layer(0.55, 0.594, 0.29, 1.35, light, true)
  const lamp = layer(0.32, 0.39, 0.14, 1.94, night ? new T.MeshBasicMaterial({ color: 0xffe7a5 }) : light)
  body.instanceMatrix.setUsage(T.DynamicDrawUsage)
  base.instanceMatrix = stripe.instanceMatrix = lamp.instanceMatrix = body.instanceMatrix
  const red = new T.Color(0xfa3724),
    yellow = new T.Color(0xffdd08)
  body.setColorAt(0, red)
  body.instanceColor.setUsage(T.DynamicDrawUsage)
  const normal = new T.Vector3(),
    dummy = new T.Object3D()
  return (t, player) => {
    let n = 0
    for (let i = 0; i < locations.length; i++) {
      const { x, z, side } = locations[i]
      const dist = (player.x - x) ** 2 + (player.z - z) ** 2
      if (dist > 365 ** 2) continue
      if (dist < 145 ** 2) {
        swell(x, z, t, chop, normal, cascades)
        normal.multiplyScalar(Math.min(1, (145 ** 2 - dist) / (145 ** 2 - 115 ** 2)))
      } else normal.set(0, 0, 0)
      dummy.position.set(x, normal.y * 0.93, z)
      dummy.rotation.set(normal.z * 0.81, 0, -normal.x * 0.81)
      dummy.updateMatrix()
      body.setMatrixAt(n, dummy.matrix)
      body.setColorAt(n, side < 0 ? red : yellow)
      n++
    }
    base.count = body.count = stripe.count = lamp.count = n
    body.instanceColor.clearUpdateRanges()
    body.instanceColor.addUpdateRange(0, n * 3)
    body.instanceColor.needsUpdate = true
    body.instanceMatrix.clearUpdateRanges()
    body.instanceMatrix.addUpdateRange(0, n * 16)
    body.instanceMatrix.needsUpdate = true
  }
}

export function cloth(material, time) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.windTime = time
    shader.vertexShader =
      'uniform float windTime;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      float phase=position.y*1.27+position.x*.51+windTime*6.;
      transformed.xz+=vec2(.21,-.32)*uv.x*(.74*sin(phase)+.26*sin(phase*1.85+uv.x*4.));
    `,
      )
  }
  return material
}
