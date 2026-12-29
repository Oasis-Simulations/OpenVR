# Standalone VR adapter

`attachOpenVR` puts an existing Three.js WebGL game in a headset. The game runs in the headset's own browser. There is no video stream, paired computer or account. The game keeps its renderer, scene, camera, loop and controls, and nothing changes until the player chooses **Enter VR**.

Use it with games you own or are authorized to modify.

```js
// After the game creates its renderer, scene and camera:
const vr = OpenVRAdapter.attachOpenVR({ renderer, scene, camera })
```

As a module, import it from the package: `import { attachOpenVR } from '@oasis-simulations/openvr'`. For a script tag, bundle `src/adapter.ts` with esbuild as an IIFE with the global name `OpenVRAdapter`. That file is about 31 KB minified. It contains no Three.js, because it takes the classes it needs from the game's own copy.

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `renderer`, `scene`, `camera` | required | A `THREE.WebGLRenderer`, `Scene` and `PerspectiveCamera`. |
| `mode` | `'first-person'` | `'third-person'` keeps the game's chase camera and gives the right stick to its orbit. |
| `unitsPerMeter` | `1` | Game units in one real metre. Sets eye separation and how far leaning moves the player. |
| `keys` | see below | The key or mouse button that the game expects for each action. |
| `aim` | `'controller'` | First person only. `'head'` aims where the player looks. |
| `snapTurnDegrees` | `30` | Size of one snap turn. |
| `levelHorizon` | First person `true`, third person `false` | Set to `true` for a level view. With `false` the view keeps the camera's pitch so the player stays in frame in overhead games. |
| `menu` | `[]` | Extra VR menu buttons: `{ label: 'Map', key: 'KeyM' }` or `{ label: 'Play', click: '#play' }`. |
| `hud` | none | A selector or element whose text stays visible in the headset, such as `'#score, #health'`. |
| `button` | floating | An element to hold the Enter VR button, or `false` for none. |
| `onInput` | none | Handle input yourself. Return `true` to skip the keyboard or mouse event. |
| `onError` | none | Receives errors from the page button. |
| `THREE` | found | The game's namespace. Only needed if its scene never contains a `Mesh`. |

`attachOpenVR` throws if an option is invalid. A second call with the same renderer returns the first adapter.

## Result

| Member | Meaning |
| --- | --- |
| `enter()` | Starts VR and resolves with the `XRSession`. Call it directly from a click, with nothing awaited first. |
| `exit()` | Ends VR. The game continues on the page. |
| `dispose()` | Ends VR, then removes the button and every hook. |
| `recenter()` | Moves the player's head back to the game camera. |
| `session` | The current `XRSession`, or `null`. |
| `status()` | Availability, a plain message, frame count, aim method and menu state. |

`status().aim` is `'mouse'` when the game's mouse look follows the player, `'camera'` when the adapter turns the camera itself, `'searching'` while neither has worked yet, and `'off'` in third person.

## Controls

| Controller | Action | Default input |
| --- | --- | --- |
| Left stick | `moveForward`, `moveBack`, `moveLeft`, `moveRight` | W, S, A, D |
| Right trigger | `fire` | `Mouse0` |
| Left trigger | `aim` | `Mouse2` |
| A | `jump` | `Space` |
| B | `crouch` | `KeyC` |
| X | `reload` | `KeyR` |
| Right grip | `interact` | `KeyE` |
| Left grip | `sprint` | `ShiftLeft` |
| Right stick, first person | Snap turn. Up and down: `previousItem`, `nextItem` | `WheelUp`, `WheelDown` |
| Right stick, third person | Game camera orbit, or snap turn if the game has none | Mouse movement |
| Right stick press | Recenter | |
| Y | OpenVR menu | |

