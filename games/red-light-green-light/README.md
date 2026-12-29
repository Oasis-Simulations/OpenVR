# Red Light Green Light

Run 100 metres uphill in 60 seconds. You start as runner 001 among 127 computer-controlled competitors. The race waits for your first movement. Push forward to sprint. Let the stick centre as soon as the amber **Stop now** warning appears or the announcer starts saying “Red light.”

On red, any movement input beyond the stick dead zone gets you shot, including a sideways step or moving backwards. You can look around freely. Head and hand tracking never count as locomotion. Wait for green before moving again.

## Play

Open the standalone `Red-Light-Green-Light.html` in a WebGL 2 browser, or run these commands in the repository root with Node 22.13 or newer.

```sh
npm ci
npm run dev:race
```

Open [localhost:5173](http://localhost:5173/). Use `npm run dev:race -- --port 5801` to choose another port. If the browser blocks gamepad audio, click the sound button once.

| Input | Move | Look | Pause | Resume or retry |
| --- | --- | --- | --- | --- |
| Gamepad | Left stick | Right stick | Menu or B | A |
| VR controllers | Left stick, following your view | Head tracking or 30° right-stick turns | Right B | Right A or trigger |
| Touch | Left joystick | Right joystick or drag the scene | Pause button | On-screen button |
| Keyboard and mouse | WASD or arrows | Click and drag | Esc or P | Enter or Space |

Centre the left stick after a pause or retry. Press **X** on a gamepad or the left VR controller, or **R** on a keyboard, to restart from pause. **M** toggles sound. **F** toggles fullscreen where supported.

## Headsets

Use `npm run build:race` and serve the ZIP’s extracted `index.html` on a trusted HTTPS site. Open the site in a headset browser that supports immersive WebXR and select **Enter VR**. The address `localhost` on a separate headset refers to the headset itself.

For a USB-connected development headset already authorized for Android Debug Bridge, run `npm run dev:race`, then `adb reverse tcp:5173 tcp:5173` in a second terminal. Open [localhost:5173](http://localhost:5173/) on the headset. Remove the forwarding rule afterward with `adb reverse --remove tcp:5173`.

The game uses the controller sticks for travel and your physical eye height for the camera. It keeps head movement under your control during sprints and eliminations. Exit immersive mode through the headset’s system menu.

## Build and test

- `npm run build:race` writes the portable HTML file and `Red-Light-Green-Light.zip` under `dist/`. Both contain all assets and licenses. The desktop game works offline.
- `npm run test:race` runs the simulation tests, then plays through keyboard, dual-touch, gamepad and emulated Quest 3 sessions in Playwright. The browser checks require Chromium and WebGL 2.

The simulation lives in [race.js](race.js). Rendering uses Three.js, shared animation poses and different levels of detail for nearby and distant competitors. See the [asset credits](assets/NOTICE.txt) for the source models, motion, textures and fonts.
