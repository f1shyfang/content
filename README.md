# Content

> **Keep the source, the decision and the draft in one place. Publish only what you approved.**
> An Electron editorial workspace for solo creators and small brands: sources, briefs, LinkedIn posts and X threads, review, exact delivery, and optional live AI chat over the same project. TypeScript across four checked process roots, React 19 in the Renderer, and a Main-owned workspace backed by device storage or a Supabase account.

[![Electron](https://img.shields.io/badge/Electron-45.3.2-FF5A29?style=flat-square)](https://releases.electronjs.org/)
[![React](https://img.shields.io/badge/React-19.3.1-blue?style=flat-square)](https://github.com/facebook/react/releases)
[![Node](https://img.shields.io/badge/Node-26.13.0-black?style=flat-square)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0.3-3178C6?style=flat-square)](https://github.com/microsoft/TypeScript/releases)
[![Tests](https://img.shields.io/badge/Tests-Passing-brightgreen?style=flat-square)](#testing)

---

## Demo & Visual Preview

<p align="center">
  <img src="docs/evidence/demo-first-session.gif" alt="Recording of the first session: adding a source, drafting a LinkedIn post and an X thread, reviewing, and copying the approved text" width="100%">
  <br>
  <sub><b>▶ One source becomes a reviewed LinkedIn post and an X thread; only the approved revisions can be copied or exported.</b></sub>
</p>

Recorded from a real device-workspace session: Playwright drives the production bundle through visible controls only, and the copied clipboard text was compared to the approved revisions. Synthetic content, no account, no live AI, no native export dialog. Provenance, assertions and limits: [docs/evidence/content-demo.json](docs/evidence/content-demo.json).

---

## The Vision

Useful material, editorial decisions, drafts and finished versions normally scatter across notes apps, chats and clipboards. Creators re-explain the same context and cannot tell which draft is the one they actually approved.

**Content** changes the paradigm:

1. **Connected, not collected:** normalized projects hold sources, immutable source/brief/piece revisions, reviews, approvals, publications, learning notes, requests and proposals, so a decision stays attached to the material it came from.
2. **Assisted, never required:** an optional chat uses the same stored project content — angle suggestions, assisted drafting, targeted revision, idea capture and selected-context conversion — and every essential workflow step remains reachable with chat closed.
3. **Explicit gates between states:** readiness is derived, approval binds one revision and its basis, and copy or export reads approved stored revisions rather than caller-supplied text. Editing, restoration, source or link changes cannot leave an older approval current.

---

## Architecture

```mermaid
flowchart TD
    subgraph Client ["Renderer root"]
        UI["React workspace UI<br/>projects, sources, pieces, review, chat"]
    end

    subgraph Bridge ["Preload root"]
        IPC["Generated, fixed-channel IPC surface"]
    end

    subgraph Core ["Main root"]
        OWNER["features/content/store.ts<br/>single workspace owner"]
        ACCT["features/content/account.ts<br/>OS-encrypted resume credential"]
        SVC["features/content/services.ts<br/>only network-capable file"]
        DEL["startup/delivery.ts<br/>clipboard + native Save dialog"]
    end

    subgraph Contracts ["Shared root (runtime-neutral)"]
        SCH["zod schemas, bounded wire contracts"]
    end

    subgraph External ["Outside the app"]
        SUPA["Supabase<br/>account storage, compare-and-set RPC"]
        OAI["OpenAI Responses endpoint"]
        FS["Atomic device store<br/>and exported files"]
    end

    UI -->|invoke| IPC
    IPC -->|typed command| OWNER
    IPC --> ACCT
    OWNER --> SVC
    OWNER --> DEL
    SCH -.->|type-only edges| UI
    SCH -.-> OWNER
    SVC -->|validated HTTPS, no redirects| SUPA
    SVC -->|bounded prompt| OAI
    OWNER -->|fixed resource handle| FS
    DEL -->|approved text only| FS
```

The four roots are Renderer, Preload, Main and Shared. Shared has runtime-neutral contracts only; edges into it are type-only where stated. Renderer holds no filesystem, credential or network handle, and no URL or channel-taking transport crosses the bridge.

---

## Setup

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

`setup:electron` explicitly installs the pinned native binary; verification never downloads it implicitly. For the configured checkout, `npm run dev:cloud` enables cloud accounts and live AI together. Sign in or create an account in the opening Account panel, and select **Remember this device** to restore your account and last project section after restart when protected OS storage is available. Both environment files stay outside Git; a fresh clone needs its own before that command can run. See [cloud setup](docs/content-cloud-setup.md), [session behavior and verification](docs/content-sessions.md) and the [WSL launch and keyring notes](docs/content-wsl-host.md).

Scaffold an additive feature with `npm run feature:create -- my-feature`. New features start with a typed status capability, empty ownership, UI and executable scenario. Generated files are checked byte-for-byte; run `npm run generate` intentionally after changing feature-local declarations, and let CI check staleness before building.

---

## Testing

```sh
npm run build
npm run test:verification-runtime
npm run test:scaffold
npm run test:e2e
npm run verify -- doctor --json
npm run verify -- feature scratchpad
npm run test:package
```

Build and verify production artifacts with a working non-root Linux display and Chromium sandbox. `doctor` exits 2 for unavailable prerequisites, 1 for failed checks, and 0 only when requested checks pass. Never add Chromium sandbox bypass flags. GUI CI uses Xvfb; the native hardened-package smoke additionally needs xdotool and ImageMagick `import`, and `DUNE_NATIVE_TOOLS` may point to a user-owned extracted distribution tool directory.

The production build is packaged under `out/content-linux-x64` with a `content` executable. Package tests make an inspector-enabled automation artifact and a separate fuse-hardened copy under `out/release-linux-x64`, compare identical app.asar payloads, inspect fuses and launch the hardened executable normally. Linux ASAR integrity validation, signing and macOS/Windows support are not claimed; test fixtures and source tooling are excluded from app.asar.

Synthetic verification reports, screenshots and traces are under `artifacts/`; concise retained evidence is under `docs/evidence/`. Do not infer complete acceptance from compilation or a window opening.

---

## Status and limits

All F01–F34 features are implemented. E03 Idea Backlog adds thought capture, manual organization, versioned source references, optional idea chat, and selected-context conversion into one linked project — see the [walkthrough and acceptance results](docs/content-ideas.md). Audit remediation is implemented and locally verified; the narrow AC12 normalization amendment was approved on 2026-11-15, and AC15 uses a single-human-maintainer workflow with local exception checks and no hosted review or merge-protection gate.

General-user email delivery remains deferred, the creator pilot has not run, and Windows and macOS verification remains outside the tested Linux scope. Mocked transport tests prove request/response behavior only, and sampled AI checks do not establish general factual reliability.

Read further: [release review and acceptance limits](docs/content-release.md), [authoritative architecture handoff](docs/electron-architecture-handoff.md), [implementation status](docs/implementation-status.md), [interfaces](docs/interfaces.md), [AC01–AC18](docs/acceptance.md), [remediation report](docs/remediation-report.md), [toolchain record](docs/toolchain.md).
