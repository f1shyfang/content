# E16-B pattern discovery review

The working tree started at `01c7ff2` with E02, E15 and E16-A changes. A read-only snapshot of the in-progress A implementation and both untracked E16 documents established the baseline. The integration used a three-way merge against the final A sources after its thread finished. The coordinator regenerated the two bridge aggregates. No new package, permission or architecture exemption was needed.

## Vibe CLI implementation and Astra review

Separate headless Vibe CLI runs wrote the eligibility and detector code, the optional analysis owner and adapter, the Renderer flow and the test fixtures. The first UI run reached its turn limit and exited 3. Its extra Main changes stayed in its isolated copy. A Renderer-only run completed successfully. The local, AI, Renderer-only and test jobs exited 0. Some headless worker checks could not obtain tool approval. Astra reviewed and tested the integrated implementation independently.

- Fixed the edit comparison to use the assistant's proposed change and its verified accepted wording. The original implementation could compare an earlier saved draft with the result. Selected replacements now show only the affected text.
- Added checks for current approval, target and channel, excluded passages and duplicate pieces. Restricted inferred removals and substitutions to conservative style signals. Verified neutral and contrary cases separately.
- Replaced whole-passage AI evidence with exact validated spans. Main derives supporting identities from the original finding index and refuses invalid references. The byte limit covers the full serialized user payload. The only user data in it consists of retained passages, temporary labels and comparison sides.
- Added cancellation, expiry, authorization and stale-selection guards. Rechecked cloud state before dispatch and kept preference commits on A's ordinary save path. Missing historical examples do not prevent local recovery. Existing mismatched identities fail validation.
- Corrected a non-declarative shared schema rejected by the production checker. Adjusted the Electron test to distinguish an editable proposal from earlier read-only proposals and identify the intended Chat panel.

## Acceptance checks

| Case | Synthetic inputs and observed behavior |
| --- | --- |
| WM09 | Two edits supported one opening removal. A third retained the phrase. Duplicate pieces, legacy ambiguity, one or eleven selections and a five-to-five tie yielded no usable finding. Five supporting and four contrary question endings produced the expected counts. |
| WM10 | Repeated openings, closings, wording replacements and final hashtag removals produced reviewable findings. Corrected figures, dates, names, claims, negation, attribution, quoted content and rejected work did not produce rules in the fixtures. Local scans made no provider calls. |
| WM11 | Exercised oversized input, fabricated and out-of-bounds citations, cancellation, late completion, the two-request owner limit, ten-minute expiry, a 30-second stall, account replacement and a changed remote approval. Stale work could not dispatch or save. The transport fixture inspected the serialized request. |

The local detectors cover a limited set of phrases and formatting choices. Automatic masking cannot establish authorship. A valid AI citation proves only that the span exists. The creator reviews the example and edits or dismisses each proposed rule. Every workspace mutation invalidates the current comparison, including an individual save.

## Limits

Hosted upgrades, rollback, live provider quality, physical cross-device behavior and participant trials are UNAVAILABLE. The tests used synthetic data and controlled responses. No deployment, publishing or participant contact took place. Account writes remain subject to A's compatibility gate. Full negative architecture coverage was not rerun for B. Seven isolated probes exercised forbidden Main, Renderer, Preload and shared imports including type-only edges, unauthorized network and storage ownership, and browser persistence.

## Final verification

[Results](summary.json) cover the final combined checkout. The intermediate scratch build printed a passing audit but its shell exited 143. The combined checkout completed the entire build with exit 0. Early Electron runs failed on ambiguous proposal locators and keyboard shortcuts that did not select a passage in the read-only field. The final journey targets one Chat panel, selects all text with the keyboard and a single word with a double-click in another field, and checks the exact exclusion before restoring it. The final report had no Renderer errors.

[Pattern journey](patterns.json) · [Preference regression](writing.json) · [Architecture results](architecture.json) · [PostgreSQL checks](postgres.json) · [Source hashes](checksums.json)
