import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { canvasMap, mesh } from './mesh.js'

import { colors } from './catalog.js'
import { livery } from './livery.js'

const pad = 8
// Each computer pilot keeps their own number, livery, trim and brake
// lights. Pack the UV sheets vertically and bake surface properties into
// vertices, so one draw covers the entire hull in each camera.
export function packRival(root, build, paint, tail) {
  const tiles = new Map()
  let height = 48,
    width = 0
  for (const part of root.children) {
    const map = part.material.map
    if (!map || tiles.has(map)) continue
    const { width: w, height: h } = map.image
    tiles.set(map, { w, h, y: height + pad })
    height += h + 2 * pad
    width = Math.max(width, w + 2 * pad)
  }
  const atlas = sheet(build, width, height, tiles)
  root.userData.layout = { width, height, tiles: Array.from(tiles, ([map, tile]) => [map.name, tile]) }
  const geometries = []
  for (const part of root.children) {
    const mat = part.material,
      geo = part.geometry,
      uv = geo.attributes.uv
    const color = new T.BufferAttribute(new Float32Array(uv.count * 3), 3)
    const coating = new T.BufferAttribute(new Uint8Array(uv.count * 3), 3, true)
    const tile = tiles.get(mat.map)
    for (let i = 0; i < uv.count; i++) {
      if (tile) uv.setXY(i, (pad + uv.getX(i) * tile.w) / width, 1 - (tile.y + (1 - uv.getY(i)) * tile.h) / height)
      else uv.setXY(i, mat === paint ? 0.25 : 0.75, 1 - 24 / height)
      if (mat === paint) color.setXYZ(i, 1, 1, 1)
      else color.setXYZ(i, mat.color.r, mat.color.g, mat.color.b)
      coating.setXYZ(i, mat.metalness ?? 0, mat.roughness ?? 1, mat === tail ? 1 : 0)
    }
    geo.setAttribute('color', color)
    geo.setAttribute('coating', coating)
    geometries.push(geo)
    mat.map?.dispose()
    mat.dispose()
  }
  const joined = mergeGeometries(geometries)
  for (const g of geometries) g.dispose()
  root.clear()
  skin(root, joined, atlas, tail)
}

function skin(root, joined, atlas, tail) {
  const material = new T.MeshStandardMaterial({ map: atlas, vertexColors: true })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.brakeColor = { value: tail.color }
    shader.vertexShader = `
      attribute vec3 coating;
      varying vec3 finish;
      ${shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nfinish=coating;')}
    `
    shader.fragmentShader = `
      uniform vec3 brakeColor;
      varying vec3 finish;
      ${shader.fragmentShader
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=finish.y;')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=finish.x;')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=brakeColor*finish.z;')}
    `
  }
  mesh(root, joined, material)
}

function sheet(build, width, height, tiles) {
  return canvasMap(width, height, (ctx) => {
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, width, height)
    ctx.fillStyle = colors[build.paint][1]
    ctx.fillRect(0, 0, width / 2, 48)
    for (const [map, { w, h, y }] of tiles) {
      const image = map.image
      ctx.drawImage(image, pad, y)
      // Duplicate the border texels to insulate the lower mip levels.
      ctx.drawImage(image, 0, 0, w, 1, pad, y - pad, w, pad)
      ctx.drawImage(image, 0, h - 1, w, 1, pad, y + h, w, pad)
      ctx.drawImage(image, 0, 0, 1, h, 0, y, pad, h)
      ctx.drawImage(image, w - 1, 0, 1, h, w + pad, y, pad, h)
    }
  })
}

export function variant(template, build) {
  const root = new T.Group()
  const { layout, stern, nozzles } = template.userData
  const { width, height, tiles } = layout
  const maps = tiles.map(([key, tile]) => [livery(build, key, true), tile])
  const atlas = sheet(build, width, height, maps)
  for (const [map] of maps) map.dispose()
  const tail = { color: new T.Color(0xff3016) }
  root.userData = { stern, nozzles, tail }
  skin(root, template.children[0].geometry, atlas, tail)
  return root
}
