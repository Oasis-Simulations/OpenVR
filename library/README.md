# OpenVR game library

Run `npm ci` and `npm run dev` from the repository root for the static launcher. It includes the examples, Tactical, agent prompts and local conversion. Choose **Download ZIP** to take a port with you. External listings open the original sites.

The hosted build adds sharing, draft review, optional AI repair and computer pairing. See the [deployment guide](../docs/releasing.md) for hosting on your own domain. The following notes describe the hosted build.

Use `npm run test:library` for a browser check with intercepted, local assets. Use `node test/library.mjs --production` to check the live domain anonymously. Neither test launches an external game, publishes a game or submits a pairing code. `node test/port-ui.mjs` covers the whole import and publish flow with a stand-in converter and API, without a build. See the [Quest guide](../docs/game.md) to test the complete flow.

## Port game

**Port game** converts a static Three.js web build in the visitor's browser. It accepts a single HTML file, a ZIP file, a direct HTTPS link to a ZIP or one of the examples in `/ports/catalog.json`. Computer pairing stays available as **Use a computer instead**.

Use [the agent dialog](https://openvr.dev/#agent) for build and port prompts or [the MCP endpoint](../docs/mcp.md) for a temporary draft. The build exports both prompts, the [agent guide](https://openvr.dev/llms.txt), the starter and a Three.js package from the same sources used by the server.

- [port.js](port.js) holds the screens. Conversion fetches `/openvr-adapter.js` and runs [the importer](../porter/) in [a worker](port-worker.js). Canceling terminates the worker. Run `node test/port-worker.mjs` to check a real conversion, cancellation and opt-in assistance locally.
- [port-files.js](port-files.js) reads files and links up to 100 MB. Links must use a public host name. Requests carry no credentials, refuse redirects and need permission from the host through CORS. A page can't see where a host name resolves, so a public name that points to a private address still relies on the browser's own protections.
- [port-releases.js](port-releases.js) publishes and deletes games through `/api/release`. Publishing is limited to 4 MB ZIPs. Larger games can still be converted and downloaded.

Choosing a game sends nothing. Publishing uploads the original ZIP after the visitor confirms they have the rights to it. The AI suggestion runs only when the visitor asks for it. Links and delete keys for published games are kept in `localStorage` under `openvr.releases`, so clearing browser data removes the ability to delete them. Text from games, links and responses is never inserted as HTML, and imported code never runs on the library's origin.

## Catalog

The entries in [app.js](app.js) launch WebXR titles as top-level pages so they can request a headset session. The Cats vs. Dogs entry opens the computer pairing flow because its play page can't be converted from a link. Game availability, input support and performance on individual headsets can change independently.

The OpenVR Tactical poster and silent preview were captured from the original [arena](../arena/) scene. The other seven covers are original SVG illustrations made for the catalog. The linked games remain with their respective publishers. Inter is distributed under the [SIL Open Font License](assets/Inter-LICENSE.txt). Tactical uses [Barlow](../arena/fonts/OFL.txt).
