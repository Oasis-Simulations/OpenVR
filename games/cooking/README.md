# Cucina · Cooking Simulator

Walk into a coastal teaching kitchen and cook for Chef Lucia. The first lesson starts at the cutting board. Pick a tomato from the rail, take it to the sink on the left, rinse it, and set it on the board. Pick up the knife on the right and follow the lines on the tomato. Open the **Recipe book** any time to see the quantities, read the full method, or switch dishes.

**Hands-on cooking is on by default.** Hold the knife and swipe down through the tomato, or use a tracked controller to lift and lower the blade. To allow tap, E or trigger shortcuts for these techniques, switch off **Hands-on cooking** in Pause or Settings. Hints and clock speed are separate options.

**Finding your way.** Press **A** in VR, tap the current step on a phone or press **Space** on a keyboard. You go straight to the next object with everything you’re carrying. During a timed wait, A and Space toggle fast-forward.

**Cracking eggs.** Pick up the eggs and go to the bowl. The arrow shows one spot to aim for. The entire gold rim works, including the upper-right edge. In VR, lightly tap the egg down on the rim, then lift. On a screen, tap the rim or swipe down onto it. The shell opens over the center automatically. Repeat until the counter reads **3/3 eggs cracked**.

**Putting things down.** Move the item over the worktop. A green outline shows where it will land. Release your grip or lift your finger there. On a screen, you can also tap an item, then tap its destination.

## Play

