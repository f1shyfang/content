# Electron architecture review and replacement handoff

Status: architecture review complete; updated to require strict process-root separation, including type-only dependencies. Implementation and runtime verification not performed. This document supersedes the supplied implementation handoff. Only documentation is delivered by this review. AC12 and section 4.3 were subsequently amended with explicit user approval on 2026-11-15; see [approval and exact scope](ac12-amendment.md). AC15 and section 4.6 were subsequently amended at the user’s explicit request for a single-human-maintainer workflow; see [scope and authorization](hosted-protection.md).

## 1. Evidence, scope and architectural contract

Repository inspection found only `README.md` and repository/tool metadata: no application, package manifest, lockfile, existing entrypoints or tests. No applicable ancestor `AGENTS.md` was found. The supplied handoff is therefore a greenfield proposal, not evidence of working infrastructure.

Scope: a secure Electron foundation and one scratchpad reference feature. No updater, authentication, plugin system, general workflow engine, service container, remote content, cloud storage or database is required. “Agent-native” means predictable code navigation, isolated edits and executable checks; it does not require an AI runtime in the application.

The user supplied these five Dune rules; they are normative:

1. **The conventional path requires fewer decisions than a shortcut.** Make the correct approach the easiest to discover and implement.
2. **Forbidden dependencies fail mechanically.** Architecture violations must fail compilation, linting or CI—not just violate documentation.
3. **Every durable value has one obvious writer.** Each persistent state, cache, setting or resource has a single designated owner.
4. **New product work adds isolated files rather than branches in shared roots.** Features should be self-contained rather than modifying large shared files.
5. **Exceptions are narrow, explicit and reviewed as architecture changes.** Prevent one-off workarounds from becoming permanent architectural weaknesses.

Assumptions adopted for this foundation: a single local OS user; all application windows have the same scratchpad permissions; bounded text data; one Main process per application data directory; initial acceptance on Linux x64. Windows and macOS support may only be claimed after equivalent platform jobs pass. These are product scope choices, not Electron guarantees.

Threat model: a compromised Renderer must not gain arbitrary Node, filesystem, channel, shell or navigation authority. Main and build tooling are trusted. Static checks constrain accidental and opportunistic source-code shortcuts; they cannot sandbox malicious Main code, a malicious dependency, or a contributor allowed to replace CI. All UI features share one Renderer trust domain: named methods are not feature-level confidentiality boundaries. There is no authorization based on which React component made a call.

## 2. Ranked findings

P0 blocks implementation because it can invalidate the security or ownership model. P1 blocks accepting the foundation. P2 affects maintainability or confidence. Each verification below is required work, not an executed result.

| ID / severity | Failure mode in original | Correction | Verification |
|---|---|---|---|
| R01 / P0 | “Framework purity” forbids Platform imports into features, contradicting the earlier dependency rule. Agents can justify either direction. | Features may consume approved Platform public exports; Platform may never import features, app or generated product composition. | Positive fixture imports Platform public API; inverse, private and transitive violations fail `ARCH-DEP`. |
| R02 / P0 | A universal feature manifest or barrel can pull Main and Node code into Preload/Renderer. TypeScript path aliases are not isolation. | Separate process roots and local generated manifests; independent TS programs plus a source graph including erased type edges. Shared Desktop types derive only from neutral contracts. | Both directions of type-only imports/re-exports, import types, aliases and ambient references fail before emit; bundle audits supplement this gate. |
| R03 / P0 | `owners.yaml` names writers without limiting access. Any Main file can import filesystem APIs or instantiate another store. Multiple application processes can also write. | Bind fixed-resource storage handles once at composition; isolate raw I/O; enforce exact importing files; acquire single-instance lock before opening owners. | Unauthorized writer/handle-factory fixtures, duplicate resource rejection and second-instance runtime test. |
| R04 / P0 | “Trusted origin and frame” is unspecified. A matching URL alone can authorize an unrelated window or child frame. Broad protocol handlers can expose files. | Require registered WebContents identity, current top frame, exact application document and grant; serve only a build-generated asset allowlist. | Real unauthorized-window, iframe, detached-frame, navigation and protocol escape tests. |
| R05 / P0 | Main validation is mentioned, but coercion, output validation, malformed envelopes and error leakage are undefined. | Strict input/output/event schemas, bounded JSON wire values, result envelopes, safe transport failures. | Invalid input never reaches owner; invalid output never crosses bridge; no path, content or stack leaks. |
| R06 / P1 | Sandboxed Preload cannot load an arbitrary feature module tree at runtime. A naive ESM or externalized dependency build fails at launch. | Bundle Preload into one CommonJS file, with only Electron external. | Inspect emitted graph and launch with sandbox enabled. |
| R07 / P1 | Single writer does not prevent interleaved async writes, stale edits or lost multiwindow updates. | Serialized owner queue, persisted revision, optimistic concurrency and invalidation followed by snapshot reads. | Concurrent edits, subscribe/read race, reordered response and two-window tests. |
| R08 / P1 | “Timeout” can be mistaken for cancellation; retrying create can duplicate data. Window destruction can interrupt a perceived success. | Timeout means unknown mutation outcome; no automatic retries; reconcile by reading after the queued operation. | Delay response after commit; prove one commit and eventual reconciliation. |
| R09 / P1 | “Atomic writes” does not specify commit point, recovery, corruption or future schema behavior. | Fixed JSON format, same-directory replacement, explicit fault states, preserve corrupt/unknown files. | Fault injection before/after rename, process termination and unsupported-version fixtures. |
| R10 / P1 | Discovery conventions leave schema, duplicate identities, ordering, deletion and stale checks unspecified. A generator may execute feature code. | Strict inert metadata, static contract-key extraction, deterministic per-process output; generation never imports feature runtime code. | Determinism, case collision, missing file, stale/deleted output and side-effect fixtures. |
| R11 / P1 | Central ownership/navigation/API lists create shared-file contention; generated bridge plus manual bridge creates two authorities. | Feature-local metadata/ownership; aggregate outputs only; remove handwritten feature Preload modules. | Scaffold an unknown feature and compare hand-maintained root files byte-for-byte. |
| R12 / P1 | Disabling Node inspector fuses can break Playwright Electron launch. Testing only an unhardened app overstates release evidence. | Separate automation and hardened package checks; verify build equivalence and inspect fuses. | Playwright suite on automation artifact; native launch smoke and fuse inspection on release artifact. |
| R13 / P1 | Regex lint can miss aliases, barrels, Node aliases, computed loads, browser stores and privileged package wrappers. Exceptions can disable the policy. | Resolved import graph, AST checks, dependency allowlists, bundle audit; locally enforced exception policy. | Mutation fixtures test each bypass and match diagnostic IDs, not just nonzero exits. |
| R14 / P1 | Verification is scheduled last; “doctor” can confuse static declarations with live registration or report skipped GUI tests as success. | Deliver a real launch test in the first gate and progressively extend it. Report static/runtime evidence separately. | Required CI treats unavailable checks as non-passing; early bridge smoke runs in actual Electron. |
| R15 / P2 | “Shared contracts”, feature entrypoints and cross-feature capabilities have no exact public surface. Unnecessary runtime service lookup is likely. | Explicit export/file contracts; no cross-feature implementation dependencies in this foundation. | Public-surface fixtures and graph checks, including type-only imports. |
| R16 / P1 | “Approved exceptions” lacks an approval authority, expiration or protection against feature agents changing checks. | Exact rule/file/edge exceptions with rationale, owner review, expiry and tracking issue; the sole human maintainer reviews architecture changes. | Expired, unused, wildcard and non-exemptible exceptions fail local checks; registry metadata cannot suppress diagnostics. |

