// Prompts and a starter game for people who build with a coding agent.
// Plain strings, so a page, a server or a build script can use them.
import { categories } from '../cli/categories.mjs'

const rules = `Rules for a game that converts well
- Three.js with one WebGLRenderer, one Scene and one PerspectiveCamera, created once at the top level. Import it with: import * as THREE from 'three'
- Call renderer.render(scene, camera) once per frame, from renderer.setAnimationLoop. No postprocessing, orthographic camera, WebGPU or worker rendering.
- Do not write WebXR code. OpenVR adds Enter VR, the headset cameras and controller input.
- Keep game rules and state separate from rendering. Map desktop and headset inputs to the same actions. Advance the game once per frame, even with two eyes.
- In first person put the player at eye level inside the world. In third person keep the original framing and a stable view of the character or board. Use real depth. Label a flat panel as a viewer.
- One unit is one metre and the eyes are about 1.65 m up. Keep the horizon level and avoid camera shake or forced turns.
- Use keyboard and mouse events. Quest controllers send: left stick WASD, right trigger left mouse button, left trigger right mouse button, A Space, B KeyC, X KeyR, right grip KeyE, left grip ShiftLeft. In first person the right controller aims through mouse movement, so use pointer lock and movementX/movementY. In third person the right stick sends mouse movement.
- Players must be able to start, play and restart with only those inputs. No typing, hover or small click targets.
- HTML is invisible in the headset. Draw the score, goal, warnings and restart message inside the 3D scene, for example on a CanvasTexture sign. Make text large.
- Aim for a steady 72 frames per second in two views: few draw calls, shared geometry, no large shadows.
- Keep everything local. No CDN, remote fonts, trackers, sign-ins or keys. Make models, textures and sounds in code when you can.`

