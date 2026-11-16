# E01 independent final review

The goal is to deliver all three E01 milestones while retaining originals, source history, passage review, and private account boundaries.

Current review verdict is PASS with no remaining actionable findings in the inspected source and dependency changes. All six retained dependency-loader attack forms now produce the expected diagnostic. The quoted duplicate resolver also fails. The coordinator is running the full build and runtime gates for the replacement PDFium payload. This review does not mark those unfinished gates PASS.

The reviewer read AGENTS.md, the full authoritative Electron architecture handoff, interfaces, the E01 product handoff, uploads guide, decision trail, and implementation status. The review covered the tracked diff and untracked implementation and tests. It made no application, dependency, or configuration edits. It wrote only its own local reports and probes. The pstack poteto and scoped comment-review instructions were applied without further delegation.

## Current dependency and architecture checks

The coordinator replaced unpdf with `@hyzyla/pdfium` 3.0.0 after Node filesystem loader calls were found inside unpdf. The reviewer inspected the exact inline entry, embedded base64 module, declarations, and manifest. PDFium declares no runtime dependencies. Its inline entry has one literal dynamic import of `pdfium.wasm.base64-B7PS-qOK.js`. Neither JavaScript file contains a Node import or host module-loader call.

The reviewer compiled the embedded WASM for inspection. It imports 33 functions from the package's own `env` and `wasi_snapshot_preview1` adapters. The inspected file-descriptor handlers use MEMFS. No Node filesystem mount or WASI host binding was found. The generic adapter contains browser fetch and XMLHttpRequest fallback code, but the admitted inline initializer supplies its fixed embedded bytes. The source imports only `PDFiumLibrary`, loads a Uint8Array, checks page and text limits, keeps PDF results partial, and closes pages, documents, and library instances through finally blocks.

The Mediabunny browser bundle has no module imports or host-loader calls. Its file-source constructor throws the expected server-only error. File-source and file-target class bodies remain in that published bundle, but their Node bindings come from an empty disabled module. The accurate claim is that the bundle lacks a Node filesystem dependency and capability.

The protected Main alias uses `fileURLToPath` and admits only the exact Mediabunny browser bundle. Exact package-file rules admit only the two PDFium inline files and the fflate browser module. The complete dependency-edge check runs in both the build plugin and the postbuild graph audit. Source imports and re-exports remain restricted. No architecture exemption was added.

The reviewer ran these focused checks.

| Check | Result | Retained evidence |
| --- | --- | --- |
| PDFium inline entry and WASM inspection | PASS | `artifacts/e01/review/pdfium-bundle-result.json` and `pdfium-bundle-probe.mjs` |
| Mediabunny browser bundle inspection | PASS | `artifacts/e01/review/browser-media-bundle.json` |
| Direct, computed, and aliased getBuiltinModule access | PASS, all rejected with ARCH-EXTERNAL-001 | `artifacts/e01/review/loader-guard-result.json` |
| Aliased require, computed module.require, and computed Function construction | PASS, all rejected with ARCH-EXTERNAL-001 | `artifacts/e01/review/loader-guard-result.json` |
| Quoted duplicate root resolve property | PASS, clean baseline and ARCH-CONFIG-001 rejection | `artifacts/e01/review/alias-config-result.json` |
| Mediabunny filesystem re-export plus same-feature consumer | PASS, clean baseline and ARCH-EXTERNAL-001 rejection | `artifacts/e01/review/parser-reexport-result.json` |

The latest loader command was `node --import tsx artifacts/e01/review/loader-guard-probe.ts`. All six cases have diagnostics in its retained current result. The static literal CommonJS require case is permitted only for non-host dependencies whose resolved module edges remain audited. This supports existing React dependencies without admitting require aliases or computed host loaders.

The alias command was `node --import tsx artifacts/e01/review/alias-config-probe.ts`. It copies source and configuration to an owned disposable directory, accepts the unmodified configuration, and rejects the quoted duplicate resolver. The re-export command was `node --import tsx artifacts/e01/review/parser-reexport-probe.ts`. It runs one positive and one negative audit with `cruiser:false`. The coordinator owns the full architecture fixture loops.

## Resolved findings and preserved failures

**P2 review draft loss.** An earlier Studio key included piece and source revision IDs. Updating a linked source remounted ReviewPanel and discarded an unsaved note. A real sandboxed Electron probe reproduced this with an ordinary pasted source. The coordinator restored the stable piece ID key. The reviewer reran the same behavior and observed the note survive, no Renderer errors, and a clean process exit.

- Before-fix failure. `artifacts/E01-review-draft-preservation-probe-daa2b964-7a44-4bfc-aa8b-4d10e2fb18f6/report.json`.
- After-fix PASS. `artifacts/E01-review-draft-preservation-probe-5a302628-b82b-4192-85b1-50411720b026/report.json`.
- Probe and logs. `artifacts/e01/review/review-draft-probe.ts`, `review-draft-probe.log`, and `review-draft-probe-verified.log`.
- Tested build hash. `3e2a73184c1e7f47ffd89a88912a1557eb1639a86c4d06cc60dcd08e947ef685`.

That runtime PASS predates the PDFium payload replacement. It proves the UI correction against its recorded build. It does not substitute for the new payload's complete gates.

Two probe failures were unrelated to product behavior. The first used an invalid synthetic source kind and failed setup, recorded in `artifacts/E01-review-draft-preservation-probe-ebe3d0ed-db3c-4ec7-9376-a4ca80e3d819/report.json`. A later exact accessible-name lookup timed out while its screenshot showed the note preserved, recorded in `artifacts/E01-review-draft-preservation-probe-b43224fc-11c1-4929-8cc0-80c3b9a0ac8b/report.json`. The successful probe reads the same textarea through its containing label and compares the same entered note after the same source mutation.

