# Hosted limits

openvr.dev limits requests, uploads and storage so that one person or network cannot use up the service for everyone. Local conversion runs on your device and has no hosted limits.

## Server limits

| What | Limit for creators |
| --- | --- |
| Games and storage | 12 games and 12 GiB per account. See [all export limits](publishers.md#prepare-a-static-build). |
| Uploads | 16 GiB per day, including retries |
| Player reports | A few per network and game each day |

Sign-in, publishing, link checks, agent tools and game downloads have limits too. They are set well above normal use and can change. People on one network share some of them, and so do agents hosted by the same service.

HTTP 429 means to wait. Honor `Retry-After` when present. MCP can return a tool error instead. Resume an interrupted upload with the same files. Deleting a game frees its storage but not the day's upload allowance.

## Run your own copy

The default allowances are in [limits.mjs](../library/server/limits.mjs). Review them for your own traffic. The counters live in Postgres and need the [database migrations](releasing.md#activate-creator-storage).

- Add per-client rate limits at your hosting provider for every API route and for the game hosts. Allow for a game that loads many files at once.
- The server reads the client address from Vercel's forwarding headers. A custom proxy must strip supplied headers and set the verified address itself.
- Set spending alerts and caps with each provider. Application limits cannot guarantee a billing ceiling or detect abusive content.
- Test with disposable accounts in an isolated deployment. Never load test the public service.
