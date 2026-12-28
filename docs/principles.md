# How Oasis moved web apps into VR

Start with **one complete action**. In the CDU cooling cabinet, a user opens the alarms page, reads a fault and responds. The door touchscreen, enlarged display and desktop view all operate the same simulated unit. Prove that loop works before building the room.

These are findings from [Oasis Simulations’ VRMaxxing][upstream] and design choices for future ports. The linked code requires access to that repository. The timings and distances below come from those applications. Tune them for your content and users.

## Choose the smallest useful change

| What users need to do | Reuse | Add for VR |
| --- | --- | --- |
| Read a checklist or press a button | The live HTML component, stylesheet and handlers | A textured plane and a way to map hits back to the page |
| Watch a moving gauge or chart | The canvas drawing code and data | A texture update when the visible value changes |
| Inspect a 3D product | Its geometry, materials, part IDs and actions | Real scale, reachable viewpoints and simple interaction targets |
| Practice a physical movement | The rules and state transitions | A constrained gesture, feedback and a way to recover from a lost grip |

Mix these in one scene. [Night Watch][watch] uses HTML for its menu, [canvas instruments][instruments] for readings and [3D mechanisms][controls] for switches and wheels. That leaves the menu layout in CSS and puts the work of modeling movement into the controls that require it.

### Reproduce the launcher port

If you already have the built VRMaxxing site, run this from OpenVR after `npm ci`. Adjust the sibling path to your build.

```sh
npm start -- ../VRMaxxing/cdu-vr/dist main
```

Open the printed address, choose **Preview in 3D** and select **1350**. The ordinary launcher link should navigate to the CDU. This tests the launcher panel only. The destination already owns a native XR scene, so use its own **Enter VR** button there. The original files stay untouched.

This check exposed two details in the real cards. Their images use negative stacking order, so the snapshot must preserve CSS isolation and the gradient over each image. The headings depend on a condensed font. Embedding the site's own WOFF files keeps the labels from wrapping into the descriptions.

## Keep one app and separate its clocks

[The CDU integration][imports] imports the original model, simulation and touchscreen from a sibling project. For a portable build, put those dependencies behind package exports or a small adapter. Resolve one copy of the rendering and UI libraries. Keep private project paths out of a reusable starter.

- Route every input through the existing action API. Let the model accept or reject it. Read the resulting state before marking a task complete. For instance, [workshop tasks][tasks] can advance when an observed condition becomes true, even after the user releases the tool.
- Drive updates from the renderer’s active frame loop. Two competing desktop and headset loops can double-step or freeze a simulation. [The CDU driver][sim] accumulates elapsed time, steps at 30 Hz and caps a single catch-up at 250 ms. The scene reads the latest state each frame. React gets periodic snapshots about every 250 ms and immediate updates after actions.
- Decide what happens on interruption. Night Watch pauses on loss of session visibility. Keep the current attempt across view changes. Make restarting a separate command.

## Turn a web panel into a surface

1. Lay out the live panel at a known CSS size. Keep layout and snapshot styles identical. [The CDU app][app] renders an 800 × 480 CSS pixel panel into a 1000 × 600 texture. Reuse that texture at different physical sizes.
2. [The surface renderer][surface] observes DOM changes, serializes a self-contained SVG with `foreignObject`, draws it to a canvas and uploads the texture. Allow one decode at a time, discard stale results, and prioritize changes after input. Hide the plane until the first successful paint.
3. Convert a hit to local coordinates before mapping to CSS pixels. For a centered plane with local +Y up, use `u = x / width + 0.5` and `v = 0.5 - y / height`. Reject outside hits and clamp the far edges just below 1. Multiply by the CSS dimensions, independent of texture resolution.
4. Hit-test inside the panel, respect disabled controls and send one activation. A synthetic click cannot supply trusted browser activation. Request XR and unlock audio from a real user gesture. Test with the actual fonts, images and styles. Cross-origin frames, video, WebGL contents, scrolling, text entry and drag controls need dedicated handling.

## Design for reach, contact and release

[The CDU scene][scene] follows the moving door’s screen transform and offsets the clickable plane 2 mm from the glass. Its enlarged copy stays at the chosen station. Move the XR origin between stations, let tracking control the camera and keep desktop orbit controls separate. The [workshop][workshop] lets users raise or lower the bench, repeat a spoken step or follow captions. Switching between guidance and practice preserves progress. In passthrough, omit the virtual walls and background.

- **Buttons.** Pick on trigger-down or pinch start before aim drifts. Ignore desktop drags. Give the closest control priority so a tap cannot open the door behind the glass. Provide visible feedback.
- **Fingertips.** [The CDU hand code][hand] presses at 9 mm and releases beyond 16 mm. The [touch surface][surface] extends the contact region 65 mm behind the glass to catch fast pokes. It filters repeat taps within 8 mm for 240 ms while allowing a quick press on an adjacent key. Release when switching to the ray.
- **Tools.** Capture one pointer until release, cancellation or loss of tracking. Project movement onto the part’s axis. Night Watch chooses wrist roll or rim travel per grip to avoid double counting. Its cover requires a separate release before pressing the button underneath. [Workshop tools][tools] check contact at the working end, away from the hand.

## Spend frame time on the task

Load the [selected scene][launcher] on demand. Keep [interaction targets][targets] separate from visible geometry. [The CDU batcher][batch] combines compatible opaque meshes by material, retains originals for picking and updates only changed transforms. Transparent parts keep their draw order. Compare against unbatched rendering with the same view and actions.

