# OpenVR Tactical

[Play in Quest Browser or on desktop](https://openvr.dev/tactical/)

Win a first-person deathmatch by scoring 15 eliminations before the opposing squad. Choose **Start match** on desktop, **Enter VR** for the dockyard or **In my room** for mixed reality. Headset options appear when the browser reports support. The standalone game runs locally in the browser without an account.

To start from the [OpenVR game picker](https://openvr.dev/), choose **Enter VR** and launch **OpenVR Tactical**. To switch games, click the right stick or hold a left index pinch to pause, then select **Games**. This returns to the picker in the same headset session. Mixed reality is available on the standalone Tactical page.

## Try the gestures

Both gestures work with either kit in an immersive session. The HUD shows separate timers for Flash and Eye.

| Action | Tracked hands | Quest controllers |
| --- | --- | --- |
| Curve flash | Touch your left middle finger to your thumb, release in a snap, then flick forward at least 8 cm within a second. Throw straight for a left bend or across your body for a right bend. | Hold the left trigger, flick forward and release during the throw. |
| Eye orb | Extend your left arm with fingers open and palm facing forward. Hold for 0.42 seconds, then lower your hand to reset. | Extend the left controller forward and hold its grip for 0.42 seconds. |
| Fire or select | Point and pinch your right thumb and index finger. | Point and pull the right trigger. |
| Pause or resume | Hold a left index pinch for 0.62 seconds. | Click the right stick. |

The snap uses tracked finger movement. It needs no microphone. Keep your fingers in view of the headset. An amber cue appears when the flash is primed. A violet cue grows as the eye charges. Turn away before a flash bursts to avoid glare. Solid cover and firewalls shield rivals from the burst and the eye. Blinded rivals cannot fire.

## Set up a room

Choose **In my room** and allow access to room surfaces if prompted. The game uses available planes and meshes to hide rivals behind objects, find cover and identify stairs. Room data and markers stay in memory for this session. When the headset supplies no scan, the game starts with floor positions around you.

You can also mark the room at the start or while paused. Aim with your right hand and press **X** or pinch away from menu buttons. Use **Undo** to remove the last point or object.

- **Spawn** places a rival on clear floor at least 1.2 m away.
- **Cover** uses the height you set with the minus and plus buttons. Mark both ends of a couch’s front edge at floor level. Rivals use the space behind it to crouch and peek.
- **Stairs** uses a separate height for each landing. Set the first height relative to your floor and mark it, then repeat for the second. Use negative heights for steps below you. Rivals climb from the lower point to the upper one.

Stay in one clear spot away from stairs. Only the rivals travel the stair routes. Stick movement and snap turning are disabled in room mode. Room geometry is approximate and can be incomplete.

## Weapons and abilities

| Action | Quest controllers | Desktop | Standard gamepad |
| --- | --- | --- | --- |
| Move | Left stick | WASD | Left stick |
| Aim | Point right hand, snap turn with right stick | Mouse, drag if capture is blocked | Right stick |
| Fire | Right trigger | Left click | RT |
| Steady weapon | Brace the fore-end with the left hand | Hold right click | LT |
| Curve flash / Evil eye | A | Q | A |
| Bend button-cast flash left | Hold left trigger while casting | Hold right click | Hold LT |
| Firebomb / Siphon | B | E | B |
| Firewall / Phase | Right grip | C | RB |
| Buy weapons or change kit | Y | B | Y |
| Switch weapons | Tap left grip | 1, 2 or wheel | LB |
| Reload | X | R | X |
| Pause | Click right stick | Esc | Menu |

Open the buy menu to pause. Trade the Phantom for the Vandal at full value or buy the Deagle alongside either rifle. Sustained fire makes the rifles climb, while short bursts let them settle. The Deagle fires once per pull. Keep the muzzle clear of cover. Each elimination earns 300 credits. Re-equipping a weapon with no ammunition replenishes its reserve. Reload it to fire.

**Cinder** throws a flash that bends right by default. Firebomb burns opponents and heals you in the pool. Firewall blocks enemy sight and burns anyone crossing it. Bullets can pass through.

**Umbra** casts a floating eye that blinds exposed enemies. After an elimination, siphon the glowing orb within six seconds to regain up to 60 health. Phase grants 2.5 seconds of invulnerability and prevents firing until it ends.

## Build and test

Use Node.js 22.13+ and run these commands from the repository root. Run `npm ci` first in a fresh checkout. Use `npx playwright install chromium` if needed.

```sh
node arena/build.mjs                 # dist/tactical/ and dist/OpenVR-Tactical.zip
node arena/build.mjs --serve         # http://localhost:5175
node --test arena/*.test.mjs
node arena/browser.mjs               # Chromium desktop and emulated Quest 3
node arena/browser.mjs https://openvr.dev/tactical/
node test/tactical-picker.mjs        # Launch twice and return inside one VR session
```

Desktop Chrome can open the extracted ZIP’s index.html. Use trusted HTTPS for a headset. Tests exercise the HUD, controller mappings and tracked hands with IWER, plus synthetic room geometry. Physical tracking, room reconstruction, comfort and headset frame rate need testing on hardware.

The bundle includes the Three.js MIT notice. The Barlow fonts are distributed with their OFL license in the fonts directory.
