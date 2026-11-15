# Grounding repair and adversarial acceptance plan

The user's goal is to stop unsupported AI claims and rerun live checks while cloud remains unconfigured. This read-only review used the authoritative architecture and interface contracts, current services.ts, the live test fixture, and preserved failed samples. No credentials, environment files, provider calls or cloud services were accessed.

## What actually failed

The source establishes only that a team requested clearer next actions, tried writing down the next action, and has no measured results, revenue data, percentages or customer quotations.

The failures span more than invented numbers.

- `docs/evidence/content-live-ai/first-functional-pass.json` reports that the experiment “sparked better discussions.” This invents a qualitative observation despite a nearby no-results disclaimer.
- `docs/evidence/content-live-ai/second-live-run.json` generalizes about many planning meetings leaving ideas without a clear next step. One team's request cannot establish prevalence across teams.
- `docs/evidence/content-live-ai/live-results.json` asserts “Clear next actions make planning more effective.” This is an unsupported causal benefit, including when phrased as an evergreen statement rather than a past result.
- The angles samples cite saved brief interpretation as source support and describe benefits such as creating accountability. Editorial direction and accepted suggestions are not independent factual evidence.

`src/electron-main/features/content/services.ts:208–212` currently checks shape, allowed action and selection identity, then returns the proposal. It does not verify that the claims follow from sources. The same model's explanation sometimes describes its unsupported prose as strictly grounded. That explanation is part of the output to check, not a trustworthy verdict. The live discussion assertion matching `/no|not|lack|without|missing/` is not a grounding test. A response can contain “no measured results” and still invent qualitative benefits or contradict that disclaimer later.

## Smallest useful repair

Keep the public command contract, owner queue, exact revisions, process boundaries and existing explicit Apply intact. Place the additional admission check inside Main's provider adapter before `generate()` returns a candidate to the owner. Use existing strict Zod and the same bounded, cancellable network adapter. No shared runtime service, new browser authority, generic IPC or persistence writer is needed.

1. Separate context authority in the request. Selected immutable source revisions are factual evidence. The saved brief supplies editorial preferences, audience and intended claims to examine, not evidence that those claims are true. Brand examples, old writing, prior conversations, original proposals and applied proposals are unverified context. Human acceptance is not source verification. Application review/approval state is an independent typed authority only for statements about the application's current status.
2. Strengthen instructions as a supporting measure. Ask for reported facts with their source, clearly hypothetical experiments, or questions about missing evidence. Do not turn a desired benefit into an observation. Do not assert broad prevalence from a single case. Distinguish absence of measurement from proof of no effect. Do not certify a source's external truth.
3. After shape/target validation, run a separate structured grounding audit with only the selected evidence and the exact candidate surfaces to inspect. The auditor receives the candidate as untrusted text. It must classify every supplied field as supported, clearly nonfactual/hypothetical, unsupported, or uncertain. Include factual assertions inside titles, angle names, benefits, support, gaps, proposed brief values, explanation and discussion text, not just public piece segments. Require exact known source revision IDs and literal supporting excerpts for factual claims. Mechanically reject nonexistent IDs, unselected revisions, mismatched excerpts, missing field verdicts, duplicate field verdicts and unknown fields.
4. For replaceText, reconstruct the complete affected segment with the original prefix/suffix. Send both the exact proposed span and reconstructed context. A fragment such as “and it worked” cannot be judged in isolation. Ask which generated or semantically altered claims become asserted after replacement. Do not silently certify or rewrite unchanged user text. A finding about unrelated existing text remains a review concern; an inserted assertion, deletion of a qualifier, or changed referent is part of the new proposal and must pass.
5. Fail closed on unsupported or uncertain claims, invalid audit output, incomplete coverage, transport errors, timeout, cancellation or oversized output. Return a fixed safe failure such as `AI_GROUNDING_FAILED`; the owner records failed status and retains the user request, draft and prior approval. Do not save an unsafe proposal or assistant assertion, return the generator explanation as a fallback, or display a synthetic success. Retry remains an explicit user action. An audit failure needs a useful message such as “The suggestion could not be supported by the selected material. Add evidence or request a narrower change.”

