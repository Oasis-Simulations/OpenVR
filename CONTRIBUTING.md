# Contributing to OpenVR

OpenVR welcomes fixes to the converter, launcher, WebXR controls and publishing tools. To share a finished game, use [Port game](https://openvr.dev/#port) or the [creator dashboard](https://openvr.dev/#creator). Publishers manage their games separately from this repository.

## Reproduce the problem

1. Start with the [porting principles](docs/principles.md). Describe the original action, the expected result and what changed in VR. Include the engine, version, camera type and controls. For headset reports, include the device, browser version and what happened on exit and re-entry.
2. Add the smallest redistributable test fixture you can. Remove credentials, personal data, signed URLs and analytics. Keep creator projects, uploads, real draft links, account data and game archives out of Git and issues.
3. For converter changes, add a failing case in `test/importer.test.mjs` or `test/single.test.mjs`. Preserve the original input. Detection must work without executing imported code.
4. Run the [relevant checks](README.md#build-and-verify) and say which tests used real hardware.

## Where changes belong

- Keep the viewer and WebXR adapter in `src/` and conversion in `porter/`. Both must work locally without credentials. Run `npm run test:browser` for the viewer and `npm run test:porter` for conversion and adapter changes.
- Put launcher changes in [library](library/README.md). Check both `npm run test:local` and `npm run test:library`. Test the empty catalog, keyboard input and immersive picker.
- Keep hosted handlers in `library/api/` and shared server logic in `library/server/`. Use in-memory stores and isolated test accounts. Exercise signed-out behavior, owner and editor permissions, denied requests and cross-origin isolation. Avoid production writes and paid requests in tests.
- Use original or redistributable artwork with license notices. The runtime catalog supplies publisher covers and destinations. The static asset list is for the launcher itself.

See [architecture](docs/architecture.md), [publisher permissions](docs/publishers.md) and [release checks](docs/releasing.md).
