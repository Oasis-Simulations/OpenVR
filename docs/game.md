# Play a browser game on Meta Quest 3

Open [openvr.dev](https://openvr.dev) in Quest Browser. Playing a public game requires no account or paired computer.

## Play a game

1. Choose **Play** with the game’s name. This goes straight to the game’s page.
2. Choose **Enter VR** there and approve headset access. In **Hands-On Practice**, select **Start here** to try the introductory lesson.
3. Leave VR using the headset controls. Use browser Back to return to OpenVR.

A browser lets only the page with the game start its VR session, so **Enter VR** is on that page. On a computer, **Play** opens the same page with mouse and keyboard controls. Games marked **Browser** have no headset mode.

## Browse games in VR

**Browse games in VR** opens a gallery around you. It is optional and never on the way to a game.

1. Point at a cover and pull the trigger or pinch to select it. The thumbstick and arrows turn to the next game. The selected game shows who made it.
2. Choose **Play**. A notice says that you choose **Enter VR** on the game’s page. The gallery then closes and that page opens.

Choose **Exit VR** to leave without opening a game. The gallery shows every game on the homepage in one ring.

## Find a game or its creator

The homepage groups games into rows once there are enough. **See all** and **All games** open the full list with search and [categories](publishers.md#categories). Choose the name at the top right of a cover to see that creator’s public games. OpenVR’s own games carry the OpenVR mark. “Creator name hidden” means the creator chose not to show their name.

To report a public game, open its details and choose **Report game**. No account is needed, and OpenVR doesn’t store who sent it.

## Port a game

Use a game you made or have permission to change. Drop a single Three.js HTML game or a ZIP of the finished web build anywhere on [openvr.dev](https://openvr.dev). A play page alone doesn't include the files for a standalone port.

If you want an agent to help, [copy a prompt](https://openvr.dev/#agent). An agent that can use your computer can also [publish the game for you](agents.md#let-your-agent-publish-for-you). You can bring a finished file back here, or use [the MCP server](mcp.md) to get a temporary review link. Only open drafts from people you trust.

1. On a computer or in Quest Browser, open [openvr.dev](https://openvr.dev) and choose **Port game**.
2. Choose an HTML file or ZIP, or paste a direct HTTPS link ending in `.html`, `.htm` or `.zip`. The host must allow cross-origin downloads (CORS) without credentials or redirects. Use a self-contained HTML page up to 4 MiB or a ZIP up to 100 MiB with its assets. If the host blocks downloads, choose the local file instead.
3. Choose **First person** if the camera is the player's eyes or **Third person** if it follows a character. If one unit in your game isn't a metre, set the scale under **Advanced**. Select **Convert to VR**.
4. Read any warnings. Then download the converted ZIP for your own HTTPS host, or choose **Publish** to host it on OpenVR.
5. Open the game in Quest Browser and choose **Enter VR**.

Converting a local file keeps it on your device. If you use MCP to prepare a draft, your agent sends the full HTML to OpenVR. Anyone with the draft link can read the code for up to 30 minutes.

**Publish** asks you to sign in and continues with the same game. You then choose who can play, the game’s link and whether to show your name. Anyone who can play can copy the game’s browser files. Games published earlier without an account still work. Their deletion keys are kept in the browser that published them, so clearing its data means you can no longer delete them yourself.

To stop at a private upload, choose **Add to a project**. Either way the [creator dashboard](publishers.md) uploads the converted ZIP only after you confirm your rights to it.

If the converter can't find the game's camera, AI can suggest which variables to use. It sends identifiers and code structure only after you agree. [How ports work](architecture.md) covers other fixes, supported games and hosting.

## Play a converted game

Open the converted game on its HTTPS host, then choose **Enter VR**. Use **Y** on the left controller to see the controls.

Controllers send the keyboard and mouse input the game already understands. These are the defaults, and a creator can change them.

| Touch Plus control | Desktop input |
| --- | --- |
| Left stick | W, A, S, D |
| Right stick | Turn and mouse wheel in first person, orbit the camera in third person |
| Right stick press | Recenter |
| Right / left trigger | Primary / secondary mouse button |
| Left / right grip | Left Shift / E |
| A / B | Space / C |
| X | R |
| Y | OpenVR menu |

In first person, the right controller aims and you can look around independently. The **Y** menu can pause, recenter, press common keys and page buttons, and exit VR. After you exit, the desktop view returns and you can enter again.

Scores and menus written in HTML don't appear in the headset unless the creator connects them. If a game seems to be waiting, open the **Y** menu and look for its buttons.

## Pair without USB

Pairing is an optional route for a compatible Three.js game when you have a link but not the files. Your computer opens the original page in a temporary Chromium browser and streams it to the headset for the whole session. You can look around and lean from the position of the player or the game's third-person camera.

1. Connect the Quest and a computer with graphics acceleration to the same network. Install [Node.js 22.13 or newer](https://nodejs.org/) on the computer.
2. On the computer, open [openvr.dev](https://openvr.dev) and choose **Port game** → **Use a computer instead** → [Download computer helper](https://openvr.dev/OpenVR-Helper.zip). Unzip the download. In the extracted folder, run `npm install` and then `npm start`. If you already have the repository, run `npm ci`, `npx playwright install chromium` and `npm run pair` in the checkout instead.
3. Keep the terminal open. The downloaded helper installs Chromium on first launch. The terminal displays an eight-digit code valid for five minutes.
4. In Quest Browser, choose **Port game** → **Use a computer instead** on [openvr.dev](https://openvr.dev). Paste a public HTTPS game link, enter the code and choose **Connect and play**.
5. Check the full URL in the terminal. Press Enter to approve or type `N` and press Enter to decline. Once connected, select **Enter VR** on Quest and allow the browser's XR prompt.

Start the helper again for a new game or an expired code.

## What the pairing service receives

Pairing requires no account. The service temporarily caches the code, pairing tokens, full game link and WebRTC connection details, which can include network addresses. Use public links only. Remove private query parameters or access tokens before submitting. Video, game audio, headset poses and controller input travel directly between the devices over WebRTC.

Only approve a request you made for a game you trust. The helper checks the initial link for public HTTPS on the standard port. Chromium handles subsequent navigation and requests. The game page can observe your inputs and relative headset pose and may have its own access requirements. Closing the game discards its temporary browser profile.

## Connect locally over USB

Use this option to skip the hosted pairing service. The devices still need a direct network connection for WebRTC.

1. With the same computer and network requirements as above, run `npm ci`, `npx playwright install chromium`, then `npm run play` in the repository. Keep the terminal open.
2. Follow [Meta's developer mode and USB setup](https://developers.meta.com/vr/documentation/android-apps/enable-developer-mode/). Use a data cable and allow USB debugging on the headset.
3. Forward headset port 5174 to computer port 5174 using either of these methods.
   - With [Android Platform Tools](https://developer.android.com/tools/releases/platform-tools) on your path, run `adb devices` and confirm the headset shows as a device. Run `adb reverse tcp:5174 tcp:5174` in a second terminal. [Meta's port forwarding guide](https://developers.meta.com/vr/documentation/web/browser-remote-debugging/?device=QUEST) covers multiple devices.
   - In desktop Chrome, open `chrome://inspect/#devices`. Enable USB device discovery and select **Port forwarding**. Map **5174** to **localhost:5174**, enable forwarding and keep Chrome open. See [Chrome's instructions](https://developer.chrome.com/docs/devtools/remote-debugging/local-server/).
4. Open **http://localhost:5174** in Quest Browser. Paste a public HTTPS game page. Choose **Open game**, then **Enter VR**. Allow the browser's XR prompt. You can also open the host URL on the computer for desktop input testing. Close that game before starting another on the headset.

Keep the local launcher on loopback. Do not expose it to the public internet.

## Play a paired game

These controls and limits apply to pairing and the USB route.

Point the right controller at a menu item and pull its trigger. The game starts in its ordinary menu view. When the game locks the pointer, the view opens into the world. When the game releases the pointer, the menu returns.

Press the right stick to switch manually for games without pointer lock or to inspect a flat interface. Changing views centers the new view where you're facing. The game's normal camera still sets the movement and aiming directions. Use the right stick to turn or aim while looking around independently. The dot in first-person play marks the camera's forward direction. It doesn't account for the game's weapon offsets or bullet physics.

| Touch Plus control | Desktop input |
| --- | --- |
| Left stick | W, A, S, D |
| Right stick | Relative mouse movement while locked, cursor otherwise |
| Right stick press | Switch between menus and stereo |
| Right / left trigger | Primary / secondary mouse button |
| Left / right grip | Left Shift / E |
| A / B | Space / C |
| X / Y | R / Escape |

Use **Y** to release the pointer and access paused menus. Exit VR through Quest's system controls. **Close game** disposes the temporary browser, including unsaved progress. Stop the launcher with Ctrl+C. Remove the USB mapping with `adb reverse --remove tcp:5174` if you used ADB.

## What works with pairing

The host observes Three.js renderer creation before the game loads, including in child frames. It looks for a large visible canvas and a perspective scene. The stereo pass uses separate camera copies and retains the original parent transforms, layers, near and far planes. The game runs its usual update loop once. Two render passes write adjacent views into the game's canvas or render target. A frame identifier in the outer margin lets the headset match the decoded pair to the original pose and compensate for subsequent head rotation. Translation requires a new frame from the computer.

If the headset cannot read the frame identifier, the current helper also confirms when it has rendered stereo. After several fresh video frames arrive, Quest can display the left and right views directly. Head movement still updates the game cameras, but rotation correction pauses until a readable identifier arrives. The computer reports six seconds of sustained headset rendering or a timeout. If Resume keeps returning to the menu, download the latest helper and reload the Quest page before pairing again.

- **Three.js WebGL and WebGPU** work with the tested perspective scenes. A game can use its own renderer, hide the Three.js observation hook, draw inside a worker, or use incompatible custom shaders, multiple cameras or postprocessing. If the launcher cannot identify a camera, it keeps the ordinary interactive page visible. Starting actual gameplay may be necessary for detection.
- **Menus and HUDs** drawn in HTML stay in menu view. Stereo hides that layer to keep one interface from stretching across both eyes. Use the right stick to check it. Rendering code with side effects, 2D overlays inside WebGL and screen-space effects may need game-specific adaptation.
- **Scale and input** assume one game unit per metre and desktop keyboard and mouse controls. A camera's original follow and collision behavior remains in force. Physical leaning is a visual offset, without additional collision detection. Motion-controlled weapons and room-scale physics require game-specific support.
- **Connection issues** can come from Wi-Fi client isolation, firewalls or a missing Chromium installation. For the local USB route, verify the debugging prompt and port forwarding. A LAN IP in place of localhost won't work. If stereo never arrives, return to menus and check whether the game has a compatible camera. Games requiring pop-ups or persistent sign-in may not work.

## Verification

For converted games, run `npm run test:porter` and follow the [headset checklist](architecture.md#verification).

For pairing, run `npm test` and then `npm run test:browser`. The browser tests use local scenes, a cross-origin frame, IWER's Quest 3 model and the real WebRTC transport. They measure depth disparity, lateral movement and rotation, check renderer restoration, and read the emulated eye buffers. WebGPU cases report a skip if no adapter is available.

On a physical Quest, verify both eyes separately, test head turns and lateral movement, and confirm controller input, pause, audio, exit and re-entry with the game you plan to use. The stream targets 1280 × 720 total at up to 60 frames per second. Each eye gets half the width. Actual latency, clarity, frame rate and comfort depend on the computer, network and headset.
