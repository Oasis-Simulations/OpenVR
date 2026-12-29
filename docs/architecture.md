# How OpenVR works

OpenVR keeps the reusable [viewer and adapter](../src/), [converter](../porter/), [launcher](../library/) and optional [hosted services](../library/api/) together. A publisher’s source project, deployment and account data stay outside Git. A local checkout can convert a game without connecting to the hosted service.

## One catalog for browser and VR

The launcher reads the games on the homepage from `GET /api/catalog`, featured titles first. [The browser picker](../library/picker.js), search and [WebXR gallery](../library/gallery.js) share the result and selection. OpenVR’s admins pick these games on the [admin page](publishers.md#the-admin-page). A public game that nobody has picked works by its link and on its creator’s profile. The browser groups the list into [homepage sections](publishers.md#the-homepage) once it has 8 games. The headset gallery shows the whole list in one ring. Picking or changing a game updates its project record in private Supabase Postgres. The next page load sees the updated feed without a Git commit or site deployment.

A listing supplies a destination, public metadata and optional cover and preview URLs. The live scene comes from an approved cross-origin frame. Managed game origins block embedding. They can supply a public cover image instead. The browser and headset use the same catalog data. The service uses a literal `immersive-vr` string in an uploaded script as a headset compatibility hint. Test actual entry on hardware before claiming support. **Play** always goes straight to the game’s own page. A browser lets only that page start the game’s VR session, so the player chooses **Enter VR** there. **Browse games in VR** is a separate gallery. Choosing **Play** in it says what comes next, ends the gallery session and opens the game’s page.

Each game shows who made it. The server sends the credit. OpenVR’s own games carry `official: true`, which only an admin or the operator tool can set. A publisher name never does. A hidden creator is “Creator name hidden” with no handle or account ID in any public response.

**Hands-On Practice** runs on a separate deployment linked through the same catalog. A private project with its own backend can follow that pattern. Everything a browser downloads remains inspectable. Keep proprietary rules, secrets and unreleased assets on the publisher’s server.

The local launcher reads an empty `catalog.json` by default. See [build modes](releasing.md) and [publisher operations](publishers.md).

## What it supports

The automatic importer expects a finished static Three.js web build with one main `WebGLRenderer` scene, a `PerspectiveCamera` and a supported animation loop. It can package one HTML file with Three.js or read a complete ZIP. A link to a play page alone cannot supply the project files.

Orthographic cameras, WebGPU, React Three Fiber, worker rendering, unbuilt source and other engines require adaptation. For a 2D game, preserve the playfield, timing and collisions as you add a spatial view. A game with existing WebXR support can go directly to a project or its own host. See the [porting principles](principles.md) and [compatibility limits](importer.md#not-supported).

## The path a game takes

1. The browser reads a local file or fetches a direct HTTPS ZIP or HTML file without credentials or redirects. The source host must permit cross-origin downloads. [Single-file packaging](agents.md#what-happens-to-a-single-file) adds the local Three.js package and its license.
2. [The importer](../porter/convert.mjs) checks archive paths, sizes and file counts before parsing HTML and JavaScript. It follows the render call to the scene, renderer and camera. It never installs packages or runs game code.
3. The browser runs conversion in a [worker](../library/port-worker.js). Canceling terminates it. The local conversion command and MCP draft check use the same converter. The separate deployment CLI accepts a finished static web export.
4. The resulting ZIP includes `openvr-adapter.js`. Serve the extracted folder on its own HTTPS origin or send the build to the [creator dashboard](https://openvr.dev/#creator).
5. On **Enter VR**, the headset drives one simulation update per frame and renders both eyes. The [adapter](adapter.md) adds head pose to the game’s camera and maps controller actions to its desktop inputs. Leaving VR releases held inputs and restores desktop rendering.

### When automatic conversion is not enough

If detection is ambiguous, specify the existing renderer, scene and camera with [bindings](importer.md#bindings). Optional [AI assistance](assist.md) sends file paths, variable names and code structure after consent. The model can only choose among known candidates. The browser validates its answer before retrying.

When you control the source, you can attach the adapter directly after constructing the renderer and camera.

```html
<script src="./openvr-adapter.js"></script>
<script type="module">
  import { renderer, scene, camera } from './game.js'
  OpenVRAdapter.attachOpenVR({
    renderer, scene, camera, mode: 'third-person', unitsPerMeter: 1,
    hud: '#score', keys: { interact: 'KeyF' },
  })
</script>
```

HTML menus and scores need explicit headset support. Use `hud`, a custom input handler or an in-world display. To adapt another engine, start with the [agent prompts](agents.md) and authorized source. The optional [computer helper](game.md#pair-without-usb) can stream a compatible original page during a session.

## Publishing and access

| Path | What the service receives | Access and retention |
| --- | --- | --- |
| Local conversion | No game upload | The creator controls the downloaded ZIP. |
| [MCP draft](mcp.md) | Full HTML up to 64 KiB, mode and scale | Anyone with the review link can read the draft for up to 30 minutes. No automatic publication. |
| [Publish after converting](publishing.md) | The converted ZIP, after sign-in | Becomes a creator project. Links published without an account before keep playing until removal. |
| [Browser upload](publishers.md) | Built folder or ZIP and project details | Playable files and any exact submitted ZIP remain stored until discard, release removal or project deletion. Only the playable files can be served. |
| [Deployment CLI](../cli/README.md) | Built web files and deployment metadata | Website and terminal authorization are separate. The CLI creates no synthetic ZIP. |
| External listing | Approved metadata and links | The publisher’s own service handles gameplay, storage and access. |

The optional dashboard uses Supabase Auth to verify identity and a host-only OpenVR browser session. New creators claim a handle. Private Supabase Postgres stores the profile, access records and project state. Private Vercel Blob stores binaries, manifests, ZIPs and artwork. The [storage guide](storage.md) describes credentials, retention and migration. Every newly hosted game has an owner. Games published earlier without an account use a separate manifest and deletion key.

### One upload pipeline

The browser and CLI use the same [packer](../cli/upload.mjs) and [static checks](../cli/review.mjs). Files are grouped into fingerprinted 3 MiB parts. A ZIP chosen in the browser sends its bytes separately from the playable export. The server [reserves storage and checks transfer limits](limits.md), verifies each part and records progress with the owning project. Only a matching upload can resume. File and archive storage keys are selected by the server.

A completed transfer proceeds through server checks, private preview, automatic review and confirmation. The uploader requests each transition. Closing the uploader can interrupt the sequence. Resume with the same export. Review checks stored files and static references without executing game code. A failed release stays private. Publication always requires an explicit creator action. A live game remains playable during review.

An owner or editor can publish or roll back an approved release. The active version and visibility live with team membership in the same database row. Conditional writes prevent an old authorization decision overwriting a newer project change. Only an owner can remove completed releases, change team membership or delete the project. Public games appear on the creator’s profile unless the name is hidden. Only an admin puts one on the homepage, and its later versions go live there at once. Link-only games appear nowhere.

### Serving games

[The game host](../library/api/play.mjs) serves the live version of a game at one permanent address, `https://NAME.openvr.dev/`. Each version also has its own subdomain for private previews, and earlier links to a live version redirect to the game. See [game addresses](publishing.md#game-addresses). The host checks current project access before looking up a file, even for ranges and conditional requests. A private preview uses a 30-second ticket followed by a game-specific cookie valid for up to 10 minutes. The host checks the current account session, project revision, user and version on each private request. Game code never needs the dashboard cookie.

Archive checks cannot establish that a game is trustworthy. The [game host policy](publishing.md#isolation) restricts remote resources and browser features. A game can still mislead players, navigate its own tab or use features outside those restrictions. Keep private builds separate from public releases and use a dedicated host for games that need their own services.

## Verification

Run the [build and browser checks](../README.md#build-and-verify) and check the release in a fresh, signed-out browser.

- Confirm that the same featured title appears in both pickers and opens the correct game. Confirm that no private, link-only or unpicked game appears in the catalog, and that a hidden name appears nowhere.
- On Quest 3, choose **Play** on the homepage, then **Enter VR** on the game’s page, and complete a real game action. Do the same through **Browse games in VR** and read the notice before the session ends. Check stereo depth, scale, text, tracking, controller or hand input, comfort, exit and re-entry. Repeat in browser mode.
- For a new port, compare the same action and outcome in the original build and in VR. Check menus, pause and restart. Record any changed input or viewpoint.
- In an isolated test deployment, exercise owner, editor and signed-out access. Test a private preview, a link-only game, publication, a rename, rollback, a takedown, revocation and removal. Check direct asset URLs as well as the start page. Confirm the original ZIP is absent from game and creator download routes.
- Test the local launcher with outside requests blocked. An HTML file or ZIP should still convert to a download.