**Transitive dependency ownership.** The earlier Mediabunny module build imported Node filesystem APIs. Unpdf also contained `process.getBuiltinModule` calls for filesystem and module loading. Selected byte APIs and emitted tree shaking did not satisfy the complete-graph requirement. The current browser Mediabunny and inline PDFium dependencies remove those observed host capabilities. `artifacts/e01/review/pdf-node-loader-inspection.json` preserves the unpdf call-site evidence.

**Architecture guard gaps.** The first dependency-loader guard accepted computed and aliased loaders. The first alias check missed a quoted duplicate resolver. Those findings are resolved by the current focused results above. Historical accepted-bypass results remain in `loader-guard-before-fix.json`, `loader-guard-additional-before-fix.json`, and `alias-config-before-fix.json` under `artifacts/e01/review`. They are historical failures, not current blockers.

The parser re-export concern was corrected before the reviewer executed its fixture. The current rejection was observed. This review does not claim that an older checker accepted that fixture in an executed test.

## Earlier functional checks and scope

Before the dependency replacement, the reviewer ran the parser, owner, Renderer helper, and shared contract suites. All 62 tests passed across four files. `artifacts/e01/review/focused-tests.log` retains the output. The command was `node node_modules/vitest/vitest.mjs run tests/main/content/import-processing.test.ts tests/main/content/import-owner.test.ts tests/renderer/content/imports.test.ts tests/shared/content/import-contract.test.ts`.

Those tests covered ZIP count and span disagreement, local record validation, inflated size and CRC checks, alternate DOCX coverage, Buffer-backed PDF input, cloud CAS reconciliation, revoked-window original saving, account changes, restart recovery, corrections, publication preservation, and strict chunk contracts. Their parser callbacks simulate transcription. They do not prove real speech recognition or silence detection, and the older PDF tests do not accept the replacement engine.

The reviewer inspected these surviving runtime reports and their actual assertions.

- `artifacts/E01-document-workflow-64fdec53-6a24-4fdb-a0c8-040682c7a15b/report.json` records PASS for destination retention, TXT and DOCX import, correction history, unchanged saved originals, candidate adoption, and process restart.
- `artifacts/E01-live-recordings-and-documents-1e4a65a8-7c1b-4de4-a80e-60ef29e633f9/report.json` records PASS for real transcription, timestamps, and normalized playback across WAV, MP3, M4A, MP4, and MOV in that earlier scenario.
- `artifacts/E01-real-cloud-account-isolation-17491b6e-d12a-44f3-828c-e81234bdd008/report.json` records PASS for retained cloud bytes and extraction, second-account denial by source UUID, and exact original-account restoration after restart.
- `artifacts/E01-document-workflow-b642582c-8339-4fab-a9f0-1443bf5b9db9/report.json` records the expanded document PASS against the same build hash as the review-note fix. It adds bundled PDF extraction with partial coverage, saving a retained original with no usable text, passage-draft retention through save and search, and fresh passage review after correction. The source also asserts that unsaved review notes survive.

These reports retain their original payload hashes. They do not claim that the later PDFium payload or later expanded live scenarios passed. Windows and macOS remain outside the verified scope. The reviewer did not run broad architecture, packaging, or build checks while the coordinator ran final gates.

## Decision trail truth

The decision trail's evidence paths existed when checked except for the PDF paths on rows 8 and 9. Row 10 explicitly supersedes both with `artifacts/E01-PDF-original-exception-736d3a22-13e9-4a9b-b0af-ec0d647e5edc/report.json`, which exists. That report records a successful diagnostic probe whose inspected import state was failed with unreadable. It proves the old parser failure was observed, not that the import succeeded.

`artifacts/e01/tests.log` preserves a historical availability-test timeout, with 270 passing tests and one failure. Its decision row says verification continues. `availability-recheck.log` records six passing availability tests. `parser-tests.log` records the historical 44-test parser pass. `processing-owner-services-final.log` records 156 passing focused tests. These labels match their surviving files. The latest dependency replacement requires new final evidence and an updated completion handoff.

## Scoped comment review

No new explanatory comments or inline policy suppressions in the reviewed diff require removal. Provider URLs are string literals. Existing comments outside the added diff stayed out of scope. Zero comments were deleted or restored. No comment refactor or encoding work remains from this review.

The Prove It Works principle required an actual Electron draft-loss reproduction, observed post-fix behavior, direct dependency inspection, and retained focused guard results. Source inspection and earlier artifact hashes are not reported as proof that a later payload passed its runtime gates.

## Scoped Forge concurrency addendum

PASS for the tooling-only change in `forge.config.cjs`. The exact diff adds only `concurrent:false` to the existing VitePlugin configuration. Main and Preload source entrypoints, their config files and target names, the desktop Renderer config, ASAR setting, and executable name are unchanged. The three Vite config files continue to own the same boundary and bundle gates. No process-root edge or artifact mapping changes in this diff.

The installed plugin declares `concurrent?: boolean | number` in `node_modules/@electron-forge/plugin-vite/dist/Config.d.ts`, lines 37 through 43. Its description explicitly recommends limiting concurrency for packaging memory constraints. The implementation reads `this.config.concurrent ?? true` for build and Renderer task groups in `dist/VitePlugin.js`, including lines 309 and 342. Setting false changes scheduling and preserves the configured tasks and their error handling.

This addendum is a direct source and installed-option review. The reviewer ran no build or broad checks for it and does not claim the coordinator's in-progress serialized build has completed.
