# Hosting OpenVR agent drafts

This guide uses the official hosted domain. For a self-hosted build, [set your own hostname](releasing.md#host-the-services) and substitute it throughout. Commands marked `--production` target openvr.dev.

For client instructions and the public tool contract, see [the MCP guide](mcp.md).

## Drafts

The link is `https://openvr.dev/#draft=<token>`. The token is 32 random bytes in base64url, and browsers do not send the part after `#` to servers. The review page exchanges it:

`POST /api/draft` takes JSON `{ token }` and returns `{ html, mode, unitsPerMeter }`. `html` is the file exactly as the agent sent it. Treat it as untrusted: convert it like an uploaded game and never insert it into the page.

| Status | Meaning |
| --- | --- |
| `400`, `413`, `415` | Malformed request or token |
| `403` | Not sent from `https://openvr.dev` |
| `410` | Expired, evicted or never existed |
| `503` | Temporarily unavailable |

Failures return `{ error }` with a message to show as plain text.

A draft lasts at most 30 minutes, and the cache may drop it sooner. Until then, anyone with the link can read it. It lives in Vercel's regional runtime cache under a SHA-256 hash of the token. Neither function logs drafts or tokens.

## Server behaviour

- No sessions or streaming. `POST` returns JSON, and `GET` and `DELETE` return `405`. Batches are refused.
- The URL, `Host` and `X-Forwarded-Host` must agree on `openvr.dev`. An `Origin` header may be absent, but otherwise must be `https://openvr.dev`. Published games on OpenVR subdomains cannot call the server, and there are no CORS headers, so browser-based MCP clients on other sites cannot connect directly.
- 20 games per network and 120 in total every ten minutes, counting failed conversions. An IPv6 network is a /64. Hosted agents may share an address, so their users can share a limit. Postgres checks the [production budget](limits.md) atomically. A second regional cache check can refuse drafts sooner. A rate-limited tool call can return a tool error.
- Two conversions at a time per function instance.

## Deployment

`/mcp` must reach the same function as `/api/mcp`. That function reads `public/openvr-adapter.js` and `public/openvr-three.zip` from its working directory, and needs `@modelcontextprotocol/sdk` and `zod` installed. `openvr_prepare_game` also needs `BLOB_READ_WRITE_TOKEN`, which it uses only as the key for hashing network addresses. Configure the [database migrations](releasing.md#activate-creator-storage), `OPENVR_SESSION_KEY` and [firewall](limits.md) for hosted drafts. Both functions must run in the same region because the cache is regional.

Run `npm ci` and `npm --prefix library ci` from the repository root, then `node --test test/mcp.test.mjs test/mcp-api.test.mjs`.

After deploying, run `node test/agent-handoff.mjs --production`. This creates one temporary draft of the public starter and converts it to a ZIP in an unsigned-in Chromium browser. It does not publish a game or call a model.
