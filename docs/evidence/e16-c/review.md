# E16-C independent review

I used a read-only snapshot of the shared E15 checkout, including the untracked batch implementation and E16 specifications. I excluded secrets, build products and test evidence. I reconciled the C changes against the actual shared E15-C, E16-A and E16-B files. The accompanying hashes identify changed files on each side of that last merge.

## Implementation and review

Four scoped Mistral Vibe CLI sessions worked in separate directories. They implemented Main row handling and provider integration, imports and their tests, Renderer controls, and repurposing lifecycle and payload tests. All four exited successfully. I coordinated the schemas, commands, generated bridge, database validator, CI and integration. I reviewed the individual diffs, resolved the final merge and added independent checks.

- Replaying an operation with different preference references could acknowledge a different selection. Main now compares the stored row selection before replay. The retry starts without memory until the creator reviews it.
- A check at enqueue time could miss a pause before correction. Main rechecks ownership, account, attempt version and effective preferences before each provider call. Account dispatch reloads the authorized workspace. Completion uses the existing compare-and-set. A request already admitted can reach a provider before another device observes the change.
- Revocation originally reached completed work. It now invalidates only affected queued or running rows. The saved candidate ID identifies the suggestion even when retries have identical wording. A changed selection needs acknowledgement before accepting that wording.
- The Renderer now retains consent on an unaffected row during a settings refresh. Revoked single outputs allow an explicit retry. Imports require an active source and destination and a fresh source version. A copy contains no passage or pattern pointer.
- A nested SQL query could resolve the wrong value when comparing preferences. Qualifying the workspace column preserves unrelated writes. The validator also rejects extra attempt data, malformed or duplicate references and changed identities during a transition.
- An initial schema construction failed the shared policy check. The schema now uses the permitted declarative form. No policy or exemption changed. The first narrow-window test needed to open the Output tab and locate the destination scope by its accessible role. The scenario now checks the Linux profile path used by Main on both launches.

## Acceptance coverage

| Cases | Synthetic observation |
| --- | --- |
| WM01–04 | Legacy reads, separate activation, project and channel resolution, overrides and exclusions run in the combined writing suites. |
| WM05–08 | Adapter tests inspect generation, correction and both reviews. Owner tests exercise stale versions, a second account client, retry, acknowledgement, forget and survival of accepted drafts. |
| WM09–11 | The combined pattern suites cover evidence identity, exclusions, ties, invalid references, timeout, cancellation and account changes. A separate import case strips all pattern pointers. |
| WM12 | Two LinkedIn rows stop when their rule is paused. X and manual outputs can be accepted. After forget and restart, a stale retry is refused and a fresh attempt without memory changes only its row. Electron also exercises the opposite channel order. |
| WM13 | Destination review, fresh identity, paused state, duplicate and quota refusal, stale source, distinct active projects, edit and forget independence, and no source links. |
| WM14 | Isolated PostgreSQL exercises the combined workspace, stale and unauthorized writes, immutable attempt identities, rollback protection and a pattern-derived source with an independent copy. Account schedules and owner fixtures simulate races. |
| WM15 | Narrow-window keyboard controls exercise row review and import. The writing workflow covers preference management. This is partial accessibility evidence. |

Hosted upgrade, physical multi-device timing, live model behavior and the consented pilot remain unverified. No deployment, live provider request or participant contact took place. Keep account rollout gated.

The stock verification doctor failed its profile equality assertion. A scratch copy changing only that expected path passed. The first package run lacked native window utilities. The rerun used isolated xdotool and ImageMagick through the package checker’s existing DUNE_NATIVE_TOOLS option. All seven checks passed, including the hardened native launch, screenshot and clean close. The original full negative command was not run to completion for C. The general and capture rejection fixtures ran separately.

The first end-to-end security run stopped at Git revision discovery because the isolated source copy had no Git metadata. A local scratch snapshot supplied that metadata. All six groups passed on rerun without changes to the security tests or app. The implementation patch excludes this evidence and the status entry.