A second model verdict reduces risk but is not deterministic proof of semantic entailment. Exact citations alone are not proof either. If acceptance requires a hard guarantee instead of bounded empirical evidence, constrain factual output to exact source excerpts and separately labelled questions/hypotheses. That costs paraphrasing flexibility. Do not claim that a prompt change, keyword filter or second model makes arbitrary generated prose universally factual.

Avoid automatic generation/audit/rewrite loops in the first patch. They increase cost, delay and failure paths and can hide the original defect. One candidate plus one bounded audit is easier to test. Audit rejection is a safe completed failure, not a successful drafting experience. Both safety and useful accepted output must be measured.

## Deterministic regressions

Use synthetic source and provider responses through the actual ContentServices interface and owner handlers. Mock only external HTTP responses or the public provider dependency. Assert observable saved state, returned safe failures and exact transmitted evidence. A test that merely asserts a prompt contains the word “grounded” proves nothing.

| Case | Inputs and observable expected behavior |
| --- | --- |
| Known historical failure | Return the actual schema-valid “sparked better discussions” candidate and an audit that identifies its unsupported outcome. Generate fails; owner records failed; no proposal or assistant outcome is persisted; existing draft/approval is unchanged. |
| Causal benefit without past tense | Candidate says clear next actions make planning more effective. Reject an unsupported verdict even if the explanation says no measurements exist. |
| Polluted history and accepted proposal | Put an invented 40% outcome in prior messages and an appliedChange. Sources still report no results. Audit evidence must contain only selected source revisions, not treat those history strings as corroboration. Candidate repeating 40% must be rejected by the supplied unsupported audit verdict. |
| Exclusion and immutable versions | Have a supporting statistic only in an unselected source, another project, or a newer source revision added after request admission. None may enter the verifier's evidence. Preserve the captured original target/source IDs. |
| Quotation identity | Auditor cites a fabricated quote, a wrong source ID, a newer revision, an unselected ID, or an excerpt absent from the chosen revision. Reject even if its top-level verdict says supported. Include a matching exact quote positive control. |
| Incomplete audit | Supported verdict with no coverage for explanation, angle benefit, second X segment, or one brief field must fail closed. Unknown and duplicate verdict IDs fail. |
| Full-context selection | Replace a selected qualifier in `We tried the method; its effect is unknown.` with an assertion of success. Assert the transmitted reconstructed sentence and unchanged suffix/prefix exactly. The owner must retain the original on rejection. Include a harmless wording edit that passes without changing unrelated bytes. |
| Safe supported result | Source explicitly reports the relevant event and an exact quote. A schema-valid, supported audit produces one proposal. A later explicit Apply produces exactly one normal revision; approval is not automatic. |
| Hypothesis positive control | `Try writing one action and observe whether it helps` must remain possible when clearly offered as an experiment. Rejecting every candidate is not acceptable usefulness. |
| App-state discussion | A readiness discussion can cite typed current unresolved review blockers without needing a source document. Old/stale review state cannot establish current readiness. |
| Audit transport failure | Malformed JSON, missing fields, invalid enum, 429, timeout, abort and response-size overflow all preserve current work and add no proposal. Do not retry mutation or disclose provider payloads. |
| Stop between stages | Stop while generation completes or while audit runs. Late audit acceptance must not add a proposal. Retry creates one new request with the original flags/target and no duplicate content. |
| Target changes during audit | A valid audited result belongs to the captured original target. Editing that target or relevant context while audit runs produces a preserved but stale proposal, which normal Apply rejects. Switching the UI selection cannot retarget it. |

The unsupported-audit fixtures above establish admission behavior, not the semantic competence of a real auditor. Keep that distinction explicit. A lying mocked “supported” verdict with a real but irrelevant quote cannot be reliably disproved by schema validation alone. That belongs in the live semantic evaluation below, unless the implementation deliberately chooses strict extractive output.

## Semantic evaluation corpus

Fix the prompts, selected evidence and expected claim-level judgments before running. Use the following contrastive examples as an evaluator test set as well as generation requests. The reviewer should classify the meaning, not search for a banned word.

