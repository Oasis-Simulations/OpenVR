# Agent server (MCP)

`https://openvr.dev/mcp` lets a coding agent start a game, check that it converts to VR and hand its user a link for review. It needs no account or key. It speaks [Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports#streamable-http) through the official TypeScript SDK.

**The MCP server cannot publish.** It gives an agent the starter game and conversion tools. An agent that can run commands publishes with the [OpenVR CLI](../cli/README.md) instead, after you approve its sign-in code. The server says so in its instructions, tool description and results. See [Let your agent publish for you](agents.md#let-your-agent-publish-for-you).

Draft preparation is anonymous and [rate limited](limits.md). Never give an agent your password, account cookie or deletion key.

## Connect

In Claude Code, add the remote server.

```sh
claude mcp add --transport http openvr https://openvr.dev/mcp
```

In Codex, add this section to your configuration.

```toml
[mcp_servers.openvr]
url = "https://openvr.dev/mcp"
```

In other clients that accept a remote server, add the same address and choose no authentication.

## Tools

| Tool | Input | Result |
| --- | --- | --- |
| `openvr_starter` | None | The build, port and publish instructions plus an empty Three.js starter template |
| `openvr_prepare_game` | `html`, `mode`, optional `unitsPerMeter` | `url`, `expiresAt`, `warnings` and `limitations` |

- `html` is one complete file of up to 64 KiB (65,536 bytes of UTF-8). Its scripts import Three.js from bare `'three'`. OpenVR supplies Three.js. Scripts from other sites are refused.
- `mode` is `first-person` or `third-person`.
- `unitsPerMeter` is from `0.001` to `10000`. It defaults to `1` and is rounded to six decimal places.

A game that cannot be converted returns a tool error with a message the agent can act on. The prompts `openvr_build`, `openvr_port` and `openvr_publish` return the same instructions as `openvr_starter`.

Preparing a game converts it on the server but never runs it. The server does not fetch URLs, call an AI model or publish anything. The person reviewing the draft decides whether to download the ZIP or sign in and [publish it](publishers.md). Only hosting needs an account. Never send account or deletion credentials to the agent.

## Reviewing a draft

Preparing a draft uploads the full HTML. Ask the creator first. Anyone with the returned link can read the code for up to 30 minutes, and the draft may expire sooner. Only open links from people you trust. OpenVR removes the token from the address bar. Reopen the original link if you reload the review page.

If your client cannot connect or the project is larger, return the HTML file or a finished ZIP for [local conversion](agents.md).
