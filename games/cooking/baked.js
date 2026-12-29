import light from './assets/light.bin'
import { lightSurfaces } from './light-surfaces.js'
import { unpackSurfaces } from './surfaces.js'

export function applyLighting(root) {
  if (!light.length) return
  if (!unpackSurfaces(lightSurfaces(root), light)) {
    console.warn('Kitchen geometry changed. Regenerate the static lighting.')
  }
}
