# Creator projects and the game catalog

Anyone can browse, play public titles, convert files locally and download the result without signing in. [Anonymous publishing](publishing.md) also remains available for one-off unlisted ports. A creator account adds private previews, team access and a version history.

## Publish a game

1. In the hosted launcher, open the creator dashboard. Create a passkey or use an existing one. Save it in a place you can recover. Display names are public labels and can repeat. The account ID identifies a collaborator.
2. Create a private project. Upload a ZIP from a finished WebXR build or from the converter. You can also use an agent to prepare the game, check its output and upload the finished build yourself.
3. Select **Preview** to open the private version. Try the actual controls, desktop play, headset entry and exit. Give team members access by entering their account IDs. Verify those IDs with the people you intend to invite. Editors can upload, preview and publish any existing version. The owner alone can add or revoke editors, remove versions or delete the entire project.
4. Choose a visibility and publish. Share the active version's link. When you upload a new build, the current version stays live until you select the new one. To roll back, choose a previous version and its desired visibility. The active link changes with the selected version.

| Visibility | Who can open the active game | Listed in the public directory |
| --- | --- | --- |
| Private | Owner and editors through **Preview** | No |
| Unlisted | Anyone with its link | No |
| Public | Anyone | Yes |

The home and headset pickers share a separately curated selection of public releases. Each uploaded version has its own origin. Inactive versions require a private preview even if they were public in the past. Removing the active version takes the project offline. Files previously downloaded or retained by a player cannot be recalled.

### Packaging

Upload a static ZIP up to 4 MiB with `index.html` at its root. The limit is 1,024 entries, 16 MiB per unpacked file and 48 MiB total. A project accepts up to 12 builds with 96 MiB total unpacked data and up to 20 editors. The dashboard checks for a maximum of 12 owned projects per account. Concurrent project creation can race this last check.

**Anyone who can play a build can inspect its browser files.** Keep project source, original authoring assets, source maps, secrets and privileged logic out of the ZIP. The publisher rejects several common development file types, but it cannot recognize every sensitive file. Bundle runtime dependencies locally. The game host blocks external requests, embedding and service workers. Use a separate, trusted deployment for a game with a private server.

## API

The dashboard sends authenticated requests to `/api/projects` on the library origin. Sign-in uses the passkey endpoints at `/api/accounts`. Sign-out invalidates the stored session. The game host never receives the sign-in cookie.

- `GET /api/projects` reads the caller's own and shared projects, with versions and the current revision.
- `POST /api/projects` with JSON `{"action":"create","title":"Example"}` creates a project. The optional `genre` and `description` are public metadata once listed.
- `POST /api/projects?project=<id>&revision=<number>` takes the built ZIP body with `Content-Type: application/zip` and `X-OpenVR-Rights: confirmed` after the rights check. The uploaded version starts private.
- Other JSON actions include `project` and the last seen numeric `revision`. Send `publish` with `version` and `visibility`, `remove` or `preview` with `version`, `grant` or `revoke` with `member`, or `delete` for the whole project.
- A successful mutation returns `{ project, projects }`. Refresh after a `409` conflict or uncertain network result before deciding to retry. A preview returns `{ url, token }`. Submit the token within 30 seconds as a field named `token` in a top-level URL-encoded POST form to that URL from the library. Keep it out of links and logs.

A preview sets a secure, host-only, HttpOnly cookie for up to ten minutes. The server checks the project revision, team membership, account session and version on each private request, including assets, byte ranges and conditional requests. A revision change closes existing previews. Open a new one from the dashboard.

The anonymous `GET /api/catalog` returns `{ games }` for both pickers. `GET /api/catalog?scope=public` includes the community directory. If a `cursor` is present, request the next page with `scope=public&cursor=<URL-encoded cursor>`. A page can contain fewer than 50 records or even none when previously listed projects have been withdrawn. Follow the cursor until it is absent.

## Operator setup

Use a **private** Vercel Blob store with a server-only `BLOB_READ_WRITE_TOKEN`. Set `OPENVR_SESSION_KEY` to an independent, randomly generated secret of at least 32 bytes for the account and preview functions. Keep both values out of source control, static files, client bundles and preview deployments. See [the wildcard game host setup](publishing.md#deployment). Set firewall limits on account, project, catalog and game endpoints and monitor storage use and spend. Client-side limits alone cannot protect a public service.

The private store holds account records under `accounts/`, project metadata and lookup indexes under `projects/v1/`, and immutable file packs and manifests under `releases/`. Each authorization decision reads the current project record directly. The [Blob SDK conditional write](https://vercel.com/docs/vercel-blob/using-blob-sdk) uses the same record's ETag so a concurrent permission change prevents a stale publish. Index entries can lag writes and confer no permissions. A failed cleanup can leave inaccessible blobs. Before removing any such blobs, verify that the exact version is absent from the owning project and that no upload is still in progress. Keep anonymous releases separate.

### Feature a reviewed release

Run the operator tool in an authorized server environment with the private store token. Supply JSON through standard input. The tool is separate from the deployed functions. Adding or updating a listing does not require a Git commit or a launcher deployment.

```sh
node library/server/curate.mjs < /private/path/to/reviewed-release.json
```

For a hosted project, provide its `id` and current public `version`. Featuring applies only to that reviewed version. Publishing a new version requires a new review for the home picker.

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
node --test test/projects.test.mjs test/publish.test.mjs
node test/project-preview.mjs
node test/publish-browser.mjs
```

The browser tests use Chromium, loopback HTTPS and temporary certificates generated with OpenSSL. The dashboard test uses a fixture account and an in-memory Blob implementation. Confirm signed-out access, the passkey flow, a private upload and preview, withdrawal and both headset controls on the deployed service before announcing it.
