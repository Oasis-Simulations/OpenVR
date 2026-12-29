# Publishing a ported game

This guide uses the official hosted domain. For a self-hosted build, [set your own hostname](releasing.md#host-the-services) and substitute it throughout. Commands marked `--production` target openvr.dev.

A creator can publish a converted game to an unlisted link such as `https://<id>.play.openvr.dev/`. There are no accounts. The response includes a deletion token, and only its holder can remove the game through the API.

## API

`POST /api/release` takes the **original** ZIP, not a converted one. The server checks it, converts it with the same [converter](../porter/convert.mjs) as the browser and stores the result. It never runs uploaded code.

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

- 4 MB per ZIP (4,194,304 bytes). Vercel rejects request bodies over 4.5 MB.
- 1,024 files, 16 MB per unpacked file and 48 MB in total, checked before and after conversion.
- 10 publication attempts and 30 removals per network every ten minutes, and 60 publication attempts in total. Failed attempts count. An IPv6 network is a /64.
- Two conversions at a time per function instance.
- Browser game formats only. The list is `contentType` in [releases.mjs](../library/server/releases.mjs). Hidden files and unknown extensions are refused.
- Everything the game loads must be in the ZIP. Publishing rejects remote scripts, import maps and stylesheets in the page and remote module imports the converter can resolve. Other requests, such as URLs constructed while playing, may go undetected. The browser blocks them on the game host.

The runtime cache has no atomic increment, so these counts are best effort across instances. If the count cannot be saved, publication stops and removal continues. Add a Vercel Firewall rate limit on `/api/release` for a hard ceiling.

## Isolation

Each game has its own 128-bit random hostname, and so its own origin, storage and process. `play.mjs` serves a request only if the URL, `Host` and `X-Forwarded-Host` agree on one exact valid name. It looks the path up in that game's file list. Request paths never become storage paths.

[vercel.json](../library/vercel.json) sends every path on `play.openvr.dev` and its subdomains to `/api/play`. This is a `routes` entry on purpose. Vercel checks static files before `rewrites`, so a rewrite would serve the library's home page and assets from game hosts.

Games are cross-origin to the library but **same-site** with it. The release API therefore requires an exact `Origin` and sends no CORS headers. Do not rely on `SameSite` cookies on `openvr.dev`. A game can also set a cookie for the whole domain, so do not trust incoming cookies there. Before adding accounts or cookies, move games to a separate domain or add `play.openvr.dev` to the Public Suffix List.

Every game response carries headers that:

- load scripts, assets and connections from the game's own origin only, without `eval`
- allow WebXR, gamepad, fullscreen, pointer lock and audio, and deny camera, microphone, location, payments and other device APIs
- block framing, pop-ups, dialogs, downloads, form submissions and access to the opener
- keep the page out of search results and its address out of referrers

Requests for service worker scripts are refused, so a removed game cannot persist that way. Ordinary workers run.

These headers do not make an untrusted game safe in every respect. A game can navigate its own tab to another site. It can also open WebRTC connections, because Chromium does not implement the `webrtc` policy directive. A game can draw anything it likes, including a misleading page.

## Storage

Each game is two private blobs under `releases/<id>/`: `pack` holds the converted files end to end, and `manifest.json` lists names and offsets with the token hash. The manifest is written last, so a game appears complete or not at all. The original ZIP, conversion report, title and publisher address are not stored. The rate limiter keeps a keyed hash of the network for about ten minutes. Vercel's own request logs are separate.

Links do not expire. They are unlisted rather than secret: anyone with the link can play the game and copy its files, and the hostname is visible to DNS. A removed game stops loading for new visitors within about a minute. A browser that already has it may reuse assets for up to an hour.

To take down a game as the operator, delete both blobs under `releases/<id>/` in the Vercel dashboard. If a publication is interrupted between its two writes, it can leave a `pack` without a manifest. Nothing serves it, and it is safe to delete.

## Deployment

1. Create a **private** Blob store in `iad1`, next to the functions. Connect it to the production environment with a read-write token, so `BLOB_READ_WRITE_TOKEN` is set. The code uses only that token. Leave preview deployments without it.
2. Add `*.play.openvr.dev` to the same project. A wildcard certificate needs Vercel to manage the domain's nameservers.
3. Build with `npm run build:library`. The build must stage `api/release.mjs`, `api/play.mjs` and `public/openvr-adapter.js`, because `vercel.json` names all three.

Without the token both endpoints return `503`. Publishing works only from `https://openvr.dev`, so preview deployments cannot publish.

After deploying, check these with a real game:

- `https://openvr.dev/`, `/tactical/` and pairing still work.
- `https://<id>.play.openvr.dev/` shows the game, and `/library.js`, `/assets/inter.woff2` and `/api/pair` on that host return `404`.
- An unused ID, `https://play.openvr.dev/` and `https://openvr.dev/api/play` return `404`.
- **Enter VR** works in Quest Browser on the published link.
- Deleting the game makes a fresh visit return `404` within about a minute.

## Tests

`node --test test/publish.test.mjs` covers the API with in-memory storage. `node test/publish-browser.mjs` opens a published probe in Chromium under its production hostname and checks what the headers allow and block. It needs `openssl` and uses no network.
