# E01 pull request verification

[PR #5](https://github.com/f1shyfang/content/pull/5) contains E01 uploads and transcription. It integrates main `e62671d` through product commit `c8dd88e`. Both integration reviews pass. The calendar, token-rotation fix, queued source-checkbox fix, all 52 named commands, and their generated surfaces remain intact.

## Local verification

The final merged product passes the production build, four process typechecks, complete source and bundle gates, lint, generated consistency, tooling typecheck, 318 unit tests, six Preload tests, six generator checks, all six required Electron groups, and seven package checks. The Content group includes both E01 and calendar scenarios. The native package launches, renders, and closes with hardened fuses.

Real cloud checks retain the optional calendar, original bytes, and extracted revision. A separate account cannot access the source, original, normalized audio, or save capability. A fresh process restores the original account and calendar exactly.

Recovery, verification-runtime, and scaffold Electron checks passed after the first calendar integration. The later main update changes the source-checkbox capture and adds independent verification tools. Their gate and scaffold implementations remain unchanged.

The earlier 456-fixture architecture rejection run remains valid historical evidence. Policy, gates, and ownership checkers are unchanged. Current merged source and bundle gates pass. No new full rejection sweep is claimed for this merge.

The [machine-readable summary](evidence/e01-pr-main/summary.json) records exact scope, source hashes, reports, and unavailable checks. [The original E01 ledger](e01-acceptance.md) remains the implementation baseline.

## Live transcription and retained failures

The first integrated package completed all 17 live E01 assertions on an unchanged rerun. The initial run failed because the transcription changed "clearer" to "clear". That minor real discrepancy remains a FAIL report. No assertion or product deadline was relaxed, and exact or verbatim transcription accuracy is not claimed. Originals, automatic provenance, uncertainty, and creator review remain necessary.

The final Main and Preload bytes are identical to that live-tested package. The final Renderer package separately passes all six required Electron groups and seven package checks. Component hashes establish the scope of the retained provider proof.

A non-login verification shell selected unsupported system Node 18 and failed in the test tooling. Those failures remain separate. The corrected Node 26.13.0 Electron and package runs pass without product changes.

## GitHub state

GitHub reports the PR mergeable and open for review. Its hosted Linux check is UNAVAILABLE because GitHub refuses to start the job after recent payment failures or a spending-limit block. No workflow step ran. Copilot review is also UNAVAILABLE because its remaining quota is exhausted. Independent source reviews passed, and the inspected inline review-thread list is empty.

The PR remains unmerged. Hosted CI must run after the account billing or spending-limit issue is resolved. No CI check, process boundary, or sandbox requirement was disabled.
