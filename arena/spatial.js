import * as T from 'three'

// Local hints stay in the tracked hand and on the selected floor points.
export function spatialHints(scene) {
  const focus = new T.Group()
  const ball = new T.Mesh(new T.IcosahedronGeometry(.028, 2), new T.MeshBasicMaterial({ color: 0xffffe3 }))
  const rim = new T.Mesh(new T.TorusGeometry(.041, .002, 6, 40), new T.MeshBasicMaterial({ color: 0xff9c34 }))
  const mist = new T.Mesh(new T.SphereGeometry(.047, 16, 8), new T.MeshBasicMaterial({
    transparent: true, opacity: .32, blending: T.AdditiveBlending, depthWrite: false,
  }))
  focus.add(ball, rim, mist)
  focus.visible = false
  const markers = new T.InstancedMesh(new T.TorusGeometry(.096, .009, 6, 20),
    new T.MeshBasicMaterial({ transparent: true, opacity: .9, depthTest: false, depthWrite: false }), 256)
  markers.frustumCulled = false
  markers.renderOrder = 940
  markers.count = 0
  const pose = new T.Object3D()
  pose.rotation.x = -Math.PI / 2
  scene.add(focus, markers)
  return (state, camera, t) => {
    const g = state.gesture
    focus.visible = !!(state.xr && state.screen === 'game' && g?.left && (g.primed || g.charge))
    if (focus.visible) {
      focus.position.copy(g.left)
      focus.position.y += .07
      focus.lookAt(camera.getWorldPosition(new T.Vector3()))
      rim.rotation.y = Math.sin(t * 8) * .85
      focus.scale.setScalar(g.primed ? 1 : g.charge)
      const cooling = state.match.cool[g.primed ? 0 : 3]
      rim.material.color.set(cooling ? 0x8b9097 : g.primed ? 0xff9135 : 0xcd80ff)
      ball.material.color.set(cooling ? 0x475567 : g.primed ? 0xffdd89 : 0x9f38ec)
      mist.material.color.copy(rim.material.color)
    }
    markers.count = 0
    if (state.screen !== 'welcome' || !state.setup) return
    function mark(p, color) {
      if (markers.count >= 256) return
      pose.position.copy(p)
      pose.position.y += .03
      pose.updateMatrix()
      markers.setMatrixAt(markers.count, pose.matrix)
      markers.setColorAt(markers.count++, new T.Color(color))
    }
    for (const path of state.scan?.stairs ?? []) for (const p of path) mark(p, 0x9ad4ff)
    for (const entry of state.setup.entries) {
      if (entry.kind === 'stairs') for (const p of entry.path) mark(p, 0x72f5d6)
      if (entry.kind === 'spot') mark(entry.p, 0x72f5d6)
      if (entry.kind === 'cover') for (const route of entry.routes) mark(route[0], 0xffc363)
    }
    if (state.setup.first) mark(state.setup.first, 0xffc363)
    if (markers.count) {
      markers.instanceMatrix.needsUpdate = true
      markers.instanceColor.needsUpdate = true
    }
  }
}
