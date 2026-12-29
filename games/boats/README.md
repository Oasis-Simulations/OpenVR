# Wake Rush

Choose a powerboat, tune it in the workshop and race up to 11 CPU pilots. Palm Bay is a 2.52 km island circuit with open water, a rope bridge and a rock arch. Neon Harbor is a 3.53 km run through the container port at dusk, including an enclosed channel.

## Launch

Open `Wake-Rush.html` directly in a WebGL 2 browser, or extract `Wake-Rush.zip` and open `index.html`. Both versions include the game, fonts, music, effects and art. Sound starts after a click, tap or keypress.

To run from source, use Node 22.13 or newer in the repository root.

```sh
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173/). To change ports use `npm run dev:boats -- --port 5801`. Reload after changes to rebuild the page.

## First race

Choose **Vortex** and **Palm Bay** for a balanced first run. Select 1–5 laps, 1–11 opponents and Easy, Normal or Hard. Choose **Start race** and hold the throttle through the countdown. Keep red buoys to port (left) and yellow buoys to starboard (right). Ease off before tight bends and aim at the inside of the turn. The stern slides outward and the hull rolls through the other boats’ wakes.

Boost consumes 16.8 L per second. Each cyan pickup gives you up to 38 L once per lap. A full tank leaves the pickup available for later. The main engine still runs at zero boost fuel. Hit the yellow ramps head-on at speed and plan your landing before takeoff. Steering is weaker in the air.

**Cup** runs a series with the same pilots and equipment. Select two or more circuits in race order. Select a numbered circuit again to remove it. First place earns 25 points, second earns 18 and third earns 15. The remaining places earn 12, 10, 8, 6, 5, 4, 3, 2 and 1. The final race breaks ties. Standings lock when you cross the line, with progress shown for boats still on the course. Exiting to the marina ends the series.

## Controls

| Action | Keyboard | Standard gamepad | Touch |
| --- | --- | --- | --- |
| Throttle | W or ↑ | RT | Yellow pedal |
| Brake, hold at rest to reverse | S or ↓ | LT | Brake |
| Steer | A/D or ←/→ | Left stick | Arrows |
| Boost | Space or Shift | A | Cyan bolt |
| Chase, wide or bow camera | C | Y | Camera |
| Look behind | Hold Q | Hold RB | — |
| Reset on course | R | X | Pause menu |
| Pause / resume | P or Esc | Menu | Pause / Resume |
| Skip finish shot | Enter or Space | A or B | Results |

In the marina, use ←/→ to switch boats, ↑/↓ to select an arena and Enter to race. X opens the workshop and B opens the builder. Tab and arrow keys navigate buttons. On a gamepad, use LB/RB for boats, the D-pad for menus, A to select and B to go back. M toggles sound. F toggles fullscreen where supported.

**Settings** has separate music, effects and announcer levels, mph or km/h, camera, graphics and control options. Auto graphics lowers the 3D resolution when the frame rate drops and restores detail when the load eases. Light steering assist helps around bends. Full follows the course until you steer. Combine Full with auto throttle for a hands-off start. Turning off camera effects also disables rumble and the finish shot.

## Boat workshop

Drag the model or move the right stick to rotate it. Scroll to zoom and double-click to reset the view. Choose **Customize** to try paint, livery, number and hardware. Each hull keeps its own saved build.

| Hull | Type | Strength |
| --- | --- | --- |
| Vortex | Catamaran | Balanced speed and control |
| Mako | Deep V | Speed on longer straights |
| Specter | Hydroplane | Fast acceleration and tight turns |
| Titan | Trimaran | Highest top speed, wider turns |

A supercharger improves acceleration. A turbine gives up some acceleration for more top speed. Deep-cut fins improve grip and low-drag fins reduce resistance. A lighter 75 L tank helps with starts, while the 140 L tank allows longer boosts. Standard holds 100 L. Watch the three performance meters as you change parts. Choose **Save build** to equip the changes, **Reset** to restore the stock setup or the back arrow to discard the draft.

## Arena builder

1. Choose **Builder** to copy the selected circuit. Use **Clear chart** for a blank map. The first bend sets the start line and the arrows show race direction.
2. Place 5–28 bends with a mouse or touch. Drag to move one. Leave at least 85 m between neighbors and keep the lap between 1 and 6.5 km. The chart highlights bends or items that need adjustment.
3. Choose a tropical or harbor setting, adjust width and wave height, and place ramps and fuel on the course. Drag each marker to change its lane. **Reverse** changes direction. Undo with the curved arrow or Ctrl/Cmd+Z.
4. Choose **Test lap** to drive the draft solo. Finish or pause and choose **Back to builder**. Test runs leave records and the saved layout unchanged.
5. Name the circuit and choose **Save & select**. **All arenas** appears after your first save. It lets you select, edit, duplicate or delete custom layouts. You can save up to ten and include them in a Cup.

The game stores builds, settings, records, Cup totals and saved circuits in local browser storage. Use the same browser profile and address to resume. Private browsing or disabled storage can limit changes to one session. Renaming a layout preserves times. Changing the route or conditions creates a separate record.

## Headset

Serve the extracted game on a trusted HTTPS origin or use localhost in a WebXR browser. Choose the hull, race and settings in the marina and select **Race in VR** when available. VR supports single races. The starting menu uses the thumbstick and A or trigger to confirm. The default bow view keeps the horizon level, with tracked head movement relative to the seated origin.

Steer with either stick. Use right trigger for throttle, left trigger for brake, A or right grip for boost, left grip to reset the boat, X to change views, Y to center and B to pause. Choose **Exit VR** to return to the flat display.

## Build and verify

- `npm run build:boats` creates `dist/Wake-Rush.html` and `dist/Wake-Rush.zip`.
- `npm run test:boats` runs the course, profile, physics and Cup tests and plays the game in Chromium, including touch, gamepad and emulated Quest 3 checks. Install Chromium with `npx playwright install chromium` if needed. Emulation cannot establish comfort or frame rate on a physical headset.
- `npm test` builds OpenVR and runs all Node tests in the repository.

The simulation uses a fixed 120 Hz step. [Course sampling and validation](course.js), [hulls and equipment](catalog.js), [boat dynamics](race.js), [waves](waves.js) and [wake interaction](wash.js) can run without WebGL. The [ocean shader](ocean.js) uses the same wave equations as the boats. [Audio](audio.js) mixes arena music, engine layers, nearby rivals and race calls. See the [asset credits](assets/NOTICE.txt) and [artwork sources and prompts](assets/artwork.md).
