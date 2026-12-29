# OpenVR launcher

Run `npm ci` and `npm run dev` at the repository root. The static launcher starts with an empty catalog and a file picker. Drop an HTML file or a finished Three.js ZIP to convert and download it. The static build needs no account or hosted credentials.

## Browser and headset picker

[app.js](app.js) loads [catalog.js](catalog.js) once. The [game picker](picker.js), search and [immersive gallery](gallery.js) use the same list and selection. Once the list has 8 games, the homepage splits it into bounded rows by the rules in [the publisher guide](../docs/publishers.md#the-homepage). The gallery keeps every game in one ring. The hosted site requests `GET /api/catalog` anonymously. The static build reads `/catalog.json` from its own output directory. A failed or empty catalog still leaves file import available.

[credit.js](credit.js) shows who made each game. Hover or keyboard focus opens a small card with the creator’s public games. A tap, or a click in Quest Browser, goes straight to the profile. Only the server’s `official` flag produces the OpenVR mark. [categories.mjs](../cli/categories.mjs) is the category list that the site, server and CLI share.

Use `/?game=<id>` to select a title. Opening a game requires a player action. A featured title can supply an approved, cross-origin live preview. The launcher sends it an `openvr-preview` message with a `paused` flag when the page is hidden, a dialog opens or the headset picker starts. The preview must handle this message to pause its own rendering.

[The headset picker](picker-xr.js) supports controllers and hands. **Play** on the page goes straight to the game’s own page, where the player chooses **Enter VR**. **Browse games in VR** opens the gallery instead. **Play** there shows a notice about that next step, ends the session and opens the same page. Browser Back returns to the launcher.

## Port game

- [port.js](port.js) accepts an HTML file up to 4 MiB or a ZIP up to 100 MiB. [port-files.js](port-files.js) also accepts direct HTTPS ZIP links that allow cross-origin downloads without credentials or redirects.
- [port-client.js](port-client.js) starts [the worker](port-worker.js) on demand. The worker packages single files and runs [the converter](../porter/convert.mjs). Closing or canceling ends the worker. Imported code never executes in the launcher.
- [agent-guide.js](agent-guide.js) supplies the prompts and empty Three.js template. [agent-help.js](agent-help.js) shows the publishing prompt for the current page and game in the dashboard. Only fixed text, the handle and the game ID are ever copied. [MCP](../docs/mcp.md) can prepare a temporary review link with permission. Optional [AI assistance](../docs/assist.md) sends a description of candidate bindings only after consent.
- [port-releases.js](port-releases.js) lists and deletes links published before hosting needed an account. The deletion key lives in the publishing browser. Clearing its storage loses that key.
- [creator.js](creator.js) manages Google and password sign-in and public profiles, [creator-games.js](creator-games.js) the games, links and versions, and [upload.js](upload.js) uploads. **Publish** passes the converted ZIP to the dashboard, also through sign-in. The creator confirms rights before uploading.
- [admin.js](admin.js) draws the [admin page](../docs/publishers.md#the-admin-page). The server checks every request. [report.js](report.js) is the form behind **Report game**.

## Hosting and checks

For the hosted build, install dependencies with `npm --prefix library ci`. Follow [deployment](../docs/releasing.md) and [publisher setup](../docs/publishers.md). Publisher builds, account records and catalog entries live outside the source tree. Each hosted game runs on its own origin, `https://NAME.openvr.dev/`. External publishers manage their own deployments.

Use `npm run test:local` for the static launcher, `npm run test:library` for the hosted interface and immersive picker, and `npm run test:porter` for conversions, drafts and isolation checks. [Headset verification](../docs/architecture.md#verification) covers the real device.

The launcher includes [Space Grotesk](assets/SpaceGrotesk-LICENSE.txt) and [Inter](assets/Inter-LICENSE.txt) under the SIL Open Font License.
