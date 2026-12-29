# Tops

Choose a top for each side, pick **Battle**, and wait for **3, 2, 1, Rip!** Pull the yellow T-handle back and let go. A fast draw spins the top faster and releases it into the bowl sooner. Try sweeping a taut cord sideways. The arrows on the bowl trace the start of your run.

## Play

Open the standalone `Tops.html` in a WebGL 2 browser, or run these commands from the repository root with Node 22.13 or newer.

```sh
npm ci
npm run dev:tops
```

Open [localhost:5173](http://localhost:5173/). Use `npm run dev:tops -- --port 5801` to choose another port.

| Input | Launch after the cue | Aim | Strike | Pause or back |
| --- | --- | --- | --- | --- |
| Mouse or touch | Drag back and release | Pull diagonally | Click or tap the bowl or Strike | Pause button |
| WebXR controllers | Hold either trigger, tug that controller back and release | Angle your tug or squeeze the other grip and move the launcher | Trigger or A | B |
| Gamepad | Flick the right stick down or squeeze RT and release. Holding A charges over time | Angle the right stick | A, X or RT | B or Menu |
| Keyboard | Hold Space or Enter and release | Hold a left or right arrow during the draw | Space or Enter | Esc or P |

On a gamepad, use the D-pad or left stick and A to navigate. On a keyboard use the arrows, Tab and Enter. **M** toggles sound and **F** toggles fullscreen when available. If the browser blocks audio from a gamepad, click the sound button.

A full tracked pull is about 19 cm. You can launch with a shorter stroke. Pulling through the end of the cord releases it automatically. You can rest your hand on the grip during the countdown, but only movement after the cue counts. There is no timeout while waiting for your pull.

## Win a round

Outlast the other top or knock it over a low yellow section of the rim. The score marks beside each name track round wins. Open the mode button at the top of the selection screen to change the match length or switch modes.

- **VS CPU** offers Easy, Normal and Hard rivals. You have one Strike per round, available after 1.15 seconds if you have enough spin. It spends 450 RPM on a dash toward your rival. Strike while they are near a yellow exit, or save it for the incoming strike warning. If you hit during the wind-up, you interrupt their attack. Easy rivals never strike.
- **Local 2P** uses one shared device. Player 1 pulls first. Their launch stays locked while Player 2 takes the controls and pulls after a new countdown. Both tops then detach together. The tops fight automatically so neither player needs the controls during the battle.
- **Solo spin** uses one top and keeps a personal best spin time. The selection screen also shows your fastest launch across modes.

## Warehouse

Choose **Customize** under either top. Drag the model to turn it over or use the right stick. Tap an exposed component or choose its tab. **Assemble** and **Explode** switch views. On keyboard and gamepad, X toggles the view. Changes in the stat bars compare your work with the currently equipped build.

| Component | What to try |
| --- | --- |
| Core | Start with Pegasus for fast attacks or Leone for a steadier build. The core also determines the crest. |
| Casing | Storm hits hard. Rock resists knockback. Burn conserves spin. Siphon takes 1.9% of the opponent's remaining RPM on contact at level 1, up to 2.8% at level 4. The purple stream shows where the spin went. |
| Track | Try Low for attack, Shield for defense, High for stamina or Wing for a mix. |
| Tip | Rubber flat grips the bowl and runs wide. Metal ball resists impacts. Steel point conserves spin. Try the other profiles to tune the orbit. |
| Paint | Choose from ten crystal colors and four metal finishes. Paint is free. |

Each side has 12 editable builds and its own part levels. An upgrade follows that specific part across the same side's builds. Both sides spend from a shared balance that starts at 360 credits. Each completed battle round pays 80 credits plus a bonus for beating the CPU. Solo runs pay 50. Levels 2, 3 and 4 cost 80, 160 and 280 credits respectively.

**Equip** confirms the changes and spends the displayed credits. The back arrow discards the draft. **Reset** restores that slot's original parts and paint while preserving past purchases. The game saves equipped builds, credits, records and settings in local browser storage. Use the same browser profile and address to resume. Private browsing or blocking storage can limit progress to one session.

## Headset setup

Use `npm run build:tops` and serve the ZIP's extracted `index.html` on a trusted HTTPS site. Open the site in an immersive WebXR browser and choose **Enter VR**. The table is positioned from your eye height and facing direction. For a USB development headset already authorized for Android Debug Bridge, run `npm run dev:tops`, then `adb reverse tcp:5173 tcp:5173` in another terminal. Open [localhost:5173](http://localhost:5173/) on the headset. Remove the forwarding rule afterward with `adb reverse --remove tcp:5173`.

Aim a controller at a menu button and pull the trigger. The grip on your other controller lets you position the launcher in the near half of the bowl. Pause and choose **Center view** to place the table again. **Exit VR** returns to the desktop. Headset tracking, haptics and performance depend on the hardware and browser.

## Build and verify

- `npm run build:tops` writes `dist/Tops.html` and `dist/Tops.zip`. Each contains the game, assets and license notices. The desktop version works offline.
- `node --test test/tops.test.mjs` runs the launch, physics, match and inventory tests.
- `npm run test:tops` also plays through the game in Chromium using Playwright and a stereo Quest 3 emulator. The browser checks require WebGL 2. Install Chromium with `npx playwright install chromium` if needed.
- `node scripts/tops-icons.mjs` regenerates the parts thumbnails from the component meshes after modeling changes.

The [launch sampler](launcher.js) measures cord travel and speed over a rolling 90 ms window. The [battle simulation](battle.js) advances at 120 ticks per second. The [rendering code](scene.js) uses a slower stroboscopic rotation so the physical shapes stay readable at high RPM. See the [asset credits](assets/NOTICE.txt) and [artwork notes](assets/artwork.md).
