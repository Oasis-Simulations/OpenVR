# Port one task to VR

Pick one action and the visible state that proves it happened. For a pump simulator, change the duty pump and check the running indicator. Try it on the original page, in the desktop 3D preview and in a headset. Returning to the original page should show the same state.

## A component on an existing page

Use the [single script](../README.md#add-vr-to-your-page) for a static selector. To control placement or mounting, load the script **without** `data-target` and call the API after the DOM exists.

```html
<section id="controls" style="width:320px;padding:24px;background:white;color:black">
  <button id="pump">Start pump</button>
  <output id="status">Stopped</output>
</section>
<div id="launcher"></div>
<script src="./openvr.js"></script>
<script>
  const pump = document.querySelector('#pump')
  const statusText = document.querySelector('#status')
  pump.onclick = () => {
    const running = statusText.value === 'Running'
    statusText.value = running ? 'Stopped' : 'Running'
    pump.textContent = running ? 'Start pump' : 'Stop pump'
  }
  const view = OpenVR.mount('#controls', {
    controls: document.querySelector('#launcher'),
    width: 0.52,
    distance: 0.55
  })
</script>
```

OpenVR copies the panel's common resolved styles and maps texture hits to the original CSS pixels. Aim for a self-contained panel with large buttons, a solid background and no nested scroll container. Keep the element mounted and laid out. If a router replaces it, dispose the old view and mount again.

## Use a module in an app

Download the [package archive](https://github.com/Oasis-Simulations/OpenVR/releases/download/v0.1.0/oasis-simulations-openvr-0.1.0.tgz) from the private release. From the project that will use it, run the following with the archive's actual path.

```sh
npm install ./oasis-simulations-openvr-0.1.0.tgz three@0.185.1
```

Alternatively, from a checkout of this repo run `npm ci` and `npm pack` to build the archive. The module uses the app's Three.js peer dependency. Choose the module when the app already bundles Three.js. The standalone script includes its own copy.

For React, attach a ref to the panel. The effect below also works when development mode mounts an effect twice.

```jsx
import { useEffect, useRef } from 'react'
import { mount } from '@oasis-simulations/openvr'

export function HeadsetPanel({ children }) {
  const ref = useRef(null)
  useEffect(() => {
    const viewer = mount(ref.current)
    return () => { void viewer.dispose() }
  }, [])
  return <section ref={ref}>{children}</section>
}
```

## API

`mount(selectorOrElement, options?)` returns a viewer. The buttons check support independently for VR and AR. Use `viewer.preview()`, `viewer.enter('immersive-vr')`, `viewer.enter('immersive-ar')`, `viewer.close()` or `viewer.dispose()` for programmatic control. Call entry from a user gesture and catch failures. The built-in buttons already handle errors. Read `viewer.panel` or `viewer.session` while active.

| Option | Default | Use |
| --- | --- | --- |
| `controls` | Floating launcher | Container element for the buttons. Keep it outside the source. |
| `distance` | 0.58 m | Distance from the initial viewer pose. |
| `width` | 0.72 m | Physical width. The standalone viewer shrinks tall cards to fit unless you specify a width. |
| `scale` | 1.5 | HTML texture pixels per CSS pixel. The longest edge is capped at 2048. |
| `fps` | HTML 8, canvas 30 | Limit automatic texture updates. Input can refresh sooner. Video uses decoded frames. |
| `css` | Copy common resolved styles | Provide a complete stylesheet string for a stable component to avoid reading each element's styles. Use self-contained selectors and assets. |
| `onXRFrame` | None | `(time, frame) => void` runs before texture updates in XR. Use it for a live canvas if the browser pauses window animation frames. |
| `onError` | Built-in message | Receive viewer errors. A standalone panel reports errors to the console by default. |

An HTML mutation marks the panel dirty. The renderer allows one decode at a time, skips idle uploads and refreshes immediately after a press. Call `viewer.panel?.refresh()` after an otherwise invisible change such as a theme applied above the source. Avoid serializing a large page on every frame. For a moving chart, use a canvas or draw only its changing values. See [the demo](../demo/demo.js).

## Put a panel on a 3D object

`createPanel(element, options?)` accepts the panel options above except `controls`, `distance` and `onXRFrame`. Your app owns the camera, scene and input. Use a single animation loop and perform raycasts against the closest visible interactive surface. Place the plane with the front facing local +Z. Adjust the example transform to match the model.

```js
import { createPanel } from '@oasis-simulations/openvr'

const panel = createPanel(document.querySelector('#controls'), { width: 0.32 })
cabinetDoor.add(panel.mesh)
panel.mesh.position.set(0, 0.15, 0.002)

renderer.setAnimationLoop(time => {
  panel.update(time)
  renderer.render(scene, camera)
})

// Call once on trigger-down, pinch start or an undragged desktop click.
function select(hit) {
  if (hit?.object === panel.mesh && hit.uv) panel.press(hit.uv.x, hit.uv.y)
}
// Call panel.dispose() when removing the panel.
```

Three.js UVs use bottom-left as the origin. OpenVR handles the Y flip and maps the hit to a pointer down, pointer up and click. `panel.mesh.visible` becomes true after the first paint. `panel.paints` counts HTML paints or canvas upload requests. `panel.refresh()` requests an immediate update on the next frame. The low-level API leaves picking and hand input to the host scene.

## Keep an existing Three.js scene

Use the [working fan example](../examples/three.js) as a reference. Express dimensions in metres, place the model in front of the user, and keep a desktop camera reset for when the session ends. A single `renderer.setAnimationLoop` lets Three.js drive either display. For a custom engine, use its own XR session integration.

```js
import { enterXR, supports } from '@oasis-simulations/openvr'

button.hidden = !(await supports('immersive-vr'))
button.onclick = async () => {
  try {
    const session = await enterXR(renderer)
    session.addEventListener('end', restoreDesktopCamera, { once: true })
  } catch (error) {
    statusElement.textContent = error.message
  }
}
```

`enterXR(renderer, mode = 'immersive-vr', space = 'local-floor')` requests the chosen reference space and optional hand tracking. The drop-in viewer uses `local` and places the panel once relative to the starting head pose. For passthrough, also use an alpha-enabled renderer and clear the scene background. The device controls the available blend mode. See [Three.js WebXRManager](https://threejs.org/docs/pages/WebXRManager.html) and [WebXR session options](https://developer.mozilla.org/en-US/docs/Web/API/XRSystem/requestSession).

## Headset setup

1. Serve the app or extracted demo at a trusted HTTPS address accessible to the headset. A laptop's localhost is local to that laptop. For an Android device with USB debugging already configured, [forward device port 5173 to localhost:5173](https://developer.chrome.com/docs/devtools/remote-debugging/local-server/) to test the local server.
2. Open the page in a WebXR browser. If only **Preview in 3D** appears, check the URL, headset support, browser permissions and any embedding policy. [WebXR permission requirements](https://developer.mozilla.org/en-US/docs/Web/API/WebXR_Device_API/Permissions_and_security) apply. A regular HTTP LAN address isn't sufficient.
3. Select **Enter VR** or **In my room**. Start facing the intended work area. Use the mint aiming dot and trigger or pinch. For touch, press with the index fingertip and lift clear. Unsupported hand tracking still leaves controller input available on devices with controllers.
4. Verify the actual button, state change, repeat handling and exit on hardware. Check both hands, text clarity, reach, sustained frame time and interruption recovery. Retain the original accessible browser interface.

## When to use a different path

- **Outside websites and frames.** Install the script where the application runs. The viewer doesn't fetch arbitrary URLs or capture another tab.
- **Complex layouts.** The [SVG capture](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Element/foreignObject) is a reconstruction. OpenVR inlines readable images and can request up to 12 same-origin WOFF font files for active families. Each font must be at most 512 KiB. Cross-origin fonts, CSS background URLs, complex pseudo-elements, shadow roots, nested media, transforms and scrolled content may differ or disappear. Use system fonts or embedded assets. Choose a smaller card or supply its stylesheet. Content policies must allow the script, its styles and data images. Keep sensitive data out of captured panels.
- **Text, scrolling, sliders and gestures.** The viewer implements taps. Use real buttons for common actions, including next and previous page, or implement dedicated controls. Synthetic events cannot unlock protected browser features. Start audio from a real user gesture.
- **Video and canvas.** Select the element itself. Use readable same-origin or CORS-enabled media. Load and start video with your page's playback controls. Native video controls aren't part of the texture. For a 2D canvas, use its normal click handler and map CSS coordinates to backing pixels. See the demo's `onXRFrame` hook. Avoid driving a simulation twice.
- **WebGL and physical interaction.** A cleared WebGL drawing buffer can yield a blank texture. Integrate the original renderer for stereo depth. Hinges, tools, collisions, motion constraints and locomotion need application logic. [Oasis implementation notes](principles.md) cover these cases.
