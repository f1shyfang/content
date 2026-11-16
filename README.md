# Content

An Electron editorial workspace with sources, briefs, LinkedIn posts, X threads, review, exact delivery and live AI assistance. Configured Supabase accounts store private work across sessions and devices. Main, Preload, Renderer and runtime-neutral contract roots are checked separately. Linux x64 is the initial verification target. See [the product release review](docs/content-release.md), [the authoritative architecture handoff](docs/electron-architecture-handoff.md), [implementation status](docs/implementation-status.md) and [toolchain record](docs/toolchain.md).

All F01–F34 features are implemented. General-user email delivery remains deferred, the creator pilot has not run, and Windows and macOS verification remains outside the tested Linux scope. See the [release acceptance limits](docs/content-release.md#milestone-exits).

E03 Idea Backlog adds thought capture, manual organization, versioned source references, optional idea chat, and selected-context conversion into one linked project. See the [walkthrough and acceptance results](docs/content-ideas.md). `npm run test:ideas` runs its focused Electron scenarios.

For the configured checkout, run `npm run dev:cloud` to enable cloud accounts and live AI together. Sign in or create an account in the opening Account panel. Select **Remember this device** to restore your account and last project section after restart when protected OS storage is available. See [session behavior and verification](docs/content-sessions.md). Both environment files stay outside Git. [Cloud setup](docs/content-cloud-setup.md) explains configuration, device-only startup and the verified default Supabase password-recovery flow. A fresh clone needs its own environment files before this command can run. The [combined cloud and live AI verification](docs/content-cloud-live.md) covers saving, approval, delivery and reopening the complete project.

On the configured WSL host, `~/.local/bin/content` launches the hardened packaged app with cloud, live AI and a protected keyring. This launcher is local to that host. See [WSL launch and keyring maintenance](docs/content-wsl-host.md).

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

The production build is packaged under `out/content-linux-x64` with a `content` executable. Package tests make an inspector-enabled automation artifact and a separate fuse-hardened copy under `out/release-linux-x64`, compare identical app.asar payloads, inspect fuses and launch the hardened executable normally. Linux ASAR integrity validation, signing and macOS/Windows support are not claimed. Test fixtures and source tooling are excluded from app.asar.

Synthetic verification reports, screenshots and traces are under `artifacts/`; concise retained evidence is under `docs/evidence/`. The acceptance report distinguishes executed checks from failures and unavailable controls. Do not infer complete acceptance from compilation or a window opening.
