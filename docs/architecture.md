# Standalone Quest ports

For local use, run `npm ci` and `npm run dev`. The static launcher includes the starter, file-based agent prompts and conversion. See [build modes](releasing.md) for the optional hosted services.

OpenVR turns a finished Three.js web build into a game that runs entirely in Quest Browser. The headset downloads static files and renders both eyes itself. There is no computer in the loop, no video stream and no server that runs the game.

For play and setup, see [the Quest guide](game.md). To build a game with an agent, use [the prompts and starter](agents.md). For an existing project, check [the importer's supported builds and errors](importer.md) and [the adapter's camera, control and HUD options](adapter.md).

## What it supports

A port works when the original game is a static Three.js build that draws one main scene with `WebGLRenderer` and a `PerspectiveCamera`. The creator needs the finished files and the right to change them. Three.js r152 or newer gives the most predictable result.

It does not convert every web game. The converter turns away WebGPU renderers, orthographic cameras, React Three Fiber, rendering inside workers and source projects that have not been built. Unity, Godot, Babylon.js, PlayCanvas and Phaser exports, native executables and games that need their own backend are also out of scope today. A link to a play page is not enough, because a page does not grant access to its files or permission to redistribute them. OpenVR never downloads a playable copy of someone else's site.

The ten games under `/ports/` are originals made for this project. They ship as ordinary desktop web games in [samples](../samples/) and go through the same converter as an uploaded game, with no per-title edits.

## The path a game takes

```mermaid
flowchart LR
  A[Local ZIP or HTTPS ZIP with CORS] --> B[Validate the archive]
  J[Single HTML file] --> K[Package with local Three.js]
  L[Agent review link] --> K
  K --> B
  B --> C[Parse the code and find the render loop]
  C -->|found| D[Add the OpenVR adapter]
  C -->|ambiguous Three.js scene| E[Choose bindings]
  C -->|unsupported renderer| M[Adapt authorized source by hand or with an agent]
  M -->|compatible web build| A
  E --> D
  D --> F[Download the converted ZIP]
  D --> G[Publish an unlisted link]
  F --> H[Any HTTPS host]
  G --> I[Quest Browser]
  H --> I
```

1. **Import.** The browser accepts a single HTML file, a ZIP or a public HTTPS link to a ZIP. It fetches links directly without credentials or redirects, so the host must allow cross-origin downloads. For a single HTML file, the worker packages the page with a pinned copy of Three.js and its license. An [MCP draft](mcp.md) supplies the same HTML and camera settings through a short-lived link.
2. **Validate.** The importer checks paths, sizes and file counts before reading any code. It treats the archive as data. It does not install packages, run a build script or execute anything it contains.
3. **Convert.** [The converter](../porter/convert.mjs) parses HTML and JavaScript. It follows the render call to the Three.js renderer, scene and camera, then inserts code that hands them to the adapter. The browser loads a [worker](../library/port-worker.js) on demand so the interface stays responsive. Canceling ends the worker. The browser keeps the original archive for retrying or publishing.
4. **Run.** The converted page loads `openvr-adapter.js` from its own folder. The game keeps its update loop, physics, audio and rules.
5. **Share.** The creator downloads a ZIP that works on any HTTPS host, or publishes it to an unlisted address.

The browser, MCP server, publishing function, sample build and command line all call the same `convertGame` function. Publishing adds stricter size and dependency checks because hosted games run on isolated origins.

## The runtime

[The adapter](../src/adapter.ts) is a single file that exposes `OpenVRAdapter.attachOpenVR({ renderer, scene, camera, … })`. It adds an **Enter VR** button and does nothing else until someone uses it.

- **One game loop.** During a session the headset's frame clock drives the callbacks the game already registered. The simulation advances once per frame and Three.js draws both eyes from it. Two competing loops would double-step the game.
- **One camera owner.** The game keeps moving its own camera. The adapter follows it and adds the tracked head pose, so looking around does not fight the game's movement. First-person mode places the player at the camera. Third-person mode keeps the game's follow camera.
- **Familiar input.** Controllers produce the keyboard and mouse events the game already handles. In first-person mode the right controller aims by moving the game's own mouse look. Teleports and respawns are followed instead of fought.
- **A menu in the headset.** The left controller's **Y** button opens a panel with pause, recenter, exit and common keys.
- **A clean exit.** Leaving VR releases held keys, restores the renderer and returns the desktop view. The player can enter again.