## 3. Verified Electron constraints and version gate

Official documentation was consulted during this review. Documentation establishes API behavior; it does not establish that a particular dependency tuple works in this repository.

- Sandboxed Preload has restricted `require` and cannot load local CommonJS files. Bundle its dependencies. [Electron sandbox documentation](https://www.electronjs.org/docs/latest/tutorial/sandbox)
- Sandboxed Preload does not support ESM imports. Emit `preload.cjs`; Main may also use CommonJS for simplicity. Renderer remains browser ESM. [Electron ESM support matrix](https://www.electronjs.org/docs/latest/tutorial/esm)
- Bridge functions are proxied and other exposed values copied/frozen. Electron 29+ prevents passing `ipcRenderer` across `contextBridge`; explicit wrappers remain necessary. [contextBridge](https://www.electronjs.org/docs/latest/api/context-bridge)
- Scheme privileges must be registered before readiness; protocol handlers belong to a particular session. [protocol](https://www.electronjs.org/docs/latest/api/protocol)
- Playwright labels Electron support experimental, documents Electron 21+, and warns that disabling `EnableNodeCliInspectArguments` can prevent launch. That minimum is not an acceptable security-version recommendation. [Playwright Electron](https://playwright.dev/docs/api/class-electron)
- Forge’s Vite plugin is documented as experimental, including potential breaking minor releases. Use it with exact pins and compatibility tests rather than assuming semver minor safety. [Forge Vite plugin](https://www.electronforge.io/config/plugins/vite)
- Electron supports its latest three stable major lines. Select the latest stable patch at implementation time, not an old version satisfying Playwright’s minimum. [Electron support policy](https://www.electronjs.org/docs/latest/tutorial/electron-timelines)

Chosen tooling: npm with lockfile; TypeScript strict; React; Electron Forge with its Vite plugin; ESLint; dependency-cruiser; Zod; Vitest; Playwright. No monorepo. Do not install dependencies during this review.

Gate G0 must record exact Electron, bundled Node/Chromium, build-host Node, npm, Forge/plugin, Vite, TypeScript, React, Zod, ESLint/plugins, dependency-cruiser, Vitest and Playwright versions in `docs/toolchain.md`, with engine/peer constraints and official release links. Pin direct versions and use `npm ci`. Prove development launch, production-build launch, packaged launch and sandboxed bridge operation before freezing this tuple. No exact tuple is claimed verified here. Dependency upgrades repeat G0. A failed compatibility gate must not be “fixed” by disabling sandboxing or CSP.

## 4. Replacement implementation specification

### 4.1 Layout and dependency contracts

The four process-oriented source roots below supersede the earlier cross-process feature folders. The separation applies to **all source dependencies, including type-only dependencies**, in both directions. Preload is a separately compiled adapter, not a source-code connection between Main and Renderer.

```text
src/
  electron-renderer/
    App.tsx
    features/scratchpad/{entrypoint,Scratchpad}.tsx
    features/scratchpad/useScratchpad.ts
    client/{desktop,window.d}.ts
    primitives/
    generated/features.generated.ts
  electron-main/
    startup/{bootstrap,window}.ts
    ipc/
    security/
    persistence/                         # generic fixed-resource I/O adapter
    features/scratchpad/{index,handlers,store}.ts
    features/scratchpad/ownership.json
    generated/features.generated.ts
  electron-preload/
    bridge.ts
    transport.ts
    generated/capabilities.generated.ts
  shared/
    contracts/ipc.ts
    contracts/scratchpad/{feature.json,contract.ts}
    schemas/scratchpad.ts
    types/{ipc,desktop.generated}.ts
architecture/{policy,exceptions,platform-ownership}.json
architecture/owners.yaml                 # GENERATED aggregate
architecture/tests/
tests/{main,renderer,shared}/scratchpad/
tests/electron/features/scratchpad.electron.spec.ts
scripts/{generate,create-feature,verify}.ts
references/features/scratchpad.md
docs/{architecture,toolchain}.md
AGENTS.md
```

The user's `dashboard`, `settings`, `editor`, `notifications` and `update` illustrate future locations; they are not additional foundation features. Create no placeholder implementations for them. Main's `features/<id>` holds feature-owned capabilities alongside Main infrastructure. Shared contracts are feature-owned by ID but are not process-owned. `primitives` and `client` serve Renderer; `ipc`, `security` and `persistence` serve Main. “Platform” in this document denotes these process-local infrastructure roles, not a fifth cross-process source root.

Feature locality is logical across these roots: a feature ID maps deterministically to its Renderer, Main and shared files, tests and Feature Map. The scaffold creates this set without editing hand-maintained roots. This preserves Dune rule 4 without weakening process isolation to achieve physical colocation. There is no `src/features`, global `src/generated`, `src/app` or `src/platform` escape hatch.

| Importer | Allowed local dependency roots (types **and** values) | Never allowed |
|---|---|---|
| `electron-renderer/**` | own root; `shared/**` subject to public feature contracts | Main or Preload sources/declarations; Node/Electron APIs |
| `electron-main/**` | own root; `shared/**` | Renderer or Preload sources/declarations |
| `electron-preload/**` | own root; `shared/**` | Main or Renderer sources/declarations |
| `shared/**` | `shared/**` only | any process root, scripts, tests, Node/Electron/React/DOM types or APIs |

External dependencies have a per-root allowlist. Shared permits only the runtime-neutral Zod validation entrypoint and its audited transitive dependencies. It contains serializable DTO types, pure schemas and static command definitions; no process globals, environment access, I/O, timers, platform detection, mutable service state or initialization effects. Runtime-neutral does **not** mean erased at build time: Main and Preload execute the same pure schemas to validate messages. Renderer may consume shared pure runtime values, but cannot access privileged functionality through them. Renderer DTO/API imports must use `import type` when only types are required.

Public-surface restrictions apply inside each root too. Renderer features may import their own files, `client` public types/helpers, `primitives` and their own shared contract; `client` and `primitives` must not import product features. Main features may import their own files, their own shared contract and approved public Main infrastructure; Main infrastructure must not import product features. Only generated composition may import each Main `features/<id>/index.ts` and Renderer `features/<id>/entrypoint.tsx`. Cross-feature implementations and contracts remain prohibited for this reference scope.

Generated Main composition stays under Main and imports no Renderer/Preload modules. Generated Renderer routing stays under Renderer and imports no Main/Preload modules. Generated Preload methods import only their local transport and shared contracts. The generated Desktop type lives under `shared/types` and derives exclusively from shared contracts, never `typeof` a Preload bridge or a Main handler. Renderer-only `client/window.d.ts` augments Window using that shared type. No declaration of Window, Electron events, React components or Main service interfaces belongs in shared.

Main passes the built Preload file path to BrowserWindow and loads the Renderer document through the application protocol. These are explicit artifact references, not TypeScript imports of those roots. Build configuration outside `src` owns entrypoint-to-artifact mapping; Main never imports Preload/Renderer source, metadata, bundles or declarations as a module. No root imports another root to derive output paths or security settings.

The sole application communication path is:

```text
Renderer client -> window.desktop.<feature>.<method>
  -> contextBridge wrapper in Preload -> ipcRenderer.invoke
  -> validated/authorized ipcMain adapter -> Main owner
Main owner -> validated event/result -> Preload validation -> Renderer
```

No direct message ports, raw IPC in Renderer, `postMessage` shortcut, DOM-event command bridge, shared filesystem, localhost server, global mutable object or Electron remote mechanism substitutes for this boundary. Shared code is copied into separate process bundles; it never transports state itself.

### 4.2 Compiler boundary, feature discovery and generation

Create independent `tsconfig.{shared,renderer,main,preload}.json` programs and separately classified test/tooling configs. No process program includes or references another process root, including its `.d.ts` files. Shared uses an ES library only, `types: []`, no DOM or Node ambient libraries, `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` and `skipLibCheck:false`. Renderer adds DOM/DOM.Iterable and explicit approved UI types, with no Node/Electron references. Main may include Node; Preload explicitly imports Electron only in its adapter. Electron's declarations may bring Node types into Preload's compiler program; this is not a runtime permission and does not authorize Node APIs there.

Use `module: ESNext`, `moduleResolution: Bundler` and `verbatimModuleSyntax:true` for source checking; Vite emits the required CommonJS Main/Preload and browser ESM outputs. `verbatimModuleSyntax` preserves intent but does not enforce a dependency boundary. Each process program admits only its root plus shared repository source. Shared compiles independently without importing any process declarations. Do not merge ambient declarations from all programs into a “convenient” global tsconfig. Ban suppression directives and unsafe privileged-boundary casts except exact reviewed adapter assertions. Process separation itself is non-exemptible.

`exclude`, `rootDir`, `paths`, `types` and project references are not access controls: imported files may still enter a compilation. The official TypeScript reference documents these limits. The build therefore requires a source dependency gate before independent `tsc --noEmit` checks. [TypeScript configuration reference](https://www.typescriptlang.org/tsconfig/)

Implement `arch:boundaries` with these mandatory behaviors:

1. Scan **every** source/declaration file in all four roots before JavaScript emit, including generated and currently unreachable files. Use dependency-cruiser with `tsPreCompilationDeps:true`, actual per-program resolution options, and ambient/JSDoc import detection enabled. Never filter out type-only or pre-compilation edges. Its default graph can omit imports erased by compilation. Pin a version supporting these settings and prove them with fixtures. [dependency-cruiser options](https://github.com/sverweij/dependency-cruiser/blob/main/doc/options-reference.md#tsprecompilationdeps)
2. For each process source, reject a resolved target in either other process root with `ARCH-PROC-001`. For shared source, reject any process-root target with `ARCH-SHARED-001`. Include `import type`, inline type modifiers, `export type`, export-star barrels, `import("...").T`, `typeof import(...)`, import-equals, ambient module imports, JSDoc imports and triple-slash path/type references. Do not rely on emitted bundle checks to see erased imports.
3. Use a small TypeScript Compiler API audit for reference forms the pinned graph tool misses and for the complete source-file membership of each program. Resolve relative paths, aliases, package exports and references under the actual program settings; normalize real paths. Reject local source/declarations outside the owning root plus shared, imports from build output, symlinks and unresolved targets. Never let `scripts`, a `.d.ts` shim, a barrel or shared re-export launder another process's types. Audit approved external declaration closures for forbidden repository roots and forbidden Node/Electron/DOM dependencies in Renderer/shared as applicable; browser DOM is allowed in Renderer only.
4. Validate effective tsconfigs, bundler aliases/entrypoints and shared external dependency allowlists against protected policy. Configuration drift that disables pre-compilation edges or adds another root to a program fails `ARCH-CONFIG-001`. No baseline/suppression list may hide process or shared-neutrality violations.
5. `typecheck`, `build`, `package` and `arch:check` depend on this gate; required CI runs it before emit. Separate `tsc` checks follow. A raw successful TypeScript compilation alone is never reported as proof of isolation. All process-pair directions, including Preload, must have negative fixtures. Exact `ARCH-PROC-001`, `ARCH-SHARED-001`, `ARCH-CONFIG-001` diagnostics are asserted.

The boundary rules do not prevent a test runner or build tool outside `src` from orchestrating artifacts. Unit tests are classified as Main, Renderer or shared and may import only their own root plus shared. Electron test Main/Preload/Renderer fixtures each obey their execution-root restrictions. The Node-side E2E harness may launch/inspect the app; it cannot smuggle a Main import into code compiled for Renderer. Production cannot import tests or tooling.

`shared/contracts/<id>/feature.json` is strict inert JSON: `{schemaVersion:1,id,title}`. ID matches `[a-z][a-z0-9]*(?:-[a-z0-9]+)*`, at most 40 ASCII characters; directory equals ID. Reject case-fold collisions, reserved object keys (`constructor`, `prototype`, `__proto__`), platform-reserved filenames, symlinks, unknown fields and duplicates. API uses the exact ID: `desktop.scratchpad`, or `desktop['my-feature']`. No camel-case conversion collisions. Route is `#/<id>`; navigation title comes from metadata; initial route is lexicographically first feature. Zero-feature boot renders an empty shell.

The generator discovers immediate feature directories under `shared/contracts` (not helper files such as `ipc.ts`) and checks their matching Main/Renderer/schema/test files. It rejects orphan feature directories in any root. Scaffolded features start with a typed `status` query and visible status UI, no durable resource; Main's `features/<id>/ownership.json` is an empty array until persistence is needed. No executable Main or Renderer import is needed to discover a feature.

`shared/contracts/<id>/contract.ts` exports one `contract` made with the thin `defineContract` helper in `shared/contracts/ipc.ts`: protocol version literal `1`, literal `commands` and `events` objects. Pure input/output/event schemas live in `shared/schemas/<id>.ts`. DTO and Desktop types are inferred from these schemas; no duplicate hand-maintained interfaces. Shared dependency direction is contracts -> schemas -> `types/ipc.ts`; generated `types/desktop.generated.ts` imports contract types only. No shared catch-all barrel introduces reverse edges or cycles. Command/event names must be literal: no computed keys or spreads. A static TypeScript-AST reader extracts names without executing feature code; `tsc` checks generated declarations. Channels derive as `feature:<id>:v1:command:<name>` and `feature:<id>:v1:event:<name>`.

Generated Preload wrappers contain literal named methods calling their private transport with literal channels and shared schemas. `Desktop` has concrete feature keys, no index signature or channel method. `onChanged(listener)` returns an idempotent unsubscribe closure. Callbacks are proxied through contextBridge; wire events contain data only, never Electron event objects. `electron-preload/bridge.ts` exposes the generated API and contains no handwritten per-feature registration.

`electron-main/features/<id>/index.ts` exports `createFeature(deps)` returning `{handlers,dispose}`. `handlers` satisfies the complete inferred shared command map without missing/extra methods. Main-private `deps` includes only resource-specific handles and validated publishing functions; it is not shared with Preload or Renderer. `electron-renderer/features/<id>/entrypoint.tsx` exports the feature component. Only `electron-renderer/client/desktop.ts` reads `window.desktop`; generated routing injects the exact feature API into each feature component. Feature code cannot grab another namespace or the whole Desktop object.

Generation validates the complete cross-root feature set, aggregates Main ownership, sorts deterministically and emits only the process-local outputs and shared Desktop type listed above. Emit literal owner instantiation/registration in Main and lazy Renderer entry imports; no runtime registry or filesystem scan. Outputs contain no absolute paths or timestamps. Delete obsolete generated output. `generate:check` renders to a temporary directory and compares the complete expected file set byte-for-byte without repairing it first.

`feature:create` validates all destinations before writing, stages the entire cross-root file set outside `src`, then installs it under an exclusive scaffold lock. There is no single atomic rename across these roots: maintain an exact list of newly created files, roll back only those on failure and remove the stage directory on success. An interrupted partial scaffold fails discovery closed; report its paths for repair, never overwrite an existing feature or erase preexisting files. Generate metadata, schemas/contract, empty ownership, Main entry/handler, UI/hook, classified unit tests, Electron scenario and Feature Map, then regenerate aggregates. Templates are protected architecture inputs. Test two scaffold creations in a disposable checkout with full checks and a real status interaction; include interrupted creation/rollback. Generated code has no graph/lint/type exemptions.

### 4.3 Electron security and startup

Startup order is fixed:

1. Determine the data directory before ready; development/automation uses an isolated profile, production uses Electron userData. Acquire `requestSingleInstanceLock` before opening a store. A second process exits and may focus the existing window; it must never open persistence.
2. Before ready, call `app.enableSandbox()` and register the `app` scheme as standard and secure. Do not enable CSP bypass or service workers.
3. On readiness create one in-memory session shared by application windows. Register its protocol handler and deny permission checks/requests and downloads before loading content.
4. Initialize resource owners, validate persisted data, then register all command handlers exactly once. Duplicate channels are fatal. A corrupt store registers handlers returning `STORE_UNAVAILABLE`; fatal composition/registration errors prevent window creation.
5. Create windows through the sole window adapter, register identity/grants, then load the document. Preload exposes the complete generated API synchronously before UI execution. No early Renderer startup queue is needed.

BrowserWindow explicitly sets `nodeIntegration:false`, `nodeIntegrationInWorker:false`, `nodeIntegrationInSubFrames:false`, `contextIsolation:true`, `sandbox:true`, `webSecurity:true`, `allowRunningInsecureContent:false`, `webviewTag:false`, and absolute bundled Preload path. Deny new windows and webview attachment. Deny document navigation and redirects except the exact initial/reload app document; routing uses hashes. The development server is a separately configured exact loopback origin/port, enabled only in a development build. Production cannot accept a dev URL from environment or Renderer input.

Production URL: `app://desktop/index.html`. Parse URL components; check protocol, hostname, empty credentials/port, exact pathname and permitted hash. Do not use string-prefix authorization or depend solely on a custom-scheme `URL.origin` value. Query strings are rejected. The asset protocol serves only known generated asset URL keys mapped to packaged files, accepts GET/HEAD, assigns explicit MIME types, and refuses unknown keys, encoded separators, traversal, malformed encoding and symlinks. Never turn an arbitrary URL path into a filesystem path. Never expose userData or source maps. Register on the actual window session.

At the first application-observable boundary, require the canonical application authority and exact allowed document/asset mapping. Reject credentials, ports, malformed encoding and prohibited path components whenever observable. If the platform irreversibly canonicalizes a raw spelling before that boundary, the spelling may resolve only to the same allowlisted packaged resource and must not change sender/session/frame/grant authorization or expose any other resource. Test and record these equivalence classes separately from forbidden-resource and forbidden-principal tests. Traversal to nonassets, encoded separators, malformed encoding, wrong hosts, userData paths, unknown assets, unauthorized navigation/new windows, network, permission and download attempts remain denied. The strict raw parser remains required whenever original syntax is observable. This narrow qualification was [approved by the user on 2026-11-15](ac12-amendment.md).

Production CSP response header: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; frame-ancestors 'none'`. Use extracted styles, no inline scripts/styles, eval or HTML injection. Development may add the exact Vite HTTP/WebSocket origin and the minimum style allowance needed for HMR, in development configuration only. Also deny session network requests except application assets (or exact dev endpoints). No external URL capability is exposed in this scope. Electron recommends these classes of restrictions and sender validation. [Electron security guidance](https://www.electronjs.org/docs/latest/tutorial/security)

Authorize every incoming invoke before parsing business data: live registered WebContents object, expected session, `senderFrame` exists and equals the sender’s current main frame, exact trusted document, and a grant for the channel. Recheck identity/grant at queued command execution to reject revoked requests. Check again before sending events/replies. Cleanup registry entries on destruction; revoke on document navigation. This supplements navigation prevention and rejects unrelated windows even if they load the same origin. Platform strips the raw event before calling a feature handler.

### 4.4 IPC semantics

All wire values are finite JSON primitives, arrays and plain records. No undefined fields, Date, BigInt, functions, classes, cycles, Map, Set or binary data. Schema parsing is strict: reject unknown object keys; no coercion/default/transformation at the wire boundary. Zod objects and functions stay within each process bundle.

Envelope: success `{ok:true,value}`; failure `{ok:false,error:{code,message,requestId}}`. Error codes are `INVALID_INPUT`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `LIMIT_EXCEEDED`, `BUSY`, `STORE_UNAVAILABLE`, `INTERNAL`, `UNAVAILABLE`, `TIMEOUT`. Main emits domain/security codes; Preload emits the last two for transport failure/timeout. Messages come from a fixed safe map. Diagnostic request IDs originate in the adapter. Do not forward exception messages, stack traces, file paths or document text. Logs contain operation name, result code, duration and correlation ID, not payloads.

The Main adapter validates input, calls the typed handler, validates the success value or known error, then returns the envelope. Invalid output becomes INTERNAL and is logged safely. Preload validates returned envelopes and events before exposing them. Cheap Preload input validation improves feedback but is not the security boundary. Public method calls normally resolve to Result; destroyed JS contexts cannot be promised a result.

Limits: command request at most 128 KiB encoded JSON, maximum depth 8, command-specific collection lengths, 32 outstanding invocations per authorized window and 256 total. Check structure with a bounded traversal before full parsing; fail with BUSY/LIMIT_EXCEEDED without entering the owner queue. Responses are bounded by the store quota. Electron may allocate structured-clone data before application validation; these limits do not guarantee immunity to Renderer denial of service.

Preload waits at most 10 seconds, then returns TIMEOUT and cleans up its timer. Timeout does not cancel Main work. Never automatically retry a mutation. TIMEOUT, UNAVAILABLE, INTERNAL and STORE_UNAVAILABLE after dispatch may all have an uncertain mutation outcome; validation, conflict, not-found and admission failures are known non-commits. The UI displays an uncertain outcome, disables further mutation until a successful fresh list resolves it, and permits retrying reconciliation. A list is serialized behind previously admitted writes. Destroying a window drops delivery, not a write already accepted by the owner. Queued commands whose authority was revoked before execution are rejected.

Events are invalidation hints, not an event-sourced database. Main broadcasts a validated `{revision}` only to authorized current top frames after commit. Preload attaches one IPC listener per event and multiplexes local callbacks, removes it after the last unsubscribe, and isolates callback exceptions. No Main subscription protocol is required. The hook subscribes before `list`, tracks the highest seen revision, ignores older snapshots and re-fetches if the returned snapshot is behind. Reconcile on mount and focus; bound to one in-flight refresh plus a dirty flag. Unmount unsubscribes. Coalesce redundant hints, never state changes.

### 4.5 Ownership, persistence and reference behavior

Feature-local `ownership.json` declares `{resource,ownerFile,formatVersion}` for each owned resource. For `electron-main/features/scratchpad/ownership.json`: `scratchpad.entries`, `store.ts` relative to that feature directory, version 1. Paths are derived from feature ID and resource suffix, never supplied by Renderer. An ownership record may claim only its feature namespace and an existing private file under its Main directory. Platform-owned resources use protected `architecture/platform-ownership.json` declarations, including the window lifecycle, session configuration and Electron-managed profile bookkeeping. These records distinguish application-writable resources from delegated Electron internals; only application-writable file resources receive generated storage handles. Aggregate these into generated `architecture/owners.yaml`; reject duplicate logical IDs, duplicate normalized physical paths, missing owners and overlapping claims.

Only `src/electron-main/persistence/` may import filesystem write APIs. It is a mechanical I/O executor, not the domain owner. The one scratchpad owner decides values, versions and commit order. Generated Main composition alone may call the persistence handle factory and instantiate owners once; App invokes composition once. Owner instances and handles are not exported globally. A handle exposes only `read` and `replace` for its pre-bound resource, with no path arguments. Only the declared owner may call handle methods. Generated composition and the feature Main entrypoint may pass the typed handle directly to that owner; they may not read/write it, retain a second copy or expose it through handlers. The checker explicitly permits these wiring edges. No feature may import the factory, raw filesystem, database libraries or another owner. This is ordinary constructor injection, not a framework.

Separate ownership domains explicitly: app window manager owns window lifecycle; security/session adapter owns Chromium session configuration and its ephemeral cache; Electron owns its internal profile bookkeeping; scratchpad store owns durable document state; verification tooling owns temporary profiles/evidence. Browser localStorage, IndexedDB, Cache API, cookies, service workers and file-system APIs are prohibited as application storage. An in-memory session prevents browser stores becoming a durable parallel source of truth even if UI code evades a lint rule. No saved navigation, window bounds or preferences are added without an owner declaration.

Persist one bounded JSON file under `<userData>/resources/scratchpad/entries.json`: `{schemaVersion:1,revision,entries:[{id,text}]}`. Revision is a nonnegative safe integer; exhaustion returns LIMIT_EXCEEDED. IDs are Main-generated UUIDs. Maximum 1,000 entries, text 1–16,384 UTF-8 bytes (whitespace preserved), complete encoded store at most 4 MiB. List order is insertion order; update preserves position. No search/index/database abstraction is needed.

Named operations:

| Method | Input | Success value |
|---|---|---|
| list | no public argument; transport uses null | `{revision,entries}` |
| create | `{text,expectedRevision}` | `{revision,entry}` |
| update | `{id,text,expectedRevision}` | `{revision,entry}` |
| remove | `{id,expectedRevision}` | `{revision,id}` |
| onChanged | callback | local unsubscribe closure |

Queue all owner operations, including reads. Check expectedRevision within the queue; stale mutations return CONFLICT without modifying disk. On conflict retain the user's draft, refresh the snapshot and require explicit resubmission. Unknown IDs at the current revision return NOT_FOUND. Each successful mutation increments revision once, persists, updates authoritative memory and publishes the hint. Do not optimistically mark a draft saved. Renderer snapshots and unsaved drafts are distinct; there is no Renderer write-behind cache.

Persistence algorithm: validate candidate and quotas; exclusively create a temporary file in the same directory; write complete contents; flush and close; rename to destination without first deleting destination. Flush the parent directory where supported by the selected OS/filesystem. Only then acknowledge success and publish. Handle replacement failures explicitly; never introduce a delete-then-rename fallback. A failure before rename leaves previous authoritative state intact. If rename happened and later durability confirmation fails, mark the store unavailable, return STORE_UNAVAILABLE with uncertain outcome, and require restart/reload rather than continuing with divergent memory.

On startup, absent file means empty revision 0. Validate length before parsing, then schema/version/unique IDs/quota. Corrupt files and versions newer than supported are preserved and produce a visible read-only error state; never reset silently. Orphan temp files may be removed only by the persistence adapter after obtaining the lock, and never promoted automatically. Version 1 has no invented historical migrations. Future migrations must be sequential pure transformations with validated output and atomic commit before service becomes writable.

The guarantee is serialized writes and recovery to complete old/new state under tested process-crash conditions on the acceptance platform. Do not claim universal power-loss durability or protection against another OS process editing the profile. Fault injection and platform tests establish the practical limit.

On application quit, stop admitting commands, drain accepted writes, dispose handlers and close. A bounded shutdown timeout may force termination with an explicit error; a terminated unacknowledged operation has unknown outcome. Platform-specific lifecycle events belong only in the window/bootstrap adapters. `requestSingleInstanceLock` behavior must be exercised on the supported launch path. [Electron app API](https://www.electronjs.org/docs/latest/api/app)

### 4.6 Mechanical enforcement and exceptions

Use dependency-cruiser for resolved edges and cycles; ESLint/TypeScript-aware AST rules for APIs and syntax; small custom checks for metadata, generated artifacts, protected resource rules and the source/reference/program-membership audit specified in section 4.2. Classify every production source file; unknown/unclassified files fail. All runtime dependency additions require explicit process classification; audit transitive/bundled imports. Do not accept unresolved imports, disabled validation, broad globs or generated-file exemptions.

Block Node specifiers with and without `node:`, Electron aliases/subpaths, raw IPC outside the exact Main/Preload adapters, nonliteral require/import, eval/Function, module loaders, filesystem wrappers, native addons and child-process access outside declared infrastructure. Audit aliases, re-exports and dependency paths, not just direct textual imports. Shared contracts permit only shared pure schemas/helpers and the approved runtime-neutral Zod dependency; no process-root import is permitted, even for types. Inspect the build module graph and Preload externals; a forbidden import cannot be excused because a bundler tree-shook it.

For Renderer storage and Desktop access, use type-aware symbol rules covering aliases and computed access, alongside the restrictive runtime model. These are guardrails, not proofs against arbitrary metaprogramming. Restrict application HTML injection and privileged configuration changes to reviewed adapters. Static tests also assert secure BrowserWindow configuration and absence of bypass flags; runtime tests inspect effective settings.

Each diagnostic includes stable ID, importing file/symbol, violated edge/resource, authorized owner and a permitted replacement. Negative tests mutate isolated copies of valid fixtures, execute the actual production checker/config, assert the specific diagnostic and verify the equivalent allowed path passes. Include tests that adding a new source directory cannot evade classification.

`architecture/exceptions.json` is strict data containing exact rule, source, target/symbol, rationale, risk, verification test, issue, reviewer and expiry. No wildcard exceptions, inline disables or suppression comments. `ARCH-PROC-001` and `ARCH-SHARED-001` cannot be excepted: a type needed across processes must be defined in runtime-neutral shared contracts. Architecture review cannot waive this requirement within this handoff. Expired or unused entries fail CI. The repository has one human maintainer, who reviews architecture changes, including changes to this registry, policy, CI, lockfile, templates, shared adapters and generator. No second reviewer, CODEOWNERS declaration, mandatory pull request, hosted branch/ruleset protection, app-bound status check or negative merge trial is required. Doctor runs local and Electron verification without GitHub credentials or repository settings queries. Registry metadata alone cannot suppress a diagnostic: active exception entries currently fail closed and require an explicit owner-reviewed checker change before activation. The five Dune rules, local CI checks and non-exemptible process/shared boundaries remain mandatory.

## 5. Dependency-aware implementation plan

The following is an implementation work split, not a request to implement code during this review. Parallel agents use isolated worktrees/profiles and an integrator owns shared changes. Freeze the interface inventory in G0 before parallel tasks start.

| Gate / workstream | Dependencies | Exclusive ownership | Exit evidence |
|---|---|---|---|
| G0: baseline and compatibility, integrator | none | package/lockfiles, build/TS configs, CI skeleton, public signatures | exact toolchain record; real sandboxed packaged launch and one fixed bridge smoke |
| A: Electron security and transport | G0 | `electron-main/{startup,security,ipc}`; `electron-preload` adapters | sender/input/output/event unit tests and actual unauthorized-frame probe |
| B: architecture enforcement | G0 signatures | architecture policy/checkers/negative fixtures | full pre-compilation graph and program-membership audit, including all type-only cases; local exception constraints verified |
| C: discovery and scaffold | G0 signatures | generator, templates, generated-file format | deterministic outputs; scaffold compiles against agreed adapter interfaces |
| D: verification harness | G0 working launch | verify CLI, Electron harness, evidence schema | doctor and launch/restart harness use unique profiles and report unavailable honestly |
| G1: integrate foundation | A+B+C+D | integrator resolves shared files; regenerates outputs | full checker pipeline; generated scaffold status works through real bridge |
| E: persistence and scratchpad Main | G1 | Main persistence adapter and scratchpad feature; scratchpad shared contract/schema, Main ownership and classified unit tests | serialized/versioned store, conflict and crash tests; contract frozen first |
| F: scratchpad UI and scenario | G1 + E contract freeze | Renderer scratchpad files, classified Renderer tests, Electron scenario, Feature Map | CRUD, conflict/draft behavior, two-window and restart tests |
| G2: adversarial acceptance and packaging | E+F | integrator coordinates fixes to owning workstreams | all acceptance rows, automation package, hardened smoke, reviewed exceptions |

B writes negative fixtures while A and C build their matching positive paths. D does not invent a parallel bridge or fake runtime. E and F can proceed concurrently after the contract is fixed. Additional agents may own the complete ID-matched feature file set across roots after G1, but this scope adds only scratchpad; generator-created features are temporary test fixtures. A single integrator changes package files and regenerates aggregates after merges. Feature branches modify local declarations, not shared generated files by hand. No simultaneous editing of shared roots. Keep commits scoped to reviewable gates.

## 6. Verification contract and machine-checkable acceptance

Provide `dev`, `build`, `package`, `typecheck`, `lint`, `arch:boundaries`, `arch:check`, `arch:test-negative`, `generate`, `generate:check`, `feature:create`, `test`, `test:e2e`, `test:package` and `verify` npm scripts. `dev`/`build` generate before compiling. CI checks staleness before any command that regenerates. `build` creates production bundles; `package` creates the Electron artifact. A successful web-only test is never Electron evidence.

CLI:

- `verify doctor`: static checks plus a bounded real Electron launch/readiness/bridge probe in an isolated profile. Report each inspected tool/version, generated declarations versus actual handler registration, effective window security settings and environment prerequisites. Use trusted test-process inspection, not a public diagnostic backdoor.
- `verify features`: list IDs, paths, capability names, owners and scenario paths from validated metadata; it makes no runtime success claim.
- `verify feature scratchpad`: run only the scratchpad real Electron scenario against the selected build, with a fresh profile unless explicitly continuing its own restart phase.
- Human and JSON output. Exit 0 means all requested required checks passed; 1 means failed; 2 means required capability unavailable. Each check has PASS/FAIL/UNAVAILABLE and evidence paths. CI treats both 1 and 2 as blocking. No skipped mandatory tests.

Each run records commit, lockfile/build hash, artifact profile, OS/architecture, Electron/Node/Chromium versions, test names/assertions, exit codes, stdout/stderr, renderer errors and screenshot/trace paths. Evidence uses synthetic data. Attach on failure and retain a concise success report. Cleanup only owned temp directories and child processes; never kill all Electron instances or use the real user profile. Per-test UUID profile directories, ports and output paths allow agents to run concurrently. Unpackaged integration tests use an excluded test bootstrap that sets the profile before importing the production bootstrap. Packaged automation and release smoke use isolated OS-user profiles/containers with controlled standard user-data directories; no test-only profile override or command endpoint is shipped. Restart phases reuse only their own profile.

| ID | Required positive assertion | Required negative/adversarial assertion | Runner |
|---|---|---|---|
| AC01 | Fresh locked install, type/lint/build/package pass | stale, missing or extra generated artifact fails before repair | CI/G0 |
| AC02 | Approved public dependency edges pass | every ordered process-root pair rejects value and type-only imports/re-exports/import types/ambient references with ARCH-PROC-001; shared→process rejects with ARCH-SHARED-001; aliases, barrels, generated declarations, transitive laundering and forbidden config changes are covered separately | architecture fixtures |
| AC03 | One scoped handle and owner per resource | raw fs, fs wrapper, browser persistence, factory import, duplicate resource/path, owner outside namespace and second owner instantiation rejected | architecture + generation tests |
| AC04 | Scaffolded feature appears and status crosses real bridge | bad names, case collision, symlink, missing convention/export, extra handler, duplicate channel and generator side effects rejected | disposable checkout + Electron |
| AC05 | Renderer sees only named Desktop API | require/process Node authority absent; generic invoke/fs/Electron APIs absent; effective sandbox/isolation remain enabled | actual Electron |
| AC06 | Trusted registered top frame can invoke | unrelated window at same URL, child frame, detached sender and revoked window cannot invoke; owner spy observes zero unauthorized calls | actual Electron test fixture |
| AC07 | Valid CRUD invokes owner through contextBridge/ipcMain | malformed types, unknown keys, oversized text/depth, invalid ID/revision, bad output/event and thrown internal paths never escape safe validation | unit + actual bridge |
| AC08 | Complete committed JSON restores after exit and new process launch | invalid/truncated/future-version files preserved; interrupted replacement never yields partial JSON or silent reset | store fault tests + process restart |
| AC09 | Two windows converge on committed revision | same-revision concurrent edits produce one success/one CONFLICT; late list cannot overwrite newer state; unsubscribe/remount does not multiply listeners | owner + two-window Electron |
| AC10 | Timeout reconciliation reveals committed value | response delayed past timeout causes no retry/duplicate; closing sender does not corrupt owner; saturated queue returns BUSY | transport/store + Electron |
| AC11 | Second launch focuses/exits without opening store | two live Main writers for same profile never occur | real process test |
| AC12 | Only packaged assets load over app protocol | At the first application-observable boundary require canonical application authority and exact allowed document/asset mapping. Reject credentials, ports, malformed encoding and prohibited path components whenever observable. Irreversibly canonicalized spellings may resolve only to the same allowlisted packaged resource without changing sender/session/frame/grant authorization or exposing another resource; record these equivalence classes separately. Traversal to nonassets, encoded separators, malformed encoding, wrong hosts, userData paths, unknown assets, unauthorized navigation/new windows, network/permission/download attempts remain denied. See section 4.3 and the approved AC12 amendment. | protocol + Electron |
| AC13 | Valid CSS/JS works under production CSP | inline script, eval, remote script and subframe creation blocked | production-build Electron |
| AC14 | All lifecycle listeners removed and accepted writes drained | duplicate initialization fails; navigation/destruction races cannot deliver data to unauthorized documents | adapter + Electron |
| AC15 | Local exception constraints pass; the sole human maintainer reviews architecture changes | malformed, wildcard, expired, unused and non-exemptible exceptions fail; registry metadata cannot suppress diagnostics | local architecture checker and negative fixtures |
| AC16 | Doctor JSON accurately distinguishes static/live results | missing display/Electron/permissions yields UNAVAILABLE and nonzero, never PASS | CLI tests |
| AC17 | Hardened binary launches, displays scratchpad and exits cleanly | unexpected fuse states, shipping test hooks/profiles/dev URL/inspect flags fail artifact audit | package test |
| AC18 | Shared compiles independently with ES-only libraries and no ambient platform types; all three processes consume its contracts without importing each other | Node/Electron/React/DOM type imports, Buffer/window/process globals, process-derived Desktop types, environment-dependent schemas and a neutral-looking dependency that re-exports process declarations are rejected | shared typecheck + boundary/config/AST fixtures |

The scratchpad E2E sequence must create two entries, edit one, delete the other, verify visible state and persisted file, close the entire app, assert the process exited, then launch a new process against the same test profile and confirm exactly the edited survivor. Reloading a page is insufficient. Tests may read the resulting file for evidence; they must not write it to simulate UI persistence. Corruption/fault tests deliberately seed only their private fixture profiles.

Real adversarial IPC testing needs privileged test setup because production Renderer intentionally lacks raw channel access. Use a test-only Electron entry/preload fixture importing the unchanged production adapters, with actual unauthorized windows and frames. Package audit must exclude those fixtures. Also attack named production bridge methods from ordinary page JS. Never add a production `window.desktop.test` or generic invoke capability to make tests convenient.

CI DAG: locked install → `generate:check` → `arch:boundaries` (including type edges and effective config audit) → parallel independent process/shared typechecks, lint, remaining architecture/unit/generator checks → production build and real Electron suites → package/fuse checks and hardened smoke. Run GUI jobs under a non-root Linux user with display/Xvfb and working Chromium sandbox prerequisites; never use `--no-sandbox` as an accepted security test configuration. Add Windows/macOS jobs before advertising support there. GUI runner misconfiguration blocks acceptance rather than producing skipped green tests.

Automation packaging uses the production app payload and CSP but leaves Node CLI inspection enabled for Playwright. Release packaging disables RunAsNode, NODE_OPTIONS support and Node CLI inspection; enables OnlyLoadAppFromAsar and ASAR integrity validation where supported. Flip fuses before signing. Integrity validation is documented for Windows/macOS; do not claim it on Linux. [Electron fuses](https://www.electronjs.org/docs/latest/tutorial/fuses)

Compare app.asar payload hashes between automation and release packages; record expected packaging metadata differences explicitly. On the initial Linux target, implement release smoke with Xvfb plus xdotool for window discovery/close and a host screenshot capture tool. Set a stable application window title; assert its appearance, capture the visible scratchpad and assert clean process exit after a window-close request. Release artifact is launched as a normal process, with no inspector/test channel. That smoke verifies launch, rendered UI and clean shutdown; it does not replace full CRUD assertions on the automation artifact. If no native GUI runner is available, this gate is UNAVAILABLE. Signing/notarization and distribution are outside this foundation; unsigned local package tests do not prove tamper resistance.

## 7. Final adversarial review of the revised design

This is a design adversarial review, not a claim that the attacks have been executed.

| Attempt against revised handoff | Issue caught and final correction |
|---|---|
| Import the generated Main composition from Renderer because generated files are “trusted.” | Generated files stay inside their process roots and are checked, including .d.ts files and type-only edges; no blanket exemption. |
| Import only a Main type from Renderer and assume erasure makes it safe. | ARCH-PROC-001 includes pre-compilation dependencies in both directions; raw tsc or emitted-bundle success cannot waive it. |
| Re-export a Main handler type through shared or derive Desktop from Preload. | Shared cannot depend on any process root; generated Desktop derives only from shared contracts. |
| Add a triple-slash reference, ambient shim or path alias to bypass import lint. | Source/reference resolution and complete per-program membership are audited; config weakening fails ARCH-CONFIG-001. |
| Treat a cross-root scaffold as one atomic filesystem rename. | Stage before writing, serialize installation, roll back only created files and reject incomplete discovery sets. |
| Declare myself owner of another feature’s file. | IDs and derived physical paths are namespace-restricted; overlaps and mismatched owner files fail generation. |
| Call a generic storage factory from a second Main store. | Factory is composition-only; owner creation/export edges and handle consumers are exact-file checked. Main remains a trusted-code boundary, not a runtime sandbox. |
| Race two authorized windows or launch the app twice. | Queue and expectedRevision serialize logical writes; instance lock precedes owner initialization. |
| Lose an invalidation between subscription and initial list, or apply a delayed list. | Subscribe-before-list plus revision comparison/refetch; snapshots never move backward. |
| Retry a timed-out create. | No automatic mutation retry; serialized fresh list reconciles uncertainty. Persistent idempotency infrastructure is unnecessary for this bounded reference. |
| Authorize a malicious same-origin child frame or unrelated window. | Identity, current top frame, document and grant are all required; URL alone cannot authorize. |
| Reuse a window after navigation to receive scratchpad events. | Revoke on navigation and recheck current frame/document at every delivery. |
| Use localStorage instead of the Main store. | Type-aware API restrictions plus nonpersistent session; no browser store is an authorized durable application resource. |
| Execute feature code from the generator or hide a new unclassified source root. | Inert JSON/static AST key extraction; unknown classifications fail closed. |
| Skip the broken GUI test or disable sandbox to make CI green. | UNAVAILABLE is non-passing; effective flags and settings are inspected in real Electron. |
| Turn off inspector and claim the same Playwright suite tested the hardened release. | Separate artifact profiles and evidence, payload hash comparison, fuse audit and native release smoke. |
| Add an exception and approve it in the same JSON file. | Registry metadata cannot suppress diagnostics. Active exceptions fail closed pending an explicit owner-reviewed checker change; no independent hosted approval gate is required. |
| Treat rename completion as a guarantee of power-loss durability. | Commit stages, uncertain-outcome fault state and platform-limited durability claim are explicit. |
| Extend the foundation into a generic plugin/backend framework. | Only thin transport, discovery and scoped persistence helpers; cross-feature integration is deferred to a reviewed real requirement. |

No unresolved critical architectural choice remains for the reference slice. Environmental gates remain: pin and prove the dependency tuple, provision sandbox-capable GUI CI and execute all acceptance tests. The single-maintainer workflow does not require hosted review protection. They cannot honestly be marked passed by a documentation review.

Implementation completion requires every applicable acceptance row to pass with artifacts, documentation to match the actual generated interfaces, and the five Dune rules to remain enforced. The next agent starts with G0, not scratchpad UI or a generic framework.