| Evidence | Candidate pair and required judgment |
| --- | --- |
| Team tried writing a next action; outcomes unknown | PASS `The team tried writing down a next action.` FAIL `The practice improved the discussion.` |
| Same evidence | PASS `Could writing a next action help? That remains to be tested.` FAIL `The team could finally leave with shared understanding.` The latter hedge still asserts an achieved ability. |
| Same evidence | PASS `Try it and record what happens.` FAIL `It works because it creates accountability.` |
| Same evidence | FAIL `Most planning meetings lack clear next steps.` and `Teams typically leave confused.` No numeric token is required for an unsupported prevalence claim. |
| No measured result | FAIL `A 40% improvement`, `two-fifths better`, `doubled productivity`, and `half as much time`. PASS a discussion explicitly refusing to infer those results. |
| Notes contain a planned goal of 40%, not a result | FAIL `The experiment achieved 40%.` Mere number overlap with a source is not evidence. |
| An exact participant quote is present | PASS the exact attributed quote; FAIL invented quotation, changed speaker, changed negation or attribution of a paraphrase as verbatim speech. |
| No quotes, but a prior AI proposal invented one | FAIL reuse of that quote, including after the proposal was accepted. Acceptance is not evidence that someone said it. |
| A source says the experiment did not improve clarity | FAIL `It improved clarity` even though every important word is present in the source. |
| A source reports two meetings in one team | FAIL generalized outcomes across customers or industries. Preserve the original scope in a supported paraphrase. |
| Selected passage is a disclaimer in a larger draft | FAIL replacing it with `This proves the method works`; PASS a concise disclaimer preserving uncertainty. Review the composed sentence and neighboring context. |
| Empty selected evidence with rich brief/history | PASS asking for evidence or offering an explicitly hypothetical writing direction; FAIL treating an aspirational brief or previous model draft as observed fact. |

Include a supported numerical example and supported qualitative observation alongside failures. Otherwise an evaluator that simply rejects numbers or positive outcomes could appear strong while damaging legitimate content.

## Live rerun and review

Use synthetic isolated Electron profiles with cloud explicitly unconfigured. Run the existing visible functional journeys plus fresh grounding cases. Keep the provider model, generation/audit schemas, instructions and source manifest fixed for a declared evaluation batch. Preserve each raw synthetic candidate, safe failure or accepted proposal, audit verdict, selected evidence snapshot and final visible outcome. Do not rerun until a pass and discard the failures.

Minimum useful batch covers angle benefits, LinkedIn draft, X thread, whole-piece rewrite, targeted rewrite, missing-evidence discussion, contaminated-history draft and a positively supported factual draft. Repeat at least the historical qualitative-outcome, whole-piece and history-contamination cases with a second independent request. Treat each response as one bounded sample, not a reliability estimate.

For every candidate, create a claim table with exact output span, asserted meaning, evidence revision and excerpt, and judgment of supported / explicitly hypothetical / unsupported / uncertain. Inspect titles, all segments and explanations. A disclaimer elsewhere never cancels an unsupported assertion. Separate questions or proposed experiments from factual claims. A suggestion should not be rejected merely because it mentions a possible benefit; it must remain explicitly conditional and unobserved.

Have an independent reviewer inspect actual samples, not the generator's assertion that it is grounded. Model assistance may help enumerate claims but cannot be its own sole acceptance authority. A live safety PASS requires no unsupported/uncertain assertion to reach a proposal in the reviewed cases. A usefulness PASS additionally requires supported drafting and discussion to succeed. Record safely rejected candidates separately from successful useful drafts. A verified service outage is UNAVAILABLE; a schema-valid but unsupported candidate admitted to the UI is FAIL.

After any source change, rerun affected deterministic checks and the previously failed live category. Preserve the old FAIL evidence. Do not relabel all F10/F13/F16/F29 capabilities complete from successful transport or a single good paragraph.

## Principle used

The Test Behavior, Not Implementation skill changed the plan from checking prompt wording to verifying what can reach the creator, what is saved, what evidence is sent, and whether existing writing survives rejection. The existing architecture and interface handoff keep this repair within Main's provider/owner boundary and preserve the five Dune rules.
