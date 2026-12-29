import * as T from 'three'
import { swell } from './waves.js'

// Four instanced parts share one set of transforms. One setColorAt call
// per lane gives the port and starboard rows their navigation colours.
export function markers(group, locations, chop, night) {
  const layer = (a, b, h, y, material) => {
    const geo = new T.CylinderGeometry(a, b, h, 11)
    geo.translate(0, y, 0)
    const layer = new T.InstancedMesh(geo, material, locations.length)
    group.add(layer)
    return layer
  }
  const body = layer(0.45, 0.72, 1.53, 1.12, new T.MeshLambertMaterial())
  const light = new T.MeshBasicMaterial({ color: 0xf4faff })
  const base = layer(0.69, 0.94, 1.53, 0.09, new T.MeshLambertMaterial({ color: 0x0a1720 }))
  const stripe = layer(0.55, 0.594, 0.29, 1.35, light)
  const lamp = layer(0.32, 0.39, 0.14, 1.94, night ? new T.MeshBasicMaterial({ color: 0xffe7a5 }) : light)
  body.instanceMatrix.setUsage(T.DynamicDrawUsage)
  base.instanceMatrix = stripe.instanceMatrix = lamp.instanceMatrix = body.instanceMatrix
  const color = new T.Color()
  locations.forEach(({ side }, i) => body.setColorAt(i, color.set(side < 0 ? 0xfa3724 : 0xffdd08)))
  const normal = new T.Vector3(),
    dummy = new T.Object3D()
  return (t) => {
    for (let i = 0; i < locations.length; i++) {
      const { x, z } = locations[i]
      swell(x, z, t, chop, normal)
      dummy.position.set(x, normal.y * 0.93, z)
      dummy.rotation.set(normal.z * 0.81, 0, -normal.x * 0.81)
      dummy.updateMatrix()
      body.setMatrixAt(i, dummy.matrix)
    }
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
