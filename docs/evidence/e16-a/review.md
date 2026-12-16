# E16-A review and verification

This record covers project and channel preferences, including result history. WM09–13 belong to analysis, repurposing and cross-project copy. They are outside this implementation. Fixtures used synthetic projects, credentials and provider responses. No deployment, hosted migration or creator contact took place.

## How the change was built

I captured the working tree, including the untracked E16 specification and plan, in a private temporary directory. Separate work directories and logs kept the Vibe CLI jobs independent. I checked the E15-B and E15-C integrations, took a second baseline including those changes and compared each target before copying it to the shared checkout. The [file hashes](changes.json) identify the code-only patch relative to that second baseline. Shared contracts, configuration, CI, the combined SQL validator and generated aggregates stayed with the coordinator.

| Vibe CLI job | Contribution and outcome |
| --- | --- |
| red | Wrote the cross-project X rewrite transport fixture. The first run failed on the absent A instruction, with 87 other tests passing. |
| owner | Implemented preference storage, resolution and owner unit tests. |
| provider | Implemented request and service changes. The CLI exited 3 at the 110-turn limit. I completed integration and dispatch checks. |
| manage | Implemented capture and management controls. |
| chat | Implemented composer, history and selection controls. |
| tests | Implemented the store lifecycle fixtures. |

The five other jobs exited 0. Headless approval callbacks prevented some worker-run checks. I ran those independently. Raw transcripts and provider payloads are excluded from this record.

## Independent review by Astra

- Recomputed project, target, channel, purpose, epoch, selection order and version constraints in Main. Added exact application verification for creates, rewrites and selected replacements. Older proposal IDs alone cannot establish a match.
- Kept example text out of generation. Added a separate dispatch guard for authorized workspace reads, including correction, and discarded late work. Tightened stale apply, retry, account-gate and interrupted-operation behavior.
- Removed unsafe test casts and corrected fixture data, version expectations and provider assertions. Tested each context flag on the actual serialized adapter boundary.
- Preserved one-request category exclusions across Chat views and replacement. Added version review for unsaved edits, explicit activation after capture and an authoritative check on uncertain saves.
- Reproduced the missing-example problem with a saved passage, then removed its source in the fixture. The previous owner rejected the workspace. The corrected owner allows edit and forget while rejecting new missing or mismatched links.
- Corrected non-declarative schema initializers caught by the architecture gate. No checker policy, sandbox, process boundary or generated-code exception changed.

## Acceptance evidence

| Case | Local evidence |
| --- | --- |
| WM01 | The pre-integration schema and current schema loaded an identical old workspace. Omitted selections produced no memory field. The earlier strict schema rejected the extended workspace even with empty arrays. |
| WM02 | Sandboxed Electron applied edited wording, verified the exact revision, restarted with memory off and used a new thread. Saved-passage capture ignored unsaved typing. Revision comparison saved both IDs without provider contact. |
| WM03 | Same-brand project isolation, both channels, foreign IDs, stale epoch, account replacement and no account-to-device fallback are covered by owner and transport tests. |
| WM04 | Owner tests cover both-channel precedence and exclusions. Electron retained the prompt, individual exclusion and whole-request choice across both composers. |
| WM05 | The adapter captured generation, rejected first result, grounding review, correction and second review. It tested brand, brief, draft, history and editorial review individually, plus no other context and memory off. |
| WM06 | A fabricated-result instruction provided no grounding evidence. Controlled unsupported verdicts blocked completion. Live model behavior remains unmeasured. |
| WM07 | Store and adapter tests cover changed selections, dispatch revocation, remote forget, late completion, retries and explicit acknowledgement before stale apply. |
| WM08 | Electron checked pause, resume, changed and unavailable labels, individual forget, paused-project clear and restart. Existing revisions and unrelated projects survived. |
| WM14 | A controlled two-owner race reconciled a lost write acknowledgement, then observed deletion before further dispatch. Quota and old-writer checks used owner tests and disposable PostgreSQL. Hosted rollout and actual devices remain unverified. |
| WM15 | At 420 CSS pixels Electron checked horizontal overflow and used the keyboard for management, including manual creation, edit, pause, resume, forget and clear. Cross-view exclusion was checked with keyboard and pointer. A full assistive-technology audit was outside this run. |

Use the [creator and recovery guide](../../e16-writing-preferences.md) before rollout. The account flag remains off by default. A provider dispatch already made cannot be recalled. An accepted draft, independent message or exported copy can retain similar wording.
