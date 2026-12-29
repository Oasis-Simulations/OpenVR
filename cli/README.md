# OpenVR CLI

Deploy a static game to [OpenVR](https://openvr.dev). Anyone can check an export locally. Sign in only for account and hosting operations. The CLI uses Node.js 22.13 or newer and ships as the openvr-dev package.

~~~sh
npm i -g https://openvr.dev/cli.tgz
openvr setup --dry-run
openvr setup
openvr login
openvr whoami
openvr init .
openvr dev . --build
# Press Control+C after testing
openvr check . --build
openvr games
openvr limits
openvr deploy .
openvr status --watch
openvr open --preview
~~~

Run `openvr help` for all commands and [read the agent guide](https://openvr.dev/agents.md) before using an agent. A web login and terminal authorization are separate. Check the account and device code in your browser. Use `openvr login --scope deploy` for uploads without publication permission. `openvr logout` revokes the terminal. `openvr tokens create --name ci --scope deploy` returns a secret once. Keep it in a secret manager, inject as OPENVR_TOKEN and revoke with `openvr tokens revoke ID`. Never commit it.

## Agent setup

Setup previews the changes and asks first. Use `openvr setup --no-skills` to skip installing any instructions or select tools with `--agents claude,codex`. The CLI writes one openvr/SKILL.md in each selected skill directory. It leaves unrelated configuration alone. Modified skills require explicit replacement with `--force`.

| Tool | Personal skill directory |
| --- | --- |
| [Claude Code](https://code.claude.com/docs/en/skills) | ~/.claude/skills |
| [Codex](https://developers.openai.com/codex/skills) | ~/.agents/skills |
| [Cursor](https://cursor.com/docs/skills) | ~/.cursor/skills |
| [OpenCode](https://opencode.ai/docs/skills) | ~/.config/opencode/skills |

The optional OpenVR runtime SDK runs inside a game. Skills provide instructions to coding agents. Neither is required to upload a static export.

## Manifest and builds

Commit openvr.json alongside your source. Example for a project that builds to dist:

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

The same review code handles CLI and dashboard submissions. Run `openvr limits` to check quotas. Current export limits are 4 GiB zipped, 5 GiB unpacked, 25,000 files and 1 GiB per file. Interruptions can be resumed by deploying the same build. Inspect `openvr status` first. `openvr discard DEPLOYMENT_ID` abandons an incomplete upload. Fix review failures and upload a corrected release.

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

For agents use `--json` on each command. The CLI writes one result to stdout and progress to stderr. Errors include a code, message and suggested fix, and exit nonzero. Login returns a URL and code, then `login --poll --wait` completes authorization. Confirmed operations accept `--yes`. Publication also needs `--confirm-details`. Never pass these flags before obtaining the creator's approval.

## Local development

Run `npm ci` in this directory, then `node openvr.mjs help`. `npm pack ./cli` from the repository root creates the package. A self-hosted server can set OPENVR_ORIGIN to HTTPS or a loopback HTTP address. Its credentials are separated from production and it uses OPENVR_CUSTOM_TOKEN. The default local profile is per-server under ~/.config/openvr. Override the base with OPENVR_CONFIG_DIR. Session files are written with owner-only permissions.