[Play Cooking Simulator on Oasis VR](https://oasis-vr.vercel.app/cooking/). To leave the kitchen, open **Pause** and choose **Back to simulations**.

Use Node.js 22.13 or newer. From the repository root, run

```sh
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173/) in a browser with WebGL 2. On this branch `npm run dev:cooking` starts the same game. Use `npm run dev:tops` to play Tops.

For a portable copy, run `npm run build:cooking`. Open `dist/Cooking-Simulator.html` directly for desktop play, or extract `dist/Cooking-Simulator.zip` and serve its single `index.html` over HTTPS. The game includes the code, fonts, graphics, narration, ambient sounds and effects. It makes no remote asset requests.

The Oasis catalog hosts the game at `/cooking/` and adds `data-home="/"` to the opening `<html>` tag of its copy. This enables the return link only for that installation.

### Headset setup

Use a [WebXR browser with immersive VR support](https://developer.mozilla.org/en-US/docs/Web/API/WebXR_Device_API/Permissions_and_security) and tracked controllers. Open the HTTPS page on the headset and select **Enter VR**. For local testing on a USB-connected Android headset with developer mode and debugging already authorized, leave the development server running and run this in a second terminal.

```sh
adb reverse tcp:5173 tcp:5173
```

Open `http://localhost:5173/` in the headset browser. The [Android port forwarding guide](https://developer.android.com/develop/ui/views/layout/webapps/access-local-server) explains the connection. Remove it afterwards with `adb reverse --remove tcp:5173`. A plain HTTP address on the local network can play the flat game but generally cannot start an immersive session.

**Clear the play area first.** Use only the controllers. Keep away from real kitchen appliances, knives, counters and hot food while wearing a headset. For seated play, enable **Seated VR** in Settings. Use the menu to recenter or jump to a station instead of reaching past your boundary.

| Touch-style controller | Action |
| --- | --- |
| Left stick / right stick | Walk / snap turn in 30° steps |
| A | Travel to the next item, or speed up a wait |
| B / Y | Pause or go back / open the recipe book |
| Grip, either hand | Reach for a handle or ingredient and hold it. Release on the green outline to place it. |
| Grip and move | Pull or push a door or drawer. Rotate the wrist to turn a dial. |
| Trigger | Select a menu item, operate a switch or aim at a distant object to move closer. With Hands-on cooking off, the trigger can also perform a single technique. |
| X | Return the item in the left hand, or the right hand if the left is empty. |

- **Handle the knife.** The virtual board steadies the ingredient. Lift the edge and lower it through each guide. Use a short rocking stroke for chives. Press the flat of the blade down on the peeled garlic for steak. Mince it with the edge for soup. Set the knife down on clear marble. Near an edge, it can turn to keep both blade and handle supported.
- **Work with both hands.** Leave the bowl on the counter or hold it upright in your other hand as you crack the eggs. Set the bowl down to wash your hands. Lower the whisk into the mixture and make broad sweeps. Tilt a bottle over the food, then right it before the next measure.
- **Use the skillet.** Catch the steak with the tongs, lift slightly and roll your wrist to turn it. For basting, dip the spoon in the butter at the edge of the skillet, then lift it over the steak. Insert the thermometer into the thickest part.
- **Carry the meal.** Dip the ladle below the soup surface. Carry it level and tip it over the serving bowl. Tip over the pot to return the soup. Turn a dish with your wrist while keeping its rim level. Pouring into empty space or tipping the bowl too far spills soup and costs points. Haptics depend on the controller.

### Screen controls

On supported phones, a short vibration confirms contact. A knife stroke feels stronger than a stir. To turn off feedback for touch and VR controllers, disable **Vibration** in Settings.

| Input | Action |
| --- | --- |
| WASD, arrow keys, drag | Walk, aim, or look around. Touch devices also have a movement stick. |
| Click, tap, drag an item | Pick it up, place it on a surface, or carry it directly to a destination. |
| E / Q | Use the highlighted object / put the held item back. The floating label and the held-item button work by touch. |
| Swipe down through the food | Slice with the knife, lifting between cuts. With the correct tool, a downward stroke also cracks an egg, dips a ladle or inserts the thermometer. |
| Circle, sweep, swipe up, hold | Stir inside a vessel, fold across the skillet, flip with tongs, or hold to pour. Baste by sweeping from the pan edge over the steak. |
| Twist two fingers or drag a rim | Rotate a dish on the worktop, in your hand or at the serving counter. Twist while dragging to rotate an ingredient. Use Z and X or Shift + wheel with a mouse. |
| Pick up a plate or bowl, then a tool | Keep the dish in the other hand. Use either held-item button to put that item down. |
| Drag a handle or turn a dial | Pull or push doors and the drawer. Drag, twist or scroll over a knob to change the heat. Tap to cycle and Shift + E to reverse. When prompted to turn off, one guided tap shuts it off. |
| Tap the current step or press Space | Go straight to the next object. During a wait, use Space or **Speed up** to change the clock speed. |
| G | Open the station list. |
| 1–6 | Prep, Sink, Fridge, Stove, Oven, Serve |
| Tab, R or B / T | Recipe book / timer |
| Esc or P / H / M / F | Pause or go back / help / mute / fullscreen |

## Cooking and service

- **Organize the worktop.** Ingredient locations in the current recipe follow items as you move them. Choose a location to travel there. A closed refrigerator hides its contents. Sort ingredients on the prep tray to the right of the mixing bowl. The cutting board has three places for separate piles. The thermometer is in the drawer below the board.
- **Watch the food.** Look for the first foam on butter, translucent onion, bubbles in the stock and browning on each face of a steak. Heat continues to change the food while you move. Use the dry mitt to move hot cookware. If the center of the fish is still below 63°C, use the mitt to return the tray to the oven.
- **Catch mistakes early.** Warnings tell you when to stir, flip, lower the heat or remove the food. Repeated strokes in one instant cannot replace folding curds as they set or stirring throughout a simmer. The broth evaporates as the soup cooks. If the pot gets too dry, shut off the burner before adding more stock.
- **Control residual heat.** The pan, oven and food cool at different rates. A hot pan can scorch food even after shutoff. A crust already burned stays burned. If a batch is ruined, turn off the heat, put down any cookware, and select **Discard batch**. The lesson scores zero stars and you can retry with fresh ingredients.
- **Set the pace.** Cooking and the shared countdown use the same kitchen clock. The default is 12×. Choose 4× or real time in Settings or the timer. The speed-up control temporarily advances at 48× during a wait. An alarm returns you to your chosen speed. Menus pause both heat and time. The countdown is a reminder and leaves the heat on.
- **Use the timer.** Select the countertop or oven display for minutes, seconds and presets. The small plus and minus buttons change the time by one minute. The middle button pauses or starts it. At zero, it repeats the last duration or starts the lesson preset.
- **Serve.** Finish the safety steps, turn off the heat, close doors and drawers, carry the finished plate or bowl to the serving counter, and ring the brass bell. Lucia reviews technique, seasoning, heat and timing. Scores of 50, 73 and 90 earn one, two and three stars. On a screen, open the plate from your review. Drag, twist or use the arrow keys to turn it, then choose **Save photo** for a PNG of that angle.
- **Practice again.** Best scores and settings are saved in local browser storage when available. Changing lessons or reloading resets the food. Muting the game keeps the captions. Turn off **Chef Lucia** to hide them. Disable **Show hints** to practice without the next-object marker. **Motion effects** controls camera sway and travel transitions.

## Five lessons and their sources

Times below describe the real recipes. The in-game book gives the full ingredient list, method and safety notes. These are teaching adaptations sized for one serving or a small pot. Adjust ingredient quantities and cooking time for the actual equipment and food.

| Lesson | What to practice | Recipe research and adaptations |
| --- | --- | --- |
| Caprese Salad · 10 min | Cut one ripe tomato and 100 g fresh mozzarella into matching rounds. Alternate on a plate, add fresh basil, and dress just before serving. | [Serious Eats on Caprese](https://www.seriouseats.com/classic-caprese-salad-recipe) and [NC State Extension on chef’s knife technique](https://homegrown.extension.ncsu.edu/2019/08/10/how-to-cut-with-a-chefs-knife/). Four rounds of each make the placement exercise manageable. |
| Herb Scramble · 10 min | Cut the chives before handling three eggs. Whisk out white streaks, melt butter over low heat, and sweep the pan until fully set. | The [soft scramble](https://www.seriouseats.com/soft-scrambled-eggs-recipe) and [fluffy scramble](https://www.seriouseats.com/fluffy-scrambled-eggs-recipe) demonstrate how heat and movement shape curds. This lesson uses gentle heat and a fully cooked finish. |
| Tomato Basil Soup · 35 min | Soften onion, briefly sauté garlic, add two chopped tomatoes and 250 ml stock, then bring to a boil and simmer gently. Stir in basil off heat and ladle into the bowl. | [Live Eat Learn’s fresh tomato soup](https://www.liveeatlearn.com/fresh-tomato-soup-with-basil/) informed the aromatic base. The small pot stays chunky so you can see the vegetables soften. |
| Butter-Basted Steak · 20 min | Dry a 340 g strip steak, season, sear both faces, then lower the heat before adding butter, garlic and rosemary. Baste, probe and rest. | [Serious Eats on butter basting](https://www.seriouseats.com/butter-basted-pan-seared-steaks-recipe) informed the technique. The lesson uses a smaller boneless cut and the safety endpoint below. |
| Lemon Baked Salmon · 25 min | Trim five asparagus spears, slice a lemon and roast them with a 170 g salmon fillet at 200°C. Set a 12-minute reminder and check the thickest part. | [Simply Recipes on sheet-pan salmon and asparagus](https://www.simplyrecipes.com/sheet-pan-salmon-and-asparagus-recipe-8642125) informed the tray layout and cooking method. This variation uses olive oil, salt, pepper and lemon. |

### Using the lessons in a real kitchen

Wash hands with soap and water for at least 20 seconds before cooking and after handling raw eggs, meat or fish. Rinse produce under running water without soap. Keep raw food and utensils separate from ready-to-eat food. Wash tools, surfaces and the probe after raw contact. See [FoodSafety.gov’s four steps](https://www.foodsafety.gov/keep-food-safe/4-steps-to-food-safety) and the [FDA produce guide](https://www.fda.gov/food/buy-store-serve-safe-food/selecting-and-serving-produce-safely).

For a whole beef steak, check for at least 145°F / 63°C before taking it off the heat and rest it for at least three minutes. Fish should reach 145°F / 63°C. Scrambled eggs should have no runny liquid. The game uses 160°F / 71°C as the egg dish threshold. See the [federal temperature chart](https://www.foodsafety.gov/food-safety-charts/safe-minimum-internal-temperatures), [FDA egg guidance](https://www.fda.gov/food/buy-store-serve-safe-food/what-you-need-know-about-egg-safety) and [FDA seafood guidance](https://www.fda.gov/food/buy-store-serve-safe-food/selecting-and-serving-fresh-and-frozen-seafood-safely).

The simulation starts with a clean workspace, pre-portioned ingredients and some prep already done, including peeled garlic. It groups small pieces, guides cuts and placements, measures pours and estimates cooking temperatures. Heat transfer, vapor, liquid levels, wrist contact and spills use simplified models. The knife makes a fixed number of recipe-specific cuts, and ingredients snap into stable work areas. It does not simulate every spill, surface contact or source of contamination. In a real kitchen, check the food with a clean thermometer and follow safe handling practices regardless of a recipe timer or game score.

## Development and verification

- `node --test test/cooking.test.mjs` exercises recipe progression, safety, heat, timer behavior, tool contact, movement and geometry.
- `npm run test:cooking` also runs Chromium through Playwright. The screen tests cover multi-touch, guided and unassisted gestures, settings, scores and the downloaded photo. They serve all five dishes and deliberately burn a batch before retrying. The WebXR tests use IWER’s Quest 3 emulation with two tracked controller poses. Verify reach, comfort and vibration on a physical headset before release.
- Run `node test/cooking-browser.mjs --touch` for direct touch and cancellation, `node test/cooking-browser.mjs --techniques` for full phone playthroughs, or `node test/cooking-browser.mjs --vr` for stereo VR. Set `COOKING_LANDSCAPE=1` for wide phone playthroughs. Add `COOKING_COMPACT=1` to test a smaller phone in either orientation. Set `COOKING_XR_LESSON=steak` to isolate a headset lesson.
- `npm test` runs the repository build and unit tests.
- For changes to fixed room geometry, install the optional bake tool with `npm install --no-save --package-lock=false three-mesh-bvh@0.10.1` and run `node scripts/cooking-bake.mjs` from the root. This uses the meshoptimizer package in the dependency tree to reduce geometry after sampling ambient occlusion. Commit the regenerated `assets/light.bin` with the model changes. Playing and packaging use the included bake.
- For headset acceptance, check comfortable reach and recentering while seated and standing, both controllers, readable text, room boundaries, frame pacing and haptic response on the target device. Emulation exercises the application logic and stereo rendering, but cannot verify physical fit or headset performance.

The room, instructor, tools and movable ingredients are built in Three.js. [Asset credits](assets/NOTICE.txt) and [art prompts](assets/artwork.md) describe the locally packaged artwork, textures, fonts, voice and sounds.
