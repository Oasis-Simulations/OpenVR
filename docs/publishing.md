# Publish a port, game addresses and isolation

This guide uses the official hosted domain. For a self-hosted build, [set your own hostname](releasing.md#host-the-services) and substitute it throughout. Commands marked `--production` target openvr.dev.

Dropping, converting, testing and downloading a game need no account. Hosting it does. After converting, choose **Publish** and sign in. The same game continues to the upload screen without choosing the file again. Confirm your rights, wait for the checks, then choose the details, who can play, the link and whether to show your name. The game becomes a [creator project](publishers.md) with private previews and a version history. **Add to a project** stops at a private upload, and **Download ZIP** needs no account.

## Links published without an account

OpenVR used to publish one-off links such as `https://<id>.play.openvr.dev/` without an account. Those games keep playing at the same address, and their deletion keys still work. The browser that published them lists them in **Port a game** under **Links published without an account**. They cannot be moved into a project.

`POST /api/release` now returns `410` with the code `sign_in_required`, whatever the request contains.

`DELETE /api/release` takes JSON `{ id, deleteToken }` from `https://openvr.dev` and returns `{ ok: true }`. A wrong token and an unknown game both return `404`. If removal fails with `503`, retry with the same token. A network gets 30 attempts per ten minutes, counted in a regional cache. Failures return `{ error }` with a message to show as plain text.

## Game addresses

| Host | Serves |
| --- | --- |
| `NAME.openvr.dev` | The live release of the game that holds the name. An [earlier name](publishers.md#links) redirects to the current one. |
| `<release>.play.openvr.dev` | A private preview of that release. Without one, a release that was live redirects to the game’s address while the game is open. Games published without an account play here. |
| `g-<project>.play.openvr.dev` | A live game without a name, or a redirect to its name |

Private, offline, deleted and unclaimed addresses return the same `404`. A subdomain attached to another Vercel project, such as an independently hosted game, never reaches these functions.

Every file request reads the current project record, so an update or a takedown applies at once. Opening a page serves the active release and sets a signed `__Host-OpenVRRelease` cookie for up to 12 hours. The page’s other files come from that same release, so an update in between cannot mix two builds. The release ID is part of each ETag. Two tabs opened before and after an update share the cookie, so reload the older tab if a file is missing. A removed release no longer redirects.

## Isolation

Each game has its own hostname and a distinct browser origin. `play.mjs` serves a request only if the URL, `Host` and `X-Forwarded-Host` agree on one exact valid name. It looks the path up in that release’s file list. Request paths never become storage paths.

[vercel.json](../library/vercel.json) sends every path on every host except `openvr.dev` itself to `/api/play`. This is a `routes` entry on purpose. Vercel checks static files before `rewrites`, so a rewrite would serve the library's home page and assets from game hosts.

Game hosts and the library share a registrable domain. Deletion by token, reports, the admin API and cookie-authorized project writes require the exact library `Origin`. A separately authenticated terminal can call the project API without an Origin header. None of them grants cross-origin script access. The account, preview and release cookies use the [`__Host-` prefix](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie#cookie_prefixes), Secure, HttpOnly and a root path with no Domain attribute. Never trust domain-wide cookies. A game can still set unrelated parent-domain cookies or try to disrupt the browser's cookie storage. A separately registered domain for game hosts would provide a stronger site boundary.

The headers on each game response enforce the following restrictions.

- load scripts, assets and connections from the game's own origin only, without `eval`
- allow WebXR, gamepad, fullscreen, pointer lock and audio, and deny camera, microphone, location, payments and other device APIs
- block framing, pop-ups, dialogs, downloads, form submissions and access to the opener
- keep the page out of search results and its address out of referrers

Requests for service worker scripts are refused, so a removed game cannot persist that way. Ordinary workers run.

These headers do not make an untrusted game safe in every respect. A game can navigate its own tab to another site. It can also open WebRTC connections, because Chromium does not implement the `webrtc` policy directive. A game can draw anything it likes, including a misleading page.

## Storage

Each game published without an account uses two private blobs under `releases/<id>/`. The `pack` blob holds the converted files end to end, and `manifest.json` lists names and offsets with the token hash. The original ZIP was never kept. The playable files themselves can contain a title and author information. The publishing browser keeps the local title, release link and deletion key in local storage. [Creator releases](storage.md#files-and-deletion) use a different layout.

Links do not expire automatically. Anyone with the link can play and copy the files, and the hostname is visible to DNS. Removing the local key does not remove the game. After server deletion a fresh page request checks storage again. Asset lookups for these games can reuse a cached manifest for about a minute. Previously cached assets may remain in browsers for up to an hour. Downloaded copies cannot be recalled.

For an authorized takedown of a game published without an account, confirm its manifest has `version: 1` and the correct release ID, then remove both blobs under `releases/<id>/` in the Vercel dashboard. The admin page cannot take these down. After confirming deletion, reconcile the [anonymous reservation](storage.md#files-and-deletion). Version 2 and 3 manifests belong to [creator projects](publishers.md). Take those offline on the [admin page](publishers.md#the-admin-page), or manage releases through the project's controls. A ZIP uploaded in the browser is retained privately as separate archive parts. Neither a public game link nor a creator file pull grants access to that archive. Interrupted uploads can leave inaccessible files. Before cleanup, verify the upload has finished and the files are orphaned.

## Deployment

1. Follow the [storage configuration](storage.md#configuration-and-verification) for the hosted application, including private Supabase Postgres and a **private** Vercel Blob store. Configure the production functions with `BLOB_READ_WRITE_TOKEN`. Game file delivery also requires the Postgres counters and `OPENVR_SESSION_KEY`. Keep production secrets out of preview deployments.
2. Apply [all six migrations](releasing.md#activate-creator-storage) before deploying. Attach `*.play.openvr.dev` to the project first and `*.openvr.dev` right after deploying the functions that serve it. An earlier build would answer names on the new wildcard with the library itself. A subdomain attached to its own project keeps working, because an exact match takes priority. Verify wildcard DNS and TLS.
3. Build with `npm run build:library`. The build must stage `api/release.mjs`, `api/play.mjs` and `public/openvr-adapter.js`, because `vercel.json` names all three.

Storage failures can return `503`. The hosted release API checks the configured library origin. Keep the test deployment and storage separate from production.

After deploying, verify these checks with a real game.

- `https://openvr.dev/`, `/api/catalog` and pairing still work.
- `https://NAME.openvr.dev/` shows the game, and `/library.js`, `/assets/inter.woff2` and `/api/pair` on that host return `404`.
- An unclaimed name, an unused release ID, `https://play.openvr.dev/` and `https://openvr.dev/api/play` return `404`.
- A release link shared earlier leads to the game’s address.
- **Enter VR** works in Quest Browser on the published link.
- Unpublishing the game makes a fresh visit return `404`.

## Tests

`node --test test/publish.test.mjs test/names.test.mjs test/game-address.test.mjs` covers the APIs with in-memory storage. `node test/publish-browser.mjs` opens a published probe in Chromium under its production hostname and checks what the headers allow and block. It needs `openssl` and uses no network.
