---
name: openvr
description: Prepare, validate, privately preview and publish an OpenVR web game with the openvr CLI. Use for OpenVR exports, deployments, review and release management.
---

Read the installed guide with `openvr skills show --json` and [the platform agent guide](https://openvr.dev/agents.md). Follow both. If unavailable, ask before installing `npm i -g https://openvr.dev/cli.tgz`.

- For new games ask for the idea before building. If needed, offer three genres, loops, hooks and visual directions and wait for a choice.
- Inspect build scripts. Builds can execute arbitrary code and write files. Prepare a static export with root index.html and relative assets. Use `openvr check . --build --no-install` and `openvr dev .`. Ask before removing any asset.
- Ask the creator before terminal authorization. Use `openvr login --json`, let them approve the matching code, then run `openvr login --poll --wait --json`. Never expose tokens.
- Check `openvr whoami`, `openvr games` and `openvr limits`. Confirm account, game ID, current release and quotas. Link an existing game explicitly on fresh checkouts.
- Ask separately before each deployment and publication. Use `--yes` only after specific approval. Uploads stay private and never replace live releases automatically. Use deploy-only access where possible.
- Check server processing and review with `openvr status --watch --json`. Resolve findings. Preserve website metadata. Confirm details and visibility before publishing. Unlisted links work for anyone who has them.
- Report the deployment and release IDs, tracking and private preview links, review result, and verified published URL when available. Never call an upload published.
