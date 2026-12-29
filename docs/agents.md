# Build or port a game with a coding agent

For local use, run `npm ci` and `npm run dev`. The static launcher includes an empty Three.js template, file-based agent prompts and conversion. See [build modes](releasing.md) for the optional hosted services.

## Let your agent publish for you

An agent that can run commands on your computer can build the game, test it, publish it on OpenVR and give you the link. Copy the prompt for what you want from [openvr.dev/#agent](https://openvr.dev/#agent). You don’t need to know the command line.

| Goal | What the agent does |
| --- | --- |
| Build a new game and publish it | Asks for your idea, builds the game, adds VR and publishes it |
| Publish a game I already have | Tests a finished browser game and publishes it |
| Turn a Three.js game into VR | Adds the headset view and controllers, then publishes it |
| Upload privately | Stops at a private preview that only you and your editors can open |

The same prompts appear on **Upload**, in an empty **Your games**, after publishing and on each game’s **Manage** page, where an update prompt names your account and game. They work before you sign in.

1. The agent installs the free [OpenVR CLI](../cli/README.md). The CLI signs in, uploads and publishes.
2. It shows you a sign-in link and a code. Check the code and your account in the browser and choose **Allow access**. This [`publish` access](publishers.md#terminal-access) can’t delete games, change who can edit them or manage your account. The agent must never approve its own request.
3. It asks once to confirm the account, the game, its title and who can play, and that you have the rights to upload it.
4. It uploads, waits for the checks, publishes and gives you the [permanent link](publishers.md#links).

Your request covers uploading and publishing that one game once. The agent still asks before it deletes anything, replaces a different game or changes who can play a live game.

An agent in a chat app can’t run commands. Have it write the game as an HTML file or ZIP, then convert and publish it yourself. The rest of this guide covers that route. Neither needs a ChatGPT login.

Only build original games, or port games you made or have permission to change.

## When automatic conversion stops

For a recognized compatibility issue, choose **Copy port prompt** on the error screen. Paste the instructions into your chosen agent and supply the source you want it to work on. Copying sends nothing and excludes filenames, code and raw diagnostics. If you have a source project rather than a finished web build, start with **Port a game you have** on [the agent page](https://openvr.dev/#agent).

For a 2D game, the prompt asks the agent to preserve the simulation and add a spatial view. For another engine, it asks the agent to check what can be reused and explain any need for a rebuild. The resulting Three.js HTML or ZIP goes through the same converter as any other upload. See [porting principles](principles.md) for how to check the result.

## Without the hosted MCP server

1. Give the agent the build or port prompt from [openvr.dev](https://openvr.dev/#agent). The same text is in [llms.txt](https://openvr.dev/llms.txt) for agents that can open links. An agent working in this repository can read `prompts` in [agent-guide.js](../library/agent-guide.js).
2. Tell it the game idea, or attach the game's files.
3. Save the file it returns. If it prints code, save all of it as `game.html`.
4. Drop the file at [openvr.dev/#port](https://openvr.dev/#port). It is converted in your browser and stays there until you sign in and publish it.

To start with an empty scene, [download the starter template](https://openvr.dev/openvr-starter.html). It contains a grid, camera and render loop. Add your own game logic and controls. Drop the HTML into OpenVR to package Three.js and its import map.

## With the hosted MCP server

Add `https://openvr.dev/mcp` as a remote Streamable HTTP server in an agent that supports it. [The MCP guide](mcp.md) covers setup and limits.

| Tool | What it does |
| --- | --- |
| `openvr_starter` | Returns the empty template and the build, port and publish instructions. Sends nothing about your game. |
| `openvr_prepare_game` | Sends one HTML file, up to 64 KiB, to openvr.dev. Returns a link to a review draft that lasts 30 minutes. |

An agent should say that `openvr_prepare_game` uploads the code and wait for a yes. Anyone with the draft link can read the draft while it lasts. The MCP server cannot sign in or publish. To have the agent publish, let it use the CLI. The tool does not run the game. Open the link, review the VR settings, then choose **Convert to VR**. Choose **Download ZIP**, which needs no account, or **Publish**, which asks you to sign in and continues with the same game. The creator confirms their rights before uploading a build.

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

Common `PortError` codes are listed below.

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

The browser check renders the template in Chromium with outside requests blocked. It then converts the same HTML and enters and exits VR on an emulated Quest 3.
