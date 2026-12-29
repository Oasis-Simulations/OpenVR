# Build and deploy OpenVR

Use Node.js 22.13 or newer. Run `npm ci` at the repository root. For the hosted application and its tests, also install the service dependencies with `npm --prefix library ci` and `npm --prefix cli ci`. Local development needs no cloud credentials.

| Command | Output | Purpose |
| --- | --- | --- |
| `npm run build` | Viewer and adapter scripts, modules, declarations and viewer demo ZIP under `dist/` | Integrate OpenVR directly |
| `npm pack` | A local `.tgz` | Install the viewer, adapter and converter in another app |
| `npm run build:ports` | Adapter, Three.js package, blank HTML template and prompts in `dist/openvr/public/` | Build just the porting toolkit |
| `npm run build:local` | `dist/local/public/` | Serve the static launcher |
| `npm run build:library` | `dist/openvr/` | Deploy the launcher and its server functions |

## Serve the static launcher

`npm run dev` builds and serves the static launcher on loopback. To reach it from another machine or a headset, serve only `dist/local/public/` at the root of a trusted HTTPS origin. Serve JavaScript modules with the appropriate MIME type. Match the starter download and worker headers in [vercel.json](../library/vercel.json).

The local worker runs entirely on the device. The build omits creator accounts, publishing, draft retrieval, AI requests and computer pairing. Each build writes an empty `catalog.json`. To test the picker, supply your own `{ "games": [...] }` file in that output after building. Each entry needs a unique `id`, a `title` and an HTTPS `url`. A `cover` needs cross-origin permission for the headset gallery. Use a different origin for games and optional live previews. Keep the catalog outside Git.

## Host the services

Use a dedicated project and replace this example with a lowercase hostname you control.

```sh
OPENVR_HOST=games.example.org npm run build:library
```

Deploy only the generated **`dist/openvr/`** directory as a Vercel project. Its `public/` folder contains static files. The functions and their dependency manifests sit alongside it. Check the output before deploying. Keep local environment files, deployment links, creator projects and user data out of the upload.

The default hostname is `openvr.dev`. The build pins the selected host in the client, server origin checks, agent prompts, wildcard routing and computer helper. Download the helper from your deployment to pair with it. The source checkout’s `npm run pair` connects to the official service.

1. Attach the library domain and `*.play.games.example.org` to the project. Attach `*.games.example.org` after the first deployment. Games get addresses such as `https://NAME.games.example.org/`. Every host except the library domain goes to the game function. A subdomain attached to another project keeps going there. Keep dashboard cookies host-only. Check that every game host serves only its own files.
2. Connect a private Blob store. Give server functions the production `BLOB_READ_WRITE_TOKEN` for game files, private archives, media and [earlier one-off releases](publishing.md#links-published-without-an-account). Configure [Postgres](#activate-creator-storage) for metadata and permissions. Draft preparation also uses this secret to hash network addresses.
3. For creator sign-in and private previews, set `OPENVR_SESSION_KEY` to an independent secret generated from at least 32 random bytes. Supply it only to the server. Follow the [publisher guide](publishers.md) to configure permissions.
4. Set the server-only `OPENVR_ADMIN_EMAILS` to the comma-separated addresses of the people who pick the homepage and handle reports. They must sign in with Google. Without it nobody can open the [admin page](publishers.md#the-admin-page).
5. Keep functions in the same region for the pairing and [MCP draft](mcp-hosting.md) caches. Point agents to `https://games.example.org/mcp`.
6. Set `OPENVR_AI_DISABLED=1` to disable paid repair. To enable it, configure [AI Gateway credentials and a budget](assist.md). Review the [server limits](limits.md#run-your-own-copy), and set up a firewall and provider spending controls.

Only the public hostname belongs in the browser build. Keep production secrets out of previews and unreviewed builds. To put a public game on the homepage, use the [admin page](publishers.md#the-admin-page). To list an externally hosted game, use the [operator tool](publishers.md#feature-a-reviewed-release). No launcher build or repository change is needed.

## Configure creator sign-in

Create a dedicated Supabase Auth project. Add its HTTPS URL as `OPENVR_SUPABASE_URL` and its publishable API key as `OPENVR_SUPABASE_KEY` to the production server. No service-role key belongs in this application. Set the site URL to your library origin and allow the exact callback `https://games.example.org/api/accounts?callback=google`.

Enable Google with a web client for your origin and the Supabase provider callback from that project's dashboard. Request only basic identity and email. Set your public audience and verify your branding, contact, terms and privacy links. Enable email/password signups, require at least 10 characters, enable Supabase leaked password protection and turn off email confirmation for this immediate signup flow. There is no SMTP dependency or password reset by email. A password login does not prove ownership of a mailbox. OpenVR keeps Google and password workspaces separate even for matching email addresses. Share account IDs, never email addresses, to authorize a collaborator. Use the original sign-in method to return.

Browser sessions last seven days. The terminal needs an independent one-time device approval, expires after 90 days and can be revoked from account settings. The device code expires after ten minutes. Back up both Postgres and private object storage before changing identity providers. Review the bundled terms and privacy pages for your deployment.

## Activate creator storage

Use the same dedicated Supabase project for Auth and Postgres. Apply the [schema](../supabase/migrations/202612290001_openvr_hosting.sql), [credential cleanup](../supabase/migrations/202612290002_expire_credentials.sql), [request counters](../supabase/migrations/202612290003_request_limits.sql), [managed storage budget](../supabase/migrations/202612290004_storage_budget.sql), [anonymous storage budget](../supabase/migrations/202612290005_anonymous_storage.sql) and [homepage picks, reports and link names](../supabase/migrations/202612290006_homepage_picks_reports.sql) in order as the administrator. Run all six before enabling the corresponding functions. On an existing installation, apply only the missing ones. Give only the restricted `openvr_runtime` role LOGIN and a unique generated password outside Git. Keep the `openvr` schema out of the Data API. Set these server-only values in production and the secure operator environment.

- Set `OPENVR_DATABASE_URL` to the transaction pooler URI with user `openvr_runtime.PROJECT_REF`, database `postgres` and port 6543. Omit query parameters. Use the host supplied for this project.
- For a private certificate authority, set `OPENVR_DATABASE_CA` to its base64-encoded PEM certificate. Keep TLS verification enabled.
- Never give the server a service-role key.

Then activate the new database. Run `node scripts/migrate-hosting.mjs` for a dry run that rolls back, and add `--apply` to finish.

When you upgrade, back up both stores, apply new migrations before you deploy, and compare the public catalog before and after. See [storage and retention](storage.md) for what each system keeps.

For scoped database tests use an isolated, empty database. Run `OPENVR_TEST_POSTGRES=1 node --test test/postgres.test.mjs test/limits.test.mjs test/storage-budget.test.mjs test/anonymous-storage.test.mjs`.

## Verify a release

Run the [local checks](../README.md#build-and-verify). On the target service, test the [headset and isolation checklist](architecture.md#verification) and [publisher permissions](publishers.md#verify-locally). Commands with `--production` target the official service. For a self-hosted copy, use your own host in the manual checks.