Values are [`KeyboardEvent.code`](https://developer.mozilla.org/docs/Web/API/KeyboardEvent/code) names, `Mouse0` to `Mouse2`, `WheelUp` or `WheelDown`. A list sends several at once and `null` sends nothing. `pause` is also an action, `Escape` by default.

```js
attachOpenVR({ renderer, scene, camera, keys: { fire: 'KeyF', crouch: ['ControlLeft', 'KeyC'], reload: null } })
```

In first person the left stick walks where the player looks, even while the game aims elsewhere. WASD has eight directions, so the result can be up to 22.5° off.

The menu has Resume, Pause, Recenter, Exit VR, Enter, Tab and number keys 1 to 4, your `menu` items, and up to four buttons that are visible on the page. Point either controller and pull its trigger. Opening it releases all held input. It does not pause the game by itself, since the game may be online.

### Handling input yourself

```js
attachOpenVR({ renderer, scene, camera, onInput(input) {
  if (input.type === 'action' && input.action === 'fire') { player.setTrigger(input.pressed); return true }
} })
```

| `type` | Fields |
| --- | --- |
| `action` | `action`, `pressed` |
| `move` | `x`, `y` from the left stick while it is moved. `0, 0` marks the end when you handle it. |
| `look` | `x`, `y`, `dt` from the right stick, in third person |
| `aim` | `origin` and `direction` in game units, every frame in first person |

Returning `true` for `aim` stops all steering of the game camera. Use it for games that can fire along a separate ray.

## How it works

**Camera.** The adapter renders through its own tracked camera. It rebuilds that camera's position from the game camera every frame, so games can write their camera whenever they like and nothing accumulates. The real head position on entry matches the game's eye height, so the two heights never add up. Position is never written to the game camera.

**Aim.** Most games own their yaw and pitch and rewrite the camera on each update. The adapter measures how far the game turns for one small mouse movement, then sends the movement needed to reach the player's aim. This adapts to sensitivity, inversion and smoothing. If a free camera ignores the mouse, the adapter sets its rotation directly. The ring marks where the game really aims.

**Loop.** The game's `setAnimationLoop` callback keeps running. Browsers suspend `window.requestAnimationFrame` in VR, so the adapter runs those callbacks in headset frames and returns them on exit. If the game stops drawing while paused, the adapter draws its last scene so the view still follows the head.

**Pointer lock.** VR has no pointer lock. The adapter answers the game's lock checks during the session, then reports an unlock on exit so the game can pause.

**Games with VR.** If the game enables `renderer.xr` itself, the adapter hides its button, and `enter()` reports why.

## Limits

- WebGL only. `WebGPURenderer` is rejected.
- Postprocessing is skipped. A composer's world pass goes straight to the headset, without bloom, grading or similar effects.
- Flat overlays drawn with an orthographic camera do not appear. HTML does not appear either, except for text chosen with `hud` and buttons in the menu.
- Only one view is shown. Split screen and scissored minimaps on the main canvas are left out. Minimaps drawn to a texture work.
- The scene must be drawn with `renderer.render(scene, camera)`. Custom WebGL on the default framebuffer will not reach the headset.
- Walking around the room moves the view, not the game's character. Players can lean through walls.
- A weapon attached to the game camera stays with the game camera and points where it aims. It is not attached to the hand.
- Synthetic events have `isTrusted: false`. Games that reject them need `onInput`.
- Gamepad API, touch joysticks and drag-to-look controls such as `OrbitControls` are not driven. Use `onInput`, or accept snap turns in third person.
- Controllers are required. Hand tracking is not requested.
- Comfort settings such as a vignette are not included. Head bob, shake and forced camera turns from the game reach the player.
- Games drawing 60 frames a second comfortably on a desktop can still be too slow for a headset, which draws two views at 72 Hz or more.

## Tests

```sh
npx tsc --noEmit
node --test test/adapter.test.mjs
node test/adapter-browser.mjs            # or add a word to run matching checks
OPENVR_TEST_THREE=/path/to/node_modules/three node test/adapter-browser.mjs
```

None of these read or write `dist`. The browser checks run eight small original games, minified, against an emulated Quest 3 (IWER in Chromium). They read pixels from both eyes and compare them with the tracked pose.

Results on 28 December 2026:

- 13 unit tests passed.
- 22 browser checks passed on each of Three.js 0.185.1, 0.160.1, 0.150.1 and 0.137.5.
- One check supplies projection layers with multisampling, the path Three.js takes on a Quest. IWER does not emulate that binding, so the test provides a small stand-in.

The adapter has not been run on a physical headset. Emulation does not show frame rate, comfort, controller feel or how the headset browser handles focus and permissions.
