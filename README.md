# OpenVR

Turn a Three.js web game into a standalone Quest game, or bring an interactive part of a web page into WebXR. OpenVR includes the browser launcher, converter, viewer, original games and the services behind [openvr.dev](https://openvr.dev).

Our goal is to help anyone **build a new game or bring an existing game into VR**, whatever engine it started in. The [porting principles](docs/principles.md) explain how to preserve the rules, controls and viewpoint. Automatic conversion currently supports compatible Three.js games. For other engines and 2D games, the [port prompt](https://openvr.dev/#agent) helps a coding agent work from your source.

**[Port a game](https://openvr.dev/#port)** · [Play the starter](https://openvr.dev/starter/) · [Build with an agent](https://openvr.dev/#agent) · [Quest controls](docs/game.md) · [Contribute](CONTRIBUTING.md)

## Choose a game

Open [the game picker](https://openvr.dev) and choose **Enter VR** to see the covers around you. Point at a cover, then pull the trigger or pinch. The thumbstick and arrows let you browse while seated. For **OpenVR Tactical**, choose **Play in VR** and start a match. Pause and select **Games** to return in the same session.

**Play in browser** opens the selected game directly. Other publishers host their own games and control their VR entry. Use Back to return to your selection. You can also drag the covers, swipe, use the arrow keys or open **All games** to search.

## Run locally

Use Node.js 22.13 or newer. No sign-in, cloud project or API key is required.

```sh
git clone https://github.com/Oasis-Simulations/OpenVR.git
cd OpenVR
npm ci
npm run dev
```

Open the printed address, then choose **Port game → Try an example → Convert**. Download the ZIP or play a sample directly. You can also drop a Three.js HTML file or ZIP anywhere on the page. Conversion runs in a browser worker and your files stay on your device. For an AI coding agent, choose **Use an AI agent** and copy a prompt.

The local launcher serves only the built static files on loopback. It works after installation without a network connection. External games and remote ZIP links still need their hosts. Restart the command to rebuild after editing. Use `npm run dev -- --port 0` to pick a free port.

For Quest, extract your converted ZIP on a trusted HTTPS host reachable by the headset. Open the address in Quest Browser and choose **Enter VR**. Keep games you didn't write isolated from your other apps.

## Choose what to use

| Goal | Start here |
| --- | --- |
| Convert a game from code or the CLI | [Importer](docs/importer.md) and [ten sample games](samples/README.md) |
| Add stereo depth and controllers to a Three.js scene | [WebXR adapter](docs/adapter.md) |
| Put an interactive panel, canvas or video in VR | [Viewer guide](docs/porting.md) and `npm start` |
| Build with Claude, GPT or another agent | [Prompts and starter](docs/agents.md) and [optional MCP](docs/mcp.md) |
| Host a copy of the launcher or operate the full platform | [Build and deployment guide](docs/releasing.md) |
| Work on the platform | [Architecture](docs/architecture.md), [launcher](library/README.md) and [Tactical](arena/README.md) |

Publishing, temporary MCP drafts, AI repair and computer pairing are optional hosted features. The local build leaves them out. You can use them at [openvr.dev](https://openvr.dev) or configure your own deployment.

## Use a hosted agent draft

Open [Use an AI agent](https://openvr.dev/#agent) and copy the prompt for a new game or an existing one. Paste it into your coding agent together with your idea or authorized files. Drop the resulting HTML or ZIP anywhere on [OpenVR](https://openvr.dev/#port). To see a working example, [play Lantern Keeper](https://openvr.dev/starter/) or [download the starter HTML](https://openvr.dev/openvr-starter.html).

If your agent supports remote MCP, connect it to `https://openvr.dev/mcp` over Streamable HTTP. With your permission it can send one HTML file up to 64 KiB to check conversion and create a review link. Anyone with the link can read the draft for up to 30 minutes. You decide whether to publish.

## Port your Three.js game

1. Use a single HTML file that imports from `'three'`, or ZIP a finished web build with `index.html` and everything it loads. Use a game you made or have permission to change.
2. Drop the file anywhere on [openvr.dev](https://openvr.dev) or choose **Port game** and pick it. You can also paste an HTTPS link to a ZIP if its host allows cross-origin downloads.
3. Choose first person or third person, then **Convert to VR**. The conversion runs in your browser.
4. Download the converted ZIP and put its files on any HTTPS host. If the original ZIP is 4 MB or smaller, you can publish to an unlisted link instead.
5. Open the game in Quest Browser and choose **Enter VR**.

The converter reads your code but doesn't run it. It connects the game's existing renderer, scene and camera to a small WebXR adapter, and the headset draws both eyes from the game's own loop. Choose **Try an example** to see ten original games that go through the same converter.

**Compatibility is experimental.** A port needs a static build with one main `WebGLRenderer` scene and a `PerspectiveCamera`. Other engines, WebGPU, 2D games, native executables and unbuilt source projects aren't converted. Menus and scores written in HTML don't appear in the headset automatically. Play every port on a real Quest before you share it. See [what it supports](docs/architecture.md#what-it-supports) and [what to do when conversion fails](docs/architecture.md#when-automatic-conversion-is-not-enough).

To convert from a checkout, use Node.js 22.13 or newer.

```sh
npm run build:ports
npm run convert -- dist/openvr/public/ports/ember-isles.zip --mode third-person
```

This writes `ember-isles-quest.zip` next to the sample. Substitute a path to your own ZIP and choose `--mode first-person` or `--mode third-person`. The converter never replaces an existing file.

## Play from a link with a computer

If you have only a link to a compatible Three.js game, a computer can run the original page and stream it to the headset. This older route is optional. [Cats vs. Dogs](https://opengame.io/@bloo/cats-vs-dogs) is one game to try it with.

Choose **Port game** → **Use a computer instead** and follow the [pairing guide](docs/game.md#pair-without-usb). It covers the computer helper, controls, privacy and a [local USB alternative](docs/game.md#connect-locally-over-usb). From this checkout, run `npm ci`, `npx playwright install chromium` and `npm run pair` instead of downloading the helper.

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
npm test                     # TypeScript build, packaging, input and server tests
npx playwright install chromium  # once, if your machine needs it
npm run test:browser         # desktop and emulated Quest 3
npm run test:local           # static launcher with external requests blocked
npm run test:library         # launcher, stereo picker and same-session Tactical
npm run test:package         # install the viewer and importer in a separate project
npm run test:porter          # converter, WebXR adapter, worker, interface and publishing isolation
npm run test:samples         # play the original games through a win, loss and restart
npm run test:ports           # ten sample ports on desktop and in emulated VR
```

`npm run build` writes the browser script, ES modules, type declarations and demo ZIP to `dist/` and the standalone fan example to `demo/scene.js`. Run it after editing source. `npm run build:library` packages the hosted game library, converted samples, functions and computer helper in `dist/openvr/`. It stops if any sample fails to convert.

The browser checks cover input, shared state, idle repaints, video, denied entry, VR, passthrough, the native Three.js scene and the game launcher. Game tests exercise real tab capture, WebRTC, the XR eye buffers and camera motion against local fixtures. Emulation cannot establish real-device comfort, tracking accuracy or frame rate.

## License

OpenVR's original code, examples and artwork are available under the [MIT License](LICENSE). Third-party packages and fonts retain their own licenses. The catalog links to independently published games. Converting a game does not change the rights to its code or assets.
