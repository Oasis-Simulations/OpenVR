# Import a Three.js game

The importer turns a finished browser game into a static ZIP that also runs in a headset. It reads the game as data. It never runs, installs, builds or downloads anything from the archive, and works the same in a browser and in Node.

Only convert games you own or have permission to change.

## What you can upload

A ZIP of the files a browser would load: `index.html`, scripts and assets. Upload the build output (often `dist`), not the source project. The game must use Three.js r112 or newer with `WebGLRenderer`, a `PerspectiveCamera`, and either `renderer.setAnimationLoop` or `requestAnimationFrame`.

Inline scripts, modules, import maps, classic scripts and minified bundles all work. Variable names do not matter. A wrapper folder is fine.

## Interface

```js
import { convertGame, inspectGame, PortError } from '../porter/convert.mjs'

const { bytes, files, report } = await convertGame(zipBytes, {
  adapter,                // Uint8Array, the bundle that defines OpenVRAdapter
  mode: 'first-person',   // or 'third-person'
  unitsPerMeter: 1,       // 0.001 to 10,000
  bindings: undefined,    // { file, renderer, scene, camera }
})
```

`bytes` is the ZIP to download, with `index.html` at its root. `files` holds the same files by path. The same input always gives the same bytes.

| Report field | Meaning |
| --- | --- |
| `title`, `entry`, `mode`, `unitsPerMeter`, `three` | Page title, `index.html`, the options used and the Three.js revision if known |
| `page` | The page that runs the game. It can differ from `entry` when a menu links to it |
| `renderer`, `scene`, `camera` | `{ file, line, expression }` for each object. Absent when only a composer draws |
| `attach` | `definition` when OpenVR attaches right after the objects are created, `render` when it attaches at the first frame |
| `loop` | `converted`, or the loop the game already used and keeps: `setAnimationLoop` or `requestAnimationFrame` |
| `requiresRemoteScripts` | The game still loads code from another site |
| `changes` | `{ file, line, change }` for each edit |
| `warnings` | Sentences to show the player or creator |

`inspectGame(zipBytes)` validates and normalizes without converting. It returns `title`, `entry`, `files`, `page`, `scripts`, `warnings`, `ported`, and either `detected` names or a `problem`. It throws only when the archive itself is unusable.

### Errors

Both functions throw `PortError` with a message for people and a stable `code`. Some have `file` and `line`.

- Archive: `invalid-archive`, `unsafe-archive`, `too-large`, `too-complex`, `invalid-text`
- Site: `no-page`, `many-games`, `not-built`, `missing-file`, `invalid-script`, `invalid-import-map`, `unsupported-base`, `content-policy`, `already-ported`
- Game: `no-three`, `no-render-call`, `ambiguous`, `no-frame-loop`, `orthographic-camera`, `webgpu`, `worker-renderer`, `old-three`
- Caller: `invalid-options`, `invalid-bindings`

`assistable: true` means that naming the right variables could solve it. `ambiguous` also lists `candidates`.

### Bindings

Bindings name the objects when detection cannot. `file` is a script in the game, or the page for an inline script. The other three must be plain variable names. `renderer` also matches `this.renderer` in a class. Expressions are refused, and each name must resolve in the parsed file to something that is not known to be the wrong kind of object. A binding never becomes code.

## What changes in the game

- `openvr-adapter.js` loads before the game's first script, with a path relative to the page.
- One `attachOpenVR` call goes after the renderer, scene and camera exist. When they are created in different places, `renderer.render(scene, camera)` goes through `openvr-port.js`, which attaches once at the first frame.
- A function that only requests itself once per frame moves to `renderer.setAnimationLoop`. Conditional, cancelled or shared loops keep their code, and the adapter runs them in the headset.
- Root-relative addresses such as `/assets/a.glb` become relative when they match a file in the game.

Everything else is byte for byte the same. Code edits carry the text they replaced in a comment, so importing a finished port restores the original first and nothing stacks up. Hidden files such as `.env` are left out.

## Archive safety

Sizes, counts and paths are checked before anything is unpacked. The importer refuses paths outside the folder, links, duplicate or overlapping entries, encryption, ZIP64 and checksum mismatches. Limits are 100 MB compressed, 250 MB unpacked, 100 MB per file and 5,000 files. `LIMITS` exports them.

The converted game is still the creator's code. Host it on its own origin, away from accounts and cookies.

## Not supported

- **Orthographic cameras.** A flat isometric view has no viewpoint to put a player in. This rules out many casual 3D games.
- React Three Fiber, games drawn from a worker, WebGPU, and other engines such as Unity, Godot, Babylon.js or Phaser.
- Source projects that need a build step, and scripts created at run time or loaded with a computed import path.
- Scripts on other sites are not read. The game needs them online, and a loop that lives there cannot be checked.
- Text drawn with HTML does not appear in the headset.

Detection reads code without running it, so an unusual design can be missed or misjudged. Play each port in a headset before sharing it.

## Tests

```sh
node --test test/importer.test.mjs
node test/importer-browser.mjs
```

The second runs four self-contained Three.js fixtures in Chromium with the real adapter and an emulated Quest 3. Set `OPENVR_TEST_ZIP` to a trusted local game ZIP to also check that its converted build enters VR and draws in both eyes. This optional check executes the game and assumes a visible scene at startup. Keep the ZIP outside the repository.
