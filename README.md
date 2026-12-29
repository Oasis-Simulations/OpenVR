# OpenVR

[Play in the browser or on Quest](https://openvr.dev) · [Port a game](https://openvr.dev/#port) · [Build with an agent](https://openvr.dev/#agent) · [Creator dashboard](https://openvr.dev/#creator)

OpenVR is an open-source WebXR launcher, viewer and game converter. Use it to build a new experience, put an existing Three.js world into VR or bring a live web interface into a headset. A good port keeps the original rules, controls and point of view. See the [porting principles](docs/principles.md) for other engines and 2D games.

## Play

[OpenVR](https://openvr.dev) features **Hands-On Practice**. Choose **Play in browser** to open the workshop directly. On Quest 3, choose **Enter VR** to open the picker, point at the cover and select **Play in VR**. The picker closes and opens the publisher’s site. Choose **Enter VR** there to start the game’s own session. [Quest guide](docs/game.md)

Playing public games and converting files require no account. The publisher hosts the workshop separately. Cloning this repository gives you the platform and tools. OpenVR hosts uploaded games for you. Creators need no GitHub repository, cloud account or database.

## Upload or build a game

**Upload** hosts a finished browser game as supplied. To add headset tracking to a compatible Three.js game, start with [Port a game](https://openvr.dev/#port), test the result and choose **Add to a project**.

[Sign in](https://openvr.dev/#creator) with Google or an email and password. Claim a handle and choose **Upload your game**. Use **Drop** for a built folder or ZIP, **CLI** for a local checkout, or **Build** for an agent prompt. Every upload starts private. Test the preview and review the findings before publishing. OpenVR keeps the live version online during updates. Publish explicitly or roll back from the dashboard. [Storage and retention](docs/storage.md)

Install the [OpenVR CLI](cli/README.md) with `npm i -g https://openvr.dev/cli.tgz`. The [agent guide](cli/AGENTS.md) describes terminal authorization, deployment and publication. The viewer SDK and the CLI are independent packages. The default CLI authorization is deploy-only. Publish a reviewed version from the dashboard or explicitly authorize a full terminal.

## Run locally

Use Node.js 22.13 or newer. No cloud project, API key or sign-in is required.

```sh
git clone https://github.com/Oasis-Simulations/OpenVR.git
cd OpenVR
npm ci
npm run dev
```

Open the printed loopback address. The local catalog starts empty so you can go straight to **Choose HTML or ZIP**. You can also drop a file anywhere. Conversion runs in a worker on your device. To try the workflow from scratch, choose **Port game → Use an AI agent → Download starter template** and add your scene and controls to the empty Three.js project.

Run the command again to rebuild after edits. Use `npm run dev -- --port 0` to pick a free port. The [static build](docs/releasing.md#serve-the-static-launcher) includes the converter, adapter and prompts. Direct links still need a network connection.

## Port a Three.js game

1. Choose a game you own or have permission to adapt. Drop a single HTML file importing from `'three'`, or a ZIP of the finished web build with `index.html` and its assets. Direct HTTPS links ending in `.zip`, `.html` or `.htm` work when the host permits cross-origin downloads without credentials or redirects. A linked HTML file must contain its game assets. A regular play page is not an export.
2. Select **First person** for the player’s viewpoint or **Third person** to keep the game’s follow camera. Set game units per metre under **Advanced** if needed, then choose **Convert to VR**.
3. Review any warnings. Choose **Download ZIP** and serve the extracted files on a separate HTTPS origin. Open it in Quest Browser and select **Enter VR**.

The [importer](docs/importer.md) looks for a Three.js WebGL renderer, main scene and perspective camera without executing the game. The [adapter](docs/adapter.md) adds stereo rendering, head tracking and controller input. Games with other renderers, native executables, unbuilt projects and games with complex HUDs may need source changes. Check gameplay and comfort on a headset before sharing.

To convert a ZIP from the command line, run this from your checkout.

```sh
npm run convert -- ../my-game.zip --mode third-person
```

This writes `../my-game-quest.zip` without replacing existing files. Use `--mode first-person` for a player camera. If detection fails, [supply bindings or call the adapter yourself](docs/architecture.md#when-automatic-conversion-is-not-enough).

A play-page link alone cannot supply a standalone build. For compatible pages, the optional [computer helper](docs/game.md#pair-without-usb) can stream the original page to your headset.

## Build with an agent

[Copy a prompt](https://openvr.dev/#agent) and give it to your coding agent with your idea or authorized project files. Drop its HTML or finished ZIP into the launcher. The [starter template](https://openvr.dev/openvr-starter.html) supplies an empty Three.js scene and render loop.

Agents that support [MCP](docs/mcp.md) can use `https://openvr.dev/mcp`. With your permission, an agent can upload up to 64 KiB of HTML for review. Anyone with that link can read the draft for up to 30 minutes. You decide whether to publish. [Agent guide](docs/agents.md)

## Publish

| What you want | What to use |
| --- | --- |
| Host your own build | Download the ZIP and use your own HTTPS host. Keep confidential logic on your server. |
| Share a one-off port | **Publish and play** creates an [unlisted link](docs/publishing.md) without an account. The deletion key stays in the publishing browser. |
| Manage builds with a team | **Add to a project** or open the [creator dashboard](https://openvr.dev/#creator). Sign in to preview private builds, publish a version, change its visibility or roll back. |

Anyone with an unlisted link can play. Private project previews require project access. Public versions appear in the public directory. The browser and headset pickers share a curated feed that updates without rebuilding the site. Browser-delivered files can be inspected by players. Keep source projects, private assets and credentials out of public builds and Git.

See [publisher controls](docs/publishers.md), [architecture](docs/architecture.md), [deployment](docs/releasing.md) and [contributing](CONTRIBUTING.md).

## Try the standalone viewer

Run `npm start` to view the demo. The build also creates `dist/OpenVR-demo.zip` and `dist/openvr.js` for use outside the checkout.

Unzip the demo and open `index.html` in desktop Chrome. Choose **Preview in 3D**, change the frequency, then close the preview. The original page shows your change. Try **Live canvas** for animation or **Three.js** for a full 3D scene.

For a headset, serve those same files on a trusted HTTPS site reachable by the device. Open the URL in a WebXR browser. Choose **Enter VR** or, where available, **In my room**. Point and pull the trigger, pinch, or touch the panel and withdraw your finger. Use the headset's system controls to exit. [Headset setup and troubleshooting](docs/porting.md#headset-setup).

## Add VR to your page

Put `openvr.js` next to your page. Replace `#controls` with the selector of an existing, visible component and add one line.

```html
<script defer src="./openvr.js" data-target="#controls"></script>
```

OpenVR adds a launcher. It allocates a renderer and starts watching the component only when someone opens a view. The panel stays in front of the starting position as the viewer moves. A tap goes to the original page handler. Closing the view releases its resources.

| Starting point | Fastest route |
| --- | --- |
| HTML, React, Vue or another DOM UI | Target a compact card, instrument or menu with real buttons. |
| A 2D canvas or video | Target the `canvas` or `video` element itself. Its pixels feed the texture directly. |
| A Three.js scene | Use [enterXR](examples/three.js) with the existing renderer for real depth and scale. |
| A 3D product with a web control panel | Attach [createPanel](docs/porting.md#put-a-panel-on-a-3d-object) to the model and route hits to the live UI. |

**Scope.** The one-line integration presents a flat interactive surface in space. It cannot infer 3D geometry from a website, read another origin's iframe or supply a headset keyboard. Start with a click-based component. See [limitations and alternatives](docs/porting.md#when-to-use-a-different-path) for scrolling, drag controls, fonts and WebGL canvases.

## Preview an existing static site without editing it

Clone this repository using the URL under **Code**. Use Node.js 22.13+ (tested with 24). Installation builds the bundle.

```sh
cd OpenVR
npm ci
npm start -- ../my-site/dist '#controls'
```

Open the printed localhost URL. Choose a trusted directory containing built HTML and assets. The server adds the launcher to HTML responses in memory. It binds to loopback, reserves `/openvr.js` and defaults to `main` when you omit the selector. It doesn't run a backend, proxy URLs or rewrite routes. Use the script tag inside your normal app for server-rendered pages.

Run `npm start` alone for the demo, or append `--port 0` after the selector for a free port.

## Build and verify

```sh
npm ci
npm --prefix library ci
npm --prefix cli ci
npx playwright install chromium
npm test
npm run test:package
npm run test:browser
npm run test:local
npm run test:library
npm run test:porter
```

The browser suites use Chromium and emulated WebXR. To check the live converter while signed out, run `node test/port-roundtrip.mjs --production`. It loads the live launcher, worker and starter. The test provides the cross-origin ZIP and serves the converted game in memory. It creates no account and publishes nothing.

Read the [security policy](SECURITY.md), [hosted limits](docs/limits.md) and [storage verification steps](docs/storage.md#configuration-and-verification) before running a public service. The [verification checklist](docs/architecture.md#verification) covers the physical headset and deployment checks that remain. See [launcher internals](library/README.md) for the shared catalog and [viewer integration](docs/porting.md) for an existing site.

## License

The [MIT License](LICENSE) covers OpenVR’s original code. Third-party packages and fonts retain their own licenses. Each publisher retains the rights to their games and assets. Converting or listing a game grants no additional rights to it.
