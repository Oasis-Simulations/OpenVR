# OpenVR CLI

Prepare and deploy a static web game to [OpenVR](https://openvr.dev). The openvr-dev package requires Node.js 22.13 or newer. Local preparation and testing work without an account.

**With a coding agent** you don’t need to type any of this. [Copy a prompt](https://openvr.dev/#agent) to build, convert or publish a game. Your agent runs the CLI, you approve a sign-in code, and it gives you the link.

The optional [hosted MCP server](https://openvr.dev/mcp) supplies the starter game and conversion tools over Streamable HTTP. It cannot sign in or publish. The CLI does both. The `openvr_prepare_game` tool sends the complete HTML to OpenVR. Anyone with the draft link can read the code for up to 30 minutes. Ask before sending it. Converting and downloading a ZIP creates no project or release.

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

The default access only uploads. To publish from this terminal too, use `--scope publish`. The browser and terminal have separate sessions. The approval page lists what the terminal can and can’t do. Verify your account, the requested scope and the matching code before choosing **Allow access**. An interactive login waits for your approval.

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

Read [the agent guide](https://openvr.dev/agents.md) and the packaged AGENTS.md with `openvr skills show`. Ask before installing or updating the CLI. Preview changes with `openvr setup --dry-run`. Interactive setup asks before writing any files. In a noninteractive session, use `openvr setup --yes` only after the creator approves the proposed changes. Skip optional skills with `openvr setup --no-skills` or select tools with `--agents claude,codex` on both the preview and install commands. The CLI writes one openvr/SKILL.md per selected directory. Modified skills require explicit replacement with `--force`. After a CLI update, setup also reports a skill from an earlier version this way. Check it for your own edits, then use `--force`.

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
  "genre": "Sports & Racing",
  "controls": "WASD or a gamepad",
  "players": "1",
  "link": "night-lights",
  "build": { "command": "npm run build", "output": "dist" }
}
~~~

`genre` picks the category that players browse. Choose Action, Shooter, Adventure, Puzzle, Simulation, Sports & Racing, Strategy, Sandbox, Training, Party & Casual or Other. Other text still works. OpenVR maps words it knows, such as Racing, and lists the rest under Other. An OpenVR admin can correct a category.

`link` is optional. It suggests the name in `https://NAME.openvr.dev/` the first time you publish and is ignored once the game has a link.

An already-built folder needs index.html at the root, all game assets and relative paths. Omit build settings from any openvr.json inside an exported folder or ZIP. The CLI reads metadata and excludes the manifest and local .openvr settings from the playable files. Check the export for private data and secrets before uploading.

The CLI runs build.command on deploy and when check or dev receive `--build`. Use `--no-build` to reuse finished output. Builds can change files, execute scripts or install dependencies, even with `deploy --dry-run`. Dependency installation by the CLI itself is disabled unless you request `--install`. `--no-install` cannot stop a build script from installing packages.

## Publishing and updates

New games start private. Local project links live in .openvr/project.json. On a fresh checkout run `openvr games` and `openvr link GAME_ID` for an existing game. In noninteractive mode the first deployment requires a link or `--new`. Pass `--account HANDLE` to check the account.

Run `openvr limits` before each deployment. A build can contain up to 25,000 files, 1 GiB per file, 4 GiB zipped and 5 GiB unpacked. A game can have up to 12 releases using 12 GiB. Each creator has 12 GiB total across all games they own. Browser ZIP uploads count both the privately retained original ZIP and the playable files. To store only playable files, select a folder or use the CLI. Each uploader can transfer up to 16 GiB per day.

After an interruption, inspect `openvr status` and retry the same build against the same game ID. Use `--no-build` and omit `--new` on the retry. In the browser, choose the same folder or ZIP. OpenVR skips verified parts. Use `openvr discard DEPLOYMENT_ID` only to abandon an unfinished upload. For a failed review, fix the findings and upload a corrected release.

| Scope | Can | Can’t |
| --- | --- | --- |
| `deploy` | Upload private builds | Publish, edit or delete games |
| `publish` | Upload and publish, choose who can play and the link, roll back, edit details and images | Delete games or releases, change who can edit a game, pull files, manage terminals and tokens |
| `full` | Everything above, deletion, team access and tokens | |

Publish in the dashboard or authorize a terminal with `openvr login --scope publish`. Confirm the account, release ID, details and visibility before each action. The commands below are independent examples.

~~~sh
openvr releases
openvr details
openvr jams
openvr publish RELEASE_ID --visibility public --link night-lights
openvr rename night-lights-gp
openvr deploy . --minor --update-title "New track" --notes "Adds a nighttime circuit"
openvr status --watch
openvr publish NEW_RELEASE_ID --visibility public
openvr rollback PREVIOUS_RELEASE_ID --visibility public
~~~

Every game has one permanent link, `https://NAME.openvr.dev/`, that always opens the latest published version. Without `--link`, OpenVR takes a free name from the title. The CLI shows the link before you confirm. If the name is taken or reserved, it suggests another. After `rename` the old link leads to the new one, but progress that players saved in their browser stays at the old address.

A `public` game can be played by anyone and appears on your profile. OpenVR may put it on the homepage. An `unlisted` game works for anyone with the link and is listed nowhere. A `private` game has no link, and its previews require authorization. Pass `--hide-name` to show players “Creator name hidden” and keep the game off your profile, or `--show-name` to undo it. An update keeps the current choice. The previous release remains playable while a new one is under review. Every release needs explicit publication. Confirm details and visibility before publishing. Metadata edited on the website takes precedence. Supply individual flags or explicitly choose `--overwrite-metadata` on details or publish to apply local changes. Use `openvr pull --metadata` to update local details without changing build settings.

A request to publish a game covers uploading and publishing that one game once, at the visibility you asked for. The agent still confirms the account and game once, and asks before deleting, replacing a different game or changing who can play a live game. Only you approve a sign-in code. Agents should use `--json` on each command. The CLI writes one result to stdout and progress to stderr. Errors include a code, message and suggested fix, and exit nonzero. To sign in, run `openvr login --scope publish --json`, or `--scope deploy` for a private upload only. Give the creator the verification URL, code and expiry. Let them approve access in the browser and run `openvr login --poll --wait --json` in the same environment. Use `--yes` only for something the creator asked for. Publication also needs `--confirm-details`.

## Local development

Run `npm ci` in this directory, then `node openvr.mjs help`. `npm pack ./cli` from the repository root creates the package. A self-hosted server can set OPENVR_ORIGIN to HTTPS or a loopback HTTP address. Its credentials are separated from production and it uses OPENVR_CUSTOM_TOKEN. The default local profile is per-server under ~/.config/openvr. Override the base with OPENVR_CONFIG_DIR. Session files are written with owner-only permissions.