[Data Hall 01][hall] assigns a standing pose and bounding box to each of 200 equipment previews. [Picking][picking] tests the boxes, and [a layout check][hallcheck] verifies that every destination is walkable. [The project reports][metrics] three static hall draws per eye. In Quest 3 emulation the complete front view of the closed CDU used 112 draws across both eyes with hands or 132 with controllers. These counts describe one view and input setup.

[Desktop resolution scaling][scaling] waits for three consecutive seconds below 48 FPS before reducing pixel density by up to 15%. This avoids reacting to brief stalls. Keep simulation time and headset resolution independent of this adjustment.

## Verify before shipping

1. **Model and desktop.** Test the same action sequence and final state. Check disabled controls, drag versus click, resizing, missing XR support and denied entry.
2. **Emulated headset.** [Exercise real input paths][xrtest] with controllers, hands alone, fast withdrawal, adjacent taps and a single hand. Verify that a moving or enlarged panel still addresses the same control. Exit and re-enter.
3. **Performance.** [Measure a busy scene][perf] after warmup. Record buffer dimensions, median and 95th percentile frame intervals, draw calls, triangles and graphics errors. At 72 Hz the whole frame has about 13.9 ms. Desktop measurements and a requested refresh rate cannot establish headset performance.
4. **Physical headset.** Use a trusted HTTPS address reachable from the device. Check seated and standing reach, readability, tracking loss, audio and sustained frame time. Confirm a user can finish the task without a desktop overlay.

[upstream]: https://github.com/Oasis-Simulations/VRMaxxing/tree/0246b30a032e592bb106be92408be55a07a12b25
[watch]: https://github.com/Oasis-Simulations/VRMaxxing/blob/0246b30a032e592bb106be92408be55a07a12b25/cdu-vr/src/watch/WatchApp.tsx
[instruments]: https://github.com/Oasis-Simulations/VRMaxxing/blob/0246b30a032e592bb106be92408be55a07a12b25/cdu-vr/src/watch/Console.tsx
[controls]: https://github.com/Oasis-Simulations/VRMaxxing/blob/0246b30a032e592bb106be92408be55a07a12b25/cdu-vr/src/watch/Manipulation.tsx
[imports]: https://github.com/Oasis-Simulations/VRMaxxing/blob/0246b30a032e592bb106be92408be55a07a12b25/cdu-vr/vite.config.ts
[tasks]: https://github.com/Oasis-Simulations/VRMaxxing/blob/0246b30a032e592bb106be92408be55a07a12b25/mechanical-vr/src/shop/store.ts
[sim]: https://github.com/Oasis-Simulations/VRMaxxing/blob/0246b30a032e592bb106be92408be55a07a12b25/cdu-vr/src/sim.ts
[app]: https://github.com/Oasis-Simulations/VRMaxxing/blob/0246b30a032e592bb106be92408be55a07a12b25/cdu-vr/src/App.tsx
[surface]: https://github.com/Oasis-Simulations/VRMaxxing/blob/0246b30a032e592bb106be92408be55a07a12b25/cdu-vr/src/surface.tsx
[scene]: https://github.com/Oasis-Simulations/VRMaxxing/blob/0246b30a032e592bb106be92408be55a07a12b25/cdu-vr/src/Scene.tsx
[hand]: https://github.com/Oasis-Simulations/VRMaxxing/blob/0246b30a032e592bb106be92408be55a07a12b25/cdu-vr/src/HandInput.tsx
[tools]: https://github.com/Oasis-Simulations/VRMaxxing/blob/0246b30a032e592bb106be92408be55a07a12b25/mechanical-vr/src/shop/motion.ts
[launcher]: https://github.com/Oasis-Simulations/VRMaxxing/blob/0246b30a032e592bb106be92408be55a07a12b25/cdu-vr/src/main.tsx
[targets]: https://github.com/Oasis-Simulations/VRMaxxing/blob/0246b30a032e592bb106be92408be55a07a12b25/cdu-vr/src/UnitTargets.tsx
[batch]: https://github.com/Oasis-Simulations/VRMaxxing/blob/0246b30a032e592bb106be92408be55a07a12b25/cdu-vr/src/batch.tsx
[xrtest]: https://github.com/Oasis-Simulations/VRMaxxing/blob/0246b30a032e592bb106be92408be55a07a12b25/cdu-vr/scripts/check-xr.mjs
[perf]: https://github.com/Oasis-Simulations/VRMaxxing/blob/0246b30a032e592bb106be92408be55a07a12b25/cdu-vr/scripts/check-performance.mjs
[workshop]: https://github.com/Oasis-Simulations/VRMaxxing/blob/0246b30a032e592bb106be92408be55a07a12b25/mechanical-vr/README.md
[hall]: https://github.com/Oasis-Simulations/VRMaxxing/blob/0246b30a032e592bb106be92408be55a07a12b25/cdu-vr/src/hall/layout.ts
[picking]: https://github.com/Oasis-Simulations/VRMaxxing/blob/0246b30a032e592bb106be92408be55a07a12b25/cdu-vr/src/hall/Targets.tsx
[hallcheck]: https://github.com/Oasis-Simulations/VRMaxxing/blob/0246b30a032e592bb106be92408be55a07a12b25/cdu-vr/scripts/check-hall.mjs
[metrics]: https://github.com/Oasis-Simulations/VRMaxxing/blob/0246b30a032e592bb106be92408be55a07a12b25/cdu-vr/README.md
[scaling]: https://github.com/Oasis-Simulations/VRMaxxing/blob/0246b30a032e592bb106be92408be55a07a12b25/cdu-vr/src/FrameRate.tsx
