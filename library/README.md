# OpenVR game library

Run `npm ci` and `npm run dev` from the repository root for the static launcher. It includes the examples, Tactical, agent prompts and local conversion. Choose **Download ZIP** to take a port with you. External listings open the original sites.

The hosted build adds sharing, draft review, optional AI repair and computer pairing. See the [deployment guide](../docs/releasing.md) for hosting on your own domain. The following notes describe the hosted build.

Use `npm run test:library` to exercise the browser interface, emulated Quest gallery and Tactical round trips against local assets. Use `node test/library.mjs --production` and `node test/picker-xr.mjs --production` to check the live domain anonymously. Neither test launches an external game, publishes a game or submits a pairing code. `node test/port-ui.mjs` covers the whole import and publish flow with a stand-in converter and API, without a build. See the [Quest guide](../docs/game.md) to test the complete flow.

## Port game

**Port game** converts a static Three.js web build in the visitor's browser. It accepts a single HTML file, a ZIP file, a direct HTTPS link to a ZIP or one of the examples in `/ports/catalog.json`. Computer pairing stays available as **Use a computer instead**.

Use [the agent dialog](https://openvr.dev/#agent) for build and port prompts or [the MCP endpoint](../docs/mcp.md) for a temporary draft. The build exports both prompts, the [agent guide](https://openvr.dev/llms.txt), the starter and a Three.js package from the same sources used by the server.

- [port.js](port.js) holds the screens. Conversion fetches `/openvr-adapter.js` and runs [the importer](../porter/) in [a worker](port-worker.js). Canceling terminates the worker. Run `node test/port-worker.mjs` to check a real conversion, cancellation and opt-in assistance locally.
- [port-files.js](port-files.js) reads files and links up to 100 MB. Links must use a public host name. Requests carry no credentials, refuse redirects and need permission from the host through CORS. A page can't see where a host name resolves, so a public name that points to a private address still relies on the browser's own protections.
- [port-releases.js](port-releases.js) publishes and deletes games through `/api/release`. Publishing is limited to 4 MB ZIPs. Larger games can still be converted and downloaded.

Choosing a game sends nothing. Publishing uploads the original ZIP after the visitor confirms they have the rights to it. The AI suggestion runs only when the visitor asks for it. Links and delete keys for published games are kept in `localStorage` under `openvr.releases`, so clearing browser data removes the ability to delete them. Text from games, links and responses is never inserted as HTML, and imported code never runs on the library's origin.

## Catalog and headset picker

The covers in [catalog.js](catalog.js) populate the [browser picker](picker.js), search and the [headset gallery](gallery.js). Each catalog ID names an original WebP cover under `assets/` and can be shared as `/?game=snow`, for example. A link selects a game. Launching requires a separate user action. Direct links to third-party games stay on their own origins.

[The VR picker](picker-xr.js) requests a local-floor space and supports controllers and hands. Selecting a different cover moves the controls to that cover. Stick and arrow navigation rotates the ring while the horizon stays fixed. [Tactical](../arena/picker.js) borrows the current renderer and frame loop until the player chooses **Games**. Only the trusted, bundled game can run inside the picker. The conversion worker and uploaded games stay separate.

Opening another site ends the picker session. That site controls whether and how a game enters VR. The browser keeps the selection in the current history entry. Cats vs. Dogs also offers computer pairing on the hosted launcher.

The landscape and eight covers are original illustrations created for OpenVR. The silent Tactical preview was captured from the [arena](../arena/) scene. Inter is distributed under the [SIL Open Font License](assets/Inter-LICENSE.txt). Tactical uses [Barlow](../arena/fonts/OFL.txt).