// Keep the same game requirements in both modes. Local projects only need a
// file, even when the user's agent has access to a hosted OpenVR server.
function makePrompts(host) {
  const local = host === null
  const deliver = local ? `Deliver
Give me a downloadable game file to drop into my local OpenVR window. For a single page, if you cannot attach files, print the complete HTML in one code block for me to save as game.html. Do not upload, publish or send the game to a remote service. Never ask for passwords or keys.
Tell me whether to choose First person or Third person, and the units per metre if it is not 1. Say what you tested and what still needs a headset check.` : `Deliver
1. If the game fits in one HTML file up to 64 KiB with no remote scripts and you have openvr_prepare_game, tell me it sends the game's code to ${host} and ask before you call it. If I agree, give me the returned link. Anyone with that link can read the code for up to 30 minutes. I will review, convert and decide whether to publish.
2. Otherwise give me a real downloadable file. If you cannot attach files, print the complete HTML in one code block and tell me to save it as game.html. I will drop it at https://${host}/#port
Tell me whether to choose First person or Third person there, and the units per metre if it is not 1. If I ask you to publish and you can run commands on my computer, follow https://${host}/agents.md. Never assume a tool, repository or account exists. Never ask for passwords or keys, and never upload or publish anything without my consent. Say plainly what you tested and what you did not. A headset check is still needed.`
  const starterHint = local
    ? 'Use the attached OpenVR starter HTML if I supplied it. Otherwise the rules below are enough.'
    : `Start from the openvr_starter tool if it is available, or from https://${host}/openvr-starter.html if you can open links. More detail is at https://${host}/llms.txt. If you can reach neither, the rules below are enough.`
  return {
    build: `Build me an original Three.js game that I can play on a Meta Quest through OpenVR.

If I have not described a game, ask me for the idea in one short question, then wait. Use original names, characters, art and sound. Do not copy an existing game's protected content.

${starterHint}

Make one complete HTML file with its script in <script type="module">. The bare import 'three' is correct: OpenVR supplies a local copy and the import map, so the file may not run alone from disk. Finish the game: a clear goal, a fun core action, rising difficulty, feedback for every action, an ending and a quick restart. No placeholders.

${rules}

${deliver}`,

    port: `Adapt my existing game for standalone Meta Quest through OpenVR.

If I have not attached the game, ask me for its files or finished web build, then wait. Confirm that I made it or have permission to change it. A link to a play page is not permission, and do not extract a game from someone else's site.

${local ? '' : `Read https://${host}/llms.txt if you can open links. `}Identify the engine, camera, rules and controls. Keep an untouched original. Only compatible Three.js builds convert automatically. Choose the smallest faithful change.

- For compatible Three.js, reuse the scene, renderer and camera. Keep the game's version unless an upgrade is necessary.
- For 2D games, reuse the simulation. Map sprites, tiles or canvas shapes to objects in a layered 3D scene. Keep collisions, timing, coordinates and the play area intact. Use a third-person view for a board or side view.
- For another engine, work from authorized source or an export. Reuse logic and assets in a Three.js web build where feasible. If a native plugin, missing source or a rewrite is needed, explain what's missing and ask before changing scope. A binary or screen recording alone cannot supply the game.

Preserve mechanics, levels, balance, art, saves, credits and licences. Compare the same play sequence on desktop and in VR, including scoring, losing and restarting where applicable. List changes and untested behavior. Never substitute a different game or claim a flat screen is an immersive port.

${rules}

Package
- A game that needs nothing but Three.js can be one HTML file.
- A game with assets, several scripts, add-ons or other dependencies must be a finished ZIP. Run its build, put index.html at the root, include every file it loads with relative paths, and leave out source maps, node_modules and secrets.${local ? '' : ` Drop that ZIP at https://${host}/#port. The openvr_prepare_game tool does not take ZIPs.`}

${deliver}`,
  }
}

export const hostedPrompts = host => makePrompts(host)
const currentHost = typeof __OPENVR_HOST__ === 'undefined' ? 'openvr.dev' : __OPENVR_HOST__
export const prompts = hostedPrompts(currentHost)
export const localPrompts = makePrompts(null)

export const installCommand = (host = currentHost) => 'npm i -g https://' + host + '/cli.tgz'
// The CLI uploads files as they are, so the agent adds VR itself.
const addVR = host => `Add VR with OpenVR’s adapter. Save https://${host}/openvr-adapter.js in the web build and load it with a plain <script> tag before the game’s code. After the game creates its renderer, scene and camera, call OpenVRAdapter.attachOpenVR({ renderer, scene, camera }). For a chase or overhead view add mode: 'third-person'. This adds the Enter VR button, the headset view and controller input. Ship a local copy of Three.js and check that Enter VR shows on the page.`

/**
 * One request that takes an agent from an idea or a local game to a public
 * link. The page, the dashboard, llms.txt and the MCP server all use it.
 * goal is new, existing, convert or update. handle and project come from a
 * signed-in creator. upload stops at a private preview.
 */
export function publishPrompt({ host = currentHost, goal = 'existing', upload = false, handle, project } = {}) {
  const login = 'openvr login --scope ' + (upload ? 'deploy' : 'publish') + ' --json'
  const end = upload ? 'upload it to OpenVR as a private preview' : 'publish it on OpenVR and give me its link'
  const update = goal === 'update'
  return [
    {
      new: `Build a new VR game with me, then ${end}. First ask for my game idea. If I have none, propose three genres with a core loop, hook and visual direction for each. Wait for my choice. Aim for smooth play on average laptops.`,
      existing: `Take the game in this folder and ${end}.`,
      convert: `Convert the Three.js game in this folder to VR, then ${end}. Keep the gameplay, art and controls, and keep an untouched copy of the original.`,
      update: `Take the game in this folder and ${upload ? 'upload it as a private preview of the next version of my OpenVR game' : 'publish it as the next version of my OpenVR game. Tell me when it’s live and give me its link'}.`,
    }[goal],
    ...(goal === 'new' ? [rules, addVR(host)] : goal === 'convert' ? [addVR(host)] : []),
    `This request covers installing or updating the OpenVR CLI and ${upload ? 'uploading' : 'uploading and publishing'} this one game once, so don’t ask again for those steps. Still ask before you delete anything, replace a different game or change who can play a game that is already live.`,
    `1. Run ${installCommand(host)} (Node.js 22.13 or newer). Read https://${host}/agents.md or run openvr skills show.` +
      (/^openvr\.dev$/.test(host) ? '' : ` Set OPENVR_ORIGIN=https://${host} for every openvr command.`),
    '2. Read the build scripts before you run them. Make a web build with index.html at the root, relative paths and no secrets or source files. Run openvr check, then play the game with openvr dev and fix what breaks.',
    `3. Run openvr whoami --json. If this terminal isn’t signed in${upload ? '' : ' or its scope is deploy'}, run ${login} and show me the link and the code. I check them in my browser and choose Allow access. Never approve it yourself. Then run openvr login --poll --wait --json.`,
    `4. Run openvr games and openvr limits. ${project ? `The game is ${project} on @${handle}. Link this folder with openvr link ${project} --account ${handle}.` : (handle ? `The account should be @${handle}. ` : '') + 'Link an existing game by its ID, or use --new for a new one. Never match a game by title.'} Tell me the account, the game, ${upload ? 'and its title' : 'its title and who can play'}, and ask me once to confirm them and that I have the rights to upload it.`,
    '5. Upload the build you tested with openvr deploy and --no-build, then wait for the checks with openvr status --watch. If they fail, fix the game and upload it again.',
    upload ? '6. Give me the title, the tracking link and the private preview link. Stop there and don’t publish.'
      : `6. Set the title, description, controls and genre. The genre is one of ${categories.join(', ')}. Add a cover made from a real screenshot of the game with openvr media. ${update ? 'The game keeps its link.' : `Suggest a short name for its link, https://NAME.${host}/, from the title.`} Show me the title, who can play, the link and the private preview link.`,
    ...(upload ? [] : [`7. Publish with openvr publish${update ? '' : ' and pass the name with --link NAME'}. ${update || project ? 'If the game is live, keep who can play as it is. Otherwise use Public' : 'Use Public for a new game'} unless I say otherwise. The choices are Public (--visibility public), Anyone with the link (unlisted) and Only me (private).`,
      '8. Check that the new release is live and give me its permanent link. Say what you tested and what still needs a headset.']),
  ].join('\n\n')
}

// Only fixed instructions go to the clipboard. A game's title, code, file paths
// and the converter's diagnostic text are all untrusted.
export function portHint({ code, engine }) {
  if (code === 'no-three') {
    if (['2D canvas', 'Phaser', 'PixiJS', 'p5.js', 'Construct'].includes(engine)) {
      return 'Keep the 2D gameplay and give the board, characters and scenery depth in a Three.js view.'
    }
    if (engine === 'Unity' || engine === 'Godot') {
      return 'Start from the editable project. Check which game rules and assets can carry over to a Three.js web build.'
    }
    return 'Check the original engine and adapt the rendering to Three.js while preserving gameplay.'
  }
  if (code === 'orthographic-camera') return 'Add a perspective view that keeps the original play area visible and leaves collision rules unchanged.'
  if (code === 'webgpu') return 'Check that the materials and effects work with a Three.js WebGLRenderer.'
  if (['worker-renderer', 'no-frame-loop', 'no-render-call', 'old-three', 'ambiguous'].includes(code)) {
    return 'Expose the main Three.js scene and camera in one page render loop. Preserve the timing of the game.'
  }
}

/** An empty project scaffold. Contains no game or publisher assets. */
export const starter = `<!doctype html>
<!--
MIT License

Copyright (c) 2026 Oasis Simulations

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
-->
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>OpenVR Starter</title>
<style>body{margin:0} canvas{display:block}</style>
</head>
<body>
<script type="module">
import * as THREE from 'three'
const renderer = new THREE.WebGLRenderer({ antialias: true })
document.body.appendChild(renderer.domElement)
const scene = new THREE.Scene()
scene.background = new THREE.Color(0x252b37)
const camera = new THREE.PerspectiveCamera(65, 1, .05, 100)
camera.position.set(0, 1.6, 3)
scene.add(new THREE.GridHelper(20, 20, 0x12a97f, 0x506078))
function resize() {
  renderer.setSize(innerWidth, innerHeight)
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
}
resize()
addEventListener('resize', resize)
renderer.setAnimationLoop(function frame(time) {
  // Add your own scene, controls and simulation here.
  renderer.render(scene, camera)
})
</script>
</body></html>`
