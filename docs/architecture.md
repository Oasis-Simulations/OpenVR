# How OpenVR works

OpenVR keeps the reusable [viewer and adapter](../src/), [converter](../porter/), [launcher](../library/) and optional [hosted services](../library/api/) together. A publisher’s source project, deployment and account data stay outside Git. A local checkout can convert a game without connecting to the hosted service.

## One catalog for browser and VR

The launcher reads featured titles followed by public releases from `GET /api/catalog`. [The browser picker](../library/picker.js), search and [WebXR gallery](../library/gallery.js) share the result and selection. The separate `GET /api/catalog?scope=public` directory lists public projects. Listing or changing a reviewed release updates data in the private store. The next page load sees the updated feed without a Git commit or site deployment.

A listing supplies a destination, metadata and optional cover and preview URLs. The live scene comes from an approved cross-origin frame. Selecting **Play in browser** opens the game’s own origin. In the headset, **Play in VR** closes the picker session first. Players confirm entry again on the game host.

**Hands-On Practice** runs on a separate deployment linked through the same catalog. A private project with its own backend can follow that pattern. Everything a browser downloads remains inspectable. Keep proprietary rules, secrets and unreleased assets on the publisher’s server.

The local launcher reads an empty `catalog.json` by default. See [build modes](releasing.md) and [publisher operations](publishers.md).

## What it supports

The automatic importer expects a finished static Three.js web build with one main `WebGLRenderer` scene, a `PerspectiveCamera` and a supported animation loop. It can package one HTML file with Three.js or read a complete ZIP. A link to a play page alone cannot supply the project files.

Orthographic cameras, WebGPU, React Three Fiber, worker rendering, unbuilt source and other engines require adaptation. For a 2D game, preserve the playfield, timing and collisions as you add a spatial view. A game with existing WebXR support can go directly to a project or its own host. See the [porting principles](principles.md) and [compatibility limits](importer.md#not-supported).

## The path a game takes

1. The browser reads a local file or fetches an HTTPS ZIP without credentials or redirects. The source host must permit cross-origin downloads. [Single-file packaging](agents.md#what-happens-to-a-single-file) adds the local Three.js package and its license.
2. [The importer](../porter/convert.mjs) checks archive paths, sizes and file counts before parsing HTML and JavaScript. It follows the render call to the scene, renderer and camera. It never installs packages or runs game code.
3. The browser runs conversion in a [worker](../library/port-worker.js). Canceling terminates it. The CLI, MCP draft check and anonymous publishing API use the same converter.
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

| Path | What the service receives | How access works |
| --- | --- | --- |
| Local conversion | No uploaded game | The creator controls the downloaded ZIP. |
| [MCP draft](mcp.md) | One HTML file with permission | Anyone with its review link can read it for up to 30 minutes. |
| [One-off release](publishing.md) | Original ZIP for server-side conversion | Anyone with its unlisted link can play. A separate deletion key stays in the publishing browser. |
| [Creator project](publishers.md) | Static web export | Owner and editors can preview and publish versions. Only the owner can change membership, remove versions or delete the project. |
| External listing | Reviewed metadata and links | The publisher’s service handles gameplay and access. |

The optional dashboard uses Supabase for Google and email/password sign-in and a host-only session cookie. Public play and local conversion require no sign-in. Private versions require an authorized preview. Unlisted versions are accessible to anyone with the link. An owner or editor can publish a new version or roll back. The featured feed is tied to the reviewed public version.

[The game host](../library/api/play.mjs) serves each uploaded version from a distinct subdomain. It checks current project access before serving a managed file, including ranges and conditional requests. A preview uses a short-lived ticket for one version and a separate host-only cookie. Game code never needs the dashboard cookie. Signed-in operations check origin and project membership on the server.

Archive checks cannot establish that a game is trustworthy. The [game host policy](publishing.md) restricts remote resources and browser features. A game can still mislead players, navigate its own tab or use features outside those restrictions. Keep private builds separate from public releases and use a dedicated host for games that need their own services.

## Verification

Run the [build and browser checks](../README.md#build-and-verify) and check the release in a fresh, signed-out browser.

- Confirm that the same featured title appears in both pickers and opens the correct game. Confirm that no inactive or private release appears in either public feed.
- On Quest 3, enter the picker, select a title, confirm headset entry on its origin and complete a real game action. Check stereo depth, scale, text, tracking, controller or hand input, comfort, exit and re-entry. Repeat in browser mode.
- For a new port, compare the same action and outcome in the original build and in VR. Check menus, pause and restart. Record any changed input or viewpoint.
- In an isolated test deployment, exercise owner, editor and signed-out access. Test a private preview, an unlisted link, publication, rollback, revocation and removal. Check direct asset URLs as well as the start page.
- Test the local launcher with outside requests blocked. An HTML file or ZIP should still convert to a download.
