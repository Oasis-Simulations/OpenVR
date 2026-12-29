// Rebuild the inventory thumbnails from the same meshes, materials, and
// lighting as the workbench. The shipped game only needs the small atlas.
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const target = new URL('../games/tops/', import.meta.url)
const { outputFiles } = await build({
  stdin: {
    resolveDir: fileURLToPath(target),
    contents: `
      import * as THREE from 'three'
      import {component,finishes} from './model.js'
      import {catalog,presets} from './parts.js'
      import {lighting} from './lighting.js'
      const renderer=new THREE.WebGLRenderer({alpha:true,antialias:true})
      renderer.toneMapping=THREE.NeutralToneMapping
      const s=144
      renderer.setSize(s*8,s*3)
      const scene=new THREE.Scene()
      lighting(scene)
      const camera=new THREE.OrthographicCamera(-1,1,1,-1,.1,40)
      camera.position.z=8
      const materials=finishes(null)
      renderer.setScissorTest(true)
      for (const [row,part] of ['wheel','track','tip'].entries()){
        for(let i=0;i<catalog[part].length;i++){
          const piece=component(part,{...presets[0],[part]:i},materials)
          const pose=new THREE.Group()
          pose.add(piece)
          const bounds=new THREE.Box3().setFromObject(piece)
          piece.position.sub(bounds.getCenter(new THREE.Vector3()))
          const radius=Math.max(...bounds.getSize(new THREE.Vector3()).toArray())*.5
          pose.rotation.set([.72,.36,-.26][row],.42,.16,'ZXY')
          pose.scale.setScalar((row===2?.81:.87)/radius)
          scene.add(pose)
          renderer.setViewport(i*s,(2-row)*s,s,s)
          renderer.setScissor(i*s,(2-row)*s,s,s)
          renderer.render(scene,camera)
          scene.remove(pose)
        }
      }
      window.icons=renderer.domElement.toDataURL('image/webp',.97)
      renderer.dispose()
    `,
  },
  bundle: true,
  write: false,
  format: 'iife',
})
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  await page.addScriptTag({ content: outputFiles[0].text })
  const icons = await page.evaluate(() => window.icons)
  if (!icons?.startsWith('data:image/webp;')) throw Error('Could not render the parts atlas')
  await writeFile(new URL('assets/parts.webp', target), Buffer.from(icons.split(',')[1], 'base64'))
} finally {
  await browser.close()
}
