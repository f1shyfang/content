---
name: verify-content
description: Drive and verify the Content Electron desktop app through real UI controls with Playwright, isolated profiles, restart checks, and retained evidence. Use for Content project, source, writing, review, delivery, account, or assistance behavior changes.
---

# Verify Content

Read `AGENTS.md`, `docs/electron-architecture-handoff.md`, `docs/interfaces.md`, and the current `docs/implementation-status.md` before changing code. Preserve the five Dune rules, process roots including type-only edges, named IPC, sole writers, sandbox and CSP. Tooling orchestrates artifacts outside production roots. Never add a production diagnostic bridge, browser persistence, suppression or generated-code exemption.

Content's primary surface is the Electron editorial workspace at `#/content`. Scratchpad is a separate foundation feature; its real scenario is `npm run verify -- feature scratchpad`. The static browser recovery page in `web/recovery` is another surface, with separate browser checks. A browser-only run does not prove Electron behavior.

## Launch

Run all commands from the repository root. The documented tuple is Node 26.13.0, npm 12.2.2, Electron 45.3.2 and Playwright 1.65.1; `package-lock.json` remains the authority. Prepare a fresh checkout:

```sh
npm ci
npm run setup:electron
npm run generate:check
npm run build
```

The explicit setup installs the pinned Electron binary. The build generates, checks process boundaries/types, packages, and audits bundles. A failed build blocks runtime claims. Do not run simultaneous builds in this checkout: `.vite` and `out` are shared outputs. Do not repair stale generated output before recording the failing `generate:check`.

Launch, inspect, drive, restart, and tear down one isolated local instance with:

```sh
xvfb-run -a ./.agents/skills/verify-content/scripts/verify.mjs projects
```

On a working non-root desktop display, omit `xvfb-run -a`. Linux needs Xvfb/xauth or an accessible display, native Electron libraries, and a working Chromium sandbox. Missing prerequisites are UNAVAILABLE; do not bypass the sandbox. No TCP port, seed data, login, migration, keyring or API key is needed for this device-workspace journey. The app initializes an empty revision-0 workspace. Readiness requires the visible **Projects** heading and successful read-only workspace/account calls; merely obtaining a window is insufficient.

The helper uses `scripts/electron-harness.ts` and the excluded `tests/electron/foundation/main/bootstrap.cjs` entry to set a unique temporary profile before loading the unchanged production bundle. It deliberately removes cloud and OpenAI credentials from its own environment. It never loads `.env.local` or `artifacts/content-cloud.env`. It closes its application and removes its profile before returning.

For broader existing scenarios, keep the same offline environment:

```sh
env -u OPENAI_API_KEY -u CONTENT_SUPABASE_URL -u CONTENT_SUPABASE_ANON_KEY -u ELECTRON_RUN_AS_NODE xvfb-run -a node --import tsx tests/electron/features/content-ui.check.ts
```

Cover the additional local entry points, real native Save/cancel, and offline chat/retry with:

```sh
xvfb-run -a node --import tsx tests/electron/features/content-local.check.ts
```

That scenario needs `xdotool` and ImageMagick `import` on PATH. Alternatively set `DUNE_NATIVE_TOOLS` to a user-owned distribution extraction with `usr/bin/xdotool`, `usr/bin/import-im6.q16`, and their libraries/configuration, as supported by `scripts/package-test.ts`. It uses actual GTK Save dialogs, not substituted dialog results, waits beyond the IPC deadline, checks cancellation has no file/history effects, compares project and individual export bytes, and verifies durable return. Its `artifacts/content-local-paths-<uuid>/summary.json` points to the harness report and retains actions, ARIA snapshots, native command transcripts, screenshots, exports and the actual saved workspace. The temporary export directory and profile are removed; evidence remains. The test strips cloud/AI credentials itself. Do not run it against the shared development profile.

Native dialog discovery combines the owned Electron PID and exact title. The controller retains the verified window ID, rechecks ownership and keyboard focus before input, and captures only that window. Cleanup revalidates the retained ID. Five ownership regressions run with `npm test`; they cover foreign matches, changed ownership/title, and lost focus.

Human development uses `npm run dev`, `npm run dev:ai`, or `npm run dev:cloud` as documented in `docs/content-service-setup.md`. Development uses the shared `dune-development` profile and a Vite server; do not double-drive it or attach to the user's session. Cloud mode needs ignored configuration not present in a fresh checkout. It is unnecessary for this skill's local proof and must not be silently enabled.

## Doctor

One read-only inspection on a fresh, owned instance:

```sh
xvfb-run -a ./.agents/skills/verify-content/scripts/verify.mjs doctor
```

