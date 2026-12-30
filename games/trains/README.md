# Train Simulator

Step onto the platform, pick a train and take it out on the line. Release the brakes, ease the power on, and stop at the next marker on time. Every lever, switch, gauge and screen in the cab works.

## Play

Open the standalone `Train-Simulator.html` in a WebGL 2 browser, or run these commands from the repository root with Node 22.13 or newer.

```sh
npm ci
npm run dev:trains
```

Open [localhost:5173](http://localhost:5173/). Use `npm run dev:trains -- --port 5801` to choose another port.

New to this? Press **Drive**, open the doors with **O**, wait for the passengers, press **O** again, then hold **W**. The card at the top left always says what to do next. **P** hands the train to the autopilot so you can walk around or watch from outside.

## Trains

| Train | Modeled on | Type | Top speed |
| --- | --- | --- | --- |
| Coastliner 44 | Siemens Charger SC-44, 2017 | Diesel-electric | 125 mph |
| Evolution 4400 | GE ES44AC, 2005 | Diesel-electric | 75 mph |
| Forty Dash Two | EMD SD40-2, 1972 | Diesel-electric | 70 mph |
| Silver Comet | EMD F7A, 1949 | Diesel-electric | 102 mph |
| Northumbrian | LNER Class A3 4-6-2, 1928 | Express steam | 100 mph |
| Colossus | Union Pacific 4-8-8-4, 1941 | Articulated steam | 80 mph |
| Little Marlow | LMS Fowler 3F 0-6-0T, 1924 | Tank engine | 55 mph |
| InterCity Arrow | British Rail Class 43 HST, 1976 | Diesel-electric | 125 mph |
| Shirasagi 700 | JR Central N700S, 2020 | High-speed electric | 300 km/h |
| Weissblitz | Siemens Velaro / ICE 3, 2000 | High-speed electric | 320 km/h |
| Taurus 6400 | Siemens ES64U2 / Vectron, 2010 | Electric locomotive | 230 km/h |
| Crosstown | Kawasaki R160 / commuter EMU, 2008 | Electric multiple unit | 80 mph |

The names and liveries are fictional. Real locomotives informed the shapes, dimensions and performance. No railway or manufacturer has endorsed this game.

In the yard, use **Paint** to change the livery, the four paint colors, the pattern, number, name, weathering and horn. **Train** also sets which cars you pull and how many. Heavier trains accelerate and stop more slowly.

## Lines

| Line | Length | What to expect |
| --- | --- | --- |
| Sunshine Coast | 26 km | Grade crossings, sea bridges and palms |
| Glen Garrow Line | 24 km | Lochs, stone viaducts and a hard climb |
| Redrock Summit | 28 km | Long grades, sandstone cuts and a tall trestle |
| Eastern Express | 52 km | A high-speed line between city, sea and mountain |
| Alpine Main Line | 25 km | Long tunnels and viaducts under big peaks |

Pick a departure station, an hour from dawn to night, and the weather. Rain and snow reduce grip, so a heavy start can slip. **Timetable** scores your stops, punctuality and smoothness. **Free drive** removes the clock.

## Controls

| Action | Keyboard and mouse | Gamepad | VR controllers |
| --- | --- | --- | --- |
| Power and brake | **W** / **S**, or drag a lever | RT / LT | Grip a lever and move it, or right stick up / down |
| Train brake | **Q** / **E** | LT | Grip the brake lever |
| Look | Drag | Right stick | Turn your head, or right stick left / right |
| Walk inside | Arrows | Left stick | Left stick |
| Doors | **O** | A | B |
| Horn or whistle | Space | RB | A |
| Reverser or cutoff | **R** / **F** | Drag the lever | Grip the lever |
| Acknowledge the alerter | **C** | B | Press the button |
| Change view | **1** to **6** | Y | Y |
| Pause | Esc | Menu | X opens the tablet |

On touch screens, use the slider on the right for power and brake. The pause screen lists every key. Scroll over a lever to move it one notch.

**Easy start** releases the brakes and sets the reverser when you apply power. **Automatic fireman** keeps the fire and water going on steam engines. **Train protection** stops you for overspeed or a missed alerter. Turn them off for the full procedure. On steam engines, watch the boiler pressure, use a long cutoff to start and shorten it as you gain speed.

Walk through the door at the back of the cab to reach the coaches. Freight trains have no coaches to visit.

## Headset setup

Serve `dist/Train-Simulator.html` on a trusted HTTPS site and open it in an immersive WebXR browser. Choose **Enter VR**. You start on the platform with a tablet in front of you. Touch it or point and pull the trigger. For a USB development headset already authorized for Android Debug Bridge, run `npm run dev:trains`, then `adb reverse tcp:5173 tcp:5173` in another terminal and open [localhost:5173](http://localhost:5173/) on the headset.

The hands follow controllers or tracked fingers. Reach out, hold a lever with the grip and move it. You feel each notch. The game is best seated. **Recenter** on the tablet puts you back in the driver's seat. Headsets start on the **Low** graphics setting, which draws fewer trees, simpler wheels and fewer shadow maps.

## Build and verify

- `npm run build:trains` writes `dist/Train-Simulator.html` and a ZIP. Each contains the game, art, fonts and license notices, and works offline.
- `npm run build:trains -- --site` writes `dist/train-simulator/` for the Oasis launcher, with the artwork in separate files that browsers can cache. That copy has a link back to the launcher.
- `node --test test/trains.test.mjs` checks the physics, signals, steam and timetable. It also drives every train and every line from end to end on autopilot.
- `npm run test:trains` then plays the game in Chromium with a keyboard, mouse, touch screen and a stereo Quest 3 emulator. Set `TRAINS_URL` to test a hosted copy. Emulation cannot establish real-device comfort, tracking accuracy or frame rate.
- `node scripts/trains-thumbs.mjs` regenerates the train and line pictures after a modeling change. `scripts/trains-bake.mjs` rebuilds the bundled textures and plant sprites from their sources.
- `node scripts/trains-light.mjs <blender> [id,id...]` works out how light bounces around each cab and coach. Run it after you change the shape of an interior, or the game falls back to an even light for that room. Set `SAMPLES` to trade speed for quality.
- `scripts/trains-trees.py` turns tree scans into models light enough to pass by the hundred, and `scripts/trains-trees-pack.py` packs them. `scripts/trains-finish.py` packs the close-up surface scans for interiors. The first lines of each script give its command.

| Files | Purpose |
| --- | --- |
| [physics.js](physics.js), [service.js](service.js), [autopilot.js](autopilot.js) | Traction, air brakes, steam, signals, scoring and the self-driving mode |
| [routes.js](routes.js), [world.js](world.js), [terrain.js](terrain.js), [line.js](line.js) | Lines, streamed scenery, track, stations, bridges and tunnels |
| [plants.js](plants.js), [woods.js](woods.js), [ballast.js](ballast.js) | Distant plants, trees near the line and loose stones by the track |
| [sky.js](sky.js), [sunlight.js](sunlight.js), [film.js](film.js), [post.js](post.js) | Sky, layered sun shadows, exposure and color |
| [catalog.js](catalog.js), [bodies.js](bodies.js), [steam.js](steam.js), [running.js](running.js) | Train data, exteriors, wheels, trucks and couplers |
| [livery.js](livery.js), [metal.js](metal.js), [fittings.js](fittings.js) | Paint, metal, dirt and the parts fixed to the body |
| [cabs.js](cabs.js), [cabkit.js](cabkit.js), [displays.js](displays.js), [coaches.js](coaches.js) | Cab and coach interiors, instruments and screens |
| [forms.js](forms.js), [interior.js](interior.js), [unwrap.js](unwrap.js) | Rounded shapes, interior surfaces and baked light |
| [game.js](game.js), [session.js](session.js), [headset.js](headset.js), [input.js](input.js) | Views, the current run, VR and other input |

See the [asset credits](assets/NOTICE.txt).
