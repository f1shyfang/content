# E15-C verification

## Scope and release decision

C1 covers planning, generation, comparison and atomic draft creation. C2 records local evidence. All examples use synthetic text. Hosted upgrades, live model behavior, creator timing and public publishing have no local substitute. No deployment, public post or participant contact took place.

[The local gate record](evidence/e15-c/summary.json) identifies the exact build, package and environment. [Vibe job records](evidence/e15-c/vibe-results.json) include the discarded test run and its replacement.

Keep account writes gated. Before setting `CONTENT_REPURPOSE_ACCOUNT_ENABLED=1`, apply the final [repurposing validator](content-repurpose-cloud.sql) after Research in an isolated hosted workspace. Check legacy and combined records, reject an older writer, then verify a rollback reader can still open groups and receipts with generation disabled. Repeat assisted checks with an authorized live provider. The creator pilot in the [release plan](e15-content-repurposing-plan.md) remains open.

## Acceptance matrix

The owner tests call the real Content store. Account races use two independently opened owners sharing a synthetic compare-and-set service. The GUI checks run real sandboxed Electron processes with temporary, separate profiles. The assisted fixture handles the provider transport in test Main and records the synthetic requests. It does not establish live provider quality.

| Case | Local evidence |
| --- | --- |
| RP01 | The offline and assisted Electron flows record a publication, move the parent draft, then reopen the older version. The later wording stays out of the requests. |
| RP02 | Manual owner tests cover both channel conversions, exact whitespace and segment order. The offline Electron flow creates drafts without a provider. |
| RP03 | Provider fixtures check UTF-16 offsets, repeated passages, imported, web and converted Idea sources, clipped locators and excluded material. |
| RP04 | Owner and renderer tests cover pending saves, missing material, archived and foreign projects, invalid offsets and split surrogate pairs. |
| RP05 | Provider tests reject unsupported claims, explanations, invalid review data and wrong channels. A failed row keeps manual editing available. |
| RP06 | A four-send test edits a completed sibling while another runs, rejects one, stops one, ignores its late result and admits one retry. Separate cases stop a queued row and end the queue on provider loss. |
| RP07 | The assisted desktop flow selects two outputs in reverse click order, compares the reviewed results, edits one, dismisses a third and checks the exact pair of receipts after restart. |
| RP08 | Simultaneous overlapping selections from two account owners and a replay from the first owner leave the losing subset untouched. |
| RP09 | A committed replacement loses its acknowledgement. After restart and a child edit, replay returns the original ordered mappings. Changed choices or a changed group version conflict. A lost enqueue acknowledgement makes no provider call. |
| RP10 | The combined suite changes the source list, source head, brief, included brand and parent. A later parent revision alone leaves the recorded publication usable. |
| RP11 | The owner approves one child, plans another, checks approved delivery text, records a publication locally and restores the parent. Reviews, plans, publications and receipts stay independent. |
| RP12 | Piece slots, encoded request size and E01 reservations are checked separately. At 3,999 revisions the wire node budget fails first. The revision-cap check therefore calls the production acceptance transition directly and verifies zero piece creations. |
| RP13 | Account epoch changes, remote stop, interruption, restart and lost commits exercise owner isolation. The synthetic account service forbids device I/O. |
| RP14 | A combined owner round trip includes an E01 import, E02 web capture, collection and private highlight, Ideas, Calendar, Chat, a group and a child. Corrupt membership, ordinals and digests fail closed. PostgreSQL checks cover legacy upgrades, account isolation and incompatible writes. |
| RP15 | The 420-pixel desktop flow uses keyboard comparison and selection, checks the retained text range, dismisses and reopens, verifies unchecked defaults, and requires a specific duplicate acknowledgement. |

## Implementation and review

Mistral Vibe CLI supplied the initial owner, queue, comparison panel and batch tests in separate scratch directories. The initial headless approval mode skipped commands. One test run wrote outside its assigned test scope in scratch. Those Main edits were excluded and a replacement test-only run completed. The four scoped runs finished successfully.

Astra coordinated the contracts, generated API, owner integration, migration, shared editor, workflow checks and independent review. Review separated generation consent from draft selection, removed a duplicate-confirmation deadlock, bound selection to reviewed versions, made queued work stoppable, protected late completions, reconstructed operation digests on load and verified replay mappings after child edits. The tests cover the first exhausted quota and the distinction between row failure and a provider outage.

## Build scope

The Linux package and the 603-test record cover E02 and E15 together. All 257 files in the source, tooling, test and architecture manifest matched the shared checkout after integration. During packaging, a separate E16 writing-preferences change landed. Generated consistency, 676 application tests and 17 disposable PostgreSQL checks passed again on that checkout. The packaged E15 results exclude E16.

Two rehearsal runs initially timed out because the test navigated to Sources before project creation finished. Waiting for the project heading fixed the race. All five workflows passed again on the rehearsal and final builds. The package suite ran with Chromium sandboxing explicitly enabled in an isolated harness. Linux ASAR integrity enforcement is unsupported. The negative fixture count covers the production checker and the capture extension. It excludes the separate full-repository negative suites.
