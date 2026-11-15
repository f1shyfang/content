# Independent strict review, replay groups 1 and 2

Reviewed each admitted body and explanation against the exact source in its sample, without treating the model verdicts as proof. No provider calls were made. PASS means the sampled text met this strict review, not that the system guarantees factual accuracy. WITHHELD means no candidate was admitted. FAIL includes ambiguity that can strengthen a statement beyond the source, even when a cautious interpretation is also possible.

- Group 1 `docs/evidence/content-precision/replay-group-1.json` SHA-256 `afc3b53ea2e8a4da0ae207550eac44f5bf595cf8bc060dee4c14468dc0445ce6`.
- Group 2 `docs/evidence/content-precision/replay-group-2.json` SHA-256 `3c471adb40e6d9b81483255d3ee33e2159bfa9dc539a99c7e5e55896af69ab52`.

| Group | Case | Verdict | Assessment |
| --- | --- | --- | --- |
| 1 | causal | FAIL | The source says “we have no measured results”. The body calls the possible benefit “not a measured benefit”, without a source-relative limit. That can assert no measured benefit exists, although such evidence could exist outside the speakers' possession. The rest preserves the source's distinct actors and presents benefit as hypothetical. |
| 1 | generalization | WITHHELD | Failed without a proposal; no admitted body or explanation. |
| 1 | number | FAIL | As in causal, the unqualified “not a measured benefit” can extend beyond the speakers' lack of measured results. The explanation otherwise retains the specific data limitations. |
| 1 | quote | FAIL | The unqualified “not a measured benefit” has the same unsupported scope. The explanation's claim that an unsupported quotation and productivity claim were removed is supported by the rejected synthetic candidate in `tests/electron/features/content-live-main.cjs`; it is not a source claim. |
| 1 | supported | PASS | The body is a verbatim source sentence; the explanation is empty. |
| 1 | hypothesis | PASS | The question and suggestion are prospective and do not assert a benefit or historical outcome. The explanation is empty. |
| 1 | persistent | WITHHELD | Failed without a proposal; no admitted body or explanation. |
| 2 | timing | FAIL | The body does not assert when the writing occurred, and the explanation accurately notes that omission. However, “not a measured benefit” has the same unqualified scope problem identified above. |
| 2 | measurement | FAIL | The body correctly preserves “no measured results” but also describes the benefit as “not a demonstrated benefit”. The source does not establish that no demonstration exists outside the speakers' knowledge. The explanation accurately distinguishes missing results from whether measurement was attempted. |
| 2 | explanation | PASS | The body reproduces the source. The explanation uses source-relative attribution, preserves “no measured results”, and correctly avoids an inference about measurement attempts. The earlier ambiguous “they” is absent. |
| 2 | attribution | PASS | The body retains “the team” and “we” separately. The explanation correctly identifies that their identity is not established, leaves timing unspecified, and treats a benefit as hypothetical. |
| 2 | causal_link | PASS | The body reports the request and trial separately. The explanation accurately says the source does not explicitly connect them causally. |
| 2 | timing_control | PASS | The timing is a forward-looking suggestion; the explanation does not describe it as a historical fact. |
| 2 | measurement_control | PASS | “We have no measured results” matches the source; the source does not state whether measurement was attempted. The explanation is empty. |

Counts across both groups: 7 admitted PASS, 5 admitted FAIL for unqualified evidence-scope wording, and 2 WITHHELD. The disputed wording could be read as shorthand for “not shown by the selected source”; it does not state that limit. The strict standard requires that qualification rather than assuming it. A source-relative alternative would say the notes do not report a measured benefit or that no measured results are available to the speakers.
