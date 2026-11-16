# E01 acceptance

The delivered scope is the three E01 milestones in [the product handoff](e01-product-handoff.md). [The walkthrough](e01-uploads.md) lists supported formats, concrete limits, recovery, and maintenance requirements. The implementation retains the existing F01–F34 workflow. This ledger records the original E01 baseline before main integration. [PR verification](e01-pr.md) records the later combined calendar/source tests, current local checks, and hosted-CI blocker.

## Product requirements

| Requirement | Result | Evidence and scope |
| --- | --- | --- |
| E01-01 import destinations | PASS | Real Electron imports from project and library. Navigation preserves the captured destination. |
| E01-02 formats and limits | PASS | All eight formats have real representative parser fixtures. Live Electron exercises each format. Unsupported codecs, encryption, malformed data, excessive duration, byte declarations, output limits, foreign-language documents, and ZIP expansion attacks are rejected. |
| E01-03 preparation status | PASS | Upload, queued processing, active work, partial results, failure, cancellation, and completion are distinct. No-text originals retain no current source revision. |
| E01-04 retained originals | PASS | Real native file writes match original bytes after corrections. Full process restart restores originals. Normalized recording audio plays under production CSP. |
| E01-05 transcription | PASS | Real OpenAI transcription for all five media formats preserves the synthetic recording's next-action wording and its no-measured-results qualification. Automatic origin and uncertainty remain visible. Unit callbacks are explicitly simulated. |
| E01-06 timestamps | PASS | Real transcript passages carry provider timestamps, and timestamp controls seek the normalized player. Corrections retain timing. Brief excerpt selection includes passage references. |
| E01-07 speaker labels | PASS | Main maps provider labels to neutral labels. Explicit speaker correction creates another revision and retains timing. Attribution remains visibly unverified until corrected. |
| E01-08 document extraction | PASS | TXT and DOCX body text and PDF selectable text work in bundled Electron. Partial PDF coverage and unsupported DOCX body content remain explicit. No OCR is claimed. |
| E01-09 corrections and review | PASS | Earlier revisions survive. Main blocks approval without current passage fidelity and suitability checks. The visible form supports review again after source corrections without losing unrelated unsaved notes. |
| E01-10 existing workflow | PASS | Imports enter normal source search, project selection, excerpts, review, approval, and actual selected-source chat. Cross-project reuse has an owner regression. |
| E01-11 recovery and duplicates | PASS | Owner tests cover exact chunk replay, completed retry, cancellation before late results, account changes, restart recovery, cloud observers, and unrelated cloud compare-and-set conflicts. |
| E01-12 safe reprocessing | PASS | Real Electron creates a candidate, preserves current corrections, and requires deliberate adoption. The earlier corrected revision remains available. |
| E01-13 connected sources | PASS | Archive and reuse regressions retain original bytes and source revisions. Actual publication bodies remain unchanged after later transcript corrections. |

## Acceptance scenarios

| Scenario | Result | Verification |
| --- | --- | --- |
| 1 recording through approval | PASS | Live transcription, passage review, approved piece, speaker correction, and publication snapshot checks through the production bridge. |
| 2 document to library | PASS | Visible TXT, DOCX, and PDF imports in real Electron. |
| 3 original after correction | PASS | Exact saved bytes and restart readback. |
| 4 timestamp navigation | PASS | Visible player metadata, timestamp selection, and no playback error for all five media formats. |
| 5 speaker correction | PASS | Neutral provider labels and explicit creator label revision. |
| 6 useful refusal | PASS | Real parser refusal fixtures and safe stage-specific UI messages. |
| 7 no usable content | PASS | Real no-text document remains failed with retained original. Real media fixtures verify missing audio, and a live silent WAV produces `noSpeech`. |
| 8 incomplete coverage | PASS | PDF results always declare partial coverage. Mixed and oversized-image cases cannot become complete. Unsupported DOCX content also declares partial coverage. |
| 9 leave, return, recover | PASS | Real navigation and process restart plus owner recovery and idempotency regressions. |
| 10 protected reprocessing | PASS | Real candidate comparison and adoption preserve corrected history. |
| 11 renewed review | PASS | Visible passage checks and owner-side approval invalidation. |
| 12 historical publication | PASS | Saved publication body and prior piece wording remain unchanged. |
| 13 imported-source chat | PASS | Actual provider discussion uses the selected imported revision and remains an open proposal. |
| 14 stable destination | PASS | Project association is checked after navigation. |
| 15 independent E01 | PASS | The workflow uses neither E03 nor E04. |
| 16 account isolation | PASS | Real second account cannot read another account's source, original, normalized audio, or original save capability by UUID. A fresh process restores only the original account. |
| 17 pasted sources | PASS | Existing Content unit and real Electron workflows continue to pass. |

