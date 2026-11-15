# Dune Desktop

A local Electron scratchpad with separately checked Main, Preload, Renderer and runtime-neutral contract roots. Linux x64 is the initial verification target. See [the authoritative handoff](docs/electron-architecture-handoff.md), [implementation status](docs/implementation-status.md) and [toolchain record](docs/toolchain.md).

Audit remediation is implemented and locally verified. The user approved the narrow AC12 normalization amendment on 2026-11-15; its verification is recorded in [the approval evidence](docs/evidence/ac12-approval/commands.json). At the user’s request, AC15 now uses a single-human-maintainer workflow with local exception checks and no hosted review or merge-protection gate. Current acceptance is recorded in the linked status documents. See [the remediation report](docs/remediation-report.md) and [AC01–AC18](docs/acceptance.md).

Use Node 26.13.0 and npm 12.2.2:

```sh
npm ci
npm run setup:electron
npm run generate:check
npm run typecheck
npm run lint
npm run arch:check
npm run arch:test-negative
npm test
npm run dev
```

Build and verify production artifacts with a working non-root Linux display and Chromium sandbox:

```sh
npm run build
npm run test:verification-runtime
npm run test:scaffold
npm run test:e2e
npm run verify -- doctor --json
npm run verify -- feature scratchpad
npm run test:package
```

`setup:electron` explicitly installs the pinned native binary; verification never downloads it implicitly. `doctor` exits 2 for unavailable prerequisites, 1 for failed checks, and 0 only when requested checks pass. Never add Chromium sandbox bypass flags. GUI CI uses Xvfb. Native hardened-package smoke also requires xdotool and ImageMagick `import`; `DUNE_NATIVE_TOOLS` may point to a user-owned extracted distribution tool directory.

Scaffold an additive feature with `npm run feature:create -- my-feature`. `npm run verify -- features --json` reports static discovery and paths. New features start with a typed status capability, empty ownership, UI and executable scenario. Generated files are checked byte-for-byte; run `npm run generate` intentionally after changing feature-local declarations. CI checks staleness before building.

The production build is packaged under `out/dune-desktop-linux-x64`. Package tests make an inspector-enabled automation artifact and a separate fuse-hardened copy under `out/release-linux-x64`, compare identical app.asar payloads, inspect fuses and launch the hardened executable normally. Linux ASAR integrity validation, signing and macOS/Windows support are not claimed. Test fixtures and source tooling are excluded from app.asar.

Synthetic verification reports, screenshots and traces are under `artifacts/`; concise retained evidence is under `docs/evidence/`. The acceptance report distinguishes executed checks from failures and unavailable controls. Do not infer complete acceptance from compilation or a window opening.
