# Desktop samples

Ten small Three.js games written for a keyboard, a mouse and a flat screen. They contain no VR code. OpenVR uses them to check that its importer works on ordinary projects, so their folder layouts, loops, variable names and input handling differ on purpose.

| Game | View | What you do |
| --- | --- | --- |
| Ember Isles | Third person | Sail between islands and relight five lighthouses |
| Night Curator | First person | Take four relics past patrolling sentries |
| Crow Keeper | First person | Defend a pumpkin patch with a cork gun |
| Moonbowl | First person | Match noodle orders before customers leave |
| Marble Cloister | Third person | Roll and hop a marble to the bell |
| Desk Derby | Third person | Race three rivals around a desk |
| Halo Salvage | First person | Cut crystals from rocks and dock before the air runs out |
| Petal Siege | Third person | Plant flowers to stop waves of snails |
| Floe Rumble | Third person | Knock three penguins off shrinking ice |
| Sunken Prism | First person | Turn mirrors to light matching crystals |

All code and art here is original. Models and textures are generated in code. There is no music; Ember Isles and Crow Keeper have short sound effects.

## Packing

`buildSamples()` in `build.mjs` returns each game's details and its ZIP as bytes. It adds the Three.js files and licence from `node_modules` and writes nothing to disk. To play one on the desktop, unpack its ZIP and serve the folder.

## Tests

```sh
node --test test/samples.test.mjs
node test/samples.mjs              # add ids to run only some
```

The second command plays the unconverted ZIPs in Chromium through real key and mouse events. It checks rules, a loss, a win and a clean restart for each game. Time and random numbers are controlled so the runs are quick and repeatable, followed by a short start in real time.

## Limits

- Each game is one short level or match, with no saves, settings or touch controls.
- The scripted players show that a game can be won and lost. They don't show that it is well balanced or fun.
- The tests don't measure frame rate. They only cap draw calls and triangles.
- These games suit the importer: one renderer, scene and camera, and text drawn inside the scene. Passing here says little about projects built another way.
