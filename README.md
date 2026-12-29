# OpenVR Toolkit

Bring a web interface into VR or put a player inside a Three.js game. Build and convert on your own machine. The finished game runs in Quest Browser. You can host the files yourself or share an authorized game on [openvr.dev](https://openvr.dev/#port).

| I want to… | Start here |
| --- | --- |
| Put a dashboard, video or canvas on a panel in VR | [Viewer guide](docs/porting.md) |
| Add stereo and controller input directly to my Three.js scene | [Adapter API](docs/adapter.md) |
| Convert an existing web build | [Importer](docs/importer.md) |
| Ask a coding agent to build or port a game | [Agent prompts](docs/agents.md) and [optional MCP](docs/mcp.md) |
| Learn from a working game | [Ten playable examples](samples/README.md) |

## Try the viewer

Install Node.js 22.13 or newer. Clone the toolkit and start the local demo.

```sh
git clone https://github.com/Oasis-Simulations/openvr-toolkit.git
cd openvr-toolkit
npm ci
npm start
```

Open the printed local address and choose **Preview in 3D**. Change the frequency, then close the preview. The original page keeps the new value. Choose **Three.js** to interact with a model in a 3D scene. The build also writes a portable demo to `dist/OpenVR-demo.zip`.

## Add VR to your page

Copy `dist/openvr.js` next to your HTML file. Target a visible component you control.

```html
<script defer src="./openvr.js" data-target="#controls"></script>
```

This puts a flat, interactive panel in space. For stereo depth in a Three.js world, use the game's own renderer. Copy `dist/openvr-adapter.js` into your build, load it before your game, then call the following code after creating the renderer, scene and camera.

```js
OpenVRAdapter.attachOpenVR({ renderer, scene, camera, mode: 'first-person' })
```

## Convert a game

Use a static Three.js build with one main WebGL scene and a perspective camera. ZIP the finished files with `index.html` at the root. You can try an included game first.

```sh
npm run build:ports
npm run convert -- dist/openvr/public/ports/ember-isles.zip --mode third-person
```

The first command builds the ten examples, their original ZIPs and the [Lantern Keeper](https://openvr.dev/starter/) starter. The second writes `ember-isles-quest.zip` beside the input. Extract that ZIP on an isolated HTTPS origin, open it in Quest Browser and choose **Enter VR**. For a first-person game, use `--mode first-person`.

Local conversion requires no account, key or upload. It checks code structure without running the imported game. Only run games you trust. WebGPU, orthographic cameras and other engines need additional work. Move essential HTML instructions and scores into the scene. Check comfort, scale, performance and controls on a headset.

## Share through OpenVR

Drop your **original** HTML file or game ZIP on [Port game](https://openvr.dev/#port). Choose the camera and **Convert to VR**. Download a ZIP or confirm your rights and choose **Publish and play** for eligible builds. A published link is unlisted. Anyone with it can access the files. Remove keys and private data before sharing.

## Develop

```sh
npm test
npx playwright install chromium
npm run test:browser
npm run test:porter
npm run test:samples
npm run test:ports
```

See [Contributing](CONTRIBUTING.md) for what to include in a change. Browser tests use emulated controllers and head tracking. Report hardware tests separately.

## License

The toolkit, starter and original sample games are available under the [MIT License](LICENSE). Keep the copyright and license notices when redistributing them. Third-party packages retain their own licenses. Converting a game does not change the rights to its code or assets.
