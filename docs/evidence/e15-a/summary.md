# E15-A manual adaptation verification

This change covers A1, A2 and A3. One set stores one manual output. A device workspace needs neither a provider nor an account. The tested host is Linux x64 under WSL with Xvfb. No hosted changes, publishing, deployment or participant contact took place.

## Verification

| Gate | Result | Evidence |
| --- | --- | --- |
| Older publication first | PASS | The first RP01 fixture failed before the resolver existed. It now reads the published wording after a later draft save. |
| Generated consistency, process boundaries and build | PASS | Normal regeneration and consistency check passed. The production audit covered 145 source files and 1,140 edges. Forge packaging and the final bundle and owner audit passed. |
| Application, preload and generator | PASS | 526 application tests in 54 files, 6 preload tests and 6 generator tests passed in the shared checkout. |
| Typechecks and lint | PASS | All four process programs, the tooling program, the focused tests under strict TypeScript, and repository lint passed. |
| Negative architecture checks | PASS | Seven deliberate violations failed as expected. The cases covered type-only process imports in both directions, Shared, generated Preload, direct filesystem access, browser storage and network access. |
| PostgreSQL compatibility | PASS | The disposable PostgreSQL run accepted legacy, Calendar, Ideas, Chat, Web, Research, browser selection and adaptation data. It rejected invalid shapes, dropped sets, changed origins and reverted receipts. |
| Sandboxed desktop | PASS | The device-only workflow passed across three distinct Electron processes with Chromium sandboxing, isolation and web security enabled, Node integration off and an ephemeral session. Web capture, Research and all six existing Electron groups also passed. |
| Linux package | PASS | All seven checks passed, including byte equivalence, hardened fuses and native launch, render and clean close without an inspector. The first native check was unavailable until the Ubuntu xdotool and ImageMagick packages were verified and extracted locally. Linux ASAR integrity is unsupported. |
| Hosted account migration and live provider | UNAVAILABLE | The account gate defaults off. No hosted writes or live provider calls were made. |

The local evidence is in `artifacts/e15-a/`. See `repurpose/report.json`, the three phase screenshots and traces, `package/report.json`, `combined-negative.log`, `final-postgres.log` and `e15-only.patch`. The private scratch baseline was `2f28a8a5566942639e3f66b50d0054bc71eced8f`. The patch uses the later E02-integrated baseline. The production build ran in isolation to preserve the concurrent builds. After normal regeneration, all 268 files in `build-inputs.json` matched the checkout. The final Research test was synchronized after packaging and included in the shared test run. A separate E15-B integration subsequently changed the working tree. These results and the local package cover the recorded E15-A snapshot only.

Node 26.13.0 and Electron 45.3.2 produced a Linux x64 package with app.asar SHA-256 `752a5f0c7dc819e97d302b9bf65f5b86d77bc286b06d3cd0e0148642001cc866`.

## Acceptance evidence

| Cases | Checks |
| --- | --- |
| RP01–RP04 | Recorded revision versus newer draft, both manual conversions, exact UTF-16 selections beside emoji, CRLF normalization, transcript and web passage clipping, Idea provenance, wrong projects, pending saves, archived projects and malformed ranges. |
| RP07, RP15 | Manual editing, dismissal, reopening, keyboard selection and comparison at 420 pixels, duplicate confirmation and direct history links. |
| RP08–RP10 | Two synthetic account clients race a compare-and-set. Lost acknowledgement, restart, replay after child edits, changed payloads, stale revisions, source changes and unlinking leave the prior data intact. |
| RP11 | Parent restore, approval, calendar, copy, export and publication are independent. The export test injects the delivery adapter and checks exact JSON. Adapted pieces contain only the channel and segments. |
| RP12 | Piece capacity, encoded input, workspace bytes and outstanding import reservations. The revision cap is tested directly at the domain boundary since the wire node cap can be reached first. |
| RP13 | The test switches the synthetic account epoch during a held save. The old account receives the write, the new session receives no private result, and device storage stays empty. |
| RP14 | Legacy and combined workspace reads, invalid reference rejection, historical duplicate validation, migration replay, account isolation and incompatible writer rejection. |

The RP05–RP06 provider cases and all assisted, batch and multi-output portions of other cases are outside A. No full repository-wide negative sweep is claimed.

## Implementation and independent review

Mistral Vibe CLI 3.2.1 ran three separate headless jobs in isolated copies for tests, Main ownership and Renderer. All three finished with exit code zero. The [job record](vibe-results.json) lists their session IDs and times. The test job contributed the owner fixtures and transition tests. The Main job contributed the transition module, handler routing and store integration. The Renderer job contributed the editor, model, styles and entry points.

Astra coordinated schemas, named commands, generated files, account rollout, migration and integration. Independent review corrected double clipping, historical unlink handling, unsafe source copying, oversized joins, stale acknowledgements, duplicate confirmation, receipt validation, account isolation and private export fields. Additional checks covered the actual workspace file across process restarts, narrow keyboard operation, parent navigation and migration compatibility. The initial red fixture and export regression are retained with the local evidence.
