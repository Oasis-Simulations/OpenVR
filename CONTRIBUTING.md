# Contributing to OpenVR

Useful contributions include small games that reproduce conversion problems, better controller mappings, improvements to the viewer and tests on real headsets.

Start with the [game porting principles](docs/principles.md). For a new engine, show how the same action works in the original and the port. Include the camera, input mapping, limitations and a reproducible gameplay check. Keep engine-specific code out of the shared simulation and launcher.

1. Start with a minimal example you wrote or have permission to distribute. Remove keys, signed URLs, analytics and personal data. Keep large models and third-party game downloads out of Git.
2. Include the Three.js revision, camera type, desktop controls, expected behavior and what happened. For headset reports include device, browser version, how you entered VR and whether leaving and re-entering worked.
3. For a converter change, add a failing case to `test/importer.test.mjs` or `test/single.test.mjs`. Preserve the input ZIP and avoid executing imported code during detection. Use `npm test` to run the build and unit checks.
4. Use `npm run test:browser` for viewer changes and `npm run test:porter` for adapter and converter changes. Use `npm run test:ports` for the full set of converted games. Note which tests used a physical device.

To share a finished game with players, use [Port game](https://openvr.dev/#port). A pull request changes the project. Publishing a game gives you an unlisted link.

## Where changes belong

- Keep the viewer and adapter in `src/` and the file converter in `porter/`. They must work without the site or credentials.
- Put launcher changes in `library/`. Check both `npm run test:local` and `npm run test:library` when changing the interface. Keep server dependencies in `library/api/` and `library/server/`.
- Use the fixtures and in-memory stores in `test/` for hosted features. Avoid paid requests and production writes. Never add private game files, provider credentials, user uploads, draft links or deletion tokens to an issue or pull request.
- Use original or redistributable assets with attribution and license notices. Update the asset list in `scripts/build-library.mjs` when adding catalog artwork.

See the [build and deployment guide](docs/releasing.md) for package checks and deployment boundaries.
