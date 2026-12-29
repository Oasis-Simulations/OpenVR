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

1. Attach the library domain and `*.play.games.example.org` to the project. Attach `*.games.example.org` right after deploying this version, because an earlier build would serve the library on every name. Games get addresses such as `https://NAME.games.example.org/`. Every host except the library domain goes to the game function. A subdomain attached to another project keeps going there. Keep dashboard cookies host-only. Check that every game host serves only its own files.
2. Connect a private Blob store. Give server functions the production `BLOB_READ_WRITE_TOKEN` for game files, private archives, media and [earlier one-off releases](publishing.md#links-published-without-an-account). Configure [Postgres](#activate-creator-storage) for metadata and permissions. Draft preparation also uses this secret to hash network addresses.
3. For creator sign-in and private previews, set `OPENVR_SESSION_KEY` to an independent secret generated from at least 32 random bytes. Supply it only to the server. Follow the [publisher guide](publishers.md) to configure permissions.
4. Set the server-only `OPENVR_ADMIN_EMAILS` to the comma-separated addresses of the people who pick the homepage and handle reports. They must sign in with Google. Without it nobody can open the [admin page](publishers.md#the-admin-page).
5. Keep functions in the same region for the pairing and [MCP draft](mcp-hosting.md) caches. Point agents to `https://games.example.org/mcp`.
6. Set `OPENVR_AI_DISABLED=1` to disable paid repair. To enable it, configure [AI Gateway credentials and a budget](assist.md). Configure [Vercel Firewall rules and server limits](limits.md) and separate provider spending controls. The firewall settings must be applied to the hosting project.

Only the public hostname belongs in the browser build. Keep production secrets out of previews and unreviewed builds. To put a public game on the homepage, use the [admin page](publishers.md#the-admin-page). To list an externally hosted game, use the [operator tool](publishers.md#feature-a-reviewed-release). No launcher build or repository change is needed.

## Configure creator sign-in

Create a dedicated Supabase Auth project. Add its HTTPS URL as `OPENVR_SUPABASE_URL` and its publishable API key as `OPENVR_SUPABASE_KEY` to the production server. No service-role key belongs in this application. Set the site URL to your library origin and allow the exact callback `https://games.example.org/api/accounts?callback=google`.

Enable Google with a web client for your origin and the Supabase provider callback from that project's dashboard. Request only basic identity and email. Set your public audience and verify your branding, contact, terms and privacy links. Enable email/password signups, require at least 10 characters, enable Supabase leaked password protection and turn off email confirmation for this immediate signup flow. There is no SMTP dependency or password reset by email. A password login does not prove ownership of a mailbox. OpenVR keeps Google and password workspaces separate even for matching email addresses. Share account IDs, never email addresses, to authorize a collaborator. Use the original sign-in method to return.

Browser sessions last seven days. The terminal needs an independent one-time device approval, expires after 90 days and can be revoked from account settings. The device code expires after ten minutes. Back up both Postgres and private object storage before changing identity providers. Review the bundled terms and privacy pages for your deployment.

## Activate creator storage

Use the same dedicated Supabase project for Auth and Postgres. Apply the [schema](../supabase/migrations/202612290001_openvr_hosting.sql), [credential cleanup](../supabase/migrations/202612290002_expire_credentials.sql), [request counters](../supabase/migrations/202612290003_request_limits.sql), [managed storage budget](../supabase/migrations/202612290004_storage_budget.sql), [anonymous storage budget](../supabase/migrations/202612290005_anonymous_storage.sql) and [homepage picks, reports and link names](../supabase/migrations/202612290006_homepage_picks_reports.sql) in order as the administrator. Run all six before enabling the corresponding functions. For an activated installation, apply only the missing migrations. The managed storage migration briefly blocks project writes during backfill and times out after five seconds waiting for a lock. Retry during quieter traffic if needed. Give only the restricted `openvr_runtime` role LOGIN and a unique generated password outside Git. Keep the `openvr` schema out of the Data API. Set these server-only values in production and the secure operator environment.

- Set `OPENVR_DATABASE_URL` to the transaction pooler URI with user `openvr_runtime.PROJECT_REF`, database `postgres` and port 6543. Omit query parameters. Use the host supplied for this project.
- For a private certificate authority, set `OPENVR_DATABASE_CA` to its base64-encoded PEM certificate. Keep TLS verification enabled.
- Use the same private Blob store for binaries throughout the migration. Do not give an operator or server a service-role key for routine operation.

With these settings and the Blob credential, run `node scripts/migrate-hosting.mjs`. The default dry run reads the source, inserts and verifies records inside a transaction, and rolls back. A fresh installation with no legacy metadata can run `node scripts/migrate-hosting.mjs --apply` immediately after the dry run.

### Add homepage picks, reports and link names

The sixth migration runs before the deployment. The previous functions ignore what it adds.

1. Save the current `/api/catalog` response.
2. Apply the migration. Public games stay on the homepage, every live hosted game gets a link name from its title, and earlier release links are marked so they lead there. OpenVR’s own workshop entry becomes official. Other games become official on the admin page.
3. Set `OPENVR_ADMIN_EMAILS`, update the [firewall rules](limits.md) and deploy.
4. Attach the `*` wildcard of the library domain to the project.
5. Apply the migration again. It names games that were published between the first run and the deployment, and changes nothing else.
6. Compare the catalog with the saved copy. The same games should be listed, with new addresses for hosted ones. Check that an earlier release link redirects, an unclaimed name returns the game host’s `404`, and any subdomain on its own project still works.

Categories need no migration.

### Upgrade a Blob-only installation

1. Back up both stores. Run the dry run and check its counts. Record the public and featured catalog results and verify the current game URLs.
2. Run `node scripts/migrate-hosting.mjs --window` immediately before deploying the new functions. It permits 30 minutes of read-only metadata access from the migration deployment while the database is empty. Stop old operator processes, direct all production traffic to the new deployment and drain old requests. The marker itself cannot block an old binary. Confirm a creator write is refused while existing games still load.
3. Run `node scripts/migrate-hosting.mjs --apply`. The tool imports current profiles, live sessions and grants, quotas, projects, reviews, statistics and tombstones. It verifies each managed manifest and the source snapshot before the activation transaction commits. Project IDs, release origins and binary paths stay unchanged. If the source changes, drain remaining writers and retry. Repeating the command after activation never reimports legacy records.
4. Compare both catalogs and check previews, permissions and delivery. The old private metadata is a frozen migration snapshot. Retire it after verification according to your backup policy, keeping every live game object, media file and anonymous manifest. Restore a current database backup to recover from a database failure. Never roll back to an old permissions snapshot or an earlier Blob-only server.

See [storage and retention](storage.md) for tables, limits, expiry and verification queries. For scoped database tests use an isolated database with an empty anonymous ledger and at least 12 GiB of unused managed quota. Run `OPENVR_TEST_POSTGRES=1 node --test test/postgres.test.mjs test/limits.test.mjs test/storage-budget.test.mjs test/anonymous-storage.test.mjs`. The storage tests simulate both ceilings in rolled-back transactions. They briefly lock the shared counters without sending any game files. The rate test writes isolated counters that expire automatically. The opt-in live check `node scripts/verify-hosting.mjs --confirm-temporary-game` needs fresh disposable `OPENVR_QA_EMAIL`, `OPENVR_QA_PASSWORD` and `OPENVR_QA_HANDLE` environment variables. It creates an account on openvr.dev, temporarily publishes two link-only builds, rolls back and deletes its test project. Remove that disposable provider account and its profile afterward.

## Verify a release

Run the [local checks](../README.md#build-and-verify). On the target service, test the [headset and isolation checklist](architecture.md#verification) and [publisher permissions](publishers.md#verify-locally). Commands with `--production` target the official service. For a self-hosted copy, use your own host in the manual checks.
