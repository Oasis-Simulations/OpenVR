# AI repair

This guide uses the official hosted domain. For a self-hosted build, [set your own hostname](releasing.md#host-the-services) and substitute it throughout. Commands marked `--production` target openvr.dev.

To convert a game, OpenVR has to know which variables hold its Three.js renderer, scene and main camera. When automatic conversion can't tell, the visitor can ask AI to pick them. It is optional, and nothing is sent until they agree.

AI repair only chooses among variables that already exist in the game. It doesn't write, change or run code. The converter applies the choice and can still reject it.

## Use it

```js
import { suggestBindings } from '../porter/ai.mjs'

// After automatic conversion fails and the visitor agrees:
const bindings = await suggestBindings(zipBytes)
// { file: 'js/main.js', renderer: 'renderer', scene: 'scene', camera: 'camera' }
```

It returns exactly these four values or throws an `Error` with a message you can show. `file` is a script or page in the game, relative to its root. The others are plain variable names, all usable from one place in that file.

Ask first. A suitable message is: "Send the names of this game's likely renderer, scene and camera variables, and the files they're in, to Claude through Vercel AI Gateway? Your code and assets stay on this device."

## What is sent

The browser reads the scripts locally and builds a description of at most 32 KB:

| Sent | Limit |
| --- | --- |
| Paths of scripts and pages with candidates | 8 |
| Candidate variable names | 64 |
| Class each one was made from, if it is a known Three.js class | Fixed list |
| Three.js properties used on it, such as `fov` | 10 each, from a fixed list |
| How code blocks nest, by kind only | 96 |
| Calls that connect candidates, such as `renderer.render(scene, camera)` | 32 |

Source text, strings, comments, asset contents, other class names and the game's title are never included. Variable names and paths do come from the game, so someone with confidential names should skip AI repair.

`/api/assist` rebuilds this description field by field and rejects anything extra. It then sends it to Claude Opus 5.6 through Vercel AI Gateway. OpenVR doesn't store it. Anthropic requires 30-day retention for this model unless an organization qualifies for zero retention, and the Gateway lists no zero-retention provider for it. Vercel's cache holds the visitor's IP address, as part of a hashed key, for up to 25 hours to enforce the daily limit.

## What comes back

The model can only answer with three candidate numbers, or -1 when it isn't sure. The server turns the numbers into names after checking that:

- all three are different candidates from the submitted game
- one place in one file can see all three, allowing for shadowed names
- none is known to be something else, such as a scene offered as a camera

The browser repeats these checks against its own copy. Model text is never returned, so the endpoint can't serve as a general chat or code generator.

## Set up

In the Vercel project:

1. Turn on OIDC tokens in **Security** settings. The function sends the `x-vercel-oidc-token` of each request to AI Gateway, so no key is needed.
2. Add AI Gateway credits and **set a project budget**. See below.
3. Bundle `library/api/assist.mjs` with esbuild for Node as ESM, keeping `@vercel/functions` external. It shares `porter/ai-schema.mjs` with the browser.
4. Give `api/assist.mjs` a `maxDuration` of at least 100 seconds. A repair can take up to 90.
5. Keep functions in one region. Limits are stored in that region's Runtime Cache.

| Variable | Use |
| --- | --- |
| `OPENVR_AI_DISABLED=1` | Turns AI repair off before any other work. Redeploy to apply it. |
| `AI_GATEWAY_API_KEY` | Optional. Used instead of the OIDC token. |

The endpoint works only on `https://openvr.dev`. Previews and local servers get an error, so they can't spend credits.

## Control spending

- Each IP address gets 5 attempts per UTC day. An IPv6 /64 network counts as one address.
- The whole site gets 25 attempts per UTC day. Change `quota` in `library/api/assist.mjs`.
- Failed attempts count, because a failed call can still cost money. Requests rejected as invalid don't.
- One attempt makes one request with at most 8,000 output tokens, thinking included. There are no retries, other models or other providers.
- At December 2026 list prices ($4 in and $20 out per million tokens), an attempt costs at most about $0.25. A full day costs at most about $6.

Runtime Cache can't count atomically and hides its own errors, so each attempt claims a numbered slot and reads it back before calling the model. If the cache is missing or the claim can't be confirmed, no call is made. This is still a best-effort limit. Vercel can evict cache entries early, and a slow race can let an extra request through.

A Gateway budget is the enforced limit:

```sh
vercel ai-gateway budgets set project <project> --amount 50 --refresh-period monthly
```

A project budget covers OIDC requests. It doesn't cover an API key unless that key is scoped to the project, so give a separate key its own budget. The request that crosses a budget can still finish.

There is no sign-in, and a script can fake the headers a browser sends. Someone determined could use up the day's attempts, but the damage stops there: they'd get only variable names they supplied.

## Limits

- The renderer, scene and camera must each be a plain variable. Games that only use `this.camera` or `game.scene` aren't supported.
- All three must be usable in one file. Separate classic scripts are matched by name when one of them makes the render call.
- Only `.js`, `.mjs`, `.cjs` and HTML files are read. Paths with unusual characters are skipped, as are script files over 8 MB and separate copies of Three.js.
- A bundle can reuse one short name in several places. The result has a name and a file but no position, so the converter must confirm which variable it means.
- AI can choose a minimap or menu camera. Preview the converted game before publishing it.

## Test

```sh
node --test test/assist.test.mjs
```

The tests use a fake cache and model. They cover a full repair, refusals, malicious and oversized input, limits, hidden cache failures and provider errors. They never contact a paid service.

A live check still needs a deployment. Run one repair on openvr.dev, then confirm in AI Gateway that a single Claude Opus 5.6 request was made. If every attempt says AI repair is busy, the cache isn't returning claims quickly enough.
