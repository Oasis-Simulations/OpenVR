---
name: openvr
description: Prepare, validate, privately preview and publish an OpenVR web game with the openvr CLI. Use for OpenVR exports, deployments, review and release management.
---

Read [the platform guide](https://openvr.dev/agents.md) and the installed AGENTS.md with `openvr skills show --json`. If the CLI is missing, ask before installing `npm i -g https://openvr.dev/cli.tgz`. Preview skills with `openvr setup --dry-run`. Use `openvr setup --yes` only after approval or skip optional files with `openvr setup --no-skills`.

- For new games ask for the idea before building. If needed, offer three genres, loops, hooks and visual directions and wait for a choice.
- Inspect scripts before running them. Prepare a static export with root index.html and relative assets. Use `openvr check . --build --no-install` and `openvr dev .`. Ask before removing any asset. Stop after local testing and delivery for preparation-only requests.
- Anonymous MCP conversion is separate. Ask before sending HTML via `openvr_prepare_game`. Anyone with the draft link can read the code for up to 30 minutes. A draft creates no project or release.
- For creator uploads, check `openvr whoami --json`. Ask explicitly before sign-in and terminal authorization. Default to `openvr login --scope deploy --json`. Let the creator check the account and approve the matching code, then run `openvr login --poll --wait --json`. Never expose tokens.
- Verify the handle, game ID, current release and quotas with `openvr games` and `openvr limits`. Link existing games explicitly on fresh checkouts. Use `--new` only for approved new games.
- Ask separately before each deployment, retry and publication. Use `--yes` only after specific approval. Use `--account HANDLE` and `--no-build` to upload the tested export. Check `openvr status DEPLOYMENT_ID --watch --json` before retrying the same build.
- Report the deployment and release IDs, tracking and private preview links, review findings and remaining browser or headset checks. A passing review leaves the upload private.
- The creator can publish from the dashboard. CLI publication needs separately approved full access. Preserve website metadata and confirm the exact release, details and visibility before publishing. Anyone with an unlisted link can play. Verify the active release before reporting a live URL.
