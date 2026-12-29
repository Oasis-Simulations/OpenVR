# Hosted safeguards and quotas

These controls apply to openvr.dev. A clone does not include the production firewall or provider settings. Local conversion runs on the user's device.

## Vercel Firewall

Configure rate limits per client IP on the production project before allowing public traffic. Group routes on each row into a shared rule. Check paths before rewrites, including direct function URLs. The last rule matches game hosts, including asset requests.

| Route or host | Requests per IP | Window |
| --- | ---: | --- |
| `/api/release`, `/api/report` or POST to `/api/assist` | 20 | 600 seconds |
| `/api/accounts` | 120 | 1 minute |
| `/api/projects` | 600 | 1 minute |
| `/mcp`, `/mcp/`, `/api/mcp`, `/api/draft` | 100 | 1 minute |
| `/api/pair` | 180 | 1 minute |
| `/api/catalog` | 600 | 1 minute |
| `/api/admin` | 300 | 1 minute |
| Any host except `openvr.dev`, which covers `*.openvr.dev` and `*.play.openvr.dev` | 1,800 | 1 minute |

## Server limits

Follow [deployment setup](releasing.md#activate-creator-storage). The [server](../library/server/limits.mjs) groups clients by IPv4 address or IPv6 /64. It prefers `x-vercel-forwarded-for` and falls back to `x-real-ip`. A custom proxy must strip supplied forwarding headers and set the verified client address itself. Missing or invalid addresses share the unknown bucket.

[Postgres](../supabase/migrations/202612290003_request_limits.sql) admits each set of counters atomically across instances. A request must fit every applicable allowance. Windows have fixed UTC boundaries, including daily resets at midnight. An accepted attempt can consume quota even if a later check, transfer or provider call fails.

| Operation | Allowance |
| --- | --- |
| Password attempts per 10 minutes | 15 per network, 6 per network and email pair, 30 per normalized email |
| Password registration attempts after unsuccessful sign-in | 10 per network and 250 sitewide per hour |
| Google sign-in starts, handle checks, handle claims | Separate limits of 30, 240 and 20 per network per 10 minutes |
| Device starts and polls | 12 starts and 500 polls per network per 10 minutes |
| Token creation | 15 per network per hour |
| Other metered account changes | 80 per network per 10 minutes |
| Project writes per creator per minute | 420 upload parts, 100 stage advances and 100 other writes in separate buckets |
| Project creation per hour | 15 per creator and 40 per network |
| Starting or resuming uploads per hour | 36 per creator and 90 per network |
| Review requests and image changes per hour | 30 reviews and 60 media changes per creator |
| Preview grants | 60 per creator per 10 minutes |
| Creator upload bytes per day | 16 GiB per uploader, 24 GiB per owner, 32 GiB per network, 128 GiB sitewide |
| Game files, creator downloads and catalog image delivery per day | 32 GiB per network, 512 GiB sitewide |
| Player reports | 5 per network per 10 minutes and 20 per day, 2 per network and game per day, 1,000 sitewide per day |
| Link name checks | 240 per creator and 600 per network per 10 minutes |
| Admin page requests | 240 per admin per minute |
| Preparing MCP drafts | 20 per network and 120 sitewide per 10 minutes |
| Pairing starts and offers combined | 20 per network per minute |
| Optional AI repair | 5 per network and 25 sitewide per day |

Upload accounting covers submitted parts, legacy creator ZIP bodies and submitted catalog image data URLs, including retries. Delivery accounting covers requested file bodies, byte ranges and catalog images. Requests rejected before accounting and other infrastructure traffic are outside these totals.

[Storage reservations](storage.md#files-and-deletion) have separate limits. Managed releases share 12 GiB per owner and 256 GiB sitewide. Games published earlier without an account stay in a separate ledger that takes no new entries. Deletion never refunds transfer allowances.

## Operating safely

- HTTP 429 means to wait. Honor `Retry-After` when present. MCP can return a tool error instead. Resume an interrupted upload with the same files. A storage quota requires freeing space or reducing the build.
- Provider limits, regional cache checks and the firewall can reject a request earlier. Metered operations can also fail if Postgres is unavailable. Shared networks and hosted agents share quotas. Repeated requests across networks and bursts around window boundaries remain possible.
- Check both scheduled [cleanup jobs](storage.md#configuration-and-verification), blocked requests, actual Blob usage, database load, bandwidth and spend. Configure independent provider alerts and spending controls, including [AI Gateway](assist.md#control-spending). Application limits cannot guarantee a billing ceiling or detect abusive content.
- Test with disposable accounts and fixtures in an isolated deployment. Verify rejected writes, successful retries and private access after revocation. Avoid load tests against the public service.
