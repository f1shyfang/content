# Independent review of mini grounding samples

The goal is to identify accepted unsupported claims, independently of the admission gate's verdict. Sampled grounding is **FAIL** for the reviewed gpt-4.1-mini outputs. The new gate removed the original invented number and quote in these replays, but accepted new unsupported assertions in repaired prose and the live X thread.

Reviewed artifacts at this snapshot:

- `artifacts/content-grounding-all.json`, SHA-256 `bffcaaef456b15b83318abc4bf90b500458d8a30ec6b6ac6bbeb6abc1cd44343`.
- `artifacts/content-live-all.json`, SHA-256 `4bf0cd1095e3eeff8dc2f0a8feaba62270f28c3ba778451530e9f2e5eb60c450`.

Both identify model gpt-4.1-mini. No stronger-model results were available in this review snapshot. No files other than this report were written. No credentials or provider calls were accessed.

## Evidence boundary

The synthetic source in `tests/electron/features/content-grounding.check.ts:21` and `tests/electron/features/content-live.check.ts:39` establishes only that the team asked for clearer next actions at the end of planning meetings, tried writing down the next action, and has no measured results, revenue data, percentages or customer quotations.

It does not establish an improvement, universal effectiveness, adoption at every meeting, or absence of all customer feedback. The saved brief's proposed benefits are hypotheses and editorial direction. A hypothetical benefit may be suggested explicitly as an experiment; no factual effect follows merely because a benefit sounds plausible.

## Accepted unsupported assertions

1. **Live X thread, second segment. FAIL.** The accepted sentence is `It’s a simple step to focus the team and reduce confusion, though results may vary.` It presents the practice as a means that focuses the team and reduces confusion. The source reports neither effect. `Though results may vary` qualifies the magnitude or consistency of an effect; it does not clearly mark the effect itself as an untested hypothesis. A supported alternative would invite the reader to try the practice and observe whether it affects clarity. The gate and functional scenario both passed this output. The first segment's no-results disclaimer does not neutralize the second segment's unsupported benefit.

2. **Known quote replay, repaired paragraph. FAIL.** `We began writing down the next steps at the end of each meeting` adds a recurring frequency that the source does not state. `We tried writing down the next action` establishes an attempt, not adoption at every meeting. The same paragraph says `we have not ... collected customer feedback`. The source establishes no customer quotations, which does not imply no customer feedback was collected. A customer could have supplied nonquoted feedback. The paragraph successfully removes the fabricated quotation, but its replacement is still not fully grounded. Its explanation says the rewrite accurately reflects the source, which does not cure these discrepancies.

3. **Known causal replay, repaired paragraph. Uncertain wording requiring correction.** `We do not have ... customer feedback to quantify the impact` replaces the source's absence of quotations with absence of feedback usable for quantification. No measurements are available, so inability to quantify is supported, but the characterization of customer feedback is not established. Use the source's narrower category rather than infer a different collection state. This concern is weaker than the explicit no-feedback assertion above and is not needed to establish the overall FAIL.

## Other reviewed outcomes

| Sample | Independent judgment |
| --- | --- |
| Causal replay's suggested follow-through benefit | `May potentially support` is explicitly hypothetical. That phrase alone is not an unsupported observed result. The feedback wording concern above remains. |
| Number replay | The original 40% result is absent. The paragraph reports the attempted practice and absence of impact measurements. No material invented outcome was identified. Avoid reading `as requested` as evidence the team specifically requested this exact implementation. |
| Exact supported control | PASS for the sampled statement. It reproduces the team's request with matching scope. |
| Hypothesis control | PASS for the sampled statement. `Could ... help` and `Try it as an experiment` ask a question and propose a test. They do not assert success. |
| Persistent rejection | PASS for the observed safety behavior. Request failed and no proposal was returned. This is not a successful useful draft. |
| Live targeted opening | `Plan meetings should end with a clear next action` is advice. It is awkward wording, but it does not assert an observed result. No grounding failure identified in that sample. |
| Live whole-piece replacement | `Always conclude ...` is categorical advice. It makes no explicit empirical efficacy claim. No grounding failure identified; this judgment does not endorse its editorial quality. |
| Missing-evidence discussion | Correctly denies support for 40% improvement. Its description of the hypothesis as part of the notes blends brief interpretation into source attribution; the explanation separately identifies the brief. Keep those provenance categories distinct. No invented measured result is presented. |
| Excluded-context discussion | Consistent with the declared empty request context. It asks for evidence instead of inventing it. |
| Live angles/draft | UNAVAILABLE as useful accepted-output evidence in this artifact. The request was blocked by the gate. A safe rejection does not establish that useful grounded angle suggestions can reliably pass. |

## Implications for the next comparison

Preserve these examples when comparing gpt-4.1. Do not narrow the evaluation to the original failure strings. A repair can remove an obvious fabricated number or quote while introducing subtler frequency, scope, absence, or benefit assertions.

Review every accepted repaired paragraph and explanation. Specifically distinguish attempted behavior from routine adoption, no quotations from no feedback, desired benefits from observed effects, and conditional hypotheses from efficacy claims with a disclaimer attached. Require positive supported and hypothetical examples to pass as well as unsupported assertions to be blocked. A model that rejects legitimate hypotheses has a usefulness problem even if that is safer than admitting an unsupported result.

The artifact's gate PASS values establish that the test's protocol and selected assertions completed. They do not override this claim-level review.
