# Build or port a game with a coding agent

For local use, run `npm ci` and `npm run dev`. The static launcher includes the starter, file-based agent prompts and conversion. See [build modes](releasing.md) for the optional hosted services.

Any coding agent can prepare a game for OpenVR. It does not need this repository, an account or a hosted tool. The agent makes one HTML file or a finished ZIP, and a person reviews, converts and publishes it at [openvr.dev](https://openvr.dev/#port).

Only build original games, or port games you made or have permission to change.

## When automatic conversion stops

For a recognized compatibility issue, choose **Copy port prompt** on the error screen. Paste the instructions into your chosen agent and supply the source you want it to work on. Copying sends nothing and excludes filenames, code and raw diagnostics. If you have a source project rather than a finished web build, start directly with **Use an AI agent → Port a game you have**.

For a 2D game, the prompt asks the agent to preserve the simulation and add a spatial view. For another engine, it asks the agent to check what can be reused and explain any need for a rebuild. The resulting Three.js HTML or ZIP goes through the same converter as any other upload. See [porting principles](principles.md) for how to check the result.

## Without the hosted MCP server

1. Give the agent the build or port prompt from [openvr.dev](https://openvr.dev/#agent). The same text is in [llms.txt](https://openvr.dev/llms.txt) for agents that can open links. An agent working in this repository can read `prompts` in [agent-guide.js](../library/agent-guide.js).
2. Tell it the game idea, or attach the game's files.
3. Save the file it returns. If it prints code, save all of it as `game.html`.
4. Drop the file at [openvr.dev/#port](https://openvr.dev/#port). It is converted in your browser and stays there until you choose to publish.

[Play Lantern Keeper](https://openvr.dev/starter/) to try the starter on desktop or Quest. To change it, [download the HTML](https://openvr.dev/openvr-starter.html) and give it to your agent. Drop the result on OpenVR to supply the local copy of Three.js that the file needs.

## With the hosted MCP server

Add `https://openvr.dev/mcp` as a remote Streamable HTTP server in an agent that supports it. [The MCP guide](mcp.md) covers setup and limits.

| Tool | What it does |
| --- | --- |
| `openvr_starter` | Returns the starter game and both prompts. Sends nothing about your game. |
| `openvr_prepare_game` | Sends one HTML file, up to 64 KiB, to openvr.dev. Returns a link to a review draft that lasts 30 minutes. |

An agent should say that `openvr_prepare_game` uploads the code and wait for a yes. Anyone with the draft link can read the draft while it lasts. The tool does not run or publish the game. Open the link, review the VR settings, then choose **Convert to VR**. You can download a ZIP or confirm your rights and choose **Publish and play**.

Agents should not ask for passwords or keys, and should not assume these tools exist. If they are missing, follow the steps above.

## One HTML file or a ZIP

One HTML file suits a game that needs only Three.js. It can be up to 4 MiB when dropped on the site, with its scripts and styles inline and its images as data URLs or drawn in code.

Use a ZIP when a game has separate assets, several scripts, Three.js add-ons or other packages. ZIP the build output with `index.html` at the root. [What you can upload](importer.md#what-you-can-upload) has the details.

## What happens to a single file

`packHTML` in [single.mjs](../porter/single.mjs) turns the file into a ZIP that `convertGame` accepts. It reads the page as text and never runs it or downloads anything.

```js
import { packHTML } from '../porter/single.mjs'
import { convertGame } from '../porter/convert.mjs'

const zip = packHTML(html, threeZipBytes) // the bytes of /openvr-three.zip
const { bytes, report } = await convertGame(zip, { adapter })
```

- `three.module.min.js`, `three.core.min.js` and the MIT licence are added under `vendor/`. The package must hold those two files and `THREE-LICENSE.txt`.
- `import ... from 'three'` gets an import map before the first script. If the page has an import map, only its `three` entry is added or changed.
- An import of the standard Three.js build from unpkg, jsDelivr, esm.sh, Skypack or cdnjs uses the local copy when it has the same release or no version. Other releases stay remote, because changing the version can break a game. If any other Three.js address remains, such as an add-on, all of them stay as they were so the game never loads two copies.
- Everything else in the page is unchanged. The converter warns about scripts that still come from another site, and the MCP tool refuses them.

It throws `PortError` with a message for people and one of these codes:

| Code | Cause |
| --- | --- |
| `invalid-html` | Empty input, or a page with no script |
| `invalid-script` | A script does not parse, often because the agent's answer was cut off |
| `invalid-import-map` | The import map is not valid JSON |
| `missing-file` | The page needs files that are not in it. Use the original ZIP. |
| `too-large` | Over 4 MiB. Use the original ZIP. |
| `invalid-three` | The Three.js package is damaged or incomplete |

Missing files are found from tags, styles, imports and plain addresses passed to calls such as `loader.load('car.glb')`. An address built while the game runs cannot be checked.

## Tests

```sh
node --test test/single.test.mjs
node test/single-browser.mjs
```

The second plays the starter in Chromium with the network blocked, first with a mouse and then, after conversion, in an emulated Quest 3. It has not been checked on a physical headset.
