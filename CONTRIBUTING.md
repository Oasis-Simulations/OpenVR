# Contributing to OpenVR Toolkit

Useful contributions include small games that reproduce conversion problems, better controller mappings, improvements to the viewer and tests on real headsets.

1. Start with a minimal example you wrote or have permission to distribute. Remove keys, signed URLs, analytics and personal data. Keep large models and third-party game downloads out of Git.
2. Include the Three.js revision, camera type, desktop controls, expected behavior and what happened. For headset reports include device, browser version, how you entered VR and whether leaving and re-entering worked.
3. For a converter change, add a failing case to `test/importer.test.mjs` or `test/single.test.mjs`. Preserve the input ZIP and avoid executing imported code during detection. Use `npm test` to run the build and unit checks.
4. Use `npm run test:browser` for viewer changes and `npm run test:porter` for adapter and converter changes. Use `npm run test:ports` for the full set of converted games. Note which tests used a physical device.

To share a finished game with players, use [Port game](https://openvr.dev/#port). A contribution to the toolkit and a game listing are separate decisions.
