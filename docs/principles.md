# Build and port games for VR

OpenVR's goal is to let anyone start with an idea or a game they have permission to adapt and finish with a playable VR experience. Keep that goal independent of the first supported renderer. Today the [automatic importer](importer.md) handles compatible Three.js web builds. Supporting another engine takes an adapter, work on the game's source, or both.

## Start with one complete action

For a new game, describe what the player does and what changes when it works. For a port, play the original first. Record a short sequence that includes the first action, a consequence, a failure and a restart. Use it as a test throughout the port.

For example, if the player throws an object at a target, the original game should decide when the object hits and how many points it earns. A mouse click, a controller trigger and a hand gesture can all request that throw. The VR view should show the same result.

## Choose a path that preserves the game

| Starting point | Approach | What works today |
| --- | --- | --- |
| An idea | Write a playable game with clear rules, feedback and a restart. Keep input and drawing separate from the simulation. | Use the [starter and agent prompts](agents.md), then drop the resulting HTML or ZIP into OpenVR. |
| A 3D web game | Reuse the world, renderer, controls and camera wherever possible. | A compatible Three.js build can be [converted](importer.md) or use the [adapter](adapter.md) directly. |
| A 2D game | Preserve the playfield, collision coordinates and timing. Give tiles, characters and scenery distinct depths. Try a tabletop or side view that keeps important objects visible. | Adapt the source to Three.js with a coding agent or by hand. Automatic Canvas and Phaser conversion is not in this release. |
| Another engine | Inspect the source and export options. Reuse game logic, assets and saves. Choose an engine adapter when it can keep more of the original intact. | The importer can identify several engines. A compiled executable or a link alone is insufficient. |
| An existing interface or video | Put the live controls or picture on a surface in space. | The [viewer](porting.md) provides a panel. Describe it as a panel so players know what to expect. |

Keep the original files intact and return a separate playable build. Describe any changes to rules, content, controls, viewpoint and device requirements. If a faithful port requires an engine change or a substantial rebuild, agree on its scope first.

## Keep the player's point of view

- **First person.** Use the character's eye position and let the player look around. Apply tracked head movement once. Check world scale with a familiar object.
- **Third person.** Keep the original character, framing and sight lines. A chase camera and a fixed view of a board need different movement. Avoid forced head motion.
- **2D to 3D.** Depth should help players judge the game. Test whether moving their head hides a hazard, shifts an aiming target or makes a valid move look impossible.
- **Room play.** A game that uses walls, floors or furniture should take a simple room description as input. Test different layouts and missing scans. Keep physical movement optional and room data private.

## Share one simulation across views

Use one game state and one simulation clock. Render both eyes from the same update. Map controller, desktop and optional hand input to the same actions. Clear held inputs when tracking stops. Entering, pausing or leaving VR should preserve progress. Restart only on purpose.

Expose goals, menus, feedback and scores inside the scene. A player should be able to finish the whole loop without removing the headset. When feasible, drive the same actions with a scripted player so a change in rendering can be checked against the original rules. For shared games, test that players agree on outcomes after joining or reconnecting.

## Make a port useful outside the platform

Keep creation and conversion available locally without credentials or a paid model. Separate the downloadable game from optional publishing, AI assistance and multiplayer services. Treat imports and generated drafts as untrusted data. Never run them on the launcher origin. Obtain consent before sending game material to a service.

For a new adapter, include an original or licensed example, record the supported features and give unsupported inputs a specific next step. Verify the original sequence on desktop, both eyes, controller-only play, exit and re-entry. Report emulation and [physical headset checks](architecture.md) separately. A successful conversion alone says nothing about comfort or whether a player can win.
