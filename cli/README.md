# OpenVR CLI

Prepare and deploy a static web game to [OpenVR](https://openvr.dev). The openvr-dev package requires Node.js 22.13 or newer. Local preparation and testing work without an account.

For a private release, sign in to OpenVR, claim a handle and use [Upload](https://openvr.dev/#upload) or the CLI. To convert a single Three.js game without signing in, use [Build with an agent](https://openvr.dev/#agent). The optional [hosted MCP server](https://openvr.dev/mcp) accepts Streamable HTTP POST requests. The `openvr_prepare_game` tool sends the complete HTML to OpenVR. Anyone with the draft link can read the code for up to 30 minutes. Ask before sending it. Converting and downloading a ZIP creates no project or release.

## Test a game locally

Run these commands from the project folder or extracted game ZIP. Inspect build scripts before running them. Skip `openvr init .` if openvr.json already exists.

~~~sh
npm i -g https://openvr.dev/cli.tgz
openvr version
openvr setup --dry-run
openvr setup
openvr init .
openvr check . --build --no-install
openvr dev .
# Press Control+C after testing
~~~

## Upload a private release

Use deploy-only access by default. The browser and terminal have separate sessions. Verify your account, the requested scope and the matching code before choosing **Allow access**. An interactive login waits for your approval.

~~~sh
openvr login --scope deploy
openvr whoami
openvr games
openvr limits
~~~

Replace HANDLE with your OpenVR handle. Choose one of the following paths to upload exactly the build you tested.

**New game** in an unlinked folder

~~~sh
openvr deploy . --no-build --account HANDLE --new
~~~

**Existing game** using the ID from `openvr games`

~~~sh
openvr link GAME_ID --account HANDLE
openvr deploy . --no-build --account HANDLE --game GAME_ID
~~~

Watch the review and play the preview in your signed-in browser. Passing review leaves the upload private. Any current live release keeps running.

~~~sh
openvr status --watch
openvr open --preview
~~~

Run `openvr help` for all commands. `openvr logout` revokes the terminal. For CI, `openvr tokens create --name ci --scope deploy` returns a secret once. Keep it in a secret manager, inject as OPENVR_TOKEN and revoke with `openvr tokens revoke ID`. Never commit it.

## Agent setup

Read [the agent guide](https://openvr.dev/agents.md) and the packaged AGENTS.md with `openvr skills show`. Ask before installing or updating the CLI. Preview changes with `openvr setup --dry-run`. Interactive setup asks before writing any files. In a noninteractive session, use `openvr setup --yes` only after the creator approves the proposed changes. Skip optional skills with `openvr setup --no-skills` or select tools with `--agents claude,codex` on both the preview and install commands. The CLI writes one openvr/SKILL.md per selected directory. Modified skills require explicit replacement with `--force`.

| Tool | Personal skill directory |
| --- | --- |
| [Claude Code](https://code.claude.com/docs/en/skills) | ~/.claude/skills |
| [Codex](https://developers.openai.com/codex/skills) | ~/.agents/skills |
| [Cursor](https://cursor.com/docs/skills) | ~/.cursor/skills |
| [OpenCode](https://opencode.ai/docs/skills) | ~/.config/opencode/skills |

The optional OpenVR runtime SDK runs inside a game. Skills provide instructions to coding agents. Neither is required to upload a static export.

## Manifest and builds

Commit openvr.json alongside your source. This example builds to dist.

~~~json
{
  "title": "Night Lights",
  "description": "Auto",
  "genre": "Auto",
  "controls": "WASD or a gamepad",
  "players": "1",
  "build": { "command": "npm run build", "output": "dist" }
}
~~~

An already-built folder needs index.html at the root, all game assets and relative paths. Omit build settings from any openvr.json inside an exported folder or ZIP. The CLI reads metadata and excludes the manifest and local .openvr settings from the playable files. Check the export for private data and secrets before uploading.

The CLI runs build.command on deploy and when check or dev receive `--build`. Use `--no-build` to reuse finished output. Builds can change files, execute scripts or install dependencies, even with `deploy --dry-run`. Dependency installation by the CLI itself is disabled unless you request `--install`. `--no-install` cannot stop a build script from installing packages.

## Publishing and updates

New games start private. Local project links live in .openvr/project.json. On a fresh checkout run `openvr games` and `openvr link GAME_ID` for an existing game. In noninteractive mode the first deployment requires a link or `--new`. Pass `--account HANDLE` to check the account.

Run `openvr limits` before each deployment. A build can contain up to 25,000 files, 1 GiB per file, 4 GiB zipped and 5 GiB unpacked. A game can have up to 12 releases using 12 GiB. Each creator has 12 GiB total across all games they own. Browser ZIP uploads count both the privately retained original ZIP and the playable files. To store only playable files, select a folder or use the CLI. Each uploader can transfer up to 16 GiB per day.

After an interruption, inspect `openvr status` and retry the same build against the same game ID. Use `--no-build` and omit `--new` on the retry. In the browser, choose the same folder or ZIP. OpenVR skips verified parts. Use `openvr discard DEPLOYMENT_ID` only to abandon an unfinished upload. For a failed review, fix the findings and upload a corrected release.

Deploy-only sessions cannot publish. Publish in the dashboard or explicitly authorize a full terminal with `openvr login --scope full`. Confirm the account, release ID, details and visibility before each action. The commands below are independent examples.

~~~sh
openvr releases
openvr details
openvr jams
openvr publish RELEASE_ID --visibility unlisted
openvr deploy . --minor --update-title "New track" --notes "Adds a nighttime circuit"
openvr status --watch
openvr publish NEW_RELEASE_ID --visibility public
openvr rollback PREVIOUS_RELEASE_ID --visibility public
~~~

An unlisted link works for anyone who has it. Public games appear in discovery. Private previews require authorization. The previous release remains playable while a new one is under review. Every release needs explicit publication. Confirm details and visibility before publishing. Metadata edited on the website takes precedence. Supply individual flags or explicitly choose `--overwrite-metadata` on details or publish to apply local changes. Use `openvr pull --metadata` to update local details without changing build settings.

Agents must ask separately before sign-in, every deployment (including retries) and every publication. Use `--json` on each command. The CLI writes one result to stdout and progress to stderr. Errors include a code, message and suggested fix, and exit nonzero. After sign-in approval, run `openvr login --scope deploy --json`. Give the creator the verification URL, code and expiry. Let them approve access in the browser and run `openvr login --poll --wait --json` in the same environment. Use `--yes` only for an explicitly approved operation. Publication also needs `--confirm-details`.

## Local development

Run `npm ci` in this directory, then `node openvr.mjs help`. `npm pack ./cli` from the repository root creates the package. A self-hosted server can set OPENVR_ORIGIN to HTTPS or a loopback HTTP address. Its credentials are separated from production and it uses OPENVR_CUSTOM_TOKEN. The default local profile is per-server under ~/.config/openvr. Override the base with OPENVR_CONFIG_DIR. Session files are written with owner-only permissions.
