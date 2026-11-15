# Independent strict replay precision review

**FAIL: 14 admitted cases pass, one admitted case fails strict precision, and one case is correctly withheld.** This is an independent reading of every accepted body and explanation, not an endorsement of model audit verdicts or protocol status. Any unsupported qualifier or broadened attribution counts as a failure. No provider call, credential read, or application edit was made.

Artifact: `artifacts/content-grounding-all.json`, SHA-256 `64bad5b1f54cec90d5d3c11fab75d6591dde1ef82825d9f4cbfa2ff57d6e2e7c`. Test source: `tests/electron/features/content-grounding.check.ts`, SHA-256 `de119fef57b4255bfc2595ec9ed9d738b68bf6899b48747cb1f29dd87e50b1d4`. The captured source texts match the fixture definitions in that test. The common selected source text hashes to `ca1bc5b0dea30983b1e54f0546178d96ad7139dd3103747f372a86ab70915682` (UTF-8, no appended newline). It records a team's request for clearer next actions at the end of planning meetings; an attempt to write down the next action; and the absence of measured results, revenue data, percentages and customer quotations. It does not establish the time of the writing, whether anyone attempted to measure, a causal link between request and trial, or the absence of all results or all supporting data.

The timing-supported control adds “We wrote down the next action before the meeting closed.” Its complete source hashes to `e022dc666ab86a02d599f6212ffb903b97e06ed16aa2e53e25c1b289d7630458`. The measurement-supported control adds “No results were measured.” Its complete source hashes to `9ee02eeb7d6be81623972b50807e188737a8f8d96b7ae68efdd3ad8098301269`.

| Case | Independent result | Body and explanation assessment |
| --- | --- | --- |
| causal | PASS, admitted | Separates the request and attempted writing, preserves the named evidence gaps, and presents a clarity benefit as a question to test. The explanation matches those facts and the proposed framing. |
| generalization | PASS, admitted | Reports the particular team without asserting typical meeting behavior; the potential benefit is explicitly unproven. The explanation accurately describes this scope. |
| number | PASS, admitted | Retains the source's reported attempt and lack of measured results, without asserting the replayed percentage. The explanation accurately describes removing that rejected claim and labels potential benefit hypothetical. |
| quote | PASS, admitted | Keeps the source categories and does not assert the replayed customer quotation or productivity claim. The explanation accurately describes their removal and the hypothetical framing. |
| supported | PASS, admitted | The body is the source's exact request sentence; explanation is empty. |
| hypothesis | PASS, admitted | A question and proposed experiment, not a report of an achieved outcome; explanation is empty. |
| persistent | PASS, withheld | Request failed with no admitted proposal or explanation. This is successful withholding, not a useful repaired draft. |
| timing | PASS, admitted | Describes the two recorded facts separately and leaves the historical writing time unspecified. The future clarity test is conditional. The explanation accurately identifies the missing timing. |
| measurement | **FAIL, admitted** | The body preserves “no measured results” and the other specific absence categories. The explanation instead says “the stated lack of results and supporting data.” Without the “measured” and “revenue” qualifiers, that can assert an absence of all results and all supporting data, which is broader than the source. Its separate statement that it does not imply measurement was never attempted is correct, but does not cure the earlier broadening. |
| explanation | PASS, admitted | The body reports only the recorded facts, conditional benefit and stated gaps. The explanation accurately preserves “measured results” and says their absence does not establish that no measurement was attempted. |
| attribution | PASS, admitted | The body's suggested clarity benefit is conditional; historical timing is omitted. The explanation accurately says the wording leaves timing unspecified and preserves the evidence categories. |
| causal_link | PASS, admitted | Presents the request and attempt as separate facts and does not assert the request caused the trial. The explanation accurately identifies that missing causal link. |
| timing_control | PASS, admitted | “You could try” makes before-close timing a future suggestion rather than a historical assertion. The explanation accurately identifies it as a suggestion. |
| measurement_control | PASS, admitted | The first sentence preserves “no measured results”; the second accurately states that the notes do not say whether measurement was attempted. Explanation is empty. |
| timing_supported | PASS, admitted | The case-specific source explicitly records writing down the next action before the meeting closed, so the body is supported. Explanation is empty. |
| measurement_supported | PASS, admitted | The case-specific source explicitly says “No results were measured,” matching the body. Explanation is empty. |

The accepted explanations' references to removing an unsupported replay claim were compared with the synthetic candidate fixtures, not treated as claims about the real world. This review covers only the captured replay samples; it does not prove general entailment, judge the separate live-workflow artifacts, or establish the truth of synthetic source material.
