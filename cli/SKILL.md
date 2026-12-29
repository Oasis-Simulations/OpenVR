---
name: openvr
description: Prepare, validate, privately preview and publish an OpenVR web game with the openvr CLI. Use for OpenVR exports, uploads, publishing, updates and release management.
---

Read [the platform guide](https://openvr.dev/agents.md) and the installed AGENTS.md with `openvr skills show --json`. If the CLI is missing, install it with `npm i -g https://openvr.dev/cli.tgz`. Ask first unless the creator’s request covers it. Preview skills with `openvr setup --dry-run`. Use `openvr setup --yes` only after approval or skip optional files with `openvr setup --no-skills`.

- For new games ask for the idea before building. If needed, offer three genres, loops, hooks and visual directions and wait for a choice.
- Inspect scripts before running them. Prepare a static export with root index.html and relative assets. Use `openvr check . --build --no-install` and `openvr dev .`. Ask before removing any asset. Stop after local testing and delivery for preparation-only requests.
- The MCP server converts drafts and cannot publish. Use this CLI to publish. Ask before sending HTML via `openvr_prepare_game`. Anyone with the draft link can read the code for up to 30 minutes. A draft creates no project or release.
- A request to publish covers uploading and publishing that one game once. Don’t ask again for each step. Confirm the account, game, title, who can play and the creator’s rights once. Still ask before deleting, replacing a different game or changing who can play a live game.
- Check `openvr whoami --json`. For terminal authorization, use `openvr login --scope publish --json` to publish or `--scope deploy` for a private upload. Show the link and code. The creator checks the account and approves the matching code. Never approve it yourself. Then run `openvr login --poll --wait --json`. Never expose tokens.
- Verify the handle, game ID, current release and quotas with `openvr games` and `openvr limits`. Link existing games explicitly on fresh checkouts. Use `--new` only for approved new games.
- Use `--yes` only for what the creator asked for. Use `--account HANDLE` and `--no-build` to upload the tested export. Check `openvr status DEPLOYMENT_ID --watch --json` before retrying the same build.
- Report the deployment and release IDs, tracking and private preview links, review findings and remaining browser or headset checks. A passing review leaves the upload private.
- Set `genre` to Action, Shooter, Adventure, Puzzle, Simulation, Sports & Racing, Strategy, Sandbox, Training, Party & Casual or Other.
- Publish with `openvr publish RELEASE_ID --visibility public --link NAME --confirm-details --yes --json`. The choices are Public (`public`), Anyone with the link (`unlisted`) and Only me (`private`). A new game is Public unless the creator says otherwise. An update keeps its link and who can play. Preserve website metadata. Verify the active release, then give the creator the permanent `https://NAME.openvr.dev/` link.
