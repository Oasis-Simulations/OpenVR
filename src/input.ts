import { Matrix4, Mesh, MeshBasicMaterial, Raycaster, SphereGeometry, Vector3, type Scene } from 'three'
import type { Panel } from './panel.js'

// A poke latches at 9 mm. Keep it latched while withdrawing through the
// release band or overshooting the panel. A ray mustn't also fire up close.
export function contact(z: number, down: boolean) {
  return down ? z <= 0.016 : z >= -0.065 && z <= 0.009
}

export function trackInput(session: XRSession, space: XRReferenceSpace, panel: Panel, scene: Scene) {
  const geometry = new SphereGeometry(0.005, 12, 8)
  const material = new MeshBasicMaterial({ color: 0x71ffdf, depthTest: false })
  function makePointer() {
    const dot = new Mesh(geometry, material)
    dot.renderOrder = 10
    dot.visible = false
    scene.add(dot)
    return { dot, down: false, last: -Infinity, lastPoint: new Vector3() }
  }
  const pointers = new Map<XRInputSource, ReturnType<typeof makePointer>>()
  const matrix = new Matrix4(), point = new Vector3(), local = new Vector3()
  const ray = new Raycaster()
  const mesh = panel.mesh

  function aim(source: XRInputSource, frame: XRFrame, select: boolean) {
    let pointer = pointers.get(source)
    if (!pointer) pointers.set(source, pointer = makePointer())
    const { dot } = pointer
    dot.visible = false
    if (!mesh.visible || session.visibilityState !== 'visible') return
    const tip = source.hand?.get('index-finger-tip')
    const pose = tip && frame.getJointPose?.(tip, space)
    if (pose) {
      point.setFromMatrixPosition(matrix.fromArray(pose.transform.matrix))
      mesh.worldToLocal(local.copy(point))
      if (Math.abs(local.x) <= 0.5 && Math.abs(local.y) <= 0.5 && local.z < 0.055) {
        const touching = contact(local.z, pointer.down)
        dot.visible = local.z >= -0.065
        dot.position.copy(point)
        if (touching && !pointer.down) {
          const now = performance.now()
          if (now - pointer.last >= 240 || pointer.lastPoint.distanceTo(point) >= 0.008) {
            panel.press(local.x + 0.5, local.y + 0.5)
            pointer.last = now
            pointer.lastPoint.copy(point)
          }
        }
        pointer.down = touching
        return
      }
    }
    pointer.down = false
    const target = frame.getPose(source.targetRaySpace, space)
    if (!target) return
    matrix.fromArray(target.transform.matrix)
    ray.ray.origin.setFromMatrixPosition(matrix)
    ray.ray.direction.set(0, 0, -1).transformDirection(matrix)
    const hit = ray.intersectObject(mesh, false)[0]
    if (!hit?.uv) return
    dot.visible = true
    dot.position.copy(hit.point)
    if (select) panel.press(hit.uv.x, hit.uv.y)
  }

  const select = (event: XRInputSourceEvent) => aim(event.inputSource, event.frame, true)
  session.addEventListener('selectstart', select)
  return {
    update(frame: XRFrame) {
      const sources = Array.from(session.inputSources)
      for (const [source, { dot }] of pointers) {
        if (!sources.includes(source)) {
          dot.removeFromParent()
          pointers.delete(source)
        }
      }
      for (const source of sources) aim(source, frame, false)
    },
    dispose() {
      session.removeEventListener('selectstart', select)
      for (const { dot } of pointers.values()) dot.removeFromParent()
      geometry.dispose()
      material.dispose()
    },
  }
}
