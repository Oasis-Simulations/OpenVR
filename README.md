# OpenVR

Bring a web app you control into WebXR. Start with a single panel, keep its real buttons and app state, and add spatial interactions where they help. OpenVR runs in a WebGL 2 browser without installing a native VR SDK.

**[Download the demo ZIP](https://github.com/Oasis-Simulations/OpenVR/releases/latest/download/OpenVR-demo.zip)** · **[Download openvr.js](https://github.com/Oasis-Simulations/OpenVR/releases/latest/download/openvr.js)** · [Porting guide](docs/porting.md) · [Lessons from four simulations](docs/principles.md)

## Cooking Simulator

Run `npm ci` and `npm run dev`, then open [localhost:5173](http://localhost:5173/). Join Chef Lucia in the kitchen and cook five dishes from scratch on desktop, touch or in WebXR. Start with Caprese salad or choose another lesson in the recipe book. [Controls, techniques and headset setup](games/cooking/README.md)

## Train Simulator

Run `npm ci` and `npm run dev:trains`, then open [localhost:5173](http://localhost:5173/). Pick one of twelve trains, paint it, choose a line, and take the controls. Every cab has working levers, gauges and screens. You can walk back through the coaches while the train is moving. It runs on desktop, touch, gamepad and in WebXR. [Play it on Oasis VR](https://oasis-vr.vercel.app/train-simulator/) · [Trains, controls and headset setup](games/trains/README.md)

## Tops

Run `npm ci` and `npm run dev:tops`, then open [localhost:5173](http://localhost:5173/). Choose your parts in the warehouse and pull the ripcord when the announcer calls “Rip!” A faster pull spins the top faster and gets it into the bowl sooner. Play against a CPU rival, pass the launcher to a friend or practice solo. [Controls, upgrades and headset setup](games/tops/README.md)

## Red Light Green Light

Run `npm ci` and `npm run dev:race`, then open [localhost:5173](http://localhost:5173/). Race 127 other runners in first person with a gamepad, touch joysticks, keyboard or WebXR controllers. Push the left stick to sprint on green and release it on amber. [Controls, headset setup and offline build](games/red-light-green-light/README.md)

## Try it without installing anything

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

Clone this private repository using the URL under **Code**. Use Node.js 22.13+ (tested with 24). Installation builds the bundle.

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
```

`npm run build` writes the browser script, ES modules, type declarations and demo ZIP to `dist/` and the standalone fan example to `demo/scene.js`. Run it after editing source. The browser checks cover input, shared state, idle repaints, video, denied entry, VR, passthrough and the native Three.js scene. Emulation cannot establish real-device comfort, tracking accuracy or frame rate.

## Where the patterns came from

[The findings](docs/principles.md) trace the CDU touchscreen, Night Watch instruments, workshop tools and Data Hall navigation to a pinned version of VRMaxxing. The most reusable idea is to keep one working model. The mouse, a fingertip, a controller and a 3D part can all request the same action.

For internal use. The browser bundles include Three.js and its MIT notice.
