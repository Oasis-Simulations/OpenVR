# Build and deploy OpenVR

One checkout contains the reusable library, the browser application and the optional hosted services. Use Node.js 22.13 or newer and run `npm ci` at the repository root. No provider configuration is needed to develop or test locally.

| Command | Output | Purpose |
| --- | --- | --- |
| `npm run build` | `dist/openvr.js`, `dist/openvr-adapter.js`, modules, declarations and demo ZIP | Use the viewer or adapter directly |
| `npm pack` | A local `.tgz` | Install the viewer, adapter and converter in another app |
| `npm run build:ports` | `dist/openvr/public/ports/` and starter downloads | Build the sample games and test the CLI |
| `npm run build:local` | `dist/local/public/` | Run the static launcher without hosted services |
| `npm run build:library` | `dist/openvr/` | Deploy the launcher and its server functions together |

## Serve the static launcher

`npm run dev` builds the static launcher and serves it on loopback. For another machine or a Quest, serve **only** `dist/local/public/` at the root of a trusted HTTPS origin. Support JavaScript modules and serve `.mjs` as JavaScript. The local server sets the starter HTML to download and limits the worker to same-origin connections. Use the equivalent headers in [the hosting configuration](../library/vercel.json) on your server.

The page and its worker use local copies of the adapter, parser and Three.js. The build leaves out publishing, draft retrieval, AI requests and computer pairing. The public catalog still contains outbound links. Uploaded games are converted to downloads and never executed on the launcher origin.

## Host the services

Use a dedicated domain and project. The following command uses an example domain. Replace it with a lowercase hostname you control.

```sh
OPENVR_HOST=games.example.org npm run build:library
```

Deploy the generated **`dist/openvr/`** directory as a Vercel project. The only static directory in that deployment is `public/`. The API code and dependency manifests are its siblings. The root checkout and `dist/` as a whole are unsuitable deployment directories.

The default hostname for the hosted build is `openvr.dev`. The build pins your chosen host in the browser, API origin checks, agent prompts, pairing helper and wildcard routing. A request cannot change that setting. Download the helper from your own site for pairing. The standalone `npm run pair` command in the source checkout connects to the official service.

1. Configure the library domain and `*.play.games.example.org` on the same project. Each published game has its own origin. Keep account cookies off this domain. Test that game hosts never serve the library or another game's content.
2. Create your own private Blob store for [publishing](publishing.md). Set `BLOB_READ_WRITE_TOKEN` on server functions in the production environment only. Draft preparation also uses this key to hash network addresses. Published links and deletion keys belong to the deployment that issued them.
3. Keep functions in the same region. Pairing and [MCP drafts](mcp-hosting.md) use the regional runtime cache. The MCP endpoint is `https://games.example.org/mcp`.
4. Set `OPENVR_AI_DISABLED=1` to disable paid repair. To enable it, configure your own [AI Gateway credentials and budget](assist.md). Configure spending limits and firewall rules on your project. Application rate limits are best effort.

Keep all provider secrets, project links, user data, draft tokens and release keys outside Git. Only the public hostname is supplied to the browser build. Deploy from a clean checkout and never pass production credentials to builds of unreviewed changes.

## Verify a release

Run `npm test` and `npm run test:package`. Install Chromium with `npx playwright install chromium`, then run `npm run test:local`, `npm run test:library` and the browser and game suites in the [README](../README.md#build-and-verify). Inspect the generated files before deploying.

The [Quest checklist](architecture.md) covers controls, comfort, headset performance and service isolation. Commands with `--production` in this project target the official site. For another deployment use the checks in [publishing](publishing.md) and [MCP hosting](mcp-hosting.md) with your own domain.
