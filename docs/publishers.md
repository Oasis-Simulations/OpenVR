# Creator projects and the game catalog

Anyone can browse, play public titles, convert files locally and download the result without signing in. [Anonymous publishing](publishing.md) also remains available for one-off unlisted ports. A creator account adds private previews, team access and a version history.

## Publish a game

1. Sign in on [OpenVR](https://openvr.dev/#creator), claim a handle if prompted and select **Upload your game**. Return with the same sign-in method. The Google and password methods can use separate workspaces even with the same email. An account is only needed to manage hosted projects and private previews.
2. On **Upload**, use the [OpenVR CLI](../cli/README.md) or select **Drop** and choose a folder or ZIP. **Build** gives you a prompt for your coding agent. The CLI and Build screens listen for new deployments on your account. Nothing installs when a page opens.
3. Check your account, target game and quotas. Confirm you can distribute the build before uploading. An upload starts a private deployment. **The live game stays unchanged, even after review passes.**
4. Follow the deployment through uploading, server checks, private preview and automatic review. Open **Play private preview** from your authenticated account. Check the controls, audio, desktop performance, headset entry and exit. Automated checks examine static files without running your code. They cannot verify gameplay, every dynamic URL, rights or device compatibility. If review fails, read the findings and upload a corrected release.
5. Choose **Confirm details** after review passes. Edit the suggested title, description, genre, controls and player count. Select visibility and, for a public release, an optional open event. **Publish** returns a playable link. **Save privately** keeps access restricted and takes the previous release offline.
6. From **Your games**, open **Manage** to upload a new release, enter an update title and release notes, choose a major, minor or patch version, roll back, unpublish or remove stored versions. The active link changes when you switch versions. A fresh checkout of an existing game should run `openvr link GAME_ID` before deploying.

| Visibility | Who can play | Listed in discovery |
| --- | --- | --- |
| Private | Owner and editors using an authenticated preview | No |
| Unlisted | Anyone with its link | No |
| Public | Anyone | Yes |

The home and headset pickers read the public catalog. Each release has its own origin. Inactive releases require a private preview even if they used to be public. Removing the active release takes it offline. Files previously downloaded by a player cannot be recalled.

Under **Manage team and project**, grant an editor access with their verified OpenVR account ID. Editors can upload, preview and publish. Only the owner can change team membership, remove completed releases or delete the project. A deployment-only CLI authorization can upload a release and check review progress. It cannot publish, pull game files, edit live details, change permissions or create a browser preview credential. [Session lifetimes](storage.md#credential-and-cache-lifetimes) apply separately to browsers and terminals.

## Prepare a static build

Place `index.html` at the root. Use relative paths and include all runtime dependencies. An optional `openvr.json` beside the entry point may supply metadata. Leave unspecified fields on Auto and keep the build section in the source project. The packer uses this manifest as input and leaves it out of the playable files. Build commands are run locally by the CLI with your approval. They may change files, install dependencies and run project scripts.

| Limit | Amount |
| --- | --- |
| ZIP chosen in the browser | 4 GiB |
| Unpacked playable files | 5 GiB, 25,000 files |
| Single file | 1 GiB |
| HTML page | 4 MiB |
| Combined HTML, CSS and JavaScript | 64 MiB |
| File list | 3,500 KiB, up to 512 characters per path |
| Releases per game | 12 releases, 12 GiB combined |
| Account | 12 owned projects, 12 GiB across all owned games, up to 20 editors per project |

**Uploading a ZIP through Drop stores the exact ZIP privately for the life of that release.** The archive and playable files both count toward the game and owner limits. Uploads by editors use the project owner’s space. Check the [daily transfer limits](limits.md#server-limits) before sending large builds. The game host, public catalog and CLI pull command never serve or list the original archive. Unpublishing keeps it. Discarding the upload or removing its release or project withdraws access and starts file deletion. Incomplete uploads and failed releases have no automatic expiry. To store only the playable export, choose a folder or deploy through the CLI.

The CLI and browser share the same checks and packer. ZIP extraction runs locally. The packer streams the selected files twice, first to fingerprint them and then to send 3 MiB parts. The server verifies each part before advancing the saved offset. Leave the uploader open through automatic review. If interrupted, choose the same project and unchanged export or repeat the CLI deployment. A ZIP retry must use the exact original ZIP, even if another archive contains the same playable files. Already verified parts are skipped. If the export changed, use **Discard incomplete upload** or `openvr discard DEPLOYMENT_ID` before uploading the replacement. Only one upload can be in progress per game.

**Anyone who can play a build can inspect its browser files.** Keep originals, maps, secrets and privileged rules out of the export. The publisher rejects common development files but cannot identify every sensitive file. Game hosts restrict external requests, embedding and service workers. Use an independently managed deployment for games that require private server logic. The catalog detects a literal `immersive-vr` session type in uploaded scripts as a hint about headset support. Verify that the actual game enters VR.

## API

The dashboard uses same-origin authenticated requests to `/api/projects`. The CLI sends a separately authorized bearer token over HTTPS. Game hosts never receive your account cookie. Failures return an HTTP error status with `error`, `code` and `fix`. A mutation returns `{ project, projects, limits, jams, deployment? }`, where `project` is the selected ID. Refresh after a conflict or uncertain network result.

- `GET /api/projects` returns accessible projects, deployments, releases, quotas and open events. Use `?deployment=ID` to locate a specific deployment. Tracking and preview links use `/#deployment/ID` and `/#preview/ID`.
- JSON `POST` with `{"action":"create","title":"Example"}` creates a private project. Changes include the current numeric `revision` and `project` ID, unless scoped to an in-progress deployment.
- Prefer the shared driver in [upload.mjs](../cli/upload.mjs). It sends `begin` with the file list, part hashes, proposed metadata and update details, then sends each part as an octet stream with query fields `project`, `deployment` and `part`. Both requests require `X-OpenVR-Rights: confirmed`. The server advances and persists the deployment through each check on repeated `advance` requests. Neither client can set a review outcome. A failed release is ineligible for publication.
- For a Drop ZIP, `begin` includes `archive` with the original byte count in `bytes` and an ordered `hashes` array of SHA-256 fingerprints. The client sends ZIP parts with `archive=1` after the playable parts, numbering each stream from zero. Deployment progress and release storage totals include both streams. `archiveBytes` reports just the ZIP size. The playable manifest lists only runtime files.
- The older `application/zip` endpoint accepts a ZIP body up to 4 MiB with `?project=ID&revision=N` and the same rights header. It applies additional legacy limits of 1,024 files, 16 MiB per file and 48 MiB unpacked. This older endpoint stores only the extracted build. Large exports should use the driver.
- `publish` and `rollback` select a release by `version`. Pass `visibility` as `public`, `unlisted` or `private`. Only explicit metadata edits change details on an existing game. Other actions include `details`, `listing`, `notes`, `submit`, `unpublish`, `restore`, `remove`, `delete`, `grant`, `revoke`, `media`, `related` and `achievements`.
- `preview` returns `{ url, token }` to the website. Submit the token within 30 seconds using a top-level form POST from OpenVR to the release origin. Keep tokens out of URLs and logs. The host sets a secure, host-only, HttpOnly cookie for at most ten minutes. Every private request checks the version, ACL revision, editor membership and account session. Refresh the preview after a project change.
- Using a website session or full-access token, `GET /api/projects?project=ID&files=1` lists files for the latest approved release. Use `&file=PATH` instead of `&files=1` for a sandboxed attachment. Both accept `&version=ID`. The `&stats=1` endpoint returns stored bytes, release count and approximate public or unlisted page loads. A load does not establish a unique player or a completed play session.
- Anonymous `GET /api/catalog` returns featured entries followed by public listings. Follow `cursor` with another request until absent. A page may contain fewer than 50 records or be empty if old listings were withdrawn. Use `?scope=public` for the public directory alone or `?scope=featured` for curated entries alone.

## Operator setup

Use a **private** Vercel Blob store with a server-only `BLOB_READ_WRITE_TOKEN`. Set `OPENVR_SESSION_KEY` to an independent, randomly generated secret of at least 32 bytes for the account and preview functions. Keep both values out of source control, static files, client bundles and preview deployments. Configure [server quotas and the firewall](limits.md). See [the wildcard game host setup](publishing.md#deployment). Set firewall limits on account, project, catalog and game endpoints and monitor storage use and spend. Client-side limits alone cannot protect a public service.

Optionally set `OPENVR_JAMS` to a JSON array of events with `id`, `title`, `endsAt` and optional `startsAt` using ISO dates. No events appear when this configuration is absent. Cover, banner and sharing images accept PNG, JPEG and WebP up to 2 MiB each. Only public listings expose those images through the catalog.

Private Supabase Postgres stores account, project, release and permission records. Private Vercel Blob stores the playable file packs, manifests, original ZIPs and presentation images. Follow the [storage setup and migration guide](storage.md) for configuration.

Authorization checks read the current project record. Conditional writes prevent stale permissions from authorizing a publication. Directory entries confer no permissions. A failed storage cleanup can leave inaccessible objects. Before removing any such objects, verify that the version is absent from the project and that no upload is still in progress. Keep anonymous releases separate.

### Feature a reviewed release

Run the operator tool in an authorized server environment with both stores configured. Supply JSON through standard input. The tool is separate from the deployed functions. Adding or updating a listing does not require a Git commit or a launcher deployment.

```sh
node library/server/curate.mjs < /private/path/to/reviewed-release.json
```

For a hosted project, provide its `id` and current public `version`. Featuring applies only to that reviewed version. A new release remains in the public directory after publication and requires a new operator selection to be featured.

For an externally managed simulation, the operator can provide a record like this.

```json
{
  "id": "practice",
  "title": "Practice",
  "description": "Explore the training room.",
  "genre": "Training",
  "publisher": "Example Studio",
  "url": "https://game.example.org/?practice",
  "preview": "https://preview.example.org/",
  "cover": "/cover.webp"
}
```

Use a unique lowercase slug. Host the cover on the game's HTTPS origin. The optional preview may use a separate trusted HTTPS origin permitted by the launcher's frame policy. Supply an optional `owner` with the intended creator's 32-character hexadecimal account ID. If omitted, the operator can assign it later by repeating the record with that ID. Existing owners cannot be replaced by this command. Removing a catalog entry does not take down an external deployment. Manage its deployment, access control, assets, private logic and version history at its own host.

To withdraw an entry from the picker, submit `{"id":"practice","action":"unfeature"}` through the same tool. This also delists external deployments from the public directory. For a hosted publisher's own project, the creator retains control over visibility in the public directory.

## Verify locally

```sh
node --test test/archive.test.mjs test/projects.test.mjs test/publish.test.mjs test/deployments.test.mjs test/cli.test.mjs
node test/upload-ui.mjs
node test/project-preview.mjs
node test/publish-browser.mjs
```

The browser tests use Chromium, loopback HTTPS and temporary certificates generated with OpenSSL. The dashboard test uses a fixture account and an in-memory store. It does not exercise a production database, live Blob permissions or a full-size 4 GiB transfer. Confirm signed-out access, sign-in and terminal authorization, a private upload and preview, withdrawal and both headset controls on the deployed service before announcing it.