### When automatic conversion is not enough

Some builds hide the camera or draw several scenes. The creator then has three options, from least to most work.

1. **Ask for a suggestion.** This is the optional AI step described below. It proposes which existing variables to use.
2. **Name the bindings.** Pass the file and its renderer, scene and camera names to the command line, or to the publishing API.
3. **Call the adapter.** Load `openvr-adapter.js` in the game's own source and attach it after creating the camera.

```html
<script src="./openvr-adapter.js"></script>
<script type="module">
  import { renderer, scene, camera } from './game.js'
  OpenVRAdapter.attachOpenVR({
    renderer, scene, camera, mode: 'third-person', unitsPerMeter: 1,
    hud: '#score', keys: { interact: 'KeyF' },
  })
</script>
```

The direct call is the most capable route. It can remap keys, handle an input itself through `onInput`, add menu buttons and repeat the text of a page element inside the headset through `hud`. HTML interfaces are otherwise invisible in VR, so a game that shows its score only in the page needs `hud` or a small sign in its scene. The options are listed in [the adapter's types](../src/adapter.ts).

## Optional AI assistance

`POST /api/assist` helps when the converter cannot tell which variables to use. It runs only after a failed conversion, when the visitor presses a button that says what will be sent. Everything else on this page works with it switched off.

- **It sends a description, not the game.** The browser extracts candidate variable names, file paths and how they are used. Source text, comments and assets stay on the device.
- **It uses Claude Opus 5.6 at high effort through Vercel AI Gateway.** The function authenticates with the deployment's short-lived Vercel OIDC token, so no provider key has to be stored.
- **It can only choose.** The model answers with the numbers of three existing candidates. The server and the browser each check that one place in the game can see all three. The model never writes code and its text is never returned.
- **It can be wrong.** The chosen names go through the same conversion as names typed by hand, and the result still needs a play test.
- **It has a budget.** Each address gets 5 attempts a day and the site gets 25. A Gateway budget enforces the actual spending limit.

[AI repair](assist.md) has the data format, retention terms, cost estimate and setup.

## Hosting

| Address | Contents | Who controls the code |
| --- | --- | --- |
| `openvr.dev` | Library, importer, Tactical, functions | OpenVR |
| `openvr.dev/ports/<id>/` | The ten sample ports and their original ZIPs | OpenVR |
| `https://<id>.play.openvr.dev` | One published game per origin | The person who published it |

**Published code never runs on the library's origin.** It could otherwise read the library's storage, including the keys that delete other games. Each game gets a separate origin, a restrictive content policy and no access to other games. The build only writes ports made from the repository's own samples to `/ports/`.

### Publishing

Publishing takes one request to `POST /api/release` with the **original** ZIP, up to 4 MB, plus the chosen settings and a statement of rights. The limit sits below Vercel's 4.5 MB request cap. The function validates the archive again and converts it itself, so a tampered client cannot publish a page that skipped conversion. It never runs the game.

The converted files go into a private Vercel Blob store as one pack and one manifest. The original ZIP is discarded. [The play function](../library/api/play.mjs) looks up each requested path in the manifest and streams the matching bytes.

The response contains a random address and a one-time owner token. The server keeps only a hash of the token, and sending the token to `DELETE /api/release` removes the game. There are no accounts, so losing it means asking an operator to remove the game. Publishing is one-time and unchangeable. A new version gets a new address.

An unlisted address is not a private one. Anyone who has it can play the game and copy its files. [Publishing](publishing.md) covers the API, headers, storage and operator steps.

### Cost

The headset does the rendering, so there is no GPU to rent per session. Costs come from storage, transfer, short function calls and any AI requests. That does not make hosting free or unlimited. Published games stream through a function, and a popular one uses bandwidth. Creators who expect traffic should host the downloaded ZIP themselves.

| Control | Limit |
| --- | --- |
| ZIP published to OpenVR | 4 MB, 48 MB unpacked, 1,024 files, 16 MB per file |
| ZIP converted in the browser or from the command line | 100 MB, 250 MB unpacked, 5,000 files |
| Publishing | 10 per network and 60 in total every 10 minutes |
| Deleting | 30 per network every 10 minutes |
| Conversions at once | 2 per function instance |

The counters live in a regional runtime cache without atomic updates. They slow abuse and cap ordinary mistakes. They are not a security boundary or a spending limit. Set a Vercel spend limit and firewall rules before announcing the feature.

## Security and privacy

- **Archives are untrusted.** The converter and the publishing function each reject unsafe paths, duplicate names, links, encrypted entries, overlapping data and files that expand past their declared size.
- **Conversion does not make a game safe.** It checks structure, not intent. Isolation protects OpenVR and other games. It cannot stop a published page from showing misleading content, so removal has to be quick.
- **Published pages are contained.** The policy blocks outside scripts, fetches, frames, pop-ups, form posts, downloads, service workers and camera, microphone or location access. Chromium does not enforce the WebRTC part of the policy, and a game can still navigate its own tab. A game that calls its own server must be hosted elsewhere.
- **Subdomains share a site.** Games are cross-origin to the library but same-site with it. Keep cookies and accounts off `openvr.dev`, or move games to a separate domain first.
- **Choosing a file sends nothing.** Local conversion happens in the browser. Publishing uploads the ZIP. An AI suggestion sends the description of its variables. Each has its own button.
- **Agent drafts contain code.** The optional MCP tool receives the full HTML and checks conversion without executing it. Anyone with the returned link can retrieve the source for up to 30 minutes. The review page removes the token from the address bar and retrieves the draft by POST. It packages the file in the same worker as a local drop. Publication remains a separate step.
- **Little is kept.** A published record holds the files, their sizes and the token hash. Publishing limits use a keyed hash of the network address that expires after about ten minutes. AI limits keep the address in a hashed cache key for up to 25 hours. Vercel and the AI provider have their own retention.
- **Rights are the publisher's responsibility.** The form asks for confirmation. That is a statement, not a check, so there must be a contact for takedown requests.

## Build

`npm run build:library` writes the deployable site to `dist/openvr`.

1. Bundle the adapter from `src/adapter.ts` as a browser script with the Three.js license.
2. Bundle the `release`, `play`, `assist`, `mcp` and `draft` functions for Node 22. The host installs external dependencies from `library/package.json`. Generate the prompt text, starter files and local Three.js package, then check that the starter converts.
3. Pack the ten sample projects into ordinary ZIPs and convert each one with the public converter.
4. Check every result, then write `/ports/<id>/`, the original `/ports/<id>.zip` and `/ports/catalog.json`.

Steps 1 to 3 finish in memory before the previous build is replaced. A missing sample, failed conversion, unsafe path, source map or undeclared dependency stops the build. Nothing falls back to a placeholder.

Vercel serves `/ports/<id>` without adding a slash, so the hosted copies carry a base URL. The downloads do not.

To convert your own build from a terminal, run this in the checkout.

```sh
npm run convert -- ../my-game.zip --mode third-person
```

The command writes `my-game-quest.zip` beside the source. It never changes the source or replaces an existing file. Add `--units-per-meter` for a world built at another scale and `--bindings names.json` when the converter needs the names.

```json
{ "file": "game.js", "renderer": "renderer", "scene": "world", "camera": "view.camera" }
```

## Rolling out

Use these checks to evaluate each part of the service before announcing it.

1. **Samples and downloads.** Deploy the static library, the ten ports and in-browser conversion. This needs no storage. Run the automated checks against production and play every sample on a physical Quest 3 before claiming headset compatibility.
2. **Published games.** Add the wildcard domain `*.play.openvr.dev` and its certificate, then connect a private Blob store through `BLOB_READ_WRITE_TOKEN`. Without the store the endpoint reports that publishing is not set up. Publish and delete a probe game, confirm that two games cannot read each other's storage, and set spend alerts. Name a takedown contact.
3. **Suggestions.** Turn on OIDC and set an AI Gateway budget. Until then, set `OPENVR_AI_DISABLED=1`. Compare suggestions with known answers for the samples before relying on them.
4. **Announce.** Watch conversion failures, error rates, transfer and storage for two weeks. Keep the public wording to compatible Three.js games.

**Rolling back.** Promote the previous Vercel deployment for the library. To stop new games without affecting the rest, block `/api/release` with a Vercel Firewall rule. Existing games depend on `/api/play` and the store, so leave both in place. To remove one game, delete its two objects under `releases/<id>/`. An open page keeps running until it is closed.

For each deployment, check the following.

- `play.openvr.dev` hosts always reach the play function, including for paths that exist in the library.
- `BLOB_READ_WRITE_TOKEN` belongs to a private store used only for this.
- `library/package-lock.json` matches the installed function dependencies.
- The production checks below pass from a signed-out browser.

## Verification

```sh
npm test                               # build rules, packaging and unit tests
npm run test:library                   # library interface
npm run test:porter                    # importer, adapter, worker, interface and game isolation
npm run test:ports                     # all ten ports on desktop and in emulated VR
node test/ports.mjs --production       # the same games on openvr.dev
node test/agent-handoff.mjs --production # prepare a temporary starter draft and download its converted ZIP
```

The port test opens the generated site with no network access beyond it. For each title it checks the desktop game, enters a real WebXR session on an emulated Quest 3, reads both eye buffers, moves the head, plays with the controllers, exits and enters again. It fails on page errors or requests to other hosts.

**Emulation is not a headset test.** It cannot measure comfort, tracking, thermal limits, text size or frame rate. Complete this on a physical Quest 3 for every sample and for each creator game before promoting it.

1. Open the public address in Quest Browser and enter VR. Close each eye in turn and confirm both show the scene at a believable scale.
2. Look around, lean and turn. The world should stay still.
3. Play to a win and a loss using only the controllers. Read every instruction inside the headset.
4. Record the frame rate for five minutes in the busiest part of the game. Aim for a steady 72 Hz.
5. Open the system menu, take the headset off and on, exit and enter again. No input should stay held.
6. Note motion discomfort. Fast third-person cameras and artificial turning need a second opinion.

## Computer pairing

The older **Use a computer** route is still available. A computer runs the original page and streams it to the headset over WebRTC. It helps with games that cannot be converted, such as [Cats vs. Dogs](https://opengame.io/@bloo/cats-vs-dogs), where a player has a link but not the files. It remains experimental, needs a computer for the whole session and is not part of a standalone port. [Setup and limits](game.md#pair-without-usb) are in the Quest guide.

## Next engines

Follow the [game porting principles](principles.md) across all engines. The following are development targets. Only the supported Three.js path above is automated today.

| Step | Work | Ready when |
| --- | --- | --- |
| More Three.js builds | Several cameras, postprocessing, React Three Fiber, common bundler output | A public set of varied builds converts with a measured success rate |
| Canvas 2D and Phaser | Translate supported drawing operations into spatial layers in an isolated runtime | Representative games keep their original input, timing, collisions and scoring. Clearly label flat fallback views |
| Interface panels | Show HTML menus and scores inside the scene | Every sample style of menu can be read and used in VR |
| Hands | Optional grab, throw and aim bindings through the adapter | One sample plays without emulated keyboard input |
| Babylon.js | Its own WebXR support already manages cameras and input | Two original samples pass the same checks |
| PlayCanvas | Same approach, with published project exports | Two original samples pass the same checks |
| Unity and Godot web exports | Compiled code hides the scene, so an engine plugin or export template is the realistic route | A creator can rebuild a project for WebXR without manual setup |
| Native games | Work with an authorized source project and an engine-specific export | A creator can produce a headset build and verify the same gameplay loop |

Each engine gets its own detector and adapter behind the same `convertGame` contract. An engine joins the public list after its samples pass on a physical headset, not when a prototype renders.
