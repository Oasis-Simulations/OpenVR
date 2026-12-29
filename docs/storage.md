# OpenVR storage and access

This guide describes the hosted configuration. Running the [static launcher](releasing.md#serve-the-static-launcher) or converting a local game needs neither a database nor an account. Keep creator projects, exported files, account records and credentials out of the OpenVR repository.

## Where data lives

| System | Data | Access |
| --- | --- | --- |
| Supabase Auth | Provider identities, email and authentication data | The account service verifies identity. Signing in creates a separate OpenVR session. |
| Private Supabase Postgres | Profiles and handles, OpenVR credentials, project ownership, teams, permissions, deployment progress, review results, release versions, active visibility, storage reservations, request counters and aggregate play counts | OpenVR server functions use the restricted database role. Neither a browser nor a game receives this credential. |
| Private Vercel Blob | Playable files, immutable manifests, original Creator Drop ZIPs, presentation images and anonymous converted releases | Functions serve only authorized content. A private backing store can still serve a publicly listed game. |
| Vercel Runtime Cache | Temporary MCP drafts, pairing data and traffic counters | Each service has its own namespace and expiration. Drafts and pairing state can disappear before expiry. |
| Creator device | Local source, exported downloads, CLI project link and terminal credentials, browser cookies, sign-in indicator and any anonymous publication keys | A browser session and a CLI authorization are separate. Clearing local data can lose a deletion key without taking its game offline. |
| External publisher | Independently hosted games, gameplay logic, assets and optional live scenes | The OpenVR catalog stores reviewed metadata and links. Removing a listing cannot take down the external service. |

## Accounts and permissions

[Supabase sign-in](../library/server/supabase.mjs) uses a verified Google identity or an email and password. Google and password sign-in can lead to different OpenVR accounts even with the same email. Use the same method to return to an existing workspace. Team access follows the account ID. Renaming a handle changes the public address without transferring project ownership.

The [database migration](../supabase/migrations/202612290001_openvr_hosting.sql) creates the private `openvr` schema. Browser roles have no access to these tables. Row-level security grants the restricted runtime role access to the rows it needs. The server must still authorize the caller and enforce ownership, team membership, session type and token scope.

- `profiles` stores the current handle with a case-insensitive unique index. Supabase Auth maintains the sign-in identity separately.
- `credentials` stores browser sessions, terminal authorizations and temporary device flows under digests. Entries can contain an account ID, email, name, provider, scope, token label, expiry or device approval state. OpenVR does not persist raw session tokens, passwords or Google grants in these tables.
- `projects` holds the current project, members, upload, reviews and versions in one row. `memberships`, `deployments` and `releases` are views of that record. The account, discovery and featured queries filter current records directly.
- `quotas` tracks project slot reservations. `statistics` stores approximate game page loads and the last load time, without visitor IDs. Counts cover successful full public and unlisted game entry page requests, including repeated loads. They do not measure unique players.
- Each project update checks the database tag read when the action was authorized. A concurrent update or revocation makes the stale write fail. The tag changes on each upload part even when the revision shown in the dashboard stays the same.

Public releases are listed and playable anonymously. Unlisted releases are playable by anyone with the URL. A private or inactive release requires a current browser session with team access and a preview grant for that exact version. An owner or editor can publish an approved release. A deploy-only token cannot publish, pull build files or obtain a private preview credential. Even a full-access CLI token must open the website to start a preview.

## Credential and cache lifetimes

| Record | Maximum application lifetime | What ends access |
| --- | --- | --- |
| Google redirect verifier | 10 minutes | The callback clears the temporary cookie. |
| Browser account session | 7 days | Expiration or sign-out of that session |
| CLI device request and user code | 10 minutes | Denial, expiration or one successful redemption |
| Terminal or named CLI token | 90 days | Expiration, revocation or logout of that token |
| Preview ticket | 30 seconds | Expiration, a project revision change, removal of team access or invalidation of the browser session |
| Preview cookie | 10 minutes | The same checks on each private game request, including assets, byte ranges and conditional requests |
| MCP draft | 30 minutes | Cache expiry, eviction or the draft timestamp. Anyone with the link can read the submitted HTML until then. |
| Computer pairing | 5 minutes to use the code | The offer opens a 3-minute exchange window. Completion leaves at most 45 seconds for the reply. |

Expiration is enforced when credentials are used. The [hourly cleanup migration](../supabase/migrations/202612290002_expire_credentials.sql) schedules `openvr-expire-credentials` at minute 17 of each hour using `pg_cron`. It removes expired OpenVR credential rows, including device records. A delayed job may leave expired records in the database longer. The job does not make expired credentials valid, delete Supabase Auth identities, remove games or clean up unfinished uploads.

MCP drafts contain the full HTML, camera mode and scale. Pairing can include the game address and WebRTC connection details, including network addresses. These records are independent of a creator account.

The [traffic policy](limits.md) uses Postgres `request_limits` buckets derived with a server key from the resource and its scope, including network, account or normalized email when applicable. Each row stores a digest, units spent and window expiry. Windows last from one minute to one day. Expired counters stop applying immediately. The `openvr-expire-request-limits` job runs every ten minutes to delete expired rows. A delayed job can leave inactive rows longer. Additional regional cache checks for drafts and anonymous releases last about ten minutes. AI repair cache slots can include a daily keyed digest of the network for up to 25 hours. [AI repair](assist.md) sends a structural description through Vercel AI Gateway to Anthropic only with permission. Provider logs, backups, independent game hosts and third-party agent histories have their own retention policies.

## Files and deletion

| Workflow | Files retained by OpenVR | Removal |
| --- | --- | --- |
| Local conversion | None unless the creator uses a separate upload or assistance feature | The creator controls local copies. |
| [Anonymous publication](publishing.md) | A converted pack and version 1 manifest. Only the deletion token hash is retained with the pack. | No automatic expiry. Use the browser's deletion key. |
| Earlier authenticated ZIP endpoint | A playable pack and version 2 manifest | Remove the version or its project. |
| [Creator Drop](publishers.md) with a ZIP | Playable parts, version 3 manifest and exact original ZIP parts, including any export manifest | Discard the pending deployment, remove the release or delete the project. |
| Creator folder or CLI deployment | Playable parts and version 3 manifest. No synthetic ZIP is made. | The same creator controls apply. |
| Cover, banner and sharing images | Private image objects. Only active public listings make them available through the catalog. | Replace the image or delete the project. |

All release content lives under `releases/<releaseId>/`. The immutable `manifest.json` lists the playable filenames, offsets and lengths. Anonymous and older managed builds use `pack`. Current uploads store `parts/<index>` and, for ZIP submissions, separate `archive/<index>` objects. The original ZIP is never a playable file, a public download or part of a CLI pull. Presentation images live under `projects/v1/images/`.

The browser and CLI use 3 MiB parts. The server checks each length and SHA-256 fingerprint before committing progress. A retry must present the same file list and part fingerprints, including the exact ZIP bytes when supplied. The upload reserves space before it completes. A 4 GiB ZIP with 5 GiB of playable data uses 9 GiB of the owner's shared 12 GiB. The [storage ledger](../supabase/migrations/202612290004_storage_budget.sql) charges the owner across all projects and enforces 256 GiB sitewide for managed release data. It counts the full planned transfer during upload and checks, then counts that release once when the private preview exists. Changing visibility or rolling back leaves retained releases charged. The ledger excludes the three separate image slots per game, independent external titles, anonymous releases and storage overhead. It tracks reservations and retained records, so it cannot measure actual provider storage or orphaned files. See [all export limits](publishers.md#prepare-a-static-build). Abandoned uploads and failed reviews do not expire automatically.

The [anonymous ledger](../supabase/migrations/202612290005_anonymous_storage.sql) reserves the exact byte length of the converted pack plus its serialized manifest before writing either object. New version 1 releases share 16 GiB. The ledger stores only a SHA-256 digest of each release ID, the reserved byte count and a shared total. Earlier anonymous releases remain accessible without a reservation. Reapplying the migration preserves the ledger.

New anonymous publication requires a successful reservation. An authenticated deletion by token removes both objects before returning capacity. If Postgres is unavailable, deletion can still succeed. Uncertain writes, manual takedowns and failed credits can leave reservations indefinitely. For reconciliation, pause new anonymous publications, drain pending writes and compare the ledger with a complete private Blob inventory using the same ID digest. Verify both objects are gone and no writes are in flight before crediting a stale reservation through `openvr.release_anonymous`. Never reset the counter manually.

Unpublishing and rollback retain stored versions. Removing a release first withdraws it from the authoritative project record. Deleting a project replaces its record with the project ID, a removal flag and the incremented revision. The service then requests deletion of the associated Blob content and statistics. Cleanup failures can leave inaccessible objects. Check the owning project, every referenced release and any in-progress upload before cleaning up an orphan. A server cannot recall files that were already downloaded.

## Configuration and verification

Follow the [hosted deployment instructions](releasing.md#host-the-services). Keep production secrets in server-only environment settings.

1. Apply [all hosting migrations](releasing.md#activate-creator-storage) as the authorized database owner. Configure the restricted `openvr_runtime` login separately. Keep administrative credentials out of the application. The [database adapter](../library/server/metadata.mjs) requires a Postgres URL for that role in `OPENVR_DATABASE_URL` with no query string or fragment. It verifies TLS and accepts a base64-encoded CA certificate in `OPENVR_DATABASE_CA` when required.
2. Configure the private Blob token, Supabase Auth settings and independent session signing key. Keep the database, uploads and cookies separate from client bundles. Verify that game hostnames route to the game function before static files.
3. Use the [migration tool](../scripts/migrate-hosting.mjs) and operator procedure before activating a new database. In an existing installation, only an explicit 30-minute maintenance window permits the migration deployment to read legacy Blob metadata. It blocks writes to those records during this time. Drain old writers. Without an activation row or a valid window, managed access fails closed. Anonymous releases use Blob for content and Postgres for publication and delivery quotas.
4. Verify the activation row, unique handle claims, account and public directory queries, and an actual credential cleanup run. Inspect job status with an authorized database administrator account. Do not expose credential payloads or production tokens in logs.
5. In an isolated environment exercise the [publisher tests](publishers.md#verify-locally). Check a private preview, a public and unlisted release, a revoked editor, interrupted ZIP resumption and deletion. Compare stored byte counts to the uploaded archive and playable export. Check that no archive part is available through either the game origin or the creator file API.

The migration tool's dry run writes provisional records inside a transaction and rolls it back. Applying the import verifies source records and managed manifests, skips expired credentials and commits the activation row together with the metadata. It does not copy binary objects into Postgres. Confirm the imported counts and access paths before retiring any legacy metadata. Old Blob metadata can contain private information. Keep it protected until the operator completes cleanup. Never reactivate old permissions to work around a database outage.

The following read-only checks report activation and scheduling without returning creator data. A scheduled job alone does not establish that cleanup ran successfully.

~~~sql
select activated_at, imported from openvr.activation where id = 1;
select jobname, schedule, active from cron.job
where jobname in ('openvr-expire-credentials', 'openvr-expire-request-limits');
select j.jobname, r.status, r.start_time, r.end_time
from cron.job_run_details r join cron.job j on j.jobid = r.jobid
where j.jobname in ('openvr-expire-credentials', 'openvr-expire-request-limits')
order by r.start_time desc limit 15;
~~~
