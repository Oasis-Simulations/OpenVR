# Anonymous publishing for a ported game

This guide uses the official hosted domain. For a self-hosted build, [set your own hostname](releasing.md#host-the-services) and substitute it throughout. Commands marked `--production` target openvr.dev.

A creator can publish a converted game to an unlisted link such as `https://<id>.play.openvr.dev/` without signing in. The response includes a deletion token, and only its holder can remove the game through this API. Signing in later does not associate this release with a project. [Creator projects](publishers.md) support private previews, teams, version changes and a public directory through a separate API.

## API

`POST /api/release` takes the **original** ZIP. The server checks it, converts it with the same [converter](../porter/convert.mjs) as the browser and stores the result. It never runs uploaded code. Include only files you intend to distribute. Anyone with the link can inspect the game's browser code and runtime assets.

| Header | Value |
| --- | --- |
| `Content-Type` | `application/zip` |
| `X-OpenVR-Rights` | `confirmed`, after the creator affirms they may publish the game |
| `X-OpenVR-Mode` | `first-person` or `third-person` |
| `X-OpenVR-Units` | World units per metre, from `0.001` to `10000` |
| `X-OpenVR-Bindings` | Optional. `encodeURIComponent(JSON.stringify({ file, renderer, scene, camera }))`. The last three are property paths such as `world.camera` |

Success returns `201` with `{ url, id, deleteToken }`. Keep `deleteToken`, because the server stores only its hash and cannot recover it.

`DELETE /api/release` takes JSON `{ id, deleteToken }` and returns `{ ok: true }`. A wrong token and an unknown game both return `404`. If removal fails with `503`, retry with the same token.

Failures return `{ error }` with a message to show as plain text.

| Status | Meaning |
| --- | --- |
| `400`, `415` | Missing or invalid options, token or content type |
| `403` | Not sent from `https://openvr.dev`, or rights not confirmed |
| `413` | The upload is over the limit |
| `422` | The archive is unsafe or damaged, or the game cannot be converted |
| `429` | Too many attempts. `Retry-After` is in seconds |
| `503` | Not configured, busy or temporarily unavailable |

## Limits

- 4 MiB per ZIP (4,194,304 bytes). This endpoint accepts a single request. For larger exports, see [Creator Drop](publishers.md#prepare-a-static-build).
- 1,024 entries, 16 MiB per unpacked file and 48 MiB in total, checked before and after conversion.
- Publication allows 10 attempts per network and 60 sitewide every ten minutes. Daily limits are 20 per network and 200 sitewide. Attempts can count even if conversion fails. Removal uses a separate regional cache limit of 30 attempts per network per ten minutes.
- Two conversions at a time per function instance.
- Browser game formats only. The list is `contentType` in [releases.mjs](../library/server/releases.mjs). Hidden files and unknown extensions are refused.
- Everything the game loads must be in the ZIP. Publishing rejects remote scripts, import maps and stylesheets in the page and remote module imports the converter can resolve. Other requests, such as URLs constructed while playing, may go undetected. The browser blocks them on the game host.

Production checks publication limits atomically in Postgres. New anonymous releases share a 16 GiB [storage allowance](storage.md#files-and-deletion) for converted files and manifests. When it fills, existing games remain playable and the local converter still works. A secondary regional cache check is best effort across instances. Publication stops if a required budget cannot be confirmed. Removal uses the deletion key and a cache check without requiring a publication allowance. The [firewall](limits.md) also limits POST requests across publication and AI repair.

## Isolation

Each game has its own 128-bit random hostname and a distinct browser origin. `play.mjs` serves a request only if the URL, `Host` and `X-Forwarded-Host` agree on one exact valid name. It looks the path up in that game's file list. Request paths never become storage paths.

[vercel.json](../library/vercel.json) sends every path on `play.openvr.dev` and its subdomains to `/api/play`. This is a `routes` entry on purpose. Vercel checks static files before `rewrites`, so a rewrite would serve the library's home page and assets from game hosts.

Game hosts and the library share a registrable domain. The anonymous publication API and cookie-authorized project writes require the exact library `Origin`. A separately authenticated terminal can call the project API without an Origin header. Neither API grants cross-origin script access. The account and preview cookies use the [`__Host-` prefix](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie#cookie_prefixes), Secure, HttpOnly and a root path with no Domain attribute. Never trust domain-wide cookies. A game can still set unrelated parent-domain cookies or try to disrupt the browser's cookie storage. A separately registered domain for game hosts would provide a stronger site boundary.

The headers on each game response enforce the following restrictions.

- load scripts, assets and connections from the game's own origin only, without `eval`
- allow WebXR, gamepad, fullscreen, pointer lock and audio, and deny camera, microphone, location, payments and other device APIs
- block framing, pop-ups, dialogs, downloads, form submissions and access to the opener
- keep the page out of search results and its address out of referrers

Requests for service worker scripts are refused, so a removed game cannot persist that way. Ordinary workers run.

These headers do not make an untrusted game safe in every respect. A game can navigate its own tab to another site. It can also open WebRTC connections, because Chromium does not implement the `webrtc` policy directive. A game can draw anything it likes, including a misleading page.

## Storage

Each anonymous game uses two private blobs under `releases/<id>/`. The `pack` blob holds the converted files end to end, and `manifest.json` lists names and offsets with the token hash. The manifest is written last. The service discards the original ZIP and conversion report. It does not create an account or save separate publisher metadata. The playable files themselves can contain a title and author information. The publishing browser keeps the local title, release link and deletion key in local storage, or only in memory if storage is blocked. The [request counters](storage.md#credential-and-cache-lifetimes) use keyed network identifiers in Postgres and a secondary ten-minute cache. Vercel's own request logs are separate.

Links do not expire automatically. Anyone with the link can play and copy the files, and the hostname is visible to DNS. Removing the local key does not remove the game. After server deletion a fresh page request checks storage again. Anonymous asset lookups can reuse a cached manifest for about a minute. Previously cached assets may remain in browsers for up to an hour. Downloaded copies cannot be recalled.

For an authorized takedown of an anonymous game, confirm its manifest has `version: 1` and the correct release ID, then remove both blobs under `releases/<id>/` in the Vercel dashboard. After confirming deletion, reconcile the [anonymous reservation](storage.md#files-and-deletion). Version 2 and 3 manifests belong to [creator projects](publishers.md). Manage those releases through the project's controls. In particular, Creator Drop retains the original ZIP privately as separate archive parts. Neither a public game link nor a creator file pull grants access to that archive. See [files and deletion](storage.md#files-and-deletion). Interrupted uploads can leave inaccessible files. Before cleanup, verify the upload has finished and the files are orphaned.

## Deployment

1. Follow the [storage configuration](storage.md#configuration-and-verification) for the hosted application, including private Supabase Postgres and a **private** Vercel Blob store. Configure the production functions with `BLOB_READ_WRITE_TOKEN`. Blob holds anonymous content and deletion key hashes. Publication and game file delivery also require the Postgres counters and `OPENVR_SESSION_KEY`. Keep production secrets out of preview deployments.
2. Add `*.play.openvr.dev` to the same project. Verify wildcard DNS and TLS before accepting real games.
3. Build with `npm run build:library`. The build must stage `api/release.mjs`, `api/play.mjs` and `public/openvr-adapter.js`, because `vercel.json` names all three.

Storage failures can return `503`. The hosted release API checks the configured library origin. Keep the test deployment and storage separate from production.

After deploying, verify these checks with a real game.

- `https://openvr.dev/`, `/api/catalog` and pairing still work.
- `https://<id>.play.openvr.dev/` shows the game, and `/library.js`, `/assets/inter.woff2` and `/api/pair` on that host return `404`.
- An unused ID, `https://play.openvr.dev/` and `https://openvr.dev/api/play` return `404`.
- **Enter VR** works in Quest Browser on the published link.
- Deleting the game makes a fresh visit return `404` within about a minute.

## Tests

`node --test test/publish.test.mjs` covers the API with in-memory storage. `node test/publish-browser.mjs` opens a published probe in Chromium under its production hostname and checks what the headers allow and block. It needs `openssl` and uses no network.