This checks the live PID, exact owned userData, pinned Electron, production document URL, sandbox/context isolation/web security, disabled Node features, nonpersistent session, and usable revision-0 device workspace. It writes `doctor.json` and closes the instance. The same inspection runs inside `projects` before UI actions and after restart. Use it whenever launch looks wrong; to inspect a continuing custom scenario, reuse that inspection inside its `runElectronSequence` callback, not a second unrelated app. Startup/teardown may create Electron profile bookkeeping; the inspection makes no product mutations.

`npm run verify -- doctor --json` is the existing **broader** diagnostic. It additionally checks static declarations, installed tooling, registration, protocol and security probes in another owned instance. It is not a read-only substitute for inspecting your current instance. Exit 0 means PASS, 1 FAIL, 2 UNAVAILABLE; retain the JSON paths printed by either doctor.

## Drive

Read [the feature index](features/README.md), then the mapped journeys relevant to the change. The executable `projects` helper covers both project-creation entry points, rename, archive/restore, search/reopen, on-disk state, full process restart and visible reopening. Other mapped recipes reuse the existing `content-ui.check.ts` scenario or an explicitly scoped `runElectronSequence` callback.

Use `page.getByRole`/`getByLabel` with exact names. Mounted hidden panels require `.filter({ visible: true })` or `.studio-layout:visible`; scope project section buttons to `navigation` named **Project sections** and sidebar buttons to `.content-sidebar`. The map gives concrete handles and expected outcomes. All mutations in a UI proof must use visible controls. Named bridge reads may observe state; bridge mutations in existing setup-heavy suites do not prove those setup journeys.

Use `sequence.restart()` for persistence: it closes the whole app, records clean exit, starts a new PID with the same owned profile and updates `sequence.page`. Rebind page references after restart. Reloading the Renderer does not prove durability. An IPC timeout means unknown outcome: read to reconcile, never automatically replay a mutation.

## Evidence

The helper prints an absolute `output` directory at `artifacts/verify-content-<mode>-<uuid>/` with `summary.json`, read-only doctor evidence, before/saved/reopened screenshots and ARIA snapshots, timestamped `actions.json`, and a byte copy of the real Main-written `workspace.json`. `evidence.json` points to the harness report under another unique `artifacts/verify-content-…/` directory. That report retains commit, lock/build hashes, runtime versions, PIDs, every process exit, console/Renderer errors, stdout/stderr, screenshots and per-phase Playwright traces. Keep both directories together.

Proof requires the action and resulting visible state plus the relevant side effect: persisted JSON and fresh-process restoration, clipboard text, exact exported bytes, or remote records when in authorized cloud mode. Do not replace the path with internal setters, injected DOM, test-only endpoints, or writing the store file yourself. The trace captures actions, not just the final screen. Evidence must contain only synthetic material; never dump environment variables, tokens, passwords or live private work.

Mocks belong only at an existing production external boundary, and must be disclosed. Existing account/session suites intercept the provider; export suites substitute native Save selection and sometimes faults. They test the app's continuation, not real email delivery, OS dialog interaction or provider availability. The `projects` proof uses no provider mock or native-dialog substitution. This is not a dry-run: it really writes its isolated workspace. It makes no claim about other files or host network traffic. For a new dry-run path, observe skipped filesystem/network/ref/browser effects rather than trusting its label.

Report each mapped entry point as PASS, FAIL or UNAVAILABLE. Unexecuted paths are explicitly unverified. Missing journey data is a failed precondition, not a reason to remove assertions. One executed feature proves this skill's recipe, not the full map or release acceptance. Hardened-release evidence requires the separate `npm run test:package`; Playwright drives an inspector-enabled artifact.

## Cleanup

Normal completion and caught scenario failures use the existing harness `finally` cleanup: stop tracing, close the exact Electron application it launched, wait for exit, retain report/trace/screenshots, and remove only its unique `dune-verification-*` temporary profile. The helper then confirms the profile is absent and its named proof files still exist. Never remove `artifacts/` as cleanup.

Let a failed run return and finish cleanup before retrying. If externally interrupted, inspect its report's phase PID/profile and confirm that PID still belongs to this run before terminating it; wait for exit, then remove only that exact scratch profile. Never kill by process name or delete a glob of profiles. Refuse to touch an instance whose ownership cannot be established. Each runtime gets its own profile/evidence and `xvfb-run -a` display, so runtimes can coexist after one completed build. Cloud accounts, keyrings and the system clipboard are additional shared resources; their journeys require separate isolation.

## Helpers

`scripts/verify.mjs` is executable. Its two invocations are `./.agents/skills/verify-content/scripts/verify.mjs doctor` and `./.agents/skills/verify-content/scripts/verify.mjs projects`, optionally prefixed by `xvfb-run -a`. `--help` prints usage without launching. It uses installed pinned dependencies and adds no package or production API. Evidence remains under the repository's ignored `artifacts/`; copy selected synthetic proof into a uniquely named `docs/evidence/` folder when durable review evidence is required.

Use `$pstack-maintain-verification-skill` to update the map when app behavior changes.