## Verification gates

The final machine-readable results and source hashes are recorded in [the evidence summary](evidence/e01/summary.json). Individual reports preserve the actual assertions, runtime versions, build hash, process exits, and Renderer errors.

| Check | Result |
| --- | --- |
| Fresh locked dependency install and explicit Electron setup | PASS |
| Generated consistency | PASS |
| Independent shared, Main, Preload, and Renderer typechecks and pre-emit boundaries | PASS |
| Production lint | PASS |
| Unit, Preload, and generator tests | PASS, 293 unit tests, six Preload tests, and six generator checks |
| Production build and complete bundle/source provenance audit | PASS |
| Existing required Electron groups | PASS, six groups including the E01 document journey |
| E01 live journey | PASS, 17 assertions and full-process restart |
| Real cloud isolation and restoration | PASS |
| Package payload, packaged E01, fuse audit, and hardened native launch | PASS, seven checks |
| Full architecture rejection suites | PASS, 456 fixtures across process, executable source, storage, shared policy, and Content capabilities |
| Tooling typecheck | PASS |
| Independent review | PASS, reproduced regressions corrected and rerun |

## Limits and remaining boundaries

Limits are one MiB per original, 60 seconds per recording, 100 PDF pages, 300 passages, 48,000 extracted characters, and four MiB per workspace. Multiple imports share that aggregate quota. These limits support short clips and small documents, rather than full interviews or typical large phone videos. MOV, MP4, and M4A require one AAC track. WAV requires PCM.

PDF coverage is always partial. Local document language detection is fallible; uncertain short language is labelled partial. Transcription and grounding remain model outputs requiring creator review. The acceptance fixtures establish representative behavior, not universal transcription accuracy or word alignment. The parser unit suite uses simulated provider callbacks. A separate silent WAV passes through the real production transcription service and produces `noSpeech`; missing-audio and byte/container checks use real files.

`gpt-4o-transcribe-diarize` is scheduled to retire on 26 February 2027. A replacement needs equivalent timestamp and speaker verification before then. The existing configured API key is required for recordings and chat. No source text, original, or credential is placed in a public bucket or browser store.

Windows, macOS, hosted CI execution, and a human creator pilot are UNAVAILABLE in this run. The pilot remains deferred under the product handoff. Linux native ASAR integrity verification is unsupported and is not claimed. Native Save selection is substituted with an owned path in automated scenarios; actual file writing and contents are checked. Synthetic cloud accounts and their mode-600 fixture remain separate from production accounts. No email is sent because the test requires automatic confirmation.

The decision trail is [append-only](e01-decisions.tsv). Two incorrect PDF evidence paths are explicitly superseded by the following correction row. Execution-host replacement removed early temporary reports; those reports are not used as final proof. The current lockfile was reinstalled in an isolated prefix with lifecycle scripts disabled. Electron setup was run separately in the worktree. The full unit rerun uses a 30-second test harness timeout because concurrent architecture suites triggered an unrelated default five-second CLI availability timeout. Product and IPC timeouts are unchanged. Historical failed tests and locator failures remain in `artifacts/e01` and their individual runtime reports. The storage ownership report passed all 36 production fixtures before the parser-only replacement. Its owner and ownership checker did not change afterward; a redundant rerun was stopped. Original baseline evidence remains unchanged.
