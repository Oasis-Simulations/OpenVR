import type { WebGLRenderer } from 'three'

export type Mode = 'immersive-vr' | 'immersive-ar'

export async function supports(mode: Mode) {
  try { return !!await navigator.xr?.isSessionSupported(mode) }
  catch { return false }
}

/** Call from a genuine click. Keep your renderer.setAnimationLoop and scene. */
export async function enterXR(renderer: WebGLRenderer, mode: Mode = 'immersive-vr',
  space: 'local' | 'local-floor' = 'local-floor', features: string[] = []) {
  if (!navigator.xr) throw Error('OpenVR needs a WebXR browser on HTTPS or localhost.')
  if (renderer.xr.getSession()) throw Error('This renderer already has an XR session.')
  const session = await navigator.xr.requestSession(mode, {
    requiredFeatures: [space], optionalFeatures: ['hand-tracking', ...features],
  })
  try {
    renderer.xr.enabled = true
    renderer.xr.setReferenceSpaceType(space)
    await renderer.xr.setSession(session)
    return session
  } catch (error) {
    await session.end().catch(() => {})
    throw error
  }
}
