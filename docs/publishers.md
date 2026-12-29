# Creator projects and the game catalog

Anyone can browse, play public titles, convert files locally and download the result without signing in. Hosting a game on OpenVR needs an account, so every hosted game has an owner. An account also adds private previews, team access and a version history. Games published without an account before this change [keep working](publishing.md#links-published-without-an-account).

## Publish a game

1. Sign in on [OpenVR](https://openvr.dev/#creator), claim a handle if prompted and select **Upload your game**. From **Port a game**, choose **Publish** instead. It asks you to sign in and continues with the same converted game. Return with the same sign-in method. The Google and password methods can use separate workspaces even with the same email.
2. On **Upload**, choose **With your agent** to copy a prompt that tests, uploads and publishes the game with the [OpenVR CLI](../cli/README.md), or **Choose files** for a folder or ZIP. The agent tab also lists the commands to run yourself, and can stop at a private preview. It listens for new deployments on your account. Nothing installs when a page opens.
3. Check your account, target game and quotas. Confirm you can distribute the build before uploading. An upload starts a private deployment. **The live game stays unchanged, even after review passes.**
4. Follow the deployment through uploading, server checks, private preview and automatic review. Open **Play private preview** from your authenticated account. Check the controls, audio, desktop performance, headset entry and exit. Automated checks examine static files without running your code. They cannot verify gameplay, every dynamic URL, rights or device compatibility. If review fails, read the findings and upload a corrected release.
5. Choose **Confirm details** after review passes. Edit the suggested title, description, [category](#categories), controls and player count. Choose who can play and the [link](#links), whether to [hide your name](#names-and-credit) and, for a public release, an optional open event. **Publish** returns the game’s link. Choosing **Only me** changes the button to **Save**, keeps access restricted and takes a live game offline.
6. From **Your games**, open **Manage** to upload a new release, enter an update title and release notes, choose a major, minor or patch version, change the link, roll back, unpublish or remove stored versions. An update goes live at the same link as soon as you publish it. A fresh checkout of an existing game should run `openvr link GAME_ID` before deploying.

| Who can play | CLI and API value | Where it appears |
| --- | --- | --- |
| Public | `public` | Your profile, unless your name is hidden. OpenVR may also put it on the homepage. |
| Anyone with the link | `unlisted` | Nowhere |
| Only me | `private` | Nowhere. Owner and editors use an authenticated preview. |

A new game starts as **Public** in the publish form. Updating a live game keeps its setting. There is no approval queue. A public game’s link works at once.

### Links

A game that others can play has one permanent address, `https://NAME.openvr.dev/`. The catalog, profiles, **Copy link** and the CLI all use it, and it always opens the latest version you published.

- The publish form fills in **Link** from the title and shows whether the name is free. A name has 3 to 40 lowercase letters, digits and single hyphens. OpenVR reserves names that it uses or that could pass for an official or sign-in page.
- The game claims the name when it first becomes public or link-only. An **Only me** game has no link.
- **Change link** under **Manage**, or `openvr rename NAME`, switches to another name. The old name leads to the new one, and a game keeps up to 10 earlier names. Progress that players saved in their browser stays at the old address.
- A deleted game’s name is not given to anyone else. Its owner can use it again, unless OpenVR had taken that game offline.
- While a game is private or offline, its address looks the same as one that nobody has claimed.
- OpenVR can take back a name. The game stays online at a temporary `g-<id>.play.openvr.dev` address until the creator chooses another.

Each release also has its own origin on `<release>.play.openvr.dev` for private previews. Older links to a release that was live lead to the game’s address while the game is open. Other releases require a private preview. Browser saves made on a release address do not move. Removing the active release takes the game offline. Files previously downloaded by a player cannot be recalled.

### Names and credit

Players see your handle on the game’s cover, and it links to your public profile at `/@handle`. Select **Hide my name** when publishing to show “Creator name hidden” instead. The game then stays off your profile and out of its game count, and no public response contains your handle or account ID. You still manage the game as usual. Only the owner can change this choice. OpenVR’s admins can always identify the owner.

OpenVR’s own games carry the OpenVR mark and appear on [/@openvr](https://openvr.dev/@openvr). Only an admin can mark a game as official. A publisher name or handle never does, and names that look like OpenVR’s are refused or shown as “Unverified creator”. The account that owns an official game can still update it.

### Categories

`genre` places a game in one of these categories: Action, Shooter, Adventure, Puzzle, Simulation, Sports & Racing, Strategy, Sandbox, Training, Party & Casual or Other. Choose one in the publish form or under **Manage**, or set `genre` in `openvr.json` or with `--genre`. Other text still works. Known words map to a category, such as Racing to Sports & Racing or Electrical to Training, and anything else is listed under Other. An admin can correct a category. The correction stays until an admin clears it.

### The homepage

OpenVR’s admins pick the games on the homepage. The homepage, the headset gallery and the public catalog show only those games. Later versions of a picked game go live there at once. A game that stops being public leaves the homepage, and only an admin can add it back.

| Section | Shown when | Games |
| --- | --- | --- |
| Games | The homepage has fewer than 8 games | All of them in one row |
| Featured | 8 or more games, at least 3 of them featured | Most recently featured first |
| Popular | 8 or more games, at least 4 of them with 10 or more page loads | Most page loads of all time |
| New | 8 or more games | Most recently published first |
| Explore categories | 8 or more games | One category at a time. Only categories with games have a button. |

A row holds up to 8 games. A row that would mostly repeat the rows above it is hidden. **See all** opens **All games** on that section or category, 24 games at a time with **Show more**. Popular ranks page loads, not players, and refreshes about every five minutes. The counts are never public, and games hosted elsewhere have none. **Make your own** is always there.

Under **Manage team and project**, grant an editor access with their verified OpenVR account ID. Editors can upload, preview and publish. Only the owner can change team membership, remove completed releases or delete the project. [Session lifetimes](storage.md#credential-and-cache-lifetimes) apply separately to browsers and terminals.

### Terminal access

The creator approves each terminal in the browser. The approval page lists what it can and can’t do, and the server enforces the same [list](../cli/scopes.mjs).

| Scope | Can | Can’t |
| --- | --- | --- |
| `deploy` | Upload private builds. The default. | Publish, edit or delete games, or manage the account |
| `publish` | Upload and publish, choose who can play and the link, roll back, and edit details, notes and images | Delete games or releases, change who can edit a game, download private files, or manage terminals and tokens |
| `full` | Everything, including deletion and tokens | Open a private preview without the website |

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

**Uploading a ZIP through Choose files stores the exact ZIP privately for the life of that release.** The archive and playable files both count toward the game and owner limits. Uploads by editors use the project owner’s space. Check the [daily transfer limits](limits.md#server-limits) before sending large builds. The game host, public catalog and CLI pull command never serve or list the original archive. Unpublishing keeps it. Discarding the upload or removing its release or project withdraws access and starts file deletion. Incomplete uploads and failed releases have no automatic expiry. To store only the playable export, choose a folder or deploy through the CLI.

The CLI and browser share the same checks and packer. ZIP extraction runs locally. The packer streams the selected files twice, first to fingerprint them and then to send 3 MiB parts. The server verifies each part before advancing the saved offset. Leave the uploader open through automatic review. If interrupted, choose the same project and unchanged export or repeat the CLI deployment. A ZIP retry must use the exact original ZIP, even if another archive contains the same playable files. Already verified parts are skipped. If the export changed, use **Discard incomplete upload** or `openvr discard DEPLOYMENT_ID` before uploading the replacement. Only one upload can be in progress per game.

**Anyone who can play a build can inspect its browser files.** Keep originals, maps, secrets and privileged rules out of the export. The publisher rejects common development files but cannot identify every sensitive file. Game hosts restrict external requests, embedding and service workers. Use an independently managed deployment for games that require private server logic. The catalog detects a literal `immersive-vr` session type in uploaded scripts as a hint about headset support. Verify that the actual game enters VR.

## API

The dashboard uses same-origin authenticated requests to `/api/projects`. The CLI sends a separately authorized bearer token over HTTPS. Game hosts never receive your account cookie. Failures return an HTTP error status with `error`, `code` and `fix`. A mutation returns `{ project, projects, limits, jams, deployment? }`, where `project` is the selected ID. Refresh after a conflict or uncertain network result.

- `GET /api/projects` returns accessible projects, deployments, releases, quotas and open events. Use `?deployment=ID` to locate a specific deployment. Tracking and preview links use `/#deployment/ID` and `/#preview/ID`.
- JSON `POST` with `{"action":"create","title":"Example"}` creates a private project. Changes include the current numeric `revision` and `project` ID, unless scoped to an in-progress deployment.
- Prefer the shared driver in [upload.mjs](../cli/upload.mjs). It sends `begin` with the file list, part hashes, proposed metadata and update details, then sends each part as an octet stream with query fields `project`, `deployment` and `part`. Both requests require `X-OpenVR-Rights: confirmed`. The server advances and persists the deployment through each check on repeated `advance` requests. Neither client can set a review outcome. A failed release is ineligible for publication.
- For a ZIP from the browser, `begin` includes `archive` with the original byte count in `bytes` and an ordered `hashes` array of SHA-256 fingerprints. The client sends ZIP parts with `archive=1` after the playable parts, numbering each stream from zero. Deployment progress and release storage totals include both streams. `archiveBytes` reports just the ZIP size. The playable manifest lists only runtime files.
- The older `application/zip` endpoint accepts a ZIP body up to 4 MiB with `?project=ID&revision=N` and the same rights header. It applies additional legacy limits of 1,024 files, 16 MiB per file and 48 MiB unpacked. This older endpoint stores only the extracted build. Large exports should use the driver.
- `publish` and `rollback` select a release by `version`. Pass `visibility` as `public`, `unlisted` or `private`. `publish` also accepts `link` and `anonymous`. Without `link`, a new game gets a free name from its title. Only explicit metadata edits change details on an existing game. Other actions include `rename` with a `link`, `details`, `listing`, `notes`, `submit`, `unpublish`, `restore`, `remove`, `delete`, `grant`, `revoke`, `media`, `related` and `achievements`.
- `preview` returns `{ url, token }` to the website. Submit the token within 30 seconds using a top-level form POST from OpenVR to the release origin. Keep tokens out of URLs and logs. The host sets a secure, host-only, HttpOnly cookie for at most ten minutes. Every private request checks the version, ACL revision, editor membership and account session. Refresh the preview after a project change.
- Using a website session or full-access token, `GET /api/projects?project=ID&files=1` lists files for the latest approved release. Use `&file=PATH` instead of `&files=1` for a sandboxed attachment. Both accept `&version=ID`. The `&stats=1` endpoint returns stored bytes, release count and approximate public or unlisted page loads. A load does not establish a unique player or a completed play session.
- `GET /api/projects?project=ID&link=NAME` checks a link name and suggests a free one if it is unavailable. Use `&title=TEXT` for a suggestion from a title.
- Anonymous `GET /api/catalog` returns the games on the homepage, featured entries first. Follow `cursor` with another request until absent. A page may contain fewer than 50 records or be empty if old listings were withdrawn. Use `?scope=public` to leave the featured entries in ID order or `?scope=featured` for those entries alone. Neither lists a public game that no admin has added.
- `GET /api/accounts?profile=HANDLE` returns the public games on a profile. `openvr` returns the official games.
- `POST /api/report` takes `{ game, reason, details }` from the OpenVR site. No account is needed.

## Operator setup

Use a **private** Vercel Blob store with a server-only `BLOB_READ_WRITE_TOKEN`. Set `OPENVR_SESSION_KEY` to an independent, randomly generated secret of at least 32 bytes for the account and preview functions. Keep both values out of source control, static files, client bundles and preview deployments. Configure [server quotas and the firewall](limits.md). See [the wildcard game host setup](publishing.md#deployment). Set firewall limits on account, project, catalog and game endpoints and monitor storage use and spend. Client-side limits alone cannot protect a public service.

Optionally set `OPENVR_JAMS` to a JSON array of events with `id`, `title`, `endsAt` and optional `startsAt` using ISO dates. No events appear when this configuration is absent. Cover, banner and sharing images accept PNG, JPEG and WebP up to 2 MiB each. Images are served only while the game is public.

Private Supabase Postgres stores account, project, release and permission records. Private Vercel Blob stores the playable file packs, manifests, original ZIPs and presentation images. Follow the [storage setup and migration guide](storage.md) for configuration.

Authorization checks read the current project record. Conditional writes prevent stale permissions from authorizing a publication. Directory entries confer no permissions. A failed storage cleanup can leave inaccessible objects. Before removing any such objects, verify that the version is absent from the project and that no upload is still in progress. Keep releases published without an account separate.

### The admin page

Set the server-only `OPENVR_ADMIN_EMAILS` to a comma-separated list of admin addresses. Leave it out of source control, client code and preview deployments. A missing or empty list means nobody is an admin. The server checks every request. It needs a browser session from **Google** sign-in whose verified email is on the list, ignoring case. A password account or terminal token with the same address never counts. Admins see an **Admin** link that opens `/#admin`.

- **Reports** lists what players sent with **Report game**. Dismiss a report, or take the game offline. A takedown closes every open report about the game and blocks publishing until an admin chooses **Allow publishing**. Private uploads and previews still work.
- **Games** lists every public game with its creator, publish date and page loads. Sort by most played or newest. Add a game to the homepage, feature it, remove it, correct its category, mark it as an OpenVR game or take back its link.
- Adding, featuring and marking a game fail if it changed after you opened the list. Reload and look again. “Updated since you added it” is information only.
- A game that hides its creator still shows the owner here.
- Each decision records the admin, action, release and time on the project. The last 100 stay after the creator deletes the game.

Titles, descriptions, publisher names and reports come from strangers. The page shows them as text. A creator can still change a title or cover after you add a game, or upload a blocked build again as a new project.

### Feature a reviewed release

The operator tool is the fallback for the admin page and the only way to add an externally hosted game. Run it in an authorized server environment with both stores configured. Supply JSON through standard input. The tool is separate from the deployed functions. Adding or updating a listing does not require a Git commit or a launcher deployment.

```sh
node library/server/curate.mjs < /private/path/to/reviewed-release.json
```

For a hosted project, provide its `id` and current public `version`. This puts the game on the homepage and features it. The tool refuses if that version is no longer live. Later releases stay featured.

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

Use a unique lowercase slug. Host the cover on the game's HTTPS origin. The optional preview may use a separate trusted HTTPS origin permitted by the launcher's frame policy. Supply an optional `owner` with the intended creator's 32-character hexadecimal account ID. If omitted, the operator can assign it later by repeating the record with that ID. Set `official` to `true` or `false` to mark OpenVR’s own external games. Existing owners cannot be replaced by this command. Removing a catalog entry does not take down an external deployment. Manage its deployment, access control, assets, private logic and version history at its own host.

The tool also takes the decisions from the admin page.

| Input | Effect |
| --- | --- |
| `{"action":"list"}` | Print public games, games taken offline and open reports |
| `{"id":"ID","action":"add","version":"RELEASE"}` | Add to the homepage. `feature` and `official` take the same fields. |
| `{"id":"ID","action":"remove"}` | Remove from the homepage. `unfeature` also does this for an external entry. |
| `{"id":"ID","action":"category","category":"Puzzle"}` | Correct the category. An empty value returns to the creator’s choice. |
| `{"id":"ID","action":"offline"}` | Take a hosted game offline. `allow` lets its creator publish again. |
| `{"id":"ID","action":"unlink"}` | Take back the current link name |
| `{"action":"hold-link","name":"NAME"}` | Reserve any name, including an earlier one or one from a deleted game |
| `{"action":"free-link","name":"NAME"}` | Let anyone claim a held name or the name of a deleted game |
| `{"action":"dismiss","report":"ID"}` | Close a report |

## Verify locally

```sh
node --test test/archive.test.mjs test/projects.test.mjs test/publish.test.mjs test/deployments.test.mjs test/cli.test.mjs test/moderation.test.mjs test/names.test.mjs test/game-address.test.mjs
node test/publish-flow.mjs
node test/credit.mjs
node test/upload-ui.mjs
node test/project-preview.mjs
node test/publish-browser.mjs
```

The browser tests use Chromium, loopback HTTPS and temporary certificates generated with OpenSSL. The dashboard test uses a fixture account and an in-memory store. It does not exercise a production database, live Blob permissions or a full-size 4 GiB transfer. Confirm signed-out access, sign-in and terminal authorization, a private upload and preview, withdrawal and both headset controls on the deployed service before announcing it.
