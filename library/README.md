# OpenVR launcher

Run `npm ci` and `npm run dev` at the repository root. The static launcher starts with an empty catalog and a file picker. Drop an HTML file or a finished Three.js ZIP to convert and download it. The static build needs no account or hosted credentials.

## Browser and headset picker

[app.js](app.js) loads [catalog.js](catalog.js) once. The [game picker](picker.js), search and [immersive gallery](gallery.js) use the same list and selection. The hosted site requests `GET /api/catalog` anonymously. The static build reads `/catalog.json` from its own output directory. A failed or empty catalog still leaves file import available.

Use `/?game=<id>` to select a title. Opening a game requires a player action. A featured title can supply an approved, cross-origin live preview. The launcher sends it an `openvr-preview` message with a `paused` flag when the page is hidden, a dialog opens or the headset picker starts. The preview must handle this message to pause its own rendering.

[The headset picker](picker-xr.js) supports controllers and hands. It opens from **Browse games in VR** and is never on the way to a game. **Play**, on the page or in the picker, opens the publisher’s site, where the player chooses **Enter VR** once. The picker says so before it ends its own session. Browser Back returns to the picker.

## Port game

- [port.js](port.js) accepts an HTML file up to 4 MiB or a ZIP up to 100 MiB. [port-files.js](port-files.js) also accepts direct HTTPS ZIP links that allow cross-origin downloads without credentials or redirects.
- [port-client.js](port-client.js) starts [the worker](port-worker.js) on demand. The worker packages single files and runs [the converter](../porter/convert.mjs). Closing or canceling ends the worker. Imported code never executes in the launcher.
- [agent-guide.js](agent-guide.js) supplies the prompts and empty Three.js template. [MCP](../docs/mcp.md) can prepare a temporary review link with permission. Optional [AI assistance](../docs/assist.md) sends a description of candidate bindings only after consent.
- [port-releases.js](port-releases.js) creates anonymous unlisted links. The deletion key lives in the publishing browser. Clearing its storage loses that key.
- [creator.js](creator.js) manages Google and password sign-in, private uploads, team access and versions. **Add to a project** passes the converted ZIP to the dashboard. The creator confirms rights before uploading.

## Hosting and checks

For the hosted build, install dependencies with `npm --prefix library ci`. Follow [deployment](../docs/releasing.md) and [publisher setup](../docs/publishers.md). Publisher builds, account records and catalog entries live outside the source tree. Each hosted version runs on its own origin. External publishers manage their own deployments.

Use `npm run test:local` for the static launcher, `npm run test:library` for the hosted interface and immersive picker, and `npm run test:porter` for conversions, drafts and isolation checks. [Headset verification](../docs/architecture.md#verification) covers the real device.

The launcher includes [Space Grotesk](assets/SpaceGrotesk-LICENSE.txt) and [Inter](assets/Inter-LICENSE.txt) under the SIL Open Font License.
